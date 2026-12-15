"""TASK-261 (CR-012 D-13): the last active system administrator cannot be deactivated or erased.

SR-034 AC 9, TS-003. Requests go through ``create_app()`` with the real ``get_db`` against a
PostgreSQL container. The concurrency test drives the two services on two connections and
two threads: it fails when the advisory lock is taken out (see the TS).
"""

from __future__ import annotations

import threading
import time
import uuid
from collections.abc import Iterator
from unittest.mock import patch

import fakeredis
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_current_user, get_session_service
from app.api.errors import LastActiveSystemAdministratorProblem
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

_SLUG = "/last-active-system-administrator"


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


def _account(factory, user_type: UserType, status: AccountStatus = AccountStatus.ACTIVE) -> Account:
    acct = Account(
        email=f"{uuid.uuid4().hex}@example.com",
        password_hash=PasswordService().hash("Correct-Horse-Battery-9!"),
        user_type=user_type,
        status=status,
    )
    with factory() as s:
        s.add(acct)
        s.commit()
        s.refresh(acct)
        s.expunge(acct)
    return acct


def _status(factory, account: Account) -> AccountStatus:
    with factory() as s:
        return s.get(Account, account.id).status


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


def _deactivate(client: TestClient, target: Account):
    with patch("app.workers.session_tasks.propagate_session_kill.delay"):
        return client.post(f"/api/v1/accounts/{target.id}/deactivate")


def _erase(client: TestClient, target: Account):
    with patch("app.workers.email_tasks.send_erasure_code_email.delay") as delay:
        response = client.request(
            "DELETE",
            f"/api/v1/accounts/{target.id}",
            json={
                "confirmEmail": target.email,
                "confirmAccountType": target.user_type.value,
            },
        )
    return response, delay


def _failure_rows(factory) -> list[AuditLog]:
    with factory() as s:
        return list(
            s.execute(select(AuditLog).where(AuditLog.outcome == AuditOutcome.FAILURE)).scalars()
        )


@pytest.fixture
def sessions() -> SessionService:
    return SessionService(fakeredis.FakeRedis())


def test_the_only_active_sysadmin_cannot_erase_itself(factory, sessions, monkeypatch) -> None:
    """AC 1 and AC 4: 409 with its own type; nothing changes; one FAILURE row, id only."""
    only = _account(factory, UserType.SYSADMIN)
    live = sessions.create_session(only).session
    client = _client(monkeypatch, only, sessions)

    response, delay = _erase(client, only)

    assert response.status_code == 409
    assert response.headers["content-type"].startswith("application/problem+json")
    body = response.json()
    assert body["type"].endswith(_SLUG)
    assert body["errors"][0]["rule"] == "last-active-system-administrator"
    assert only.email not in response.text
    delay.assert_not_called()
    with factory() as s:
        account = s.get(Account, only.id)
        assert account.status == AccountStatus.ACTIVE
        assert account.email == only.email and account.password_hash is not None
        assert s.execute(select(AnonymizedDataset)).scalars().all() == []
        assert s.execute(select(PendingObjectDeletion)).scalars().all() == []
        done = select(AuditLog.action).where(AuditLog.outcome == AuditOutcome.SUCCESS)
        assert not set(s.execute(done).scalars()) & {"ACCOUNT_DELETED", "DATA_ANONYMIZED"}
    assert sessions._redis.exists(f"session:{live.session_id}")
    rows = _failure_rows(factory)
    assert len(rows) == 1
    row = rows[0]
    assert (row.action, row.target_type, row.target_id) == (
        "ACCOUNT_DELETED",
        "account",
        str(only.id),
    )
    assert row.actor_id == only.id
    assert only.email not in repr([getattr(row, c.name) for c in AuditLog.__table__.columns])


def test_the_only_active_sysadmin_cannot_be_deactivated_by_a_stale_actor(
    factory, sessions, monkeypatch
) -> None:
    """AC 4: the deactivation path refuses too; it changes nothing and writes one FAILURE row."""
    only = _account(factory, UserType.SYSADMIN)
    other = _account(factory, UserType.SYSADMIN, AccountStatus.DEACTIVATED)  # still holds a session
    live = sessions.create_session(only).session
    client = _client(monkeypatch, other, sessions)

    response = _deactivate(client, only)

    assert response.status_code == 409 and response.json()["type"].endswith(_SLUG)
    assert _status(factory, only) == AccountStatus.ACTIVE
    assert sessions._redis.exists(f"session:{live.session_id}")
    rows = _failure_rows(factory)
    assert [(r.action, r.target_id, r.actor_id) for r in rows] == [
        ("ACCOUNT_DEACTIVATED", str(only.id), other.id)
    ]
    with factory() as s:
        assert "ACCOUNT_DEACTIVATED" not in {
            r.action for r in s.execute(select(AuditLog)).scalars() if r.outcome.name == "SUCCESS"
        }


def test_with_two_active_sysadmins_one_can_go_and_then_the_other_cannot(
    factory, sessions, monkeypatch
) -> None:
    """AC 2, for deactivation and for erasure."""
    first = _account(factory, UserType.SYSADMIN)
    second = _account(factory, UserType.SYSADMIN)
    third = _account(factory, UserType.SYSADMIN)

    # deactivation: the third and then the second go; the first is then the last one, and the
    # second (a stale actor) cannot remove it
    assert _deactivate(_client(monkeypatch, first, sessions), third).status_code == 204
    assert _status(factory, third) == AccountStatus.DEACTIVATED
    assert _deactivate(_client(monkeypatch, first, sessions), second).status_code == 204
    assert _deactivate(_client(monkeypatch, second, sessions), first).status_code == 409
    assert _status(factory, first) == AccountStatus.ACTIVE

    # erasure: reactivate the second, then erase it, and the first cannot erase itself
    with factory() as s:
        s.get(Account, second.id).status = AccountStatus.ACTIVE
        s.commit()
    response, delay = _erase(_client(monkeypatch, first, sessions), second)
    assert response.status_code == 200
    delay.assert_called_once()
    assert _status(factory, second) == AccountStatus.DELETED
    response, delay = _erase(_client(monkeypatch, first, sessions), first)
    assert response.status_code == 409
    delay.assert_not_called()
    assert _status(factory, first) == AccountStatus.ACTIVE


def test_only_active_administrators_count(factory, sessions, monkeypatch) -> None:
    """A pending administrator does not count as active; removing a deactivated, pending or erased
    one removes no active administrator, so it is allowed."""
    active = _account(factory, UserType.SYSADMIN)
    pending = _account(factory, UserType.SYSADMIN, AccountStatus.INACTIVE)
    deactivated = _account(factory, UserType.SYSADMIN, AccountStatus.DEACTIVATED)
    client = _client(monkeypatch, active, sessions)

    # the pending one does not make a second active administrator
    assert _deactivate(_client(monkeypatch, pending, sessions), active).status_code == 409
    assert _erase(_client(monkeypatch, pending, sessions), active)[0].status_code == 409
    assert _status(factory, active) == AccountStatus.ACTIVE

    # none of these removes an active administrator; a deactivation of a non-active account is
    # refused for that reason (TASK-264, account-not-active), not by the last-administrator rule
    assert _deactivate(client, deactivated).status_code == 409
    assert _deactivate(client, pending).status_code == 409
    assert _erase(client, deactivated)[0].status_code == 200
    assert _erase(client, pending)[0].status_code == 200
    assert _status(factory, active) == AccountStatus.ACTIVE
    assert len(_failure_rows(factory)) == 4


def test_other_account_types_are_unaffected_and_take_no_lock(
    factory, sessions, monkeypatch
) -> None:
    """AC 5: with one active system administrator, a patient and a doctor can still be
    deactivated and erased; the advisory lock is not taken."""
    sysadmin = _account(factory, UserType.SYSADMIN)
    patient = _account(factory, UserType.PATIENT)
    doctor = _account(factory, UserType.DOCTOR)
    client = _client(monkeypatch, sysadmin, sessions)

    with patch.object(AccountRepository, "lock_sysadmin_removals", autospec=True) as lock:
        assert _deactivate(client, patient).status_code == 204
        assert _erase(client, doctor)[0].status_code == 200
        assert _erase(client, patient)[0].status_code == 200
    lock.assert_not_called()
    assert _failure_rows(factory) == []


def test_the_delete_confirmation_built_from_the_account_list_is_accepted(
    factory, sessions, monkeypatch
) -> None:
    """TASK-262 AC 4 (PRB-111): the body the web app builds from a listed row erases the account;
    a DELETE without a body is refused as a validation error and changes nothing."""
    sysadmin = _account(factory, UserType.SYSADMIN)
    patient = _account(factory, UserType.PATIENT)
    client = _client(monkeypatch, sysadmin, sessions)

    listed = client.get("/api/v1/accounts")
    assert listed.status_code == 200
    row = next(r for r in listed.json()["items"] if r["id"] == str(patient.id))

    with patch("app.workers.email_tasks.send_erasure_code_email.delay"):
        refused = client.request("DELETE", f"/api/v1/accounts/{patient.id}")
        assert refused.status_code == 400
        assert refused.json()["type"].endswith("/validation-error")
        assert _status(factory, patient) == AccountStatus.ACTIVE

        response = client.request(
            "DELETE",
            f"/api/v1/accounts/{patient.id}",
            json={"confirmEmail": row["email"], "confirmAccountType": row["userType"]},
        )

    assert response.status_code == 200
    with factory() as s:
        assert s.get(Account, patient.id).status == AccountStatus.DELETED
        assert len(s.execute(select(AnonymizedDataset)).scalars().all()) == 1


def test_two_administrators_removing_each_other_at_once_leave_one_active(factory) -> None:
    """AC 3: A deactivates B while B deactivates A, on two connections. The first holds its
    transaction open after its check; the second starts then. Without the advisory lock the
    second sees both as active and both succeed (zero active); with it the second waits for the
    first's commit and is refused."""
    a = _account(factory, UserType.SYSADMIN)
    b = _account(factory, UserType.SYSADMIN)
    checked = threading.Event()
    results: dict[str, object] = {}

    class _Slow(AccountRepository):
        """The first transaction pauses after its check, before it changes and commits."""

        def active_sysadmin_ids(self):
            ids = super().active_sysadmin_ids()
            checked.set()
            time.sleep(1.0)
            return ids

    def run(name: str, actor: Account, target: Account, repo_cls) -> None:
        with factory() as session, patch("app.workers.session_tasks.propagate_session_kill.delay"):
            try:
                repo = repo_cls(session)
                audit = AuditService(AuditRepository(session))
                authz = AuthorizationService(
                    ConsentService(ConsentRepository(session), audit), audit
                )
                svc = LifecycleService(repo, SessionService(fakeredis.FakeRedis()), audit, authz)
                svc.deactivate(actor, target.id)
                session.commit()
                results[name] = "done"
            except LastActiveSystemAdministratorProblem:
                session.rollback()
                results[name] = "refused"

    first = threading.Thread(target=run, args=("a", a, b, _Slow))
    second = threading.Thread(target=lambda: (checked.wait(10), run("b", b, a, AccountRepository)))
    first.start()
    second.start()
    first.join(30)
    second.join(30)

    assert results == {"a": "done", "b": "refused"}
    with factory() as s:
        active = (
            s.execute(
                select(Account.id).where(
                    Account.user_type == UserType.SYSADMIN, Account.status == AccountStatus.ACTIVE
                )
            )
            .scalars()
            .all()
        )
    assert active == [a.id]


def test_deactivating_one_while_the_other_erases_it_leaves_one_active(factory, monkeypatch) -> None:
    """AC 3, mixed paths: A deactivates B while B erases A. Both routes share the lock."""
    a = _account(factory, UserType.SYSADMIN)
    b = _account(factory, UserType.SYSADMIN)
    checked = threading.Event()
    results: dict[str, object] = {}

    class _Slow(AccountRepository):
        def active_sysadmin_ids(self):
            ids = super().active_sysadmin_ids()
            checked.set()
            time.sleep(1.0)
            return ids

    def services(session):
        audit = AuditService(AuditRepository(session))
        authz = AuthorizationService(ConsentService(ConsentRepository(session), audit), audit)
        sessions = SessionService(fakeredis.FakeRedis())
        return audit, authz, sessions

    def deactivate() -> None:
        with factory() as session, patch("app.workers.session_tasks.propagate_session_kill.delay"):
            try:
                audit, authz, sessions = services(session)
                LifecycleService(_Slow(session), sessions, audit, authz).deactivate(a, b.id)
                session.commit()
                results["deactivate"] = "done"
            except LastActiveSystemAdministratorProblem:
                session.rollback()
                results["deactivate"] = "refused"

    def erase() -> None:
        checked.wait(10)
        with factory() as session, patch("app.workers.email_tasks.send_erasure_code_email.delay"):
            try:
                audit, authz, sessions = services(session)
                ErasureService(
                    AccountRepository(session),
                    AnonymizedDatasetRepository(session),
                    sessions,
                    PasswordService(PasswordHistoryRepository(session)),
                    audit,
                    authz,
                    ErasureRepository(session),
                ).delete(b, a.id)
                session.commit()
                results["erase"] = "done"
            except LastActiveSystemAdministratorProblem:
                session.rollback()
                results["erase"] = "refused"

    threads = [threading.Thread(target=deactivate), threading.Thread(target=erase)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)

    assert results == {"deactivate": "done", "erase": "refused"}
    assert _status(factory, a) == AccountStatus.ACTIVE
    assert _status(factory, b) == AccountStatus.DEACTIVATED
