from __future__ import annotations

from typing import Any

from app.config import format_iso_utc
from app.models import DeliveryAttempt, Endpoint, WebhookEvent


def mask_signing_secret(secret: str) -> str:
    if len(secret) <= 4:
        return "****"
    stars_len = max(8, min(len(secret) - 4, 16))
    return ("*" * stars_len) + secret[-4:]


def endpoint_to_dto(
    endpoint: Endpoint, reveal_secret: bool = False
) -> dict[str, Any]:
    return {
        "id": int(endpoint.id),
        "slug": endpoint.slug,
        "name": endpoint.name,
        "providerType": endpoint.provider_type,
        "signingSecretMasked": mask_signing_secret(endpoint.signing_secret),
        "signingSecretRevealed": endpoint.signing_secret if reveal_secret else None,
        "targetUrl": endpoint.target_url,
        "maxRetries": int(endpoint.max_retries),
        "timeoutMs": int(endpoint.timeout_ms),
        "isActive": bool(endpoint.is_active),
        "createdAt": format_iso_utc(endpoint.created_at),
    }


def attempt_to_dto(attempt: DeliveryAttempt) -> dict[str, Any]:
    return {
        "id": int(attempt.id),
        "eventId": attempt.event_id,
        "attemptNumber": int(attempt.attempt_number),
        "celeryTaskId": attempt.celery_task_id,
        "triggerSource": attempt.trigger_source,
        "requestPayload": attempt.request_payload,
        "responseStatus": int(attempt.response_status)
        if attempt.response_status is not None
        else None,
        "responseBody": attempt.response_body,
        "latencyMs": int(attempt.latency_ms),
        "errorMessage": attempt.error_message,
        "attemptedAt": format_iso_utc(attempt.attempted_at),
    }


def event_to_summary_dto(event: WebhookEvent) -> dict[str, Any]:
    endpoint = event.endpoint
    return {
        "id": event.id,
        "endpointId": int(event.endpoint_id),
        "endpointSlug": endpoint.slug,
        "endpointName": endpoint.name,
        "providerType": endpoint.provider_type,
        "maxRetries": int(endpoint.max_retries),
        "idempotencyKey": event.idempotency_key,
        "eventType": event.event_type,
        "signatureValid": bool(event.signature_valid),
        "status": event.status,
        "attemptCount": int(event.attempt_count),
        "nextRetryAt": format_iso_utc(event.next_retry_at),
        "deliveredAt": format_iso_utc(event.delivered_at),
        "lastHttpStatus": int(event.last_http_status)
        if event.last_http_status is not None
        else None,
        "lastLatencyMs": int(event.last_latency_ms)
        if event.last_latency_ms is not None
        else None,
        "lastError": event.last_error,
        "hasPayloadOverride": event.transformed_payload is not None,
        "receivedAt": format_iso_utc(event.received_at),
        "updatedAt": format_iso_utc(event.updated_at),
    }


def event_to_detail_dto(
    event: WebhookEvent, attempts: list[DeliveryAttempt] | None = None
) -> dict[str, Any]:
    dto = event_to_summary_dto(event)
    resolved_attempts = attempts if attempts is not None else list(event.attempts)
    dto.update(
        {
            "endpoint": endpoint_to_dto(event.endpoint),
            "requestHeaders": event.request_headers,
            "rawPayload": event.raw_payload,
            "transformedPayload": event.transformed_payload,
            "attempts": [attempt_to_dto(a) for a in resolved_attempts],
        }
    )
    return dto
