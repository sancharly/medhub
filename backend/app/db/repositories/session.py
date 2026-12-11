"""Database session factory and FastAPI dependency."""

import os
import threading
from collections.abc import Generator
from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from sqlalchemy import create_engine
from sqlalchemy.engine import URL, Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings


@lru_cache(maxsize=1)
def get_engine() -> Engine:
    """Create the application-wide SQLAlchemy engine (one connection pool, cached).

    The pool is sized with the API thread limit (ADR-0022): at most ``pool_size + max_overflow``
    connections, and a request waits ``pool_timeout`` seconds for one.
    """
    settings = get_settings()
    return create_engine(
        str(settings.database_url),
        hide_parameters=True,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_timeout=settings.db_pool_timeout,
    )


# ADR-0016 (amendment of 2026-12-11): independent audit rows use a small pool of their own, so an
# exhausted request pool does not lose them. At most 5 + 5 more connections per process, on the
# same database and with the same (runtime) role.
INDEPENDENT_POOL_SIZE = 5
INDEPENDENT_MAX_OVERFLOW = 5
INDEPENDENT_POOL_TIMEOUT = 5

_independent_engines: dict[URL, Engine] = {}
_independent_lock = threading.Lock()


def get_independent_engine(request_engine: Engine) -> Engine:
    """Return the engine for independent audit writes, created on first use per database URL.

    The engine is built from the request engine's ``URL`` object, never from ``str(url)``, which
    masks the password. The URL carries the role, host, database and query options; the request
    engine passes no other connect argument (``get_engine``). Cached per URL, so each database a
    test starts gets its own pool.
    """
    url = request_engine.url
    with _independent_lock:
        engine = _independent_engines.get(url)
        if engine is None:
            engine = create_engine(
                url,
                hide_parameters=True,
                pool_size=INDEPENDENT_POOL_SIZE,
                max_overflow=INDEPENDENT_MAX_OVERFLOW,
                pool_timeout=INDEPENDENT_POOL_TIMEOUT,
            )
            _independent_engines[url] = engine
        return engine


def dispose_independent_engines() -> None:
    """Close the independent pools and forget them (application shutdown, test teardown)."""
    with _independent_lock:
        engines = list(_independent_engines.values())
        _independent_engines.clear()
    for engine in engines:
        engine.dispose()


def _forget_independent_engines_in_child() -> None:
    """After a fork the child must not use, nor close, the parent's connections (Celery prefork)."""
    global _independent_lock
    _independent_lock = threading.Lock()
    for engine in _independent_engines.values():
        engine.dispose(close=False)
    _independent_engines.clear()


os.register_at_fork(after_in_child=_forget_independent_engines_in_child)


def get_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, autocommit=False, autoflush=False)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency for request-scoped sessions."""
    SessionLocal = get_session_factory(get_engine())
    session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


# ADR-0023 / PRB-080: scope="function" tears the dependency down (commit or rollback) when the
# endpoint has returned, before the response is sent, so a success status means a committed change
# and a failed commit is a 5xx. The dependency cache key includes the scope: every use of get_db
# must go through this alias, or one request gets two sessions (tests/api/test_db_dependency_scope).
DbSession = Annotated[Session, Depends(get_db, scope="function")]
