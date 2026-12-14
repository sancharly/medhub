"""TC-002.x (real DB): migration 0015 keeps one active manual consent grant per pair (PRB-118).

A database at 0014 holds duplicate active MANUAL grants; the upgrade deactivates all but the
oldest of each pair, leaves every other grant as it was, and builds the partial unique index. Runs
only on throwaway test databases.
"""

from __future__ import annotations

import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError
from testcontainers.postgres import PostgresContainer

from postgres_image import POSTGRES_IMAGE

_DOCKER_SOCKET = os.path.expanduser("~/.docker/run/docker.sock")
if os.path.exists(_DOCKER_SOCKET) and not os.environ.get("DOCKER_HOST"):
    os.environ["DOCKER_HOST"] = f"unix://{_DOCKER_SOCKET}"

_BACKEND_DIR = Path(__file__).parent.parent.parent
_INDEX = "uq_consent_grant_active_manual"
_PATIENT = "00000000-0000-4000-9000-000000000001"
_OTHER_PATIENT = "00000000-0000-4000-9000-000000000002"
_DOCTOR = "00000000-0000-4000-b000-000000000001"
_APPOINTMENT = "00000000-0000-4000-c000-000000000001"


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
    """A database at revision 0014 with no grants."""
    eng = create_engine(pg_url)
    command.upgrade(cfg, "0014")
    with eng.begin() as conn:
        conn.execute(text("TRUNCATE account, consent_grant CASCADE"))
        conn.execute(text(f"DROP INDEX IF EXISTS {_INDEX}"))
    command.stamp(cfg, "0014")
    yield eng
    eng.dispose()


def _grant(conn, grant_id: int, patient: str, source: str, active: bool, age_days: int) -> str:
    gid = f"00000000-0000-4000-a000-{grant_id:012d}"
    conn.execute(
        text(
            "INSERT INTO consent_grant (id, patient_id, doctor_id, source_type, appointment_id, "
            "active, created_at) VALUES (:id, :p, :d, :s, :a, :active, "
            "now() - make_interval(days => :age))"
        ),
        {
            "id": gid,
            "p": patient,
            "d": _DOCTOR,
            "s": source,
            "a": _APPOINTMENT if source == "APPOINTMENT" else None,
            "active": active,
            "age": age_days,
        },
    )
    return gid


def _state(engine: Engine) -> dict[str, tuple[bool, bool]]:
    """id -> (active, revoked_at is set)."""
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT id::text, active, revoked_at IS NOT NULL FROM consent_grant")
        )
        return {r[0]: (r[1], r[2]) for r in rows}


def test_upgrade_keeps_the_oldest_active_manual_grant_of_each_pair(engine, cfg):
    with engine.begin() as conn:
        conn.execute(text("SET LOCAL session_replication_role = replica"))
        oldest = _grant(conn, 1, _PATIENT, "MANUAL", True, 30)
        middle = _grant(conn, 2, _PATIENT, "MANUAL", True, 20)
        newest = _grant(conn, 3, _PATIENT, "MANUAL", True, 10)
        revoked = _grant(conn, 4, _PATIENT, "MANUAL", False, 40)
        appointment = _grant(conn, 5, _PATIENT, "APPOINTMENT", True, 5)
        other = _grant(conn, 6, _OTHER_PATIENT, "MANUAL", True, 1)
    before = _state(engine)

    command.upgrade(cfg, "0015")

    after = _state(engine)
    assert after[oldest] == before[oldest] == (True, False)
    assert after[middle] == after[newest] == (False, True)  # deactivated, revoked_at set
    for untouched in (revoked, appointment, other):
        assert after[untouched] == before[untouched]
    assert len(after) == len(before)  # nothing deleted
    assert _INDEX in {i["name"] for i in inspect(engine).get_indexes("consent_grant")}

    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(text("SET LOCAL session_replication_role = replica"))
        _grant(conn, 7, _PATIENT, "MANUAL", True, 0)
    with engine.begin() as conn:  # a revoked or an appointment grant beside it is allowed
        conn.execute(text("SET LOCAL session_replication_role = replica"))
        _grant(conn, 8, _PATIENT, "MANUAL", False, 0)
        _grant(conn, 9, _PATIENT, "APPOINTMENT", True, 0)


def test_upgrade_and_downgrade_on_an_empty_table(engine, cfg):
    command.upgrade(cfg, "0015")
    assert _INDEX in {i["name"] for i in inspect(engine).get_indexes("consent_grant")}
    command.downgrade(cfg, "0014")
    assert _INDEX not in {i["name"] for i in inspect(engine).get_indexes("consent_grant")}


def test_the_deduplication_runs_under_a_share_lock_on_the_table(cfg):
    """L-1: no duplicate can be inserted between the deduplication and the index build."""
    import importlib.util  # noqa: PLC0415

    path = (
        _BACKEND_DIR
        / "app"
        / "db"
        / "alembic"
        / "versions"
        / "0015_one_active_manual_consent_grant.py"
    )
    spec = importlib.util.spec_from_file_location("m0015", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    statements: list[str] = []
    from unittest.mock import patch  # noqa: PLC0415

    with (
        patch.object(module.op, "execute", side_effect=lambda s: statements.append(str(s))),
        patch.object(module.op, "create_index"),
    ):
        module.upgrade()
    assert "LOCK TABLE consent_grant IN SHARE MODE" in statements[0]
    assert statements[1].lstrip().startswith("UPDATE consent_grant")
