from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any
from unittest.mock import MagicMock

import httpx
import pytest
from celery.exceptions import Retry
from pytest import MonkeyPatch
from sqlalchemy import select

from app.config import utcnow_ms
from app.db import create_standalone_session
from app.models import DeliveryAttempt, Endpoint, WebhookEvent
from app.tasks import deliver_webhook_event


def _insert_event(
    *,
    slug: str = "payments-mollie-eu",
    status: str = "PENDING",
    signature_valid: bool = True,
    attempt_count: int = 0,
    max_retries_override: int | None = None,
    transformed_payload: dict[str, Any] | None = None,
) -> str:
    session = create_standalone_session()
    try:
        ep = session.scalar(select(Endpoint).where(Endpoint.slug == slug))
        assert ep is not None
        if max_retries_override is not None:
            ep.max_retries = max_retries_override
        now = utcnow_ms()
        ev = WebhookEvent(
            id=str(uuid.uuid4()),
            endpoint_id=ep.id,
            idempotency_key=str(uuid.uuid4()),
            event_type="payment.paid",
            signature_valid=signature_valid,
            status=status,
            attempt_count=attempt_count,
            next_retry_at=now + timedelta(seconds=2) if status == "RETRYING" else None,
            delivered_at=None,
            last_http_status=None,
            last_latency_ms=None,
            last_error=None,
            request_headers={
                "Content-Type": "application/json",
                "x-relaydock-sim-behavior": "flaky_recover_on_3",
            },
            raw_payload={"eventType": "payment.paid", "amount": 100},
            transformed_payload=transformed_payload,
            received_at=now,
            updated_at=now,
        )
        session.add(ev)
        session.commit()
        return ev.id
    finally:
        session.close()


def test_task_retry_backoff_and_recovery_on_attempt_3(
    monkeypatch: MonkeyPatch,
) -> None:
    event_id = _insert_event(max_retries_override=5)

    captured_calls: list[dict[str, Any]] = []
    retry_invocations: list[tuple[list[Any], int]] = []

    class FakeResponse:
        def __init__(self, status_code: int, text: str) -> None:
            self.status_code = status_code
            self.text = text

    class FakeClient:
        def __init__(self, timeout: float) -> None:
            self.timeout = timeout

        def __enter__(self) -> FakeClient:
            return self

        def __exit__(self, *args: Any) -> None:
            return None

        def post(
            self, url: str, json: dict[str, Any], headers: dict[str, str]
        ) -> FakeResponse:
            attempt_num = int(headers["X-RelayDock-Attempt"])
            captured_calls.append({"url": url, "json": json, "headers": headers})
            if attempt_num < 3:
                return FakeResponse(503, '{"ok":false}')
            return FakeResponse(200, '{"ok":true}')

    monkeypatch.setattr(httpx, "Client", FakeClient)

    def fake_retry(
        args: list[Any] | None = None, countdown: int = 0, **kwargs: Any
    ) -> Retry:
        retry_invocations.append((args or [], countdown))
        raise Retry(message="scheduled retry")

    monkeypatch.setattr(deliver_webhook_event, "retry", fake_retry)

    # Attempt 1: AUTO_INGEST -> 503 -> RETRYING with backoff 2s
    with pytest.raises(Retry):
        deliver_webhook_event.apply(args=[event_id, "AUTO_INGEST"], throw=True)

    assert retry_invocations[-1] == ([event_id, "CELERY_RETRY"], 2)
    session = create_standalone_session()
    try:
        ev = session.get(WebhookEvent, event_id)
        assert ev is not None
        assert ev.status == "RETRYING"
        assert ev.attempt_count == 1
        assert ev.next_retry_at is not None
    finally:
        session.close()

    # Attempt 2: CELERY_RETRY -> 503 -> RETRYING with backoff 4s
    with pytest.raises(Retry):
        deliver_webhook_event.apply(args=[event_id, "CELERY_RETRY"], throw=True)

    assert retry_invocations[-1] == ([event_id, "CELERY_RETRY"], 4)

    # Attempt 3: CELERY_RETRY -> 200 -> DELIVERED
    deliver_webhook_event.apply(args=[event_id, "CELERY_RETRY"], throw=True)

    session = create_standalone_session()
    try:
        ev = session.get(WebhookEvent, event_id)
        assert ev is not None
        assert ev.status == "DELIVERED"
        assert ev.attempt_count == 3
        assert ev.next_retry_at is None
        assert ev.delivered_at is not None
        assert ev.last_http_status == 200
        assert ev.last_error is None

        attempts = list(
            session.scalars(
                select(DeliveryAttempt)
                .where(DeliveryAttempt.event_id == event_id)
                .order_by(DeliveryAttempt.attempt_number.asc())
            ).all()
        )
        assert [a.attempt_number for a in attempts] == [1, 2, 3]
        assert [a.trigger_source for a in attempts] == [
            "AUTO_INGEST",
            "CELERY_RETRY",
            "CELERY_RETRY",
        ]
        assert captured_calls[0]["headers"]["X-RelayDock-Sim-Behavior"] == "flaky_recover_on_3"
    finally:
        session.close()


def test_task_dead_letter_exhaustion_and_stale_retry_guard(
    monkeypatch: MonkeyPatch,
) -> None:
    event_id = _insert_event(max_retries_override=2)

    class Always500Client:
        def __init__(self, timeout: float) -> None:
            pass

        def __enter__(self) -> Always500Client:
            return self

        def __exit__(self, *args: Any) -> None:
            return None

        def post(self, url: str, json: Any, headers: Any) -> Any:
            resp = MagicMock()
            resp.status_code = 500
            resp.text = "Internal Error " * 500  # test 4000 char truncation
            return resp

    monkeypatch.setattr(httpx, "Client", Always500Client)

    # Run full retry chain eagerly via apply()
    deliver_webhook_event.apply(args=[event_id, "AUTO_INGEST"])

    session = create_standalone_session()
    try:
        ev = session.get(WebhookEvent, event_id)
        assert ev is not None
        assert ev.status == "DEAD_LETTER"
        assert ev.attempt_count == 2
        assert ev.next_retry_at is None
        assert ev.last_http_status == 500

        attempts = list(
            session.scalars(
                select(DeliveryAttempt)
                .where(DeliveryAttempt.event_id == event_id)
                .order_by(DeliveryAttempt.attempt_number.asc())
            ).all()
        )
        assert len(attempts) == 2
        assert attempts[0].response_body is not None
        assert len(attempts[0].response_body) == 4000
    finally:
        session.close()

    # Stale CELERY_RETRY must be a no-op when status != RETRYING
    deliver_webhook_event.apply(args=[event_id, "CELERY_RETRY"])
    session = create_standalone_session()
    try:
        ev = session.get(WebhookEvent, event_id)
        assert ev is not None
        assert ev.attempt_count == 2
        assert ev.status == "DEAD_LETTER"
    finally:
        session.close()


def test_task_timeout_and_manual_replay_on_exhausted_event(
    monkeypatch: MonkeyPatch,
) -> None:
    event_id = _insert_event(
        status="PENDING",
        attempt_count=5,
        max_retries_override=5,
        transformed_payload={"patched": True},
    )

    class TimeoutClient:
        def __init__(self, timeout: float) -> None:
            pass

        def __enter__(self) -> TimeoutClient:
            return self

        def __exit__(self, *args: Any) -> None:
            return None

        def post(self, url: str, json: Any, headers: Any) -> Any:
            assert json == {"patched": True}
            raise httpx.ReadTimeout("timed out")

    monkeypatch.setattr(httpx, "Client", TimeoutClient)

    # MANUAL_REPLAY on attempt_count >= max_retries executes 1 fresh attempt and falls back to DEAD_LETTER
    deliver_webhook_event.apply(args=[event_id, "MANUAL_REPLAY"])

    session = create_standalone_session()
    try:
        ev = session.get(WebhookEvent, event_id)
        assert ev is not None
        assert ev.attempt_count == 6
        assert ev.status == "DEAD_LETTER"
        assert ev.last_error is not None and "timed out" in ev.last_error.lower()

        attempts = list(
            session.scalars(
                select(DeliveryAttempt)
                .where(DeliveryAttempt.event_id == event_id)
                .order_by(DeliveryAttempt.attempt_number.asc())
            ).all()
        )
        assert len(attempts) == 1
        assert attempts[0].attempt_number == 6
        assert attempts[0].trigger_source == "MANUAL_REPLAY"
        assert attempts[0].request_payload == {"patched": True}
    finally:
        session.close()
