from __future__ import annotations

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, scoped_session, sessionmaker

from app.config import get_database_url

_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None
_scoped_session: scoped_session[Session] | None = None


def init_db(database_url: str | None = None) -> Engine:
    global _engine, _session_factory, _scoped_session

    if _scoped_session is not None:
        _scoped_session.remove()
    if _engine is not None:
        _engine.dispose()

    url = database_url or get_database_url()
    _engine = create_engine(
        url,
        pool_pre_ping=True,
        pool_recycle=1800,
        pool_size=10,
        max_overflow=10,
        future=True,
    )
    _session_factory = sessionmaker(
        bind=_engine,
        autoflush=False,
        expire_on_commit=False,
        future=True,
    )
    _scoped_session = scoped_session(_session_factory)
    return _engine


def get_engine() -> Engine:
    if _engine is None:
        init_db()
    assert _engine is not None
    return _engine


def get_session() -> Session:
    if _scoped_session is None:
        init_db()
    assert _scoped_session is not None
    return _scoped_session()


def create_standalone_session() -> Session:
    if _session_factory is None:
        init_db()
    assert _session_factory is not None
    return _session_factory()


def remove_session() -> None:
    if _scoped_session is not None:
        _scoped_session.remove()
