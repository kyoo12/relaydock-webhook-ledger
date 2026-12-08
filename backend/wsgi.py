from app import create_app
from app.celery_app import celery_app

app = create_app()

__all__ = ["app", "celery_app"]
