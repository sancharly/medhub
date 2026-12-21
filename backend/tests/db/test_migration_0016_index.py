"""TC-018.6 (real DB): migration 0016 indexes the activation token hash (PRB-130, TASK-273).

SR-026 AC 6: the lookup of an account by activation token hash is served by the partial index
``ix_account_activation_token_hash``. The query-plan check runs on 10 000 accounts, ``ANALYZE``
run, ``enable_seqscan`` left on.
"""

from __future__ import annotations

import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Select, create_engine, inspect, select, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.engine import Connection, Engine
from testcontainers.postgres import PostgresContainer

from app.db.models.account import Account
from postgres_image import POSTGRES_IMAGE

_DOCKER_SOCKET = os.path.expanduser("~/.docker/run/docker.sock")
if os.path.exists(_DOCKER_SOCKET) and not os.environ.get("DOCKER_HOST"):
    os.environ["DOCKER_HOST"] = f"unix://{_DOCKER_SOCKET}"

_BACKEND_DIR = Path(__file__).parent.parent.parent
_INDEX = "ix_account_activation_token_hash"
_ROWS = 10_000
_TOKEN_HASH = "ab" * 32  # the hash of the one account that holds a token among the 10 000


@pytest.fixture(scope="module")
def pg_url() -> Iterator[str]:
    with PostgresContainer(POSTGRES_IMAGE) as container:
        yield container.get_connection_url()


@pytest.fixture
def cfg(pg_url: str) -> Config:
    c = Config(str(_BACKEND_DIR / "alembic.ini"))
    c.set_main_option("script_location", str(_BACKEND_DIR / "app" / "db" / "alembic"))
    c.set_main_option("sqlalchemy.url", pg_url)
    return c


@pytest.fixture
def engine(pg_url: str, cfg: Config) -> Iterator[Engine]:
    """A database at revision 0015 with no accounts and no 0016 index."""
    eng = create_engine(pg_url)
    command.upgrade(cfg, "0015")
    with eng.begin() as conn:
        conn.execute(text("TRUNCATE account CASCADE"))
        conn.execute(text(f"DROP INDEX IF EXISTS {_INDEX}"))
    command.stamp(cfg, "0015")
    yield eng
    eng.dispose()


def _seed(engine: Engine) -> None:
    """10 000 accounts: 5 000 with a token hash, one of them ``_TOKEN_HASH``, the rest without."""
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO account (id, email, user_type, status, activation_token_hash, "
                "created_at) "
                "SELECT gen_random_uuid(), 'u' || i || '@example.com', 'PATIENT', 'INACTIVE', "
                "CASE WHEN i <= 5000 THEN md5(i::text) || md5('x' || i::text) END, now() "
                "FROM generate_series(1, :n) AS i"
            ),
            {"n": _ROWS},
        )
        conn.execute(
            text("UPDATE account SET activation_token_hash = :h WHERE email = 'u42@example.com'"),
            {"h": _TOKEN_HASH},
        )


def _count(engine: Engine) -> int:
    with engine.connect() as conn:
        return conn.execute(text("SELECT count(*) FROM account")).scalar_one()


def _has_index(engine: Engine) -> bool:
    return _INDEX in {i["name"] for i in inspect(engine).get_indexes("account")}


def _explain(conn: Connection, stmt: Select) -> str:
    sql = str(stmt.compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
    return "\n".join(r[0] for r in conn.execute(text("EXPLAIN " + sql)))


def _lookup() -> Select:
    return select(Account).where(Account.activation_token_hash == _TOKEN_HASH)


def test_upgrade_downgrade_0016_empty_and_populated(engine, cfg):
    assert not _has_index(engine)
    command.upgrade(cfg, "0016")
    assert _has_index(engine)
    command.downgrade(cfg, "0015")
    assert not _has_index(engine)
    assert _count(engine) == 0

    _seed(engine)
    command.upgrade(cfg, "0016")
    assert _has_index(engine)
    assert _count(engine) == _ROWS
    command.downgrade(cfg, "0015")
    assert not _has_index(engine)
    assert _count(engine) == _ROWS


def test_index_is_partial_and_not_unique(engine, cfg):
    command.upgrade(cfg, "0016")
    with engine.connect() as conn:
        definition = conn.execute(
            text("SELECT indexdef FROM pg_indexes WHERE indexname = :n"), {"n": _INDEX}
        ).scalar_one()
    assert "UNIQUE" not in definition
    assert "activation_token_hash IS NOT NULL" in definition


def test_lookup_by_token_hash_uses_index(engine, cfg):
    _seed(engine)
    command.upgrade(cfg, "0016")
    with engine.begin() as conn:
        conn.execute(text("ANALYZE account"))
    with engine.connect() as conn:
        assert conn.execute(text("SHOW enable_seqscan")).scalar_one() == "on"
        plan = _explain(conn, _lookup())
    assert _INDEX in plan, plan
    assert "Seq Scan" not in plan, plan


def test_without_the_index_the_lookup_scans(engine):
    """Negative control: at 0015 the plan check fails, so the test above can fail."""
    _seed(engine)
    with engine.begin() as conn:
        conn.execute(text("ANALYZE account"))
    with engine.connect() as conn:
        assert "Seq Scan on account" in _explain(conn, _lookup())
