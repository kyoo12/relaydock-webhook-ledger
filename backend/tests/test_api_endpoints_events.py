from __future__ import annotations

import uuid
from datetime import timedelta
from unittest.mock import MagicMock

from flask.testing import FlaskClient
from pytest import MonkeyPatch
from sqlalchemy import select

from app.config import utcnow_ms
from app.db import create_standalone_session
from app.models import Endpoint, WebhookEvent


def _seed_event(
    *,
    slug: str = "payments-mollie-eu",
    status: str = "DELIVERED",
    event_type: str = "payment.paid",
    latency_ms: int | None = 120,
    attempt_count: int = 1,
    signature_valid: bool = True,
    seconds_offset: int = 0,
) -> str:
    session = create_standalone_session()
    try:
        ep = session.scalar(select(Endpoint).where(Endpoint.slug == slug))
        assert ep is not None
        now = utcnow_ms() + timedelta(seconds=seconds_offset)
        ev = WebhookEvent(
            id=str(uuid.uuid4()),
            endpoint_id=ep.id,
            idempotency_key=str(uuid.uuid4()),
            event_type=event_type,
            signature_valid=signature_valid,
            status=status,
            attempt_count=attempt_count,
            next_retry_at=None,
            delivered_at=now if status == "DELIVERED" else None,
            last_http_status=200 if status == "DELIVERED" else 500,
            last_latency_ms=latency_ms,
            last_error=None if status == "DELIVERED" else "error",
            request_headers={"Content-Type": "application/json"},
            raw_payload={"eventType": event_type, "ok": True},
            transformed_payload=None,
            received_at=now,
            updated_at=now,
        )
        session.add(ev)
        session.commit()
        return ev.id
    finally:
        session.close()


def test_replay_rules_422_409_400_and_202_override(
    client: FlaskClient, monkeypatch: MonkeyPatch
) -> None:
    dispatched: list[tuple[str, str]] = []

    def fake_delay(event_id: str, trigger_source: str = "AUTO_INGEST") -> MagicMock:
        dispatched.append((event_id, trigger_source))
        return MagicMock(id="replay-task-1")

    monkeypatch.setattr("app.routes.deliver_webhook_event.delay", fake_delay)

    rejected_id = _seed_event(
        status="REJECTED_SIGNATURE", signature_valid=False, latency_ms=None
    )
    processing_id = _seed_event(status="PROCESSING", latency_ms=None)
    dlq_id = _seed_event(status="DEAD_LETTER", attempt_count=5, latency_ms=250)

    # 422 on REJECTED_SIGNATURE
    res_422 = client.post(f"/api/v1/events/{rejected_id}/replay")
    assert res_422.status_code == 422

    # 409 on PROCESSING
    res_409 = client.post(f"/api/v1/events/{processing_id}/replay")
    assert res_409.status_code == 409

    # 400 on non-dict overridePayload
    res_400 = client.post(
        f"/api/v1/events/{dlq_id}/replay",
        json={"overridePayload": ["invalid", "list"]},
    )
    assert res_400.status_code == 400

    # 202 with overridePayload keeps attemptCount=5 intact and dispatches MANUAL_REPLAY
    res_202 = client.post(
        f"/api/v1/events/{dlq_id}/replay",
        json={"overridePayload": {"eventType": "payment.paid", "fixed": True}},
    )
    assert res_202.status_code == 202
    detail = res_202.get_json()
    assert detail["id"] == dlq_id
    assert detail["status"] == "PENDING"
    assert detail["attemptCount"] == 5
    assert detail["hasPayloadOverride"] is True
    assert detail["transformedPayload"] == {
        "eventType": "payment.paid",
        "fixed": True,
    }
    assert dispatched == [(dlq_id, "MANUAL_REPLAY")]


def test_events_list_filtering_and_p95_metrics_invariant(
    client: FlaskClient,
) -> None:
    # Seed 20 events with latencies 10, 20, ..., 200 on payments-mollie-eu
    # N = 20 -> floor(0.95 * 19) = floor(18.05) = 18 -> 0-indexed 18th = 190ms
    for i in range(1, 21):
        _seed_event(
            slug="payments-mollie-eu",
            status="DELIVERED" if i <= 15 else "DEAD_LETTER",
            event_type=f"payment.step.{i}",
            latency_ms=i * 10,
            seconds_offset=i,
        )

    # Seed 2 events on another pipeline
    _seed_event(
        slug="crm-hubspot-sync",
        status="REJECTED_SIGNATURE",
        signature_valid=False,
        latency_ms=None,
        seconds_offset=30,
    )

    # Filter by status=DEAD_LETTER & endpointSlug=payments-mollie-eu
    # KPI metrics must still reflect ALL 20 events for payments-mollie-eu (not filtered by status!)
    resp = client.get(
        "/api/v1/events?endpointSlug=payments-mollie-eu&status=DEAD_LETTER&limit=10"
    )
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["total"] == 5
    assert len(data["items"]) == 5
    assert data["metrics"] == {
        "totalCount": 20,
        "deliveredCount": 15,
        "retryingCount": 0,
        "deadLetterCount": 5,
        "rejectedCount": 0,
        "p95LatencyMs": 190,
    }

    # Detail endpoint returns flat WebhookEventDetailDto
    target_id = data["items"][0]["id"]
    detail_resp = client.get(f"/api/v1/events/{target_id}")
    assert detail_resp.status_code == 200
    detail = detail_resp.get_json()
    assert detail["id"] == target_id
    assert "endpoint" in detail
    assert "attempts" in detail
    assert "rawPayload" in detail


def test_endpoints_crud_and_secret_masking(client: FlaskClient) -> None:
    list_resp = client.get("/api/v1/endpoints")
    assert list_resp.status_code == 200
    items = list_resp.get_json()["items"]
    assert len(items) == 3
    for item in items:
        assert "signingSecret" not in item
        assert item["signingSecretMasked"].startswith("*")
        assert len(item["signingSecretMasked"]) >= 12

    create_resp = client.post(
        "/api/v1/endpoints",
        json={
            "slug": "stripe-eu-billing",
            "name": "Stripe EU Billing",
            "providerType": "stripe",
            "targetUrl": "http://api:5000/api/v1/simulator/receiver",
            "signingSecret": "whsec_custom_stripe_1234",
            "maxRetries": 7,
            "timeoutMs": 3000,
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.get_json()
    assert created["slug"] == "stripe-eu-billing"
    assert created["signingSecretMasked"].endswith("1234")

    # Duplicate slug -> 409
    dup_resp = client.post(
        "/api/v1/endpoints",
        json={
            "slug": "stripe-eu-billing",
            "name": "Duplicate",
            "providerType": "stripe",
            "targetUrl": "http://api:5000/api/v1/simulator/receiver",
        },
    )
    assert dup_resp.status_code == 409

    # PATCH partial update
    patch_resp = client.patch(
        f"/api/v1/endpoints/{created['id']}",
        json={"maxRetries": 9, "isActive": False},
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.get_json()
    assert patched["maxRetries"] == 9
    assert patched["isActive"] is False


def test_simulator_emit_and_receiver(
    client: FlaskClient, monkeypatch: MonkeyPatch
) -> None:
    dispatched: list[tuple[str, str]] = []

    def fake_delay(event_id: str, trigger_source: str = "AUTO_INGEST") -> MagicMock:
        dispatched.append((event_id, trigger_source))
        return MagicMock(id="sim-task-1")

    monkeypatch.setattr("app.services.deliver_webhook_event.delay", fake_delay)

    ok_emit = client.post(
        "/api/v1/simulator/emit",
        json={
            "endpointSlug": "payments-mollie-eu",
            "eventType": "settlement.paid",
            "behaviorMode": "flaky_recover_on_3",
        },
    )
    assert ok_emit.status_code == 202
    ok_data = ok_emit.get_json()
    assert ok_data["status"] == "PENDING"
    assert len(dispatched) == 1

    bad_sig_emit = client.post(
        "/api/v1/simulator/emit",
        json={
            "endpointSlug": "payments-mollie-eu",
            "eventType": "settlement.tampered",
            "behaviorMode": "invalid_signature",
        },
    )
    assert bad_sig_emit.status_code == 202
    assert bad_sig_emit.get_json()["status"] == "REJECTED_SIGNATURE"
    assert len(dispatched) == 1  # no extra task dispatched

    # Simulator receiver checks
    r1 = client.post(
        "/api/v1/simulator/receiver",
        headers={"X-RelayDock-Sim-Behavior": "flaky_recover_on_3", "X-RelayDock-Attempt": "1"},
    )
    assert r1.status_code == 503

    r3 = client.post(
        "/api/v1/simulator/receiver",
        headers={"X-RelayDock-Sim-Behavior": "flaky_recover_on_3", "X-RelayDock-Attempt": "3"},
    )
    assert r3.status_code == 200


def test_endpoint_one_time_secret_reveal_validation_and_rotation(
    client: FlaskClient,
) -> None:
    # Short custom signingSecret -> 400
    short_resp = client.post(
        "/api/v1/endpoints",
        json={
            "slug": "short-secret-ep",
            "name": "Short Secret Endpoint",
            "providerType": "generic",
            "targetUrl": "http://api:5000/api/v1/simulator/receiver",
            "signingSecret": "abc",
        },
    )
    assert short_resp.status_code == 400

    # Blank signingSecret -> auto-generates whsec_... and reveals once on 201
    create_resp = client.post(
        "/api/v1/endpoints",
        json={
            "slug": "auto-secret-pipeline",
            "name": "Auto Secret Pipeline",
            "providerType": "generic",
            "targetUrl": "http://api:5000/api/v1/simulator/receiver",
            "signingSecret": "   ",
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.get_json()
    initial_secret = created["signingSecretRevealed"]
    assert isinstance(initial_secret, str)
    assert initial_secret.startswith("whsec_")
    assert len(initial_secret) >= 38
    assert created["signingSecretMasked"].endswith(initial_secret[-4:])

    # GET /api/v1/endpoints masks it (signingSecretRevealed is None)
    list_resp = client.get("/api/v1/endpoints")
    assert list_resp.status_code == 200
    listed_ep = next(
        ep for ep in list_resp.get_json()["items"] if ep["id"] == created["id"]
    )
    assert listed_ep["signingSecretRevealed"] is None
    assert listed_ep["signingSecretMasked"].endswith(initial_secret[-4:])

    # Standard PATCH without secret update keeps signingSecretRevealed as None
    standard_patch = client.patch(
        f"/api/v1/endpoints/{created['id']}",
        json={"maxRetries": 6},
    )
    assert standard_patch.status_code == 200
    assert standard_patch.get_json()["signingSecretRevealed"] is None

    # Short custom signingSecret on PATCH -> 400
    bad_patch = client.patch(
        f"/api/v1/endpoints/{created['id']}",
        json={"signingSecret": "short"},
    )
    assert bad_patch.status_code == 400

    # PATCH with rotateSecret: True rotates and reveals new whsec_ secret once
    rotate_resp = client.patch(
        f"/api/v1/endpoints/{created['id']}",
        json={"rotateSecret": True},
    )
    assert rotate_resp.status_code == 200
    rotated = rotate_resp.get_json()
    rotated_secret = rotated["signingSecretRevealed"]
    assert isinstance(rotated_secret, str)
    assert rotated_secret.startswith("whsec_")
    assert rotated_secret != initial_secret
    assert rotated["signingSecretMasked"].endswith(rotated_secret[-4:])

    # Subsequent GET /api/v1/endpoints hides signingSecretRevealed again
    list_after = client.get("/api/v1/endpoints")
    listed_after = next(
        ep for ep in list_after.get_json()["items"] if ep["id"] == created["id"]
    )
    assert listed_after["signingSecretRevealed"] is None
    assert listed_after["signingSecretMasked"].endswith(rotated_secret[-4:])
