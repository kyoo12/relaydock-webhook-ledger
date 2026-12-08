from __future__ import annotations

import os
from datetime import datetime, timezone

from dotenv import load_dotenv

load_dotenv()

DEFAULT_DATABASE_URL = (
    "mysql+pymysql://relaydock:relaydock_dev@mysql:3306/relaydock?charset=utf8mb4"
)
DEFAULT_TEST_DATABASE_URL = (
    "mysql+pymysql://relaydock:relaydock_dev@mysql:3306/relaydock_test?charset=utf8mb4"
)
DEFAULT_REDIS_URL = "redis://redis:6379/0"
DEFAULT_CELERY_BROKER_URL = "redis://redis:6379/0"
DEFAULT_CELERY_RESULT_BACKEND = "redis://redis:6379/1"
DEFAULT_SIMULATOR_RECEIVER_URL = "http://api:5000/api/v1/simulator/receiver"

DEFAULT_SECRET_MOLLIE = "whsec_mollie_eu_dev_9f8a7b6c5d4e3f2a"
DEFAULT_SECRET_HUBSPOT = "whsec_hubspot_crm_dev_1c2d3e4f5a6b7c8d"
DEFAULT_SECRET_EXACT = "whsec_exact_erp_dev_4b5c6d7e8f9a0b1c"


def get_database_url() -> str:
    return os.getenv("DATABASE_URL", DEFAULT_DATABASE_URL)


def get_test_database_url() -> str:
    return os.getenv("TEST_DATABASE_URL", DEFAULT_TEST_DATABASE_URL)


def get_redis_url() -> str:
    return os.getenv("REDIS_URL", DEFAULT_REDIS_URL)


def get_celery_broker_url() -> str:
    return os.getenv("CELERY_BROKER_URL", DEFAULT_CELERY_BROKER_URL)


def get_celery_result_backend() -> str:
    return os.getenv("CELERY_RESULT_BACKEND", DEFAULT_CELERY_RESULT_BACKEND)


def get_simulator_receiver_url() -> str:
    return os.getenv("SIMULATOR_RECEIVER_URL", DEFAULT_SIMULATOR_RECEIVER_URL)


def utcnow_ms() -> datetime:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    return now.replace(microsecond=(now.microsecond // 1000) * 1000)


def format_iso_utc(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    ms = dt.microsecond // 1000
    return dt.strftime("%Y-%m-%dT%H:%M:%S") + f".{ms:03d}Z"
