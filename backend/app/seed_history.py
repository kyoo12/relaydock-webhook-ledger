from __future__ import annotations

import argparse
import json
import logging
import os
import random
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, select, text

from app.bootstrap import ensure_webhook_event_indexes
from app.config import (
    DEFAULT_SECRET_EXACT,
    DEFAULT_SECRET_HUBSPOT,
    DEFAULT_SECRET_MOLLIE,
    format_iso_utc,
    get_simulator_receiver_url,
    utcnow_ms,
)
from app.db import create_standalone_session, get_engine
from app.models import Base, DeliveryAttempt, Endpoint, WebhookEvent
from app.services import compute_hmac_signature

logger = logging.getLogger(__name__)

SEED_PRNG_KEY = 20261208
DEFAULT_SECRET_LOGISTICS = "whsec_benelux_logistics_dev_8a9b0c1d2e3f4a5b"

PROVIDER_IDEM_PREFIX: dict[str, str] = {
    "mollie": "tr_mol",
    "hubspot": "evt_hs",
    "exact": "gl_ex",
    "stripe": "evt_st",
    "generic": "shp_bnl",
}


def make_provider_idempotency_key(provider_type: str, rng: random.Random) -> str:
    prefix = PROVIDER_IDEM_PREFIX.get(provider_type, "evt_ext")
    token = f"{rng.getrandbits(64):016x}{rng.getrandbits(32):08x}"
    return f"{prefix}_{token}"

EU_COMPANIES: tuple[dict[str, str], ...] = (
    {
        "name": "Van der Berg Maritime Logistics B.V.",
        "country": "NL",
        "city": "Rotterdam",
        "vat": "NL820491735B01",
        "iban": "NL91ABNA0417164300",
        "postal": "3011AA",
        "domain": "vdberg-maritime.nl",
    },
    {
        "name": "Rheinmetall Cloud Systems GmbH",
        "country": "DE",
        "city": "Düsseldorf",
        "vat": "DE294810563",
        "iban": "DE89370400440532013000",
        "postal": "40212",
        "domain": "rheincloud-sys.de",
    },
    {
        "name": "Antwerp Port Coldchain N.V.",
        "country": "BE",
        "city": "Antwerpen",
        "vat": "BE0472918364",
        "iban": "BE68539007547034",
        "postal": "2000",
        "domain": "antwerp-coldchain.be",
    },
    {
        "name": "Eindhoven Precision Photonics B.V.",
        "country": "NL",
        "city": "Eindhoven",
        "vat": "NL854109283B01",
        "iban": "NL44INGB0006829140",
        "postal": "5616LZ",
        "domain": "eindhoven-photonics.nl",
    },
    {
        "name": "Nordlicht Energy Grid GmbH",
        "country": "DE",
        "city": "Hamburg",
        "vat": "DE318492047",
        "iban": "DE44200400600528190400",
        "postal": "20457",
        "domain": "nordlicht-grid.de",
    },
    {
        "name": "Ghent MedTech Instruments N.V.",
        "country": "BE",
        "city": "Gent",
        "vat": "BE0839102745",
        "iban": "BE71096123456769",
        "postal": "9000",
        "domain": "ghent-medtech.be",
    },
    {
        "name": "Utrecht Rail Freight Solutions B.V.",
        "country": "NL",
        "city": "Utrecht",
        "vat": "NL819374620B02",
        "iban": "NL28RABO0142958371",
        "postal": "3511EP",
        "domain": "utrecht-railfreight.nl",
    },
    {
        "name": "Isar Industrial Robotics GmbH",
        "country": "DE",
        "city": "München",
        "vat": "DE276501938",
        "iban": "DE62700202700015829400",
        "postal": "80331",
        "domain": "isar-robotics.de",
    },
)


def _det_uuid(rng: random.Random) -> str:
    return str(uuid.UUID(int=rng.getrandbits(128), version=4))


def _with_nonzero_ms(dt: datetime, rng: random.Random) -> datetime:
    ms = rng.randint(7, 994)
    return dt.replace(microsecond=ms * 1000)


def _generate_business_weighted_timestamp(
    rng: random.Random,
    anchor_now: datetime,
    min_days_ago: float = 0.20,
    max_days_ago: float = 90.0,
) -> datetime:
    for _ in range(40):
        days_back = rng.uniform(min_days_ago, max_days_ago)
        candidate_day = (anchor_now - timedelta(days=days_back)).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        is_weekday = candidate_day.weekday() < 5
        if not is_weekday and rng.random() < 0.78:
            continue

        if is_weekday and rng.random() < 0.84:
            # European business hours 07:30 - 18:30 UTC
            minute_of_day = rng.randint(7 * 60 + 30, 18 * 60 + 30)
        else:
            minute_of_day = rng.randint(0, 23 * 60 + 59)

        second = rng.randint(0, 59)
        built = candidate_day + timedelta(minutes=minute_of_day, seconds=second)
        if anchor_now - timedelta(days=90) <= built <= anchor_now - timedelta(minutes=245):
            return _with_nonzero_ms(built, rng)

    fallback = anchor_now - timedelta(days=rng.uniform(1.0, 88.0))
    return _with_nonzero_ms(fallback, rng)


def get_canonical_pipelines() -> list[dict[str, Any]]:
    receiver_url = get_simulator_receiver_url()
    return [
        {
            "slug": "payments-mollie-eu",
            "name": "Mollie EU Payment Settlement",
            "provider_type": "mollie",
            "signing_secret": os.getenv(
                "RELAYDOCK_SECRET_MOLLIE", DEFAULT_SECRET_MOLLIE
            ),
            "target_url": receiver_url,
            "max_retries": 5,
            "timeout_ms": 5000,
            "is_active": True,
        },
        {
            "slug": "crm-hubspot-sync",
            "name": "HubSpot CRM Contact Lifecycle",
            "provider_type": "hubspot",
            "signing_secret": os.getenv(
                "RELAYDOCK_SECRET_HUBSPOT", DEFAULT_SECRET_HUBSPOT
            ),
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
        {
            "slug": "logistics-carrier-eu",
            "name": "Benelux Parcel & Dispatch Webhooks",
            "provider_type": "generic",
            "signing_secret": os.getenv(
                "RELAYDOCK_SECRET_LOGISTICS", DEFAULT_SECRET_LOGISTICS
            ),
            "target_url": receiver_url,
            "max_retries": 5,
            "timeout_ms": 5000,
            "is_active": True,
        },
    ]


def _build_eu_payload(
    rng: random.Random,
    slug: str,
    received_at: datetime,
) -> tuple[str, dict[str, Any]]:
    company = rng.choice(EU_COMPANIES)
    iso_ts = format_iso_utc(received_at) or ""
    short_ref = f"{rng.getrandbits(32):08x}"

    if slug == "payments-mollie-eu":
        event_type = rng.choice(
            (
                "payment.settled",
                "payment.paid",
                "settlement.transferred",
                "chargeback.reversed",
            )
        )
        eur_val = f"{rng.randint(240, 28450)}.{rng.choice(('00', '25', '50', '75', '90'))}"
        return event_type, {
            "eventType": event_type,
            "resource": "payment",
            "paymentId": f"tr_{short_ref}",
            "settlementReference": f"SEPA-{company['country']}-{short_ref.upper()}",
            "merchant": {
                "legalName": company["name"],
                "country": company["country"],
                "vatNumber": company["vat"],
                "ibanSuffix": company["iban"][-6:],
            },
            "amount": {"currency": "EUR", "value": eur_val},
            "method": rng.choice(("ideal", "sepa_directdebit", "bancontact", "sofort")),
            "settledAt": iso_ts,
        }

    if slug == "crm-hubspot-sync":
        event_type = rng.choice(
            (
                "contact.lifecycle.changed",
                "deal.stage.updated",
                "company.enrichment.synced",
                "subscription.tier.upgraded",
            )
        )
        return event_type, {
            "eventType": event_type,
            "portalId": 25849102,
            "objectType": "deal" if "deal" in event_type else "company",
            "objectId": rng.randint(810000, 995000),
            "account": {
                "companyName": company["name"],
                "domain": company["domain"],
                "country": company["country"],
                "city": company["city"],
            },
            "properties": {
                "dealStage": rng.choice(
                    (
                        "qualifiedtobuy",
                        "contractsent",
                        "closedwon",
                        "onboarding_eu",
                    )
                ),
                "annualContractValueEur": float(rng.randint(4800, 96000)),
                "gdprDpaSigned": True,
            },
            "occurredAt": iso_ts,
        }

    if slug == "erp-invoice-bridge":
        event_type = rng.choice(
            (
                "invoice.ledger.posted",
                "journal.entry.reconciled",
                "creditnote.vat.validated",
                "receivable.matched",
            )
        )
        net_eur = round(rng.uniform(620.0, 19400.0), 2)
        vat_rate = 0.21 if company["country"] in ("NL", "BE") else 0.19
        vat_code = (
            "NL_HIGH_21"
            if company["country"] == "NL"
            else ("BE_STD_21" if company["country"] == "BE" else "DE_UST_19")
        )
        return event_type, {
            "eventType": event_type,
            "division": 841205,
            "journalCode": rng.choice(("VRK-70", "BNK-20", "MEM-90")),
            "ledgerAccount": rng.choice(("1300", "8000", "1630")),
            "invoiceNumber": f"INV-2026-{short_ref[:6].upper()}",
            "counterparty": {
                "name": company["name"],
                "vatNumber": company["vat"],
                "ibanSuffix": company["iban"][-6:],
            },
            "currency": "EUR",
            "netAmountEur": net_eur,
            "vatAmountEur": round(net_eur * vat_rate, 2),
            "vatCode": vat_code,
            "postedAt": iso_ts,
        }

    # logistics-carrier-eu
    event_type = rng.choice(
        (
            "parcel.hub.sorted",
            "shipment.customs.cleared",
            "pallet.pod.confirmed",
            "dispatch.manifest.locked",
        )
    )
    return event_type, {
        "eventType": event_type,
        "carrier": rng.choice(("PostNL-Freight", "DHL-Europlus", "bpost-Industrial")),
        "awbBarcode": f"3S{company['country']}{short_ref.upper()}",
        "consignee": {
            "company": company["name"],
            "city": company["city"],
            "postalCode": company["postal"],
            "countryIso": company["country"],
        },
        "declaredCustomsValue": {
            "currency": "EUR",
            "value": f"{rng.randint(180, 9400)}.00",
        },
        "weightKg": round(rng.uniform(2.4, 340.0), 1),
        "scannedAt": iso_ts,
    }


def _build_override_pair(
    rng: random.Random,
    variant_index: int,
    received_at: datetime,
) -> tuple[str, str, dict[str, Any], dict[str, Any]]:
    """Return (slug, event_type, raw_payload_with_schema_bug, fixed_transformed_payload)."""
    iso_ts = format_iso_utc(received_at) or ""
    ref = f"{rng.getrandbits(24):06x}".upper()
    kind = variant_index % 4

    if kind == 0:
        slug = "erp-invoice-bridge"
        event_type = "invoice.ledger.posted"
        raw = {
            "eventType": event_type,
            "division": 841205,
            "journalCode": "VRK-70",
            "ledgerAccount": None,
            "invoiceNumber": f"INV-2026-{ref}",
            "counterparty": {
                "name": "Van der Berg Maritime Logistics B.V.",
                "vatNumber": "NL820491735B01",
                "ibanSuffix": "164300",
            },
            "currency": "EUR",
            "netAmountEur": 4850.00,
            "vatAmountEur": 1018.50,
            "vatRate": "21%",
            "postedAt": iso_ts,
        }
        transformed = {
            "eventType": event_type,
            "division": 841205,
            "journalCode": "VRK-70",
            "ledgerAccount": "1300",
            "invoiceNumber": f"INV-2026-{ref}",
            "counterparty": {
                "name": "Van der Berg Maritime Logistics B.V.",
                "vatNumber": "NL820491735B01",
                "ibanSuffix": "164300",
            },
            "currency": "EUR",
            "netAmountEur": 4850.00,
            "vatAmountEur": 1018.50,
            "vatCode": "NL_HIGH_21",
            "schemaNormalizedBy": "relaydock-operator",
            "postedAt": iso_ts,
        }
        return slug, event_type, raw, transformed

    if kind == 1:
        slug = "payments-mollie-eu"
        event_type = "payment.settled"
        raw = {
            "eventType": event_type,
            "resource": "settlement",
            "paymentId": f"tr_{ref.lower()}",
            "settlementIban": "NL91 ABNA 0417 1643 00",
            "amountEur": "14820,50",
            "merchantVat": "NL854109283B01",
            "settledAt": iso_ts,
        }
        transformed = {
            "eventType": event_type,
            "resource": "settlement",
            "paymentId": f"tr_{ref.lower()}",
            "settlementIban": "NL91ABNA0417164300",
            "amount": {"currency": "EUR", "value": "14820.50"},
            "merchantVat": "NL854109283B01",
            "schemaNormalizedBy": "relaydock-operator",
            "settledAt": iso_ts,
        }
        return slug, event_type, raw, transformed

    if kind == 2:
        slug = "crm-hubspot-sync"
        event_type = "deal.stage.updated"
        raw = {
            "eventType": event_type,
            "portalId": 25849102,
            "objectType": "deal",
            "objectId": 918420,
            "properties": {
                "dealStage": "closed_won_eu_legacy",
                "annualContractValueEur": "36500,00",
                "country": "DE",
            },
            "occurredAt": iso_ts,
        }
        transformed = {
            "eventType": event_type,
            "portalId": 25849102,
            "objectType": "deal",
            "objectId": 918420,
            "properties": {
                "pipeline": "eu-enterprise-2026",
                "dealStage": "closedwon",
                "annualContractValueEur": 36500.00,
                "country": "DE",
            },
            "schemaNormalizedBy": "relaydock-operator",
            "occurredAt": iso_ts,
        }
        return slug, event_type, raw, transformed

    slug = "logistics-carrier-eu"
    event_type = "shipment.customs.cleared"
    raw = {
        "eventType": event_type,
        "carrier": "PostNL-Freight",
        "awbBarcode": f"3SNL{ref}91",
        "consignee": {
            "company": "Antwerp Port Coldchain N.V.",
            "postalCode": "2000 ANTWERPEN",
            "country": "Belgium",
        },
        "weightKg": "42,6",
        "scannedAt": iso_ts,
    }
    transformed = {
        "eventType": event_type,
        "carrier": "PostNL-Freight",
        "awbBarcode": f"3SNL{ref}91",
        "consignee": {
            "company": "Antwerp Port Coldchain N.V.",
            "postalCode": "2000",
            "countryIso": "BE",
        },
        "weightKg": 42.6,
        "schemaNormalizedBy": "relaydock-operator",
        "scannedAt": iso_ts,
    }
    return slug, event_type, raw, transformed


def _build_signed_headers(
    rng: random.Random,
    endpoint: Endpoint,
    raw_payload: dict[str, Any],
    event_type: str,
    idempotency_key: str,
    *,
    tamper_signature: bool = False,
) -> dict[str, str]:
    raw_bytes = json.dumps(
        raw_payload, separators=(",", ":"), ensure_ascii=False
    ).encode("utf-8")
    sig = compute_hmac_signature(endpoint.signing_secret, raw_bytes)
    if tamper_signature:
        bad_tail = f"{rng.getrandbits(32):08x}"
        if sig.endswith(bad_tail):
            bad_tail = "deadbeef"
        sig = sig[:-8] + bad_tail

    return {
        "Content-Type": "application/json",
        "User-Agent": f"RelayDock-Producer/{endpoint.provider_type}-eu-2.4",
        "X-Idempotency-Key": idempotency_key,
        "X-RelayDock-Event-Type": event_type,
        "X-RelayDock-Signature": sig,
    }


def seed_historical_telemetry(reset: bool = False) -> dict[str, int]:
    engine = get_engine()
    Base.metadata.create_all(bind=engine)
    ensure_webhook_event_indexes(engine)

    rng = random.Random(SEED_PRNG_KEY)
    anchor_now = utcnow_ms()
    canonical_defs = get_canonical_pipelines()
    canonical_slugs = {str(item["slug"]) for item in canonical_defs}

    session = create_standalone_session()
    try:
        if reset:
            session.execute(delete(DeliveryAttempt))
            session.execute(delete(WebhookEvent))
            session.execute(
                delete(Endpoint).where(Endpoint.slug.not_in(canonical_slugs))
            )
            session.commit()
        else:
            existing_events = int(
                session.scalar(select(func.count(WebhookEvent.id))) or 0
            )
            if existing_events >= 180:
                existing_attempts = int(
                    session.scalar(select(func.count(DeliveryAttempt.id))) or 0
                )
                return {
                    "endpoints": len(canonical_slugs),
                    "events": existing_events,
                    "attempts": existing_attempts,
                }

        endpoints_by_slug: dict[str, Endpoint] = {}
        created_base = _with_nonzero_ms(anchor_now - timedelta(days=95), rng)
        for idx, item in enumerate(canonical_defs):
            slug = str(item["slug"])
            ep = session.scalar(select(Endpoint).where(Endpoint.slug == slug))
            if ep is None:
                ep = Endpoint(
                    slug=slug,
                    name=str(item["name"]),
                    provider_type=str(item["provider_type"]),
                    signing_secret=str(item["signing_secret"]),
                    target_url=str(item["target_url"]),
                    max_retries=int(item["max_retries"]),
                    timeout_ms=int(item["timeout_ms"]),
                    is_active=True,
                    created_at=created_base + timedelta(minutes=idx * 7),
                )
                session.add(ep)
            else:
                ep.name = str(item["name"])
                ep.provider_type = str(item["provider_type"])
                ep.target_url = str(item["target_url"])
                ep.max_retries = int(item["max_retries"])
                ep.timeout_ms = int(item["timeout_ms"])
                ep.is_active = True
            endpoints_by_slug[slug] = ep

        session.flush()
        slug_cycle = [str(d["slug"]) for d in canonical_defs]

        events_to_add: list[WebhookEvent] = []
        attempts_to_add: list[DeliveryAttempt] = []

        # ------------------------------------------------------------------
        # 1A. 122 First-Attempt DELIVERED events (200 / 201, 28ms - 138ms)
        # ------------------------------------------------------------------
        for i in range(122):
            slug = slug_cycle[i % len(slug_cycle)]
            ep = endpoints_by_slug[slug]
            if i < 4:
                # Place 4 clean first-attempt deliveries in the last 3.5 hours
                received_at = _with_nonzero_ms(
                    anchor_now - timedelta(minutes=7 + i * 38), rng
                )
            else:
                received_at = _generate_business_weighted_timestamp(rng, anchor_now)

            event_type, raw_payload = _build_eu_payload(rng, slug, received_at)
            event_id = _det_uuid(rng)
            idem_key = make_provider_idempotency_key(ep.provider_type, rng)
            headers = _build_signed_headers(
                rng, ep, raw_payload, event_type, idem_key
            )
            latency_ms = rng.randint(28, 138)
            http_code = 201 if (i % 7 == 0) else 200
            attempted_at = received_at + timedelta(
                milliseconds=rng.randint(14, 42) + latency_ms
            )

            events_to_add.append(
                WebhookEvent(
                    id=event_id,
                    endpoint_id=ep.id,
                    idempotency_key=idem_key,
                    event_type=event_type,
                    signature_valid=True,
                    status="DELIVERED",
                    attempt_count=1,
                    next_retry_at=None,
                    delivered_at=attempted_at,
                    last_http_status=http_code,
                    last_latency_ms=latency_ms,
                    last_error=None,
                    request_headers=headers,
                    raw_payload=raw_payload,
                    transformed_payload=None,
                    received_at=received_at,
                    updated_at=attempted_at,
                )
            )
            attempts_to_add.append(
                DeliveryAttempt(
                    event_id=event_id,
                    attempt_number=1,
                    celery_task_id=_det_uuid(rng),
                    trigger_source="AUTO_INGEST",
                    request_payload=raw_payload,
                    response_status=http_code,
                    response_body=json.dumps(
                        {
                            "ack": True,
                            "pipeline": slug,
                            "traceId": event_id[:8],
                            "status": "committed",
                        }
                    ),
                    latency_ms=latency_ms,
                    error_message=None,
                    attempted_at=attempted_at,
                )
            )

        # ------------------------------------------------------------------
        # 1B. 18 Multi-Attempt Flaky Recoveries (2..4 attempts -> 200 OK)
        #     2 placed within the last 90 minutes for page-1 inspection
        # ------------------------------------------------------------------
        flaky_attempt_counts = (
            [3, 4] + [2] * 6 + [3] * 7 + [4] * 3
        )  # 18 items -> 52 attempts
        for i, total_attempts in enumerate(flaky_attempt_counts):
            slug = slug_cycle[(i + 1) % len(slug_cycle)]
            ep = endpoints_by_slug[slug]
            if i == 0:
                received_at = _with_nonzero_ms(anchor_now - timedelta(minutes=16), rng)
            elif i == 1:
                received_at = _with_nonzero_ms(anchor_now - timedelta(minutes=64), rng)
            else:
                received_at = _generate_business_weighted_timestamp(rng, anchor_now)

            event_type, raw_payload = _build_eu_payload(rng, slug, received_at)
            event_id = _det_uuid(rng)
            idem_key = make_provider_idempotency_key(ep.provider_type, rng)
            headers = _build_signed_headers(
                rng, ep, raw_payload, event_type, idem_key
            )
            shared_task_id = _det_uuid(rng)

            cursor_ts = received_at + timedelta(milliseconds=rng.randint(18, 45))
            final_latency = 52
            for attempt_num in range(1, total_attempts + 1):
                is_last = attempt_num == total_attempts
                trigger = "AUTO_INGEST" if attempt_num == 1 else "CELERY_RETRY"
                if is_last:
                    code = 200
                    latency = rng.randint(39, 118)
                    final_latency = latency
                    err = None
                    body = json.dumps(
                        {
                            "ack": True,
                            "recoveredOnAttempt": attempt_num,
                            "pipeline": slug,
                        }
                    )
                    attempt_ts = cursor_ts + timedelta(milliseconds=latency)
                else:
                    code = 503 if (attempt_num % 2 == 1) else 429
                    latency = rng.randint(55, 290)
                    err = (
                        "Upstream returned HTTP 503: Downstream service temporarily saturated"
                        if code == 503
                        else "Upstream returned HTTP 429: Partner API rate-limit window active"
                    )
                    body = json.dumps(
                        {
                            "ok": False,
                            "status": code,
                            "error": err,
                            "retryAfterSec": 2 ** attempt_num,
                        }
                    )
                    attempt_ts = cursor_ts + timedelta(milliseconds=latency)
                    backoff_sec = min(2 ** attempt_num, 60)
                    cursor_ts = attempt_ts + timedelta(
                        seconds=backoff_sec, milliseconds=rng.randint(12, 65)
                    )

                attempts_to_add.append(
                    DeliveryAttempt(
                        event_id=event_id,
                        attempt_number=attempt_num,
                        celery_task_id=shared_task_id,
                        trigger_source=trigger,
                        request_payload=raw_payload,
                        response_status=code,
                        response_body=body,
                        latency_ms=latency,
                        error_message=err,
                        attempted_at=attempt_ts,
                    )
                )

            delivered_ts = attempts_to_add[-1].attempted_at
            events_to_add.append(
                WebhookEvent(
                    id=event_id,
                    endpoint_id=ep.id,
                    idempotency_key=idem_key,
                    event_type=event_type,
                    signature_valid=True,
                    status="DELIVERED",
                    attempt_count=total_attempts,
                    next_retry_at=None,
                    delivered_at=delivered_ts,
                    last_http_status=200,
                    last_latency_ms=final_latency,
                    last_error=None,
                    request_headers=headers,
                    raw_payload=raw_payload,
                    transformed_payload=None,
                    received_at=received_at,
                    updated_at=delivered_ts,
                )
            )

        # ------------------------------------------------------------------
        # 1C. 6 Recovered Schema Overrides (final attempt MANUAL_REPLAY -> 200)
        #     2 placed within the last 3 hours for Payload Diff & Override tab
        # ------------------------------------------------------------------
        override_attempt_counts = [4, 3, 5, 3, 6, 4]  # 6 items -> 25 attempts
        for i, total_attempts in enumerate(override_attempt_counts):
            if i == 0:
                received_at = _with_nonzero_ms(anchor_now - timedelta(minutes=11), rng)
            elif i == 1:
                received_at = _with_nonzero_ms(anchor_now - timedelta(minutes=128), rng)
            else:
                received_at = _generate_business_weighted_timestamp(rng, anchor_now)

            slug, event_type, raw_payload, transformed_payload = _build_override_pair(
                rng, i, received_at
            )
            ep = endpoints_by_slug[slug]
            event_id = _det_uuid(rng)
            idem_key = make_provider_idempotency_key(ep.provider_type, rng)
            headers = _build_signed_headers(
                rng, ep, raw_payload, event_type, idem_key
            )

            ingest_task_id = _det_uuid(rng)
            replay_task_id = _det_uuid(rng)
            cursor_ts = received_at + timedelta(milliseconds=rng.randint(20, 48))

            for attempt_num in range(1, total_attempts):
                trigger = "AUTO_INGEST" if attempt_num == 1 else "CELERY_RETRY"
                latency = rng.randint(42, 145)
                attempt_ts = cursor_ts + timedelta(milliseconds=latency)
                attempts_to_add.append(
                    DeliveryAttempt(
                        event_id=event_id,
                        attempt_number=attempt_num,
                        celery_task_id=ingest_task_id,
                        trigger_source=trigger,
                        request_payload=raw_payload,
                        response_status=422,
                        response_body=json.dumps(
                            {
                                "ok": False,
                                "status": 422,
                                "error": "Downstream schema contract violation on inbound payload fields",
                            }
                        ),
                        latency_ms=latency,
                        error_message="Upstream returned HTTP 422: Schema validation rejected raw field format",
                        attempted_at=attempt_ts,
                    )
                )
                backoff_sec = min(2 ** attempt_num, 60)
                cursor_ts = attempt_ts + timedelta(
                    seconds=backoff_sec, milliseconds=rng.randint(15, 55)
                )

            # Operator inspects & submits override replay 2-6 minutes after failure chain
            final_latency = rng.randint(36, 88)
            replay_ts = _with_nonzero_ms(
                cursor_ts + timedelta(minutes=rng.randint(2, 5), milliseconds=final_latency),
                rng,
            )
            if replay_ts > anchor_now - timedelta(minutes=3):
                replay_ts = _with_nonzero_ms(anchor_now - timedelta(minutes=3, seconds=15), rng)

            attempts_to_add.append(
                DeliveryAttempt(
                    event_id=event_id,
                    attempt_number=total_attempts,
                    celery_task_id=replay_task_id,
                    trigger_source="MANUAL_REPLAY",
                    request_payload=transformed_payload,
                    response_status=200,
                    response_body=json.dumps(
                        {
                            "ack": True,
                            "normalized": True,
                            "pipeline": slug,
                            "status": "accepted_after_override",
                        }
                    ),
                    latency_ms=final_latency,
                    error_message=None,
                    attempted_at=replay_ts,
                )
            )

            events_to_add.append(
                WebhookEvent(
                    id=event_id,
                    endpoint_id=ep.id,
                    idempotency_key=idem_key,
                    event_type=event_type,
                    signature_valid=True,
                    status="DELIVERED",
                    attempt_count=total_attempts,
                    next_retry_at=None,
                    delivered_at=replay_ts,
                    last_http_status=200,
                    last_latency_ms=final_latency,
                    last_error=None,
                    request_headers=headers,
                    raw_payload=raw_payload,
                    transformed_payload=transformed_payload,
                    received_at=received_at,
                    updated_at=replay_ts,
                )
            )

        # ------------------------------------------------------------------
        # 2. 20 DEAD_LETTER events (attempt_count = max_retries, next_retry_at = None)
        #    3 placed within the last 4 hours for live 1-click Override & Replay demos
        # ------------------------------------------------------------------
        dlq_failure_modes: tuple[tuple[int | None, str, tuple[int, int]], ...] = (
            (
                500,
                "Upstream returned HTTP 500: ERP ledger transaction deadlock",
                (65, 240),
            ),
            (
                502,
                "Upstream returned HTTP 502: Bad gateway from EU partner ingress",
                (45, 190),
            ),
            (
                422,
                "Upstream returned HTTP 422: Missing mandatory vatCode / SEPA IBAN format",
                (38, 125),
            ),
            (
                None,
                "Request timed out after 5000ms: ReadTimeout waiting for downstream receiver",
                (5001, 5018),
            ),
        )
        for i in range(20):
            if i == 0:
                received_at = _with_nonzero_ms(anchor_now - timedelta(minutes=23), rng)
            elif i == 1:
                received_at = _with_nonzero_ms(anchor_now - timedelta(minutes=94), rng)
            elif i == 2:
                received_at = _with_nonzero_ms(anchor_now - timedelta(minutes=210), rng)
            else:
                received_at = _generate_business_weighted_timestamp(rng, anchor_now)

            if i % 4 == 2:
                slug, event_type, raw_payload, _ = _build_override_pair(
                    rng, i, received_at
                )
            else:
                slug = slug_cycle[(i + 2) % len(slug_cycle)]
                event_type, raw_payload = _build_eu_payload(rng, slug, received_at)

            ep = endpoints_by_slug[slug]
            max_retries = int(ep.max_retries)
            resp_code, err_msg, lat_bounds = dlq_failure_modes[i % len(dlq_failure_modes)]

            event_id = _det_uuid(rng)
            idem_key = make_provider_idempotency_key(ep.provider_type, rng)
            headers = _build_signed_headers(
                rng, ep, raw_payload, event_type, idem_key
            )
            dlq_task_id = _det_uuid(rng)

            cursor_ts = received_at + timedelta(milliseconds=rng.randint(15, 42))
            last_lat = lat_bounds[0]
            for attempt_num in range(1, max_retries + 1):
                trigger = "AUTO_INGEST" if attempt_num == 1 else "CELERY_RETRY"
                latency = rng.randint(lat_bounds[0], lat_bounds[1])
                last_lat = latency
                attempt_ts = cursor_ts + timedelta(milliseconds=latency)
                resp_body = (
                    None
                    if resp_code is None
                    else json.dumps(
                        {
                            "ok": False,
                            "status": resp_code,
                            "error": err_msg,
                            "attempt": attempt_num,
                        }
                    )
                )
                attempts_to_add.append(
                    DeliveryAttempt(
                        event_id=event_id,
                        attempt_number=attempt_num,
                        celery_task_id=dlq_task_id,
                        trigger_source=trigger,
                        request_payload=raw_payload,
                        response_status=resp_code,
                        response_body=resp_body,
                        latency_ms=latency,
                        error_message=err_msg,
                        attempted_at=attempt_ts,
                    )
                )
                if attempt_num < max_retries:
                    backoff_sec = min(2 ** attempt_num, 60)
                    cursor_ts = attempt_ts + timedelta(
                        seconds=backoff_sec, milliseconds=rng.randint(14, 58)
                    )

            exhausted_ts = attempts_to_add[-1].attempted_at
            events_to_add.append(
                WebhookEvent(
                    id=event_id,
                    endpoint_id=ep.id,
                    idempotency_key=idem_key,
                    event_type=event_type,
                    signature_valid=True,
                    status="DEAD_LETTER",
                    attempt_count=max_retries,
                    next_retry_at=None,
                    delivered_at=None,
                    last_http_status=resp_code,
                    last_latency_ms=last_lat,
                    last_error=err_msg,
                    request_headers=headers,
                    raw_payload=raw_payload,
                    transformed_payload=None,
                    received_at=received_at,
                    updated_at=exhausted_ts,
                )
            )

        # ------------------------------------------------------------------
        # 3. 14 REJECTED_SIGNATURE events (0 attempts, tampered HMAC digest)
        #    1 placed within the last 2 hours
        # ------------------------------------------------------------------
        for i in range(14):
            slug = slug_cycle[(i + 3) % len(slug_cycle)]
            ep = endpoints_by_slug[slug]
            if i == 0:
                received_at = _with_nonzero_ms(anchor_now - timedelta(minutes=37), rng)
            else:
                received_at = _generate_business_weighted_timestamp(rng, anchor_now)

            event_type, raw_payload = _build_eu_payload(rng, slug, received_at)
            event_id = _det_uuid(rng)
            idem_key = make_provider_idempotency_key(ep.provider_type, rng)
            tampered_headers = _build_signed_headers(
                rng,
                ep,
                raw_payload,
                event_type,
                idem_key,
                tamper_signature=True,
            )

            events_to_add.append(
                WebhookEvent(
                    id=event_id,
                    endpoint_id=ep.id,
                    idempotency_key=idem_key,
                    event_type=event_type,
                    signature_valid=False,
                    status="REJECTED_SIGNATURE",
                    attempt_count=0,
                    next_retry_at=None,
                    delivered_at=None,
                    last_http_status=None,
                    last_latency_ms=None,
                    last_error="HMAC-SHA256 signature mismatch",
                    request_headers=tampered_headers,
                    raw_payload=raw_payload,
                    transformed_payload=None,
                    received_at=received_at,
                    updated_at=received_at,
                )
            )

        session.add_all(events_to_add)
        session.flush()
        session.execute(
            text(
                "UPDATE webhook_events "
                "SET transformed_payload = NULL "
                "WHERE JSON_TYPE(transformed_payload) = 'NULL'"
            )
        )
        session.add_all(attempts_to_add)
        session.commit()

        return {
            "endpoints": len(endpoints_by_slug),
            "events": len(events_to_add),
            "attempts": len(attempts_to_add),
            "delivered": sum(1 for e in events_to_add if e.status == "DELIVERED"),
            "dead_letter": sum(1 for e in events_to_add if e.status == "DEAD_LETTER"),
            "rejected_signature": sum(
                1 for e in events_to_add if e.status == "REJECTED_SIGNATURE"
            ),
            "overrides": sum(
                1 for e in events_to_add if e.transformed_payload is not None
            ),
        }
    finally:
        session.close()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Seed deterministic 90-day European webhook telemetry into RelayDock."
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Clear existing webhook events/non-canonical endpoints before seeding 180 historical events.",
    )
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    summary = seed_historical_telemetry(reset=args.reset)
    logger.info("RelayDock 90-day historical seed summary: %s", summary)


if __name__ == "__main__":
    main()
