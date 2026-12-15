"""TASK-264 (CR-012 D-16, PRB-115): reactivation turns a DEACTIVATED account into ACTIVE only.

SR-034 AC 4 and AC 8, TS-003. Requests go through ``create_app()`` with the real ``get_db``
against a PostgreSQL container. The race test drives an erasure and a reactivation on two
connections and two threads: it fails when the row lock is taken out (see the TS).
"""

from __future__ import annotations

import threading
import time
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import fakeredis
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_current_user, get_session_service
from app.api.errors import AccountNotActiveProblem, AccountNotDeactivatedProblem
from app.audit.service import AuditService
from app.auth.password import PasswordService
from app.auth.session import SessionService
from app.authz.consent import ConsentService
from app.authz.service import AuthorizationService
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.anonymized_dataset import AnonymizedDataset
from app.db.models.audit import AuditLog, AuditOutcome
from app.db.models.base import Base
from app.db.models.pending_object_deletion import PendingObjectDeletion
from app.db.repositories.account_repo import AccountRepository
from app.db.repositories.anonymized_dataset_repo import AnonymizedDatasetRepository
from app.db.repositories.audit_repo import AuditRepository
from app.db.repositories.consent_repo import ConsentRepository
from app.db.repositories.erasure_repo import ErasureRepository
from app.db.repositories.password_history_repo import PasswordHistoryRepository
from app.identity.erasure import ErasureService
from app.identity.lifecycle import LifecycleService
from app.main import create_app
from postgres_image import POSTGRES_IMAGE

_PASSWORD = "Correct-Horse-Battery-9!"
_SLUG = "/account-not-deactivated"
_NOT_ACTIVE_SLUG = "/account-not-active"


@pytest.fixture(scope="module")
def pg_engine():
    with PostgresContainer(POSTGRES_IMAGE) as container:
        engine = create_engine(container.get_connection_url())
        Base.metadata.create_all(engine)
        yield engine
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def factory(pg_engine, monkeypatch) -> Iterator[sessionmaker[Session]]:
    monkeypatch.setattr("app.db.repositories.session.get_engine", lambda: pg_engine)
    maker = sessionmaker(bind=pg_engine)
    yield maker
    with maker() as s:
        for model in (AuditLog, PendingObjectDeletion, AnonymizedDataset, Account):
            s.execute(delete(model))
        s.commit()


@pytest.fixture
def sessions() -> SessionService:
    return SessionService(fakeredis.FakeRedis())


def _account(factory, user_type: UserType, status: AccountStatus) -> Account:
    acct = Account(
        email=f"{uuid.uuid4().hex}@example.com",
        password_hash=PasswordService().hash(_PASSWORD),
        user_type=user_type,
        status=status,
    )
    if status == AccountStatus.INACTIVE:
        # never activated: no password, a usable activation link
        acct.password_hash = None
        acct.activation_token_hash = "a" * 64
        acct.activation_token_expires_at = datetime.now(UTC) + timedelta(hours=24)
    with factory() as s:
        s.add(acct)
        s.commit()
        s.refresh(acct)
        s.expunge(acct)
    return acct


def _client(monkeypatch, actor: Account, sessions: SessionService) -> TestClient:
    # PRB-085: make the configured Celery app the default and current one (see
    # test_erasure_rollback.py); the client is not entered, so the lifespan does not.
    from celery import _state as celery_state  # noqa: PLC0415

    monkeypatch.setattr(celery_state._tls, "current_app", None, raising=False)
    from app.workers.celery_app import celery_app  # noqa: PLC0415

    celery_app.set_default()
    celery_app.set_current()
    application = create_app()
    application.dependency_overrides[get_current_user] = lambda: actor
    application.dependency_overrides[get_session_service] = lambda: sessions
    client = TestClient(application, raise_server_exceptions=False)
    client.cookies.set("medhub_csrf", "tok")
    client.headers["X-CSRF-Token"] = "tok"
    return client


def _reactivate(client: TestClient, target: Account):
    with patch("app.workers.email_tasks.send_activation_email.delay") as mail:
        response = client.post(f"/api/v1/accounts/{target.id}/reactivate")
    return response, mail


def _deactivate(client: TestClient, target: Account):
    with patch("app.workers.session_tasks.propagate_session_kill.delay"):
        return client.post(f"/api/v1/accounts/{target.id}/deactivate")


def _snapshot(factory, account: Account) -> dict[str, object]:
    with factory() as s:
        row = s.get(Account, account.id)
        return {
            c.name: getattr(row, c.name)
            for c in Account.__table__.columns
            if c.name != "updated_at"
        }


def _reactivation_rows(factory) -> list[AuditLog]:
    with factory() as s:
        return list(
            s.execute(select(AuditLog).where(AuditLog.action == "ACCOUNT_REACTIVATED")).scalars()
        )


@pytest.mark.parametrize(
    "status", [AccountStatus.DELETED, AccountStatus.INACTIVE, AccountStatus.ACTIVE]
)
def test_reactivation_of_any_other_state_is_refused_and_changes_nothing(
    factory, sessions, monkeypatch, status
) -> None:
    """AC 1 (and AC 2 for ACTIVE): 409 with its own type, the account untouched, one FAILURE
    row with the account identifier only, no mail."""
    sysadmin = _account(factory, UserType.SYSADMIN, AccountStatus.ACTIVE)
    target = _account(factory, UserType.PATIENT, status)
    before = _snapshot(factory, target)
    client = _client(monkeypatch, sysadmin, sessions)

    response, mail = _reactivate(client, target)

    assert response.status_code == 409
    assert response.headers["content-type"].startswith("application/problem+json")
    body = response.json()
    assert body["type"].endswith(_SLUG)
    assert target.email not in response.text
    assert _snapshot(factory, target) == before
    mail.assert_not_called()
    rows = _reactivation_rows(factory)
    assert len(rows) == 1
    row = rows[0]
    assert (row.outcome, row.target_type, row.target_id) == (
        AuditOutcome.FAILURE,
        "account",
        str(target.id),
    )
    assert row.actor_id == sysadmin.id
    assert target.email not in repr([getattr(row, c.name) for c in AuditLog.__table__.columns])


def test_reactivation_of_a_deactivated_account_keeps_its_password_and_sends_no_mail(
    factory, sessions, monkeypatch
) -> None:
    """AC 2: 204, ACTIVE, the existing password still verifies, no activation mail, one SUCCESS
    row."""
    sysadmin = _account(factory, UserType.SYSADMIN, AccountStatus.ACTIVE)
    target = _account(factory, UserType.PATIENT, AccountStatus.DEACTIVATED)
    before = _snapshot(factory, target)
    client = _client(monkeypatch, sysadmin, sessions)

    response, mail = _reactivate(client, target)

    assert response.status_code == 204
    after = _snapshot(factory, target)
    assert after.pop("status") == AccountStatus.ACTIVE
    before.pop("status")
    assert after == before
    assert PasswordService().verify(after["password_hash"], _PASSWORD)
    mail.assert_not_called()
    rows = _reactivation_rows(factory)
    assert [(r.outcome, r.target_id) for r in rows] == [(AuditOutcome.SUCCESS, str(target.id))]


def test_a_reactivation_racing_an_erasure_never_leaves_an_erased_account_active(factory) -> None:
    """AC 3: the erasure holds the account row after locking it; the reactivation starts then.
    Without the row lock the reactivation reads the committed DEACTIVATED state, waits at its
    UPDATE for the erasure's commit and overwrites DELETED with ACTIVE; with it the reactivation
    waits at its read, finds DELETED and is refused."""
    sysadmin = _account(factory, UserType.SYSADMIN, AccountStatus.ACTIVE)
    target = _account(factory, UserType.PATIENT, AccountStatus.DEACTIVATED)
    locked = threading.Event()
    results: dict[str, object] = {}

    class _Slow(AccountRepository):
        """The erasure pauses after it locked the row, before it changes and commits."""

        def get_by_id_for_update(self, id):
            account = super().get_by_id_for_update(id)
            locked.set()
            time.sleep(1.5)
            return account

    def services(session):
        audit = AuditService(AuditRepository(session))
        authz = AuthorizationService(ConsentService(ConsentRepository(session), audit), audit)
        return audit, authz, SessionService(fakeredis.FakeRedis())

    def erase() -> None:
        with factory() as session, patch("app.workers.email_tasks.send_erasure_code_email.delay"):
            audit, authz, sessions = services(session)
            ErasureService(
                _Slow(session),
                AnonymizedDatasetRepository(session),
                sessions,
                PasswordService(PasswordHistoryRepository(session)),
                audit,
                authz,
                ErasureRepository(session),
            ).delete(sysadmin, target.id)
            session.commit()
            results["erase"] = "done"

    def reactivate() -> None:
        locked.wait(10)
        with factory() as session:
            try:
                audit, authz, sessions = services(session)
                LifecycleService(AccountRepository(session), sessions, audit, authz).reactivate(
                    sysadmin, target.id
                )
                session.commit()
                results["reactivate"] = "done"
            except AccountNotDeactivatedProblem:
                session.rollback()
                results["reactivate"] = "refused"

    threads = [threading.Thread(target=erase), threading.Thread(target=reactivate)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)

    assert results == {"erase": "done", "reactivate": "refused"}
    with factory() as s:
        assert s.get(Account, target.id).status == AccountStatus.DELETED


@pytest.mark.parametrize(
    "status", [AccountStatus.DELETED, AccountStatus.INACTIVE, AccountStatus.DEACTIVATED]
)
def test_deactivation_of_any_non_active_account_is_refused_and_changes_nothing(
    factory, sessions, monkeypatch, status
) -> None:
    """TASK-264 round 2 (SR-034 AC 1, 1.6): only an ACTIVE account is deactivated. The refusal is
    a 409 of its own type, the account is untouched, one FAILURE row holds the id only; so
    deactivate then reactivate cannot take a DELETED or INACTIVE account to ACTIVE."""
    sysadmin = _account(factory, UserType.SYSADMIN, AccountStatus.ACTIVE)
    target = _account(factory, UserType.PATIENT, status)
    before = _snapshot(factory, target)
    client = _client(monkeypatch, sysadmin, sessions)

    response = _deactivate(client, target)

    assert response.status_code == 409
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["type"].endswith(_NOT_ACTIVE_SLUG)
    assert target.email not in response.text
    assert _snapshot(factory, target) == before
    with factory() as s:
        rows = list(
            s.execute(select(AuditLog).where(AuditLog.action == "ACCOUNT_DEACTIVATED")).scalars()
        )
    assert [(r.outcome, r.target_type, r.target_id, r.actor_id) for r in rows] == [
        (AuditOutcome.FAILURE, "account", str(target.id), sysadmin.id)
    ]
    columns = AuditLog.__table__.columns
    assert target.email not in repr([getattr(r, c.name) for r in rows for c in columns])

    # the second call of the two-call path is refused too (DELETED, INACTIVE) or is the plain
    # reactivation of a deactivated account
    again, _ = _reactivate(client, target)
    assert again.status_code == (204 if status == AccountStatus.DEACTIVATED else 409)
    assert (_snapshot(factory, target)["status"] == AccountStatus.ACTIVE) is (
        status == AccountStatus.DEACTIVATED
    )


def test_a_deactivation_racing_an_erasure_leaves_the_account_deleted(factory) -> None:
    """The erasure holds the account row after locking it; the deactivation starts then. Without
    the row lock the deactivation reads the committed ACTIVE state and overwrites DELETED with
    DEACTIVATED; with it the deactivation waits, finds DELETED and is refused."""
    sysadmin = _account(factory, UserType.SYSADMIN, AccountStatus.ACTIVE)
    target = _account(factory, UserType.PATIENT, AccountStatus.ACTIVE)
    locked = threading.Event()
    results: dict[str, object] = {}

    class _Slow(AccountRepository):
        def get_by_id_for_update(self, id):
            account = super().get_by_id_for_update(id)
            locked.set()
            time.sleep(1.5)
            return account

    def services(session):
        audit = AuditService(AuditRepository(session))
        authz = AuthorizationService(ConsentService(ConsentRepository(session), audit), audit)
        return audit, authz, SessionService(fakeredis.FakeRedis())

    def erase() -> None:
        with factory() as session, patch("app.workers.email_tasks.send_erasure_code_email.delay"):
            audit, authz, sessions = services(session)
            ErasureService(
                _Slow(session),
                AnonymizedDatasetRepository(session),
                sessions,
                PasswordService(PasswordHistoryRepository(session)),
                audit,
                authz,
                ErasureRepository(session),
            ).delete(sysadmin, target.id)
            session.commit()
            results["erase"] = "done"

    def deactivate() -> None:
        locked.wait(10)
        with factory() as session, patch("app.workers.session_tasks.propagate_session_kill.delay"):
            try:
                audit, authz, sessions = services(session)
                LifecycleService(AccountRepository(session), sessions, audit, authz).deactivate(
                    sysadmin, target.id
                )
                session.commit()
                results["deactivate"] = "done"
            except AccountNotActiveProblem:
                session.rollback()
                results["deactivate"] = "refused"

    threads = [threading.Thread(target=erase), threading.Thread(target=deactivate)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)

    assert results == {"erase": "done", "deactivate": "refused"}
    with factory() as s:
        assert s.get(Account, target.id).status == AccountStatus.DELETED
