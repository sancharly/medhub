"""Independent audit engine: own pool per database URL, closed on teardown and fork (ADR-0016).

No database is contacted: SQLAlchemy connects lazily.
"""

from __future__ import annotations

from unittest.mock import patch

from sqlalchemy import create_engine

from app.db.repositories import session as session_module
from app.db.repositories.session import (
    dispose_independent_engines,
    get_independent_engine,
)

_URL = "postgresql+psycopg2://medhub_app:runtime-pw-4k9x2m7q@db-host:5432/medhub"


def test_engine_has_its_own_small_pool_on_the_same_database() -> None:
    request_engine = create_engine(_URL, pool_size=20, max_overflow=20)

    engine = get_independent_engine(request_engine)

    assert engine is not request_engine
    assert (engine.pool.size(), engine.pool._max_overflow, engine.pool._timeout) == (5, 5, 5)
    assert engine.url == request_engine.url


def test_engine_keeps_the_password_of_the_request_engine() -> None:
    """The URL object is passed on, not ``str(url)``, which masks the password."""
    engine = get_independent_engine(create_engine(_URL))

    assert engine.url.password == "runtime-pw-4k9x2m7q"
    assert engine.url.username == "medhub_app"


def test_engine_is_created_once_per_database_url() -> None:
    first = get_independent_engine(create_engine(_URL))
    again = get_independent_engine(create_engine(_URL))
    other = get_independent_engine(create_engine(_URL.replace("/medhub", "/other")))

    assert first is again
    assert other is not first


def test_dispose_closes_and_forgets_every_engine() -> None:
    engine = get_independent_engine(create_engine(_URL))

    with patch.object(engine, "dispose") as dispose:
        dispose_independent_engines()

    dispose.assert_called_once_with()
    assert get_independent_engine(create_engine(_URL)) is not engine


def test_forked_child_forgets_the_parents_engines_without_closing_them() -> None:
    engine = get_independent_engine(create_engine(_URL))

    with patch.object(engine, "dispose") as dispose:
        session_module._forget_independent_engines_in_child()

    dispose.assert_called_once_with(close=False)
    assert get_independent_engine(create_engine(_URL)) is not engine
