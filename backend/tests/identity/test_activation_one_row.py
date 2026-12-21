"""TC-018.6 (real DB): activation reads at most one account row (SR-026 AC 6, PRB-022, PRB-130).

PRB-022 was rejected as already fixed (CR-006 D-1); this is the guard that keeps it fixed for the
POST (``ActivationService.activate``). PRB-130 found the same scan in ``GET /activation/{token}``;
the GET route is counted the same way. The statements that reach the ``account`` table and the rows
they return are counted with 1 and with 1 000 accounts.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Callable, Iterator
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 - register every model
from app.auth.password import PasswordService
from app.authz.service import AuthorizationService
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.base import Base
from app.db.repositories.account_repo import AccountRepository
from app.db.repositories.session import get_db
from app.identity.activation import ActivationService, issue_activation_token
from app.main import create_app
from postgres_image import POSTGRES_IMAGE

_DOCKER_SOCKET = os.path.expanduser("~/.docker/run/docker.sock")
if os.path.exists(_DOCKER_SOCKET) and not os.environ.get("DOCKER_HOST"):
    os.environ["DOCKER_HOST"] = f"unix://{_DOCKER_SOCKET}"

VALID_PW = "Str0ng!Pass#99"


@pytest.fixture(scope="module")
def engine() -> Iterator[Engine]:
    with PostgresContainer(POSTGRES_IMAGE) as container:
        eng = create_engine(container.get_connection_url())
        Base.metadata.create_all(eng)
        yield eng
        eng.dispose()


def _measure(engine: Engine, others: int, action: Callable[[Session, uuid.UUID, str], None]):
    """Seed ``others`` + 1 accounts, run ``action``; return account statements and rows fetched."""
    with Session(engine) as session:
        session.execute(Account.__table__.delete())
        session.add_all(
            Account(
                id=uuid.uuid4(),
                email=f"other{n}@example.com",
                user_type=UserType.PATIENT,
                status=AccountStatus.INACTIVE,
            )
            for n in range(others)
        )
        target = Account(
            id=uuid.uuid4(),
            email="target@example.com",
            user_type=UserType.PATIENT,
            status=AccountStatus.INACTIVE,
        )
        raw = issue_activation_token(target)
        session.add(target)
        session.commit()
        target_id = target.id
        session.expire_all()  # the activation must read from the database, not the identity map

        statements: list[str] = []
        fetched = 0

        @event.listens_for(engine, "before_cursor_execute")
        def _count_statement(conn, cursor, statement, parameters, context, executemany):
            if "account" in statement:
                statements.append(statement)

        @event.listens_for(engine, "after_cursor_execute")
        def _count_rows(conn, cursor, statement, parameters, context, executemany):
            nonlocal fetched
            if "account" in statement and statement.lstrip().upper().startswith("SELECT"):
                fetched += cursor.rowcount

        try:
            action(session, target_id, raw)
        finally:
            event.remove(engine, "before_cursor_execute", _count_statement)
            event.remove(engine, "after_cursor_execute", _count_rows)
        return statements, fetched


def _activate_with(engine: Engine, others: int) -> tuple[list[str], int]:
    def action(session: Session, target_id: uuid.UUID, raw: str) -> None:
        svc = ActivationService(
            AccountRepository(session),
            PasswordService(),
            MagicMock(),
            AuthorizationService(MagicMock(), MagicMock()),
        )
        account = svc.activate(target_id, raw, VALID_PW)
        assert account.status == AccountStatus.ACTIVE

    return _measure(engine, others, action)


def _get_with(engine: Engine, others: int) -> tuple[list[str], int]:
    """``GET /activation/{token}`` through the application, on the test database."""

    def action(session: Session, target_id: uuid.UUID, raw: str) -> None:
        app = create_app()
        app.dependency_overrides[get_db] = lambda: session
        resp = TestClient(app).get(f"/api/v1/activation/{raw}")
        assert resp.status_code == 200
        assert resp.json() == {"valid": True, "accountId": str(target_id)}

    return _measure(engine, others, action)


def test_activation_reads_one_account_row(engine):
    one_stmts, one_rows = _activate_with(engine, others=0)
    many_stmts, many_rows = _activate_with(engine, others=1_000)

    assert one_rows == 1
    assert many_rows == 1  # not the 1 001 rows a table scan would return
    assert len(many_stmts) == len(one_stmts)


def test_get_activation_reads_one_account_row(engine):
    one_stmts, one_rows = _get_with(engine, others=0)
    many_stmts, many_rows = _get_with(engine, others=1_000)

    assert one_rows == 1
    assert many_rows == 1  # not the 1 001 rows a table scan returns
    assert len(many_stmts) == len(one_stmts)


def test_negative_control_a_scan_fails_the_get_check(engine, monkeypatch):
    """The check can fail: a lookup that scans ``list()`` reads every row."""

    def scan(self: AccountRepository, token_hash: str) -> Account | None:
        return next(a for a in self.list() if a.activation_token_hash == token_hash)

    monkeypatch.setattr(AccountRepository, "get_by_activation_token_hash", scan, raising=False)
    _, many_rows = _get_with(engine, others=1_000)
    assert many_rows == 1_001
