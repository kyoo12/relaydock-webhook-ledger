from __future__ import annotations

from celery import Celery

from app.config import get_celery_broker_url, get_celery_result_backend

celery_app = Celery(
    "relaydock",
    broker=get_celery_broker_url(),
    backend=get_celery_result_backend(),
    include=["app.tasks"],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_always_eager=False,
    broker_connection_retry_on_startup=True,
    worker_prefetch_multiplier=1,
)
