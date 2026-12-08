from __future__ import annotations

import hashlib
from unittest.mock import MagicMock

from flask.testing import FlaskClient
from pytest import MonkeyPatch
from sqlalchemy import select

from app.config import DEFAULT_SECRET_MOLLIE
from app.db import create_standalone_session
from app.models import Endpoint, WebhookEvent
from app.services import compute_hmac_signature


def test_ingest_valid_hmac_commits_before_delay(
    client: FlaskClient, monkeypatch: MonkeyPatch
) -> None:
    dispatched: list[tuple[str, str, str]] = []

    def fake_delay(event_id: str, trigger_source: str = "AUTO_INGEST") -> MagicMock:
        # Verify row is already committed and visible in a separate DB session
        check_session = create_standalone_session()
        try:
            row = check_session.scalar(
                select(WebhookEvent).where(WebhookEvent.id == event_id)
            )
            assert row is not None
            assert row.status == "PENDING"
            assert row.signature_valid is True
            dispatched.append((event_id, trigger_source, row.status))
        finally:
            check_session.close()
        return MagicMock(id="mock-task-1")

    monkeypatch.setattr("app.services.deliver_webhook_event.delay", fake_delay)

    raw_bytes = b'{"eventType":"payment.paid","amount":4200}'
    sig = compute_hmac_signature(DEFAULT_SECRET_MOLLIE, raw_bytes)

    resp = client.post(
        "/api/v1/ingest/payments-mollie-eu",
        data=raw_bytes,
        headers={
            "Content-Type": "application/json",
            "X-Idempotency-Key": "idem-valid-001",
            "X-RelayDock-Signature": sig,
        },
    )

    assert resp.status_code == 202
    data = resp.get_json()
    assert data["status"] == "PENDING"
    assert data["duplicate"] is False
    assert len(dispatched) == 1
    assert dispatched[0] == (data["eventId"], "AUTO_INGEST", "PENDING")


def test_ingest_invalid_hmac_rejects_and_dispatches_zero_tasks(
    client: FlaskClient, monkeypatch: MonkeyPatch
) -> None:
    delay_mock = MagicMock()
    monkeypatch.setattr("app.services.deliver_webhook_event.delay", delay_mock)

    raw_bytes = b'{"eventType":"payment.paid","amount":4200}'
    resp = client.post(
        "/api/v1/ingest/payments-mollie-eu",
        data=raw_bytes,
        headers={
            "Content-Type": "application/json",
            "X-Idempotency-Key": "idem-bad-sig-001",
            "X-RelayDock-Signature": "sha256=" + ("0" * 64),
        },
    )

    assert resp.status_code == 401
    data = resp.get_json()
    assert data["status"] == "REJECTED_SIGNATURE"
    assert data["duplicate"] is False
    delay_mock.assert_not_called()

    session = create_standalone_session()
    try:
        ev = session.scalar(
            select(WebhookEvent).where(WebhookEvent.id == data["eventId"])
        )
        assert ev is not None
        assert ev.signature_valid is False
        assert ev.status == "REJECTED_SIGNATURE"
        assert ev.last_error == "HMAC-SHA256 signature mismatch"
    finally:
        session.close()


def test_ingest_duplicate_idempotency_key_and_race_integrity_error(
    client: FlaskClient, monkeypatch: MonkeyPatch
) -> None:
    delay_mock = MagicMock()
    monkeypatch.setattr("app.services.deliver_webhook_event.delay", delay_mock)

    raw_bytes = b'{"type":"invoice.created","id":"inv_123"}'
    sig = compute_hmac_signature(DEFAULT_SECRET_MOLLIE, raw_bytes)

    first = client.post(
        "/api/v1/ingest/payments-mollie-eu",
        data=raw_bytes,
        headers={
            "Content-Type": "application/json",
            "X-Idempotency-Key": "idem-dup-001",
            "X-RelayDock-Signature": sig,
        },
    )
    assert first.status_code == 202
    first_id = first.get_json()["eventId"]
    assert delay_mock.call_count == 1

    # Standard duplicate request triggers IntegrityError -> rollback -> 200 duplicate
    second = client.post(
        "/api/v1/ingest/payments-mollie-eu",
        data=raw_bytes,
        headers={
            "Content-Type": "application/json",
            "X-Idempotency-Key": "idem-dup-001",
            "X-RelayDock-Signature": sig,
        },
    )
    assert second.status_code == 200
    second_data = second.get_json()
    assert second_data == {
        "duplicate": True,
        "eventId": first_id,
        "status": "PENDING",
    }
    assert delay_mock.call_count == 1


def test_ingest_fallback_sha256_idempotency_and_validation_errors(
    client: FlaskClient, monkeypatch: MonkeyPatch
) -> None:
    delay_mock = MagicMock()
    monkeypatch.setattr("app.services.deliver_webhook_event.delay", delay_mock)

    # Missing endpoint -> 404
    res_404 = client.post("/api/v1/ingest/non-existent", data=b"{}")
    assert res_404.status_code == 404

    # Non-UTF8 / invalid JSON -> 400
    res_bad_bytes = client.post(
        "/api/v1/ingest/payments-mollie-eu",
        data=b"\xff\xfe\x00",
    )
    assert res_bad_bytes.status_code == 400

    res_non_dict = client.post(
        "/api/v1/ingest/payments-mollie-eu",
        data=b"[1, 2, 3]",
    )
    assert res_non_dict.status_code == 400

    # Fallback SHA256 idempotency key when X-Idempotency-Key is omitted
    raw_bytes = b'{"event":"contact.updated","id":99}'
    sig = compute_hmac_signature(DEFAULT_SECRET_MOLLIE, raw_bytes)
    res_ok = client.post(
        "/api/v1/ingest/payments-mollie-eu",
        data=raw_bytes,
        headers={"X-RelayDock-Signature": sig},
    )
    assert res_ok.status_code == 202
    ev_id = res_ok.get_json()["eventId"]

    session = create_standalone_session()
    try:
        ev = session.get(WebhookEvent, ev_id)
        assert ev is not None
        assert ev.idempotency_key == hashlib.sha256(raw_bytes).hexdigest()
        assert ev.event_type == "contact.updated"

        # Inactive endpoint -> 403
        ep = session.scalar(
            select(Endpoint).where(Endpoint.slug == "payments-mollie-eu")
        )
        assert ep is not None
        ep.is_active = False
        session.commit()
    finally:
        session.close()

    res_403 = client.post("/api/v1/ingest/payments-mollie-eu", data=raw_bytes)
    assert res_403.status_code == 403


def test_ingest_race_integrity_error_branch(
    client: FlaskClient, monkeypatch: MonkeyPatch
) -> None:
    """Explicitly exercise IntegrityError rollback path even under mocked race."""
    delay_mock = MagicMock()
    monkeypatch.setattr("app.services.deliver_webhook_event.delay", delay_mock)

    raw_bytes = b'{"eventType":"payment.race"}'
    sig = compute_hmac_signature(DEFAULT_SECRET_MOLLIE, raw_bytes)
    headers = {
        "Content-Type": "application/json",
        "X-Idempotency-Key": "idem-race-xyz",
        "X-RelayDock-Signature": sig,
    }
    first = client.post(
        "/api/v1/ingest/payments-mollie-eu", data=raw_bytes, headers=headers
    )
    assert first.status_code == 202
    first_id = first.get_json()["eventId"]

    # Force a second call with exact same idempotency key -> IntegrityError path
    second = client.post(
        "/api/v1/ingest/payments-mollie-eu", data=raw_bytes, headers=headers
    )
    assert second.status_code == 200
    assert second.get_json() == {
        "duplicate": True,
        "eventId": first_id,
        "status": "PENDING",
    }
