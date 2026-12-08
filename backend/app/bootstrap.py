from __future__ import annotations

import logging
import os
import time

from sqlalchemy import func, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError, OperationalError

from app.config import (
    DEFAULT_SECRET_EXACT,
    DEFAULT_SECRET_HUBSPOT,
    DEFAULT_SECRET_MOLLIE,
    get_simulator_receiver_url,
    utcnow_ms,
)
from app.db import create_standalone_session, get_engine
from app.models import Base, Endpoint

logger = logging.getLogger(__name__)

REQUIRED_WEBHOOK_EVENT_INDEXES: tuple[tuple[str, str], ...] = (
    (
        "idx_events_received",
        "CREATE INDEX idx_events_received ON webhook_events (received_at)",
    ),
    (
        "idx_events_latency",
        "CREATE INDEX idx_events_latency ON webhook_events (last_latency_ms)",
    ),
    (
        "idx_events_endpoint_latency",
        "CREATE INDEX idx_events_endpoint_latency ON webhook_events (endpoint_id, last_latency_ms)",
    ),
)


def ensure_webhook_event_indexes(engine: Engine) -> list[str]:
    created_indexes: list[str] = []
    with engine.begin() as conn:
        rows = conn.execute(
            text(
                "SELECT DISTINCT INDEX_NAME "
                "FROM INFORMATION_SCHEMA.STATISTICS "
                "WHERE TABLE_SCHEMA = DATABASE() "
                "AND TABLE_NAME = 'webhook_events'"
            )
        ).scalars()
        existing = {str(name) for name in rows if name is not None}
        for index_name, ddl in REQUIRED_WEBHOOK_EVENT_INDEXES:
            if index_name not in existing:
                conn.execute(text(ddl))
                created_indexes.append(index_name)
    return created_indexes


def get_seed_pipelines() -> list[dict[str, object]]:
    receiver_url = get_simulator_receiver_url()
    return [
        {
            "slug": "payments-mollie-eu",
            "name": "Mollie EU Payment Settlement",
            "provider_type": "mollie",
            "signing_secret": os.getenv("RELAYDOCK_SECRET_MOLLIE", DEFAULT_SECRET_MOLLIE),
            "target_url": receiver_url,
            "max_retries": 5,
            "timeout_ms": 5000,
            "is_active": True,
        },
        {
            "slug": "crm-hubspot-sync",
            "name": "HubSpot CRM Contact Lifecycle",
            "provider_type": "hubspot",
            "signing_secret": os.getenv("RELAYDOCK_SECRET_HUBSPOT", DEFAULT_SECRET_HUBSPOT),
            "target_url": receiver_url,
            "max_retries": 5,
            "timeout_ms": 5000,
            "is_active": True,
        },
        {
            "slug": "erp-invoice-bridge",
            "name": "EU ERP Ledger & Invoice Sync",
            "provider_type": "exact",
            "signing_secret": os.getenv("RELAYDOCK_SECRET_EXACT", DEFAULT_SECRET_EXACT),
            "target_url": receiver_url,
            "max_retries": 5,
            "timeout_ms": 5000,
            "is_active": True,
        },
    ]


def seed_default_pipelines() -> int:
    session = create_standalone_session()
    try:
        count = session.scalar(select(func.count(Endpoint.id))) or 0
        if count > 0:
            return 0

        now = utcnow_ms()
        for item in get_seed_pipelines():
            session.add(
                Endpoint(
                    slug=str(item["slug"]),
                    name=str(item["name"]),
                    provider_type=str(item["provider_type"]),
                    signing_secret=str(item["signing_secret"]),
                    target_url=str(item["target_url"]),
                    max_retries=int(item["max_retries"]),  # type: ignore[arg-type]
                    timeout_ms=int(item["timeout_ms"]),  # type: ignore[arg-type]
                    is_active=bool(item["is_active"]),
                    created_at=now,
                )
            )
        try:
            session.commit()
            return 3
        except IntegrityError:
            session.rollback()
            return 0
    finally:
        session.close()


def bootstrap_database(max_attempts: int = 20, delay_seconds: float = 1.5) -> None:
    engine = get_engine()
    last_err: Exception | None = None

    for attempt in range(1, max_attempts + 1):
        try:
            Base.metadata.create_all(bind=engine)
            created_idx = ensure_webhook_event_indexes(engine)
            inserted = seed_default_pipelines()
            logger.info(
                "RelayDock bootstrap completed (attempt=%s, seeded_endpoints=%s, created_indexes=%s)",
                attempt,
                inserted,
                created_idx,
            )
            return
        except OperationalError as exc:
            last_err = exc
            logger.warning(
                "Database not ready during bootstrap (attempt=%s/%s): %s",
                attempt,
                max_attempts,
                exc,
            )
            time.sleep(delay_seconds)

    if last_err is not None:
        raise last_err


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    bootstrap_database()
