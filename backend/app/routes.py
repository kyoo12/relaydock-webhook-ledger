from __future__ import annotations

import json
import math
import random
import re
import secrets
import time
import uuid
from typing import Any
from urllib.parse import urlparse

import redis
from flask import Blueprint, jsonify, request
from sqlalchemy import case, func, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import joinedload

from app.celery_app import celery_app
from app.config import format_iso_utc, get_redis_url, utcnow_ms
from app.db import get_session
from app.dtos import (
    endpoint_to_dto,
    event_to_detail_dto,
    event_to_summary_dto,
)
from app.models import (
    VALID_EVENT_STATUSES,
    VALID_PROVIDER_TYPES,
    DeliveryAttempt,
    Endpoint,
    WebhookEvent,
)
from app.services import (
    PayloadValidationError,
    build_simulated_payload,
    compute_hmac_signature,
    ingest_webhook_bytes,
)
from app.tasks import deliver_webhook_event

api_bp = Blueprint("api_v1", __name__, url_prefix="/api/v1")

SLUG_REGEX = re.compile(r"^[a-z0-9][a-z0-9-]{1,63}$")
SIM_BEHAVIORS = (
    "healthy_200",
    "flaky_recover_on_3",
    "permanent_500_dlq",
    "slow_timeout",
)
EMIT_BEHAVIORS = SIM_BEHAVIORS + ("invalid_signature",)


def _escape_like(value: str) -> str:
    return value.replace("!", "!!").replace("%", "!%").replace("_", "!_")


def _validate_target_url(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned or len(cleaned) > 512:
        return None
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    return cleaned


def _parse_json_dict_body(allow_empty: bool = False) -> dict[str, Any]:
    raw = request.get_data(cache=True)
    if not raw or not raw.strip():
        if allow_empty:
            return {}
        raise ValueError("Request body must be a JSON object")
    try:
        decoded = raw.decode("utf-8")
        parsed = json.loads(decoded)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("Invalid JSON body") from exc
    if not isinstance(parsed, dict):
        raise ValueError("Request body must be a JSON object")
    return parsed


@api_bp.get("/health")
def health_check() -> tuple[Any, int]:
    session = get_session()
    mysql_ok = False
    redis_ok = False
    celery_workers = 0

    try:
        session.execute(text("SELECT 1"))
        mysql_ok = True
    except Exception:
        mysql_ok = False

    try:
        with redis.Redis.from_url(
            get_redis_url(), socket_timeout=1.5, socket_connect_timeout=1.5
        ) as r_client:
            redis_ok = bool(r_client.ping())
    except Exception:
        redis_ok = False

    try:
        insp = celery_app.control.inspect(timeout=1.5)
        ping_res = insp.ping()
        if isinstance(ping_res, dict):
            celery_workers = len(ping_res)
    except Exception:
        celery_workers = 0

    overall_status = (
        "ok" if (mysql_ok and redis_ok and celery_workers >= 1) else "degraded"
    )
    return (
        jsonify(
            {
                "status": overall_status,
                "mysql": mysql_ok,
                "redis": redis_ok,
                "celeryWorkers": celery_workers,
                "timestamp": format_iso_utc(utcnow_ms()),
            }
        ),
        200,
    )


@api_bp.post("/ingest/<string:slug>")
def ingest_webhook(slug: str) -> tuple[Any, int]:
    session = get_session()
    raw_bytes = request.get_data(cache=True)

    endpoint = session.scalar(select(Endpoint).where(Endpoint.slug == slug))
    if endpoint is None:
        return jsonify({"error": "Endpoint not found"}), 404
    if not endpoint.is_active:
        return jsonify({"error": "Endpoint is inactive"}), 403

    try:
        headers_dict = {k: v for k, v in request.headers.items()}
        body, status_code = ingest_webhook_bytes(
            session, endpoint, raw_bytes, headers_dict
        )
    except PayloadValidationError as exc:
        return jsonify({"error": str(exc)}), 400

    return jsonify(body), status_code


@api_bp.get("/events")
def list_events() -> tuple[Any, int]:
    session = get_session()
    status_param = (request.args.get("status") or "").strip()
    endpoint_slug = (request.args.get("endpointSlug") or "").strip()
    search = (request.args.get("search") or "").strip()

    if status_param and status_param != "ALL" and status_param not in VALID_EVENT_STATUSES:
        return jsonify({"error": "Invalid status filter"}), 400

    try:
        limit_raw = request.args.get("limit", "50")
        limit = max(1, min(int(limit_raw), 200))
    except ValueError:
        return jsonify({"error": "limit must be an integer"}), 400

    try:
        offset_raw = request.args.get("offset", "0")
        offset = max(0, int(offset_raw))
    except ValueError:
        return jsonify({"error": "offset must be an integer"}), 400

    scoped_endpoint_id: int | None = None
    endpoint_missing = False
    if endpoint_slug:
        ep = session.scalar(select(Endpoint).where(Endpoint.slug == endpoint_slug))
        if ep is None:
            endpoint_missing = True
        else:
            scoped_endpoint_id = ep.id

    if endpoint_missing:
        return (
            jsonify(
                {
                    "items": [],
                    "total": 0,
                    "metrics": {
                        "totalCount": 0,
                        "deliveredCount": 0,
                        "retryingCount": 0,
                        "deadLetterCount": 0,
                        "rejectedCount": 0,
                        "p95LatencyMs": 0,
                    },
                }
            ),
            200,
        )

    filters = []
    if scoped_endpoint_id is not None:
        filters.append(WebhookEvent.endpoint_id == scoped_endpoint_id)
    if status_param and status_param != "ALL":
        filters.append(WebhookEvent.status == status_param)
    if search:
        pattern = f"%{_escape_like(search)}%"
        filters.append(
            or_(
                WebhookEvent.id.like(pattern, escape="!"),
                WebhookEvent.event_type.like(pattern, escape="!"),
                WebhookEvent.idempotency_key.like(pattern, escape="!"),
            )
        )

    total_stmt = select(func.count(WebhookEvent.id))
    if filters:
        total_stmt = total_stmt.where(*filters)
    total = int(session.scalar(total_stmt) or 0)

    items_stmt = (
        select(WebhookEvent)
        .options(joinedload(WebhookEvent.endpoint))
        .order_by(WebhookEvent.received_at.desc())
        .limit(limit)
        .offset(offset)
    )
    if filters:
        items_stmt = items_stmt.where(*filters)

    events = list(session.scalars(items_stmt).all())

    # Metrics are scoped ONLY by endpointSlug (NEVER by status or search)
    metrics_filters = []
    if scoped_endpoint_id is not None:
        metrics_filters.append(WebhookEvent.endpoint_id == scoped_endpoint_id)

    agg_stmt = select(
        func.count(WebhookEvent.id),
        func.sum(case((WebhookEvent.status == "DELIVERED", 1), else_=0)),
        func.sum(case((WebhookEvent.status == "RETRYING", 1), else_=0)),
        func.sum(case((WebhookEvent.status == "DEAD_LETTER", 1), else_=0)),
        func.sum(case((WebhookEvent.status == "REJECTED_SIGNATURE", 1), else_=0)),
    )
    if metrics_filters:
        agg_stmt = agg_stmt.where(*metrics_filters)

    agg_row = session.execute(agg_stmt).one()
    total_count = int(agg_row[0] or 0)
    delivered_count = int(agg_row[1] or 0)
    retrying_count = int(agg_row[2] or 0)
    dead_letter_count = int(agg_row[3] or 0)
    rejected_count = int(agg_row[4] or 0)

    latency_count_stmt = select(func.count(WebhookEvent.id)).where(
        WebhookEvent.last_latency_ms.is_not(None),
        *metrics_filters,
    )
    latency_n = int(session.scalar(latency_count_stmt) or 0)
    p95_latency_ms = 0
    if latency_n > 0:
        p95_offset = math.floor(0.95 * (latency_n - 1))
        p95_stmt = (
            select(WebhookEvent.last_latency_ms)
            .where(WebhookEvent.last_latency_ms.is_not(None), *metrics_filters)
            .order_by(WebhookEvent.last_latency_ms.asc())
            .limit(1)
            .offset(p95_offset)
        )
        p95_val = session.scalar(p95_stmt)
        p95_latency_ms = int(p95_val or 0)

    return (
        jsonify(
            {
                "items": [event_to_summary_dto(ev) for ev in events],
                "total": total,
                "metrics": {
                    "totalCount": total_count,
                    "deliveredCount": delivered_count,
                    "retryingCount": retrying_count,
                    "deadLetterCount": dead_letter_count,
                    "rejectedCount": rejected_count,
                    "p95LatencyMs": p95_latency_ms,
                },
            }
        ),
        200,
    )


@api_bp.get("/events/<string:event_id>")
def get_event_detail(event_id: str) -> tuple[Any, int]:
    session = get_session()
    event = session.scalar(
        select(WebhookEvent)
        .options(joinedload(WebhookEvent.endpoint))
        .where(WebhookEvent.id == event_id)
    )
    if event is None:
        return jsonify({"error": "Event not found"}), 404

    attempts = list(
        session.scalars(
            select(DeliveryAttempt)
            .where(DeliveryAttempt.event_id == event.id)
            .order_by(DeliveryAttempt.attempt_number.asc())
        ).all()
    )
    return jsonify(event_to_detail_dto(event, attempts)), 200


@api_bp.post("/events/<string:event_id>/replay")
def replay_event(event_id: str) -> tuple[Any, int]:
    try:
        body = _parse_json_dict_body(allow_empty=True)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    has_override = "overridePayload" in body and body["overridePayload"] is not None
    override_payload: dict[str, Any] | None = None
    if has_override:
        candidate = body["overridePayload"]
        if not isinstance(candidate, dict):
            return jsonify({"error": "overridePayload must be a JSON object"}), 400
        override_payload = candidate

    session = get_session()
    event = session.scalar(
        select(WebhookEvent)
        .options(joinedload(WebhookEvent.endpoint))
        .where(WebhookEvent.id == event_id)
        .with_for_update()
    )
    if event is None:
        session.rollback()
        return jsonify({"error": "Event not found"}), 404

    if event.status == "PROCESSING":
        session.rollback()
        return jsonify({"error": "Event is currently processing"}), 409

    if event.status == "REJECTED_SIGNATURE":
        session.rollback()
        return (
            jsonify(
                {"error": "Cannot replay events that failed HMAC signature verification"}
            ),
            422,
        )

    if has_override:
        event.transformed_payload = override_payload

    event.status = "PENDING"
    event.next_retry_at = None
    event.last_error = None
    event.updated_at = utcnow_ms()
    session.commit()

    deliver_webhook_event.delay(event.id, "MANUAL_REPLAY")

    attempts = list(
        session.scalars(
            select(DeliveryAttempt)
            .where(DeliveryAttempt.event_id == event.id)
            .order_by(DeliveryAttempt.attempt_number.asc())
        ).all()
    )
    return jsonify(event_to_detail_dto(event, attempts)), 202


@api_bp.get("/endpoints")
def list_endpoints() -> tuple[Any, int]:
    session = get_session()
    endpoints = list(
        session.scalars(select(Endpoint).order_by(Endpoint.id.asc())).all()
    )
    return jsonify({"items": [endpoint_to_dto(ep) for ep in endpoints]}), 200


@api_bp.post("/endpoints")
def create_endpoint() -> tuple[Any, int]:
    try:
        body = _parse_json_dict_body(allow_empty=False)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    slug = body.get("slug")
    if not isinstance(slug, str) or not SLUG_REGEX.match(slug.strip()):
        return (
            jsonify(
                {
                    "error": "slug must match ^[a-z0-9][a-z0-9-]{1,63}$"
                }
            ),
            400,
        )
    slug = slug.strip()

    name = body.get("name")
    if not isinstance(name, str) or not (1 <= len(name.strip()) <= 120):
        return jsonify({"error": "name must be 1..120 characters"}), 400
    name = name.strip()

    provider_type = body.get("providerType")
    if not isinstance(provider_type, str) or provider_type not in VALID_PROVIDER_TYPES:
        return (
            jsonify(
                {
                    "error": f"providerType must be one of {', '.join(VALID_PROVIDER_TYPES)}"
                }
            ),
            400,
        )

    target_url = _validate_target_url(body.get("targetUrl"))
    if target_url is None:
        return (
            jsonify({"error": "targetUrl must be a valid http/https URL (max 512 chars)"}),
            400,
        )

    signing_secret_raw = body.get("signingSecret")
    if signing_secret_raw is None or (
        isinstance(signing_secret_raw, str) and not signing_secret_raw.strip()
    ):
        signing_secret = f"whsec_{secrets.token_hex(16)}"
    elif isinstance(signing_secret_raw, str) and 8 <= len(signing_secret_raw.strip()) <= 128:
        signing_secret = signing_secret_raw.strip()
    else:
        return jsonify({"error": "signingSecret must be 8..128 characters"}), 400

    max_retries = body.get("maxRetries", 5)
    if (
        isinstance(max_retries, bool)
        or not isinstance(max_retries, int)
        or not (0 <= max_retries <= 20)
    ):
        return jsonify({"error": "maxRetries must be an integer between 0 and 20"}), 400

    timeout_ms = body.get("timeoutMs", 5000)
    if (
        isinstance(timeout_ms, bool)
        or not isinstance(timeout_ms, int)
        or not (500 <= timeout_ms <= 25000)
    ):
        return (
            jsonify({"error": "timeoutMs must be an integer between 500 and 25000"}),
            400,
        )

    is_active = body.get("isActive", True)
    if not isinstance(is_active, bool):
        return jsonify({"error": "isActive must be a boolean"}), 400

    session = get_session()
    endpoint = Endpoint(
        slug=slug,
        name=name,
        provider_type=provider_type,
        signing_secret=signing_secret,
        target_url=target_url,
        max_retries=max_retries,
        timeout_ms=timeout_ms,
        is_active=is_active,
        created_at=utcnow_ms(),
    )
    session.add(endpoint)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        return jsonify({"error": "Endpoint slug already exists"}), 409

    return jsonify(endpoint_to_dto(endpoint, reveal_secret=True)), 201


@api_bp.patch("/endpoints/<int:endpoint_id>")
def update_endpoint(endpoint_id: int) -> tuple[Any, int]:
    try:
        body = _parse_json_dict_body(allow_empty=False)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    session = get_session()
    endpoint = session.get(Endpoint, endpoint_id)
    if endpoint is None:
        return jsonify({"error": "Endpoint not found"}), 404

    if "name" in body:
        name = body["name"]
        if not isinstance(name, str) or not (1 <= len(name.strip()) <= 120):
            return jsonify({"error": "name must be 1..120 characters"}), 400
        endpoint.name = name.strip()

    if "providerType" in body:
        provider_type = body["providerType"]
        if (
            not isinstance(provider_type, str)
            or provider_type not in VALID_PROVIDER_TYPES
        ):
            return (
                jsonify(
                    {
                        "error": f"providerType must be one of {', '.join(VALID_PROVIDER_TYPES)}"
                    }
                ),
                400,
            )
        endpoint.provider_type = provider_type

    if "targetUrl" in body:
        target_url = _validate_target_url(body["targetUrl"])
        if target_url is None:
            return (
                jsonify(
                    {"error": "targetUrl must be a valid http/https URL (max 512 chars)"}
                ),
                400,
            )
        endpoint.target_url = target_url

    if "maxRetries" in body:
        max_retries = body["maxRetries"]
        if (
            isinstance(max_retries, bool)
            or not isinstance(max_retries, int)
            or not (0 <= max_retries <= 20)
        ):
            return (
                jsonify({"error": "maxRetries must be an integer between 0 and 20"}),
                400,
            )
        endpoint.max_retries = max_retries

    if "timeoutMs" in body:
        timeout_ms = body["timeoutMs"]
        if (
            isinstance(timeout_ms, bool)
            or not isinstance(timeout_ms, int)
            or not (500 <= timeout_ms <= 25000)
        ):
            return (
                jsonify({"error": "timeoutMs must be an integer between 500 and 25000"}),
                400,
            )
        endpoint.timeout_ms = timeout_ms

    if "isActive" in body:
        is_active = body["isActive"]
        if not isinstance(is_active, bool):
            return jsonify({"error": "isActive must be a boolean"}), 400
        endpoint.is_active = is_active

    rotate_secret = body.get("rotateSecret", False)
    if "rotateSecret" in body and not isinstance(rotate_secret, bool):
        return jsonify({"error": "rotateSecret must be a boolean"}), 400

    reveal_secret = False
    if "signingSecret" in body and body["signingSecret"] is not None:
        raw_secret = body["signingSecret"]
        if not isinstance(raw_secret, str):
            return jsonify({"error": "signingSecret must be 8..128 characters"}), 400
        cleaned_secret = raw_secret.strip()
        if cleaned_secret:
            if not (8 <= len(cleaned_secret) <= 128):
                return (
                    jsonify({"error": "signingSecret must be 8..128 characters"}),
                    400,
                )
            endpoint.signing_secret = cleaned_secret
            reveal_secret = True
        elif not rotate_secret:
            return jsonify({"error": "signingSecret must be 8..128 characters"}), 400

    if not reveal_secret and rotate_secret is True:
        endpoint.signing_secret = f"whsec_{secrets.token_hex(16)}"
        reveal_secret = True

    session.commit()
    return jsonify(endpoint_to_dto(endpoint, reveal_secret=reveal_secret)), 200


@api_bp.post("/simulator/receiver")
def simulator_receiver() -> tuple[Any, int]:
    behavior = (
        request.headers.get("X-RelayDock-Sim-Behavior") or "healthy_200"
    ).strip()
    try:
        attempt = int(request.headers.get("X-RelayDock-Attempt") or "1")
    except ValueError:
        attempt = 1

    if behavior == "flaky_recover_on_3":
        time.sleep(0.045)
        if attempt < 3:
            return (
                jsonify(
                    {
                        "ok": False,
                        "error": "Simulated upstream 503",
                        "attempt": attempt,
                    }
                ),
                503,
            )
        return (
            jsonify(
                {
                    "ok": True,
                    "behavior": "flaky_recover_on_3",
                    "attempt": attempt,
                }
            ),
            200,
        )

    if behavior == "permanent_500_dlq":
        time.sleep(0.040)
        return jsonify({"ok": False, "error": "Simulated permanent 500"}), 500

    if behavior == "slow_timeout":
        time.sleep(6.2)
        return (
            jsonify({"ok": False, "error": "Simulated upstream gateway timeout"}),
            504,
        )

    # Default: healthy_200
    time.sleep(random.uniform(0.030, 0.065))
    return (
        jsonify(
            {
                "ok": True,
                "behavior": "healthy_200",
                "attempt": attempt,
            }
        ),
        200,
    )


@api_bp.post("/simulator/emit")
def simulator_emit() -> tuple[Any, int]:
    try:
        body = _parse_json_dict_body(allow_empty=False)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    endpoint_slug = body.get("endpointSlug")
    if not isinstance(endpoint_slug, str) or not endpoint_slug.strip():
        return jsonify({"error": "endpointSlug is required"}), 400
    endpoint_slug = endpoint_slug.strip()

    behavior_mode = body.get("behaviorMode")
    if not isinstance(behavior_mode, str) or behavior_mode not in EMIT_BEHAVIORS:
        return jsonify({"error": "Invalid behaviorMode"}), 400

    event_type = body.get("eventType")
    if not isinstance(event_type, str) or not event_type.strip():
        event_type = "webhook.simulated"
    else:
        event_type = event_type.strip()[:120]

    custom_payload = body.get("customPayload")
    if custom_payload is not None and not isinstance(custom_payload, dict):
        return jsonify({"error": "customPayload must be a JSON object"}), 400

    session = get_session()
    endpoint = session.scalar(select(Endpoint).where(Endpoint.slug == endpoint_slug))
    if endpoint is None:
        return jsonify({"error": "Endpoint not found"}), 404
    if not endpoint.is_active:
        return jsonify({"error": "Endpoint is inactive"}), 403

    if custom_payload is not None:
        payload = dict(custom_payload)
        if not any(
            isinstance(payload.get(k), str) and str(payload.get(k)).strip()
            for k in ("eventType", "type", "event")
        ):
            payload["eventType"] = event_type
    else:
        payload = build_simulated_payload(endpoint.provider_type, event_type)

    raw_bytes = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode(
        "utf-8"
    )
    signature = compute_hmac_signature(endpoint.signing_secret, raw_bytes)
    if behavior_mode == "invalid_signature":
        # Deterministically tamper the last hex character while keeping sha256= prefix
        last_char = "0" if signature[-1] != "0" else "1"
        signature = signature[:-1] + last_char

    sim_headers = {
        "Content-Type": "application/json",
        "X-Idempotency-Key": str(uuid.uuid4()),
        "X-RelayDock-Signature": signature,
        "X-RelayDock-Event-Type": event_type,
        "X-RelayDock-Sim-Behavior": behavior_mode,
    }

    result, _status = ingest_webhook_bytes(session, endpoint, raw_bytes, sim_headers)
    return (
        jsonify(
            {
                "eventId": result["eventId"],
                "status": result["status"],
            }
        ),
        202,
    )
