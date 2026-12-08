from __future__ import annotations

import hashlib
import hmac
import json
import uuid
from collections.abc import Mapping
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import format_iso_utc, utcnow_ms
from app.models import Endpoint, WebhookEvent
from app.tasks import deliver_webhook_event


class PayloadValidationError(ValueError):
    pass


def get_header_ci(headers: Mapping[str, str], target_name: str) -> str | None:
    target_lower = target_name.lower()
    for key, value in headers.items():
        if key.lower() == target_lower:
            return value
    return None


def compute_hmac_signature(signing_secret: str, raw_bytes: bytes) -> str:
    digest = hmac.new(
        signing_secret.encode("utf-8"),
        raw_bytes,
        hashlib.sha256,
    ).hexdigest()
    return f"sha256={digest}"


def verify_hmac_signature(
    signing_secret: str, raw_bytes: bytes, provided_sig: str
) -> bool:
    expected_bytes = compute_hmac_signature(signing_secret, raw_bytes).encode(
        "utf-8", errors="surrogateescape"
    )
    provided_bytes = (provided_sig or "").encode(
        "utf-8", errors="surrogateescape"
    )
    return hmac.compare_digest(expected_bytes, provided_bytes)


def extract_event_type(
    payload: dict[str, Any], headers: Mapping[str, str]
) -> str:
    candidates = [
        payload.get("eventType"),
        payload.get("type"),
        payload.get("event"),
        get_header_ci(headers, "X-RelayDock-Event-Type"),
    ]
    for candidate in candidates:
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip()[:120]
    return "webhook.received"


def ingest_webhook_bytes(
    session: Session,
    endpoint: Endpoint,
    raw_bytes: bytes,
    headers: Mapping[str, str],
) -> tuple[dict[str, Any], int]:
    try:
        decoded = raw_bytes.decode("utf-8")
        payload = json.loads(decoded)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise PayloadValidationError(
            "Payload must be a valid UTF-8 JSON object"
        ) from exc

    if not isinstance(payload, dict):
        raise PayloadValidationError("Payload must be a valid UTF-8 JSON object")

    raw_idem = get_header_ci(headers, "X-Idempotency-Key") or ""
    idempotency_key = (
        raw_idem.strip() or hashlib.sha256(raw_bytes).hexdigest()
    )[:128]
    event_type = extract_event_type(payload, headers)
    serialized_headers = {str(k): str(v) for k, v in headers.items()}

    provided_sig = get_header_ci(headers, "X-RelayDock-Signature") or ""
    signature_valid = verify_hmac_signature(
        endpoint.signing_secret, raw_bytes, provided_sig
    )

    now = utcnow_ms()
    event = WebhookEvent(
        id=str(uuid.uuid4()),
        endpoint_id=endpoint.id,
        idempotency_key=idempotency_key,
        event_type=event_type,
        signature_valid=signature_valid,
        status="PENDING" if signature_valid else "REJECTED_SIGNATURE",
        attempt_count=0,
        next_retry_at=None,
        delivered_at=None,
        last_http_status=None,
        last_latency_ms=None,
        last_error=None if signature_valid else "HMAC-SHA256 signature mismatch",
        request_headers=serialized_headers,
        raw_payload=payload,
        transformed_payload=None,
        received_at=now,
        updated_at=now,
    )

    session.add(event)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        existing = session.scalar(
            select(WebhookEvent).where(
                WebhookEvent.endpoint_id == endpoint.id,
                WebhookEvent.idempotency_key == idempotency_key,
            )
        )
        if existing is not None:
            return (
                {
                    "duplicate": True,
                    "eventId": existing.id,
                    "status": existing.status,
                },
                200,
            )
        raise

    if not signature_valid:
        return (
            {
                "eventId": event.id,
                "status": "REJECTED_SIGNATURE",
                "duplicate": False,
            },
            401,
        )

    deliver_webhook_event.delay(event.id, "AUTO_INGEST")
    return (
        {
            "eventId": event.id,
            "status": "PENDING",
            "duplicate": False,
        },
        202,
    )


def build_simulated_payload(provider_type: str, event_type: str) -> dict[str, Any]:
    now_iso = format_iso_utc(utcnow_ms())
    trace_id = str(uuid.uuid4())[:8]

    if provider_type == "mollie":
        return {
            "eventType": event_type,
            "resource": "settlement",
            "id": f"stl_{trace_id}",
            "status": "paidout",
            "amount": {"currency": "EUR", "value": "14820.50"},
            "periods": {"2026-12": {"revenue": {"currency": "EUR", "value": "15100.00"}}},
            "reference": f"EU-SEPA-{trace_id.upper()}",
            "settledAt": now_iso,
        }
    if provider_type == "hubspot":
        return {
            "eventType": event_type,
            "portalId": 25849102,
            "objectType": "contact",
            "objectId": 904112,
            "properties": {
                "email": f"ops+{trace_id}@nordic-logistics.eu",
                "lifecyclestage": "customer",
                "country": "DE",
                "gdprConsent": True,
            },
            "occurredAt": now_iso,
        }
    if provider_type == "exact":
        return {
            "eventType": event_type,
            "division": 841205,
            "topic": "SalesInvoices",
            "invoiceNumber": f"INV-2026-{trace_id.upper()}",
            "currency": "EUR",
            "netAmount": 3240.00,
            "vatAmount": 680.40,
            "vatCode": "NL-21",
            "bookedAt": now_iso,
        }
    return {
        "eventType": event_type,
        "id": f"evt_{trace_id}",
        "region": "eu-central-1",
        "currency": "EUR",
        "occurredAt": now_iso,
    }
