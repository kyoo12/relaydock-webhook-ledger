from __future__ import annotations

import time
from collections.abc import Mapping
from datetime import timedelta
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import joinedload

from app.celery_app import celery_app
from app.config import utcnow_ms
from app.db import create_standalone_session
from app.models import DeliveryAttempt, WebhookEvent


def _get_header_ci(headers: Mapping[str, Any], target_name: str) -> str | None:
    target_lower = target_name.lower()
    for key, value in headers.items():
        if str(key).lower() == target_lower and value is not None:
            return str(value)
    return None


@celery_app.task(bind=True, max_retries=25)
def deliver_webhook_event(
    self: Any, event_id: str, trigger_source: str = "AUTO_INGEST"
) -> None:
    session = create_standalone_session()
    try:
        event = session.scalar(
            select(WebhookEvent)
            .options(joinedload(WebhookEvent.endpoint))
            .where(WebhookEvent.id == event_id)
            .with_for_update()
        )
        if event is None:
            session.commit()
            return

        endpoint = event.endpoint

        if trigger_source == "CELERY_RETRY" and event.status != "RETRYING":
            session.commit()
            return

        if event.status in ("PROCESSING", "REJECTED_SIGNATURE"):
            session.commit()
            return

        if trigger_source == "CELERY_RETRY" and event.attempt_count >= endpoint.max_retries:
            event.status = "DEAD_LETTER"
            event.next_retry_at = None
            event.updated_at = utcnow_ms()
            session.commit()
            return

        now = utcnow_ms()
        event.status = "PROCESSING"
        event.next_retry_at = None
        event.attempt_count += 1
        attempt_num = event.attempt_count
        event.updated_at = now

        payload_to_send = (
            event.transformed_payload
            if event.transformed_payload is not None
            else event.raw_payload
        )
        target_url = endpoint.target_url
        timeout_sec = max(0.1, float(endpoint.timeout_ms) / 1000.0)
        sim_behavior = _get_header_ci(
            event.request_headers or {}, "X-RelayDock-Sim-Behavior"
        )
        session.commit()

        outbound_headers: dict[str, str] = {
            "Content-Type": "application/json",
            "X-RelayDock-Event-Id": event.id,
            "X-RelayDock-Attempt": str(attempt_num),
        }
        if sim_behavior:
            outbound_headers["X-RelayDock-Sim-Behavior"] = sim_behavior

        resp_status: int | None = None
        resp_text: str | None = None
        err_msg: str | None = None
        start = time.perf_counter()

        try:
            with httpx.Client(timeout=timeout_sec) as client:
                response = client.post(
                    target_url,
                    json=payload_to_send,
                    headers=outbound_headers,
                )
            resp_status = int(response.status_code)
            resp_text = response.text
            if not (200 <= resp_status < 300):
                err_msg = f"Upstream returned HTTP {resp_status}"
        except httpx.TimeoutException as exc:
            err_msg = f"Request timed out after {endpoint.timeout_ms}ms: {exc}"
        except httpx.RequestError as exc:
            err_msg = f"HTTP request error: {exc}"
        except Exception as exc:
            err_msg = f"Unexpected delivery error: {exc}"

        latency_ms = max(1, int((time.perf_counter() - start) * 1000))

        event = session.scalar(
            select(WebhookEvent)
            .options(joinedload(WebhookEvent.endpoint))
            .where(WebhookEvent.id == event_id)
            .with_for_update()
        )
        if event is None:
            session.commit()
            return
        endpoint = event.endpoint

        finished_at = utcnow_ms()
        task_id = (
            str(self.request.id)
            if getattr(self, "request", None) is not None and self.request.id
            else None
        )

        attempt_row = DeliveryAttempt(
            event_id=event.id,
            attempt_number=attempt_num,
            celery_task_id=task_id,
            trigger_source=trigger_source,
            request_payload=payload_to_send,
            response_status=resp_status,
            response_body=resp_text[:4000] if resp_text is not None else None,
            latency_ms=latency_ms,
            error_message=err_msg[:512] if err_msg else None,
            attempted_at=finished_at,
        )
        session.add(attempt_row)

        if resp_status is not None and 200 <= resp_status < 300:
            event.status = "DELIVERED"
            event.delivered_at = finished_at
            event.next_retry_at = None
            event.last_http_status = resp_status
            event.last_latency_ms = latency_ms
            event.last_error = None
            event.updated_at = finished_at
            session.commit()
            return

        truncated_err = (err_msg or "Delivery failed")[:512]
        event.last_http_status = resp_status
        event.last_latency_ms = latency_ms
        event.last_error = truncated_err
        event.updated_at = finished_at

        if event.attempt_count < endpoint.max_retries:
            backoff_sec = min(2 ** event.attempt_count, 60)
            event.status = "RETRYING"
            event.next_retry_at = finished_at + timedelta(seconds=backoff_sec)
            session.commit()
            raise self.retry(
                args=[event_id, "CELERY_RETRY"], countdown=backoff_sec
            )

        event.status = "DEAD_LETTER"
        event.next_retry_at = None
        session.commit()
        return
    finally:
        session.close()
