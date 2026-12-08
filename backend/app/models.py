from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.mysql import (
    BIGINT as MYSQL_BIGINT,
    CHAR as MYSQL_CHAR,
    DATETIME as MYSQL_DATETIME,
    ENUM as MYSQL_ENUM,
    JSON as MYSQL_JSON,
    TEXT as MYSQL_TEXT,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.config import utcnow_ms

VALID_PROVIDER_TYPES = ("mollie", "hubspot", "exact", "stripe", "generic")
VALID_EVENT_STATUSES = (
    "PENDING",
    "PROCESSING",
    "DELIVERED",
    "RETRYING",
    "DEAD_LETTER",
    "REJECTED_SIGNATURE",
)
VALID_TRIGGER_SOURCES = ("AUTO_INGEST", "CELERY_RETRY", "MANUAL_REPLAY")


class Base(DeclarativeBase):
    pass


class Endpoint(Base):
    __tablename__ = "endpoints"
    __table_args__ = {
        "mysql_engine": "InnoDB",
        "mysql_charset": "utf8mb4",
        "mysql_collate": "utf8mb4_unicode_ci",
    }

    id: Mapped[int] = mapped_column(
        MYSQL_BIGINT(unsigned=True), primary_key=True, autoincrement=True
    )
    slug: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    provider_type: Mapped[str] = mapped_column(String(48), nullable=False)
    signing_secret: Mapped[str] = mapped_column(String(128), nullable=False)
    target_url: Mapped[str] = mapped_column(String(512), nullable=False)
    max_retries: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    timeout_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=5000)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        MYSQL_DATETIME(fsp=3), nullable=False, default=utcnow_ms
    )

    events: Mapped[list[WebhookEvent]] = relationship(
        back_populates="endpoint", cascade="all, delete-orphan"
    )


class WebhookEvent(Base):
    __tablename__ = "webhook_events"
    __table_args__ = (
        UniqueConstraint(
            "endpoint_id", "idempotency_key", name="uq_endpoint_idempotency"
        ),
        Index("idx_events_status_received", "status", "received_at"),
        Index("idx_events_endpoint_received", "endpoint_id", "received_at"),
        Index("idx_events_type_received", "event_type", "received_at"),
        Index("idx_events_received", "received_at"),
        Index("idx_events_latency", "last_latency_ms"),
        Index("idx_events_endpoint_latency", "endpoint_id", "last_latency_ms"),
        {
            "mysql_engine": "InnoDB",
            "mysql_charset": "utf8mb4",
            "mysql_collate": "utf8mb4_unicode_ci",
        },
    )

    id: Mapped[str] = mapped_column(MYSQL_CHAR(36), primary_key=True)
    endpoint_id: Mapped[int] = mapped_column(
        MYSQL_BIGINT(unsigned=True),
        ForeignKey("endpoints.id"),
        nullable=False,
    )
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    event_type: Mapped[str] = mapped_column(String(120), nullable=False)
    signature_valid: Mapped[bool] = mapped_column(Boolean, nullable=False)
    status: Mapped[str] = mapped_column(
        MYSQL_ENUM(*VALID_EVENT_STATUSES, name="webhook_event_status"),
        nullable=False,
    )
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    next_retry_at: Mapped[datetime | None] = mapped_column(
        MYSQL_DATETIME(fsp=3), nullable=True
    )
    delivered_at: Mapped[datetime | None] = mapped_column(
        MYSQL_DATETIME(fsp=3), nullable=True
    )
    last_http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_error: Mapped[str | None] = mapped_column(String(512), nullable=True)
    request_headers: Mapped[dict[str, str]] = mapped_column(MYSQL_JSON, nullable=False)
    raw_payload: Mapped[dict[str, Any]] = mapped_column(MYSQL_JSON, nullable=False)
    transformed_payload: Mapped[dict[str, Any] | None] = mapped_column(
        MYSQL_JSON, nullable=True
    )
    received_at: Mapped[datetime] = mapped_column(
        MYSQL_DATETIME(fsp=3), nullable=False, default=utcnow_ms
    )
    updated_at: Mapped[datetime] = mapped_column(
        MYSQL_DATETIME(fsp=3), nullable=False, default=utcnow_ms
    )

    endpoint: Mapped[Endpoint] = relationship(back_populates="events")
    attempts: Mapped[list[DeliveryAttempt]] = relationship(
        back_populates="event",
        cascade="all, delete-orphan",
        order_by="DeliveryAttempt.attempt_number.asc()",
    )


class DeliveryAttempt(Base):
    __tablename__ = "delivery_attempts"
    __table_args__ = (
        Index("idx_attempts_event_num", "event_id", "attempt_number"),
        {
            "mysql_engine": "InnoDB",
            "mysql_charset": "utf8mb4",
            "mysql_collate": "utf8mb4_unicode_ci",
        },
    )

    id: Mapped[int] = mapped_column(
        MYSQL_BIGINT(unsigned=True), primary_key=True, autoincrement=True
    )
    event_id: Mapped[str] = mapped_column(
        MYSQL_CHAR(36),
        ForeignKey("webhook_events.id", ondelete="CASCADE"),
        nullable=False,
    )
    attempt_number: Mapped[int] = mapped_column(Integer, nullable=False)
    celery_task_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    trigger_source: Mapped[str] = mapped_column(
        MYSQL_ENUM(*VALID_TRIGGER_SOURCES, name="delivery_trigger_source"),
        nullable=False,
    )
    request_payload: Mapped[dict[str, Any]] = mapped_column(MYSQL_JSON, nullable=False)
    response_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    response_body: Mapped[str | None] = mapped_column(MYSQL_TEXT, nullable=True)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    error_message: Mapped[str | None] = mapped_column(String(512), nullable=True)
    attempted_at: Mapped[datetime] = mapped_column(
        MYSQL_DATETIME(fsp=3), nullable=False, default=utcnow_ms
    )

    event: Mapped[WebhookEvent] = relationship(back_populates="attempts")
