"""TC-009.4..8 (real DB): failure and refusal audit events survive the error response.

Each test sends the request through ``create_app()`` with the real ``get_db`` (rolls back on any
exception) against a PostgreSQL container, receives the error status, then looks for the row on a
separate session (PRB-052, SR-023 AC 1 and AC 2, ADR-0016). Independent rows commit outside any
test transaction, so every test deletes the ``audit_log`` and ``account`` rows it created.
"""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import Iterator
from unittest.mock import MagicMock

import fakeredis
import pytest
from fastapi import Depends
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_current_user, get_redis, get_session, get_session_service
from app.api.errors import AuthorizationError
from app.api.routers.attachments import _get_attachment_service
from app.attachments.service import AttachmentService
from app.audit.actions import AuditAction
from app.audit.service import AuditService
from app.auth.password import PasswordService
from app.authz.service import AuthorizationService
from app.db import roles
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.attachment import Attachment
from app.db.models.audit import AuditLog, AuditOutcome
from app.db.models.base import Base
from app.db.models.group import Group
from app.db.repositories.audit_repo import AuditRepository
from app.db.repositories.session import DbSession, get_db
from app.main import create_app
from postgres_image import POSTGRES_IMAGE

_PASSWORD = "Correct-Horse-Battery-9!"


@pytest.fixture(scope="module")
def pg_engine():
    with PostgresContainer(POSTGRES_IMAGE) as container:
        engine = create_engine(container.get_connection_url())
        Base.metadata.create_all(engine)
        yield engine
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture(scope="module")
def runtime_engine(pg_engine):
    """The engine the application runs on: the runtime role of ADR-0017 (TASK-190, AC 2).

    ``pg_engine`` stays the owner connection, used for set-up, read-back and clean-up (the
    runtime role cannot delete ``audit_log`` rows).
    """
    roles.apply(pg_engine, "medhub_app", "runtime-pw-4k9x2m7q")
    engine = create_engine(pg_engine.url.set(username="medhub_app", password="runtime-pw-4k9x2m7q"))
    yield engine
    engine.dispose()


@pytest.fixture
def factory(pg_engine, runtime_engine, monkeypatch) -> Iterator[sessionmaker[Session]]:
    monkeypatch.setattr("app.db.repositories.session.get_engine", lambda: runtime_engine)
    maker = sessionmaker(bind=pg_engine)
    yield maker
    # ``maker`` is bound to the owner connection: the runtime role cannot delete audit rows.
    with maker() as s:
        s.execute(delete(AuditLog))
        s.execute(delete(Account))
        s.execute(delete(Group))
        s.commit()


@pytest.fixture
def app_(factory):
    application = create_app()
    redis = fakeredis.FakeRedis()
    application.dependency_overrides[get_redis] = lambda: redis
    return application


def _client(application) -> TestClient:
    return TestClient(application, raise_server_exceptions=False)


def _rows(factory, **filters) -> list[AuditLog]:
    with factory() as check:
        stmt = select(AuditLog)
        for col, val in filters.items():
            stmt = stmt.where(getattr(AuditLog, col) == val)
        return list(check.execute(stmt).scalars().all())


def _make_account(
    factory,
    *,
    status: AccountStatus = AccountStatus.ACTIVE,
    user_type: UserType = UserType.DOCTOR,
    token: str | None = None,
) -> Account:
    acct = Account(
        email=f"{uuid.uuid4().hex}@example.com",
        password_hash=PasswordService().hash(_PASSWORD),
        user_type=user_type,
        status=status,
    )
    if token is not None:
        from datetime import UTC, datetime, timedelta  # noqa: PLC0415

        acct.activation_token_hash = hashlib.sha256(token.encode()).hexdigest()
        acct.activation_token_expires_at = datetime.now(UTC) + timedelta(hours=1)
    with factory() as s:
        s.add(acct)
        s.commit()
        s.refresh(acct)
        s.expunge(acct)
    return acct


# --- TC-009.4: AUTHZ_DENIED persists after 403 ---------------------------------------------


def test_authz_denied_persists_after_403(app_, factory) -> None:
    actor = MagicMock(spec=Account)
    actor.id = uuid.uuid4()
    actor.user_type = UserType.PATIENT
    actor.status = AccountStatus.ACTIVE
    other_patient = uuid.uuid4()
    attachment = Attachment(
        id=uuid.uuid4(),
        clinical_entry_id=uuid.uuid4(),
        patient_id=other_patient,
        filename="a.pdf",
        content_type="application/pdf",
        size=8,
        storage_key="attachments/a.pdf",
        checksum=hashlib.sha256(b"x").hexdigest(),
    )

    def _dep(db: DbSession) -> AttachmentService:
        audit = AuditService(AuditRepository(db))
        repo = MagicMock()
        repo.get.return_value = attachment
        return AttachmentService(
            repo, MagicMock(), audit, AuthorizationService(MagicMock(), audit), MagicMock()
        )

    app_.dependency_overrides[get_current_user] = lambda: actor
    app_.dependency_overrides[_get_attachment_service] = _dep

    resp = _client(app_).get(f"/api/v1/attachments/{attachment.id}")

    assert resp.status_code == 403
    rows = _rows(factory, actor_id=actor.id)
    assert [(r.action, r.outcome) for r in rows] == [
        (AuditAction.AUTHZ_DENIED, AuditOutcome.FAILURE)
    ]
    assert rows[0].target_id == str(other_patient)


# --- TC-009.5: LOGIN_FAILURE (3 branches) and ACCOUNT_LOCKOUT persist after 401 -------------


def _login(application, email: str, password: str):
    return _client(application).post(
        "/api/v1/auth/login", json={"email": email, "password": password}
    )


def test_login_failure_unknown_email_persists_after_401(app_, factory) -> None:
    resp = _login(app_, "nobody@example.com", _PASSWORD)

    assert resp.status_code == 401
    rows = _rows(factory, action=AuditAction.LOGIN_FAILURE)
    assert len(rows) == 1
    assert rows[0].outcome == AuditOutcome.FAILURE
    assert rows[0].actor_id is None


def test_login_failure_wrong_password_persists_after_401(app_, factory) -> None:
    acct = _make_account(factory)

    resp = _login(app_, acct.email, "wrong-password")

    assert resp.status_code == 401
    rows = _rows(factory, action=AuditAction.LOGIN_FAILURE)
    assert [(r.actor_id, r.outcome) for r in rows] == [(acct.id, AuditOutcome.FAILURE)]


def test_login_failure_inactive_account_persists_after_401(app_, factory) -> None:
    acct = _make_account(factory, status=AccountStatus.INACTIVE)

    resp = _login(app_, acct.email, _PASSWORD)

    assert resp.status_code == 401
    rows = _rows(factory, action=AuditAction.LOGIN_FAILURE)
    assert [(r.actor_id, r.outcome) for r in rows] == [(acct.id, AuditOutcome.FAILURE)]


def test_login_failure_locked_account_and_lockout_persist_after_401(app_, factory) -> None:
    acct = _make_account(factory)

    for _ in range(5):
        assert _login(app_, acct.email, "wrong-password").status_code == 401
    lockout = _rows(factory, action=AuditAction.ACCOUNT_LOCKOUT)
    assert [(r.target_id, r.outcome) for r in lockout] == [(str(acct.id), AuditOutcome.SUCCESS)]

    # Locked branch: even the correct password is refused and the refusal is recorded.
    assert _login(app_, acct.email, _PASSWORD).status_code == 401
    failures = _rows(factory, action=AuditAction.LOGIN_FAILURE)
    assert len(failures) == 6
    assert all(r.actor_id == acct.id and r.outcome == AuditOutcome.FAILURE for r in failures)


# --- TC-009.6: ACTIVATION_FAILED persists after 401 -----------------------------------------


def test_activation_failed_persists_after_401(app_, factory) -> None:
    acct = _make_account(factory, status=AccountStatus.INACTIVE, token="right-token")

    resp = _client(app_).post(
        "/api/v1/activation/wrong-token",
        json={"accountId": str(acct.id), "password": _PASSWORD, "confirmPassword": _PASSWORD},
    )

    assert resp.status_code == 401
    rows = _rows(factory, action=AuditAction.ACTIVATION_FAILED)
    assert [(r.target_id, r.outcome) for r in rows] == [(str(acct.id), AuditOutcome.FAILURE)]


# --- TC-009.15: PASSWORD_CHANGE_FAILED persists after the 400 (TASK-260, SR-023 AC 1) --------


def test_wrong_current_password_leaves_one_committed_failure_row_per_attempt(app_, factory) -> None:
    acct = _make_account(factory)
    app_.dependency_overrides[get_current_user] = lambda: acct
    app_.dependency_overrides[get_session] = lambda: MagicMock()
    app_.dependency_overrides[get_session_service] = lambda: MagicMock()
    client = _client(app_)
    client.cookies.set("medhub_csrf", "token123")
    attempts = 3
    wrong = "Wrong-Current-Pass-1!"
    for _ in range(attempts):
        resp = client.post(
            "/api/v1/auth/password",
            json={
                "currentPassword": wrong,
                "newPassword": "Another-Passw0rd!x",
                "confirmNewPassword": "Another-Passw0rd!x",
            },
            headers={"X-CSRF-Token": "token123"},
        )
        assert resp.status_code == 400
        assert resp.json()["errors"][0]["rule"] == "CURRENT_PASSWORD_INCORRECT"

    rows = _rows(factory, action=AuditAction.PASSWORD_CHANGE_FAILED)
    assert len(rows) == attempts
    for r in rows:
        assert r.actor_id == acct.id
        assert r.outcome == AuditOutcome.FAILURE
        assert r.target_type == "account"
        assert r.target_id == str(acct.id)
        assert r.timestamp is not None
        assert r.ip is not None
        assert wrong not in f"{r.action}{r.target_type}{r.target_id}{r.ip}"
    with factory() as check:
        stored = check.execute(select(Account.password_hash).where(Account.id == acct.id)).scalar()
    assert PasswordService().verify(stored, _PASSWORD)


# --- TC-009.8: atomicity ---------------------------------------------------------------------


def test_failure_row_persists_while_business_row_and_success_event_roll_back(app_, factory) -> None:
    group_name = f"atomic-{uuid.uuid4().hex}"
    actor = uuid.uuid4()

    @app_.get("/__test/atomicity")
    def _route(db: Session = Depends(get_db)) -> None:
        db.add(Group(name=group_name))
        db.flush()
        audit = AuditService(AuditRepository(db))
        audit.record(actor, AuditAction.AUTH_LOGIN, None, None, AuditOutcome.SUCCESS, None)
        audit.record(actor, AuditAction.AUTHZ_DENIED, "account", None, AuditOutcome.FAILURE, None)
        raise AuthorizationError("denied")

    resp = _client(app_).get("/__test/atomicity")

    assert resp.status_code == 403
    with factory() as check:
        assert check.execute(select(Group).where(Group.name == group_name)).first() is None
    rows = _rows(factory, actor_id=actor)
    assert [(r.action, r.outcome) for r in rows] == [
        (AuditAction.AUTHZ_DENIED, AuditOutcome.FAILURE)
    ]


def test_success_events_other_than_the_decision_roll_back_with_the_request(app_, factory) -> None:
    """SR-023 AC 10: only AUTHZ_ALLOWED is independent among the SUCCESS rows."""
    group_name = f"rolled-back-{uuid.uuid4().hex}"
    actor = uuid.uuid4()

    @app_.get("/__test/rollback")
    def _route(db: Session = Depends(get_db)) -> None:
        db.add(Group(name=group_name))
        db.flush()
        audit = AuditService(AuditRepository(db))
        audit.record(actor, AuditAction.AUTHZ_ALLOWED, "account", None, AuditOutcome.SUCCESS, None)
        audit.record(actor, AuditAction.AUTH_LOGIN, None, None, AuditOutcome.SUCCESS, None)
        audit.record(actor, AuditAction.AUTH_LOGOUT, None, None, AuditOutcome.SUCCESS, None)
        raise AuthorizationError("denied")

    assert _client(app_).get("/__test/rollback").status_code == 403

    with factory() as check:
        assert check.execute(select(Group).where(Group.name == group_name)).first() is None
    rows = _rows(factory, actor_id=actor)
    assert [(r.action, r.outcome) for r in rows] == [
        (AuditAction.AUTHZ_ALLOWED, AuditOutcome.SUCCESS)
    ]


# --- PRB-058: the independent row does not need the request pool ------------------------------


def test_failed_login_row_persists_while_the_request_pool_is_held(
    app_, factory, runtime_engine, monkeypatch
) -> None:
    """With every request-pool connection in use, the failure row still commits (PRB-058).

    The request pool holds two connections: the test keeps one, the login request uses the other.
    Before the change the independent row asked the same pool for a third, timed out and was lost.
    """
    small = create_engine(runtime_engine.url, pool_size=2, max_overflow=0, pool_timeout=1)
    monkeypatch.setattr("app.db.repositories.session.get_engine", lambda: small)
    held = small.connect()
    try:
        resp = _login(app_, "nobody@example.com", _PASSWORD)
    finally:
        held.close()
        small.dispose()

    assert resp.status_code == 401
    rows = _rows(factory, action=AuditAction.LOGIN_FAILURE)
    assert [(r.actor_id, r.outcome) for r in rows] == [(None, AuditOutcome.FAILURE)]


# --- A failed independent write still raises (SR-023, ADR-0016) -------------------------------


@pytest.mark.parametrize(
    ("action", "outcome"),
    [
        (AuditAction.AUTHZ_ALLOWED, AuditOutcome.SUCCESS),
        (AuditAction.AUTHZ_DENIED, AuditOutcome.FAILURE),
    ],
)
def test_failed_independent_write_raises(action, outcome) -> None:
    unreachable = create_engine("postgresql+psycopg2://u:p@127.0.0.1:1/none")
    session = Session(bind=unreachable)
    try:
        with pytest.raises(OperationalError):
            AuditService(AuditRepository(session)).record(
                uuid.uuid4(), action, "account", None, outcome, None
            )
    finally:
        session.close()
