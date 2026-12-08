from __future__ import annotations

from collections.abc import Generator

import pytest
from flask import Flask
from flask.testing import FlaskClient
from sqlalchemy import delete

from app import create_app
from app.bootstrap import ensure_webhook_event_indexes, seed_default_pipelines
from app.config import get_test_database_url
from app.db import create_standalone_session, get_engine, remove_session
from app.models import Base, DeliveryAttempt, Endpoint, WebhookEvent


@pytest.fixture(scope="session")
def flask_app() -> Generator[Flask, None, None]:
    test_db_url = get_test_database_url()
    assert not test_db_url.startswith("sqlite"), "SQLite is strictly forbidden"

    app = create_app(database_url=test_db_url)
    app.config["TESTING"] = True

    engine = get_engine()
    Base.metadata.create_all(bind=engine)
    ensure_webhook_event_indexes(engine)
    yield app
    remove_session()
    engine.dispose()


@pytest.fixture(autouse=True)
def clean_db(flask_app: Flask) -> Generator[None, None, None]:
    remove_session()
    session = create_standalone_session()
    try:
        session.execute(delete(DeliveryAttempt))
        session.execute(delete(WebhookEvent))
        session.execute(delete(Endpoint))
        session.commit()
    finally:
        session.close()

    seed_default_pipelines()
    yield
    remove_session()


@pytest.fixture()
def client(flask_app: Flask) -> FlaskClient:
    return flask_app.test_client()
