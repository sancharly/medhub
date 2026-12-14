"""TASK-265 (PRB-113, ADR-0028, CR-012): best-effort mail is queued only after the request commits.

SR-033 AC 1 and AC 7, SR-035 AC 2 and AC 3 (TS-003, TS-006, TS-017). Requests go through
``create_app()`` with the real ``get_db`` (ADR-0023) against a PostgreSQL container. The task's
``delay`` is replaced by a function that reads the row through a separate connection at the moment
of the call, as a worker does: before the fix the row is not there yet.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_current_user
from app.audit.service import AuditService
from app.auth.password import PasswordService
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.appointment import Appointment
from app.db.models.audit import AuditLog
from app.db.models.base import Base
from app.main import create_app
from postgres_image import POSTGRES_IMAGE

ACTIVATION = "app.workers.email_tasks.send_activation_email.delay"
APPOINTMENT = "app.workers.email_tasks.send_appointment_notification.delay"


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
        for model in (Appointment, AuditLog, Account):
            s.execute(delete(model))
        s.commit()


def _account(
    factory, user_type: UserType, status: AccountStatus = AccountStatus.ACTIVE, **extra: object
) -> Account:
    acct = Account(
        email=f"{uuid.uuid4().hex}@example.com",
        password_hash=PasswordService().hash("Correct-Horse-Battery-9!"),
        user_type=user_type,
        status=status,
        **extra,
    )
    with factory() as s:
        s.add(acct)
        s.commit()
        s.refresh(acct)
        s.expunge(acct)
    return acct


@pytest.fixture
def world(factory, monkeypatch):
    # Same Celery app set-up as tests/api/test_erasure_rollback.py (PRB-085).
    from celery import _state as celery_state  # noqa: PLC0415

    monkeypatch.setattr(celery_state._tls, "current_app", None, raising=False)
    from app.workers.celery_app import celery_app  # noqa: PLC0415 — reads settings on import

    celery_app.set_default()
    celery_app.set_current()

    admin = _account(factory, UserType.SYSADMIN)
    application = create_app()
    application.dependency_overrides[get_current_user] = lambda: admin
    client = TestClient(application, raise_server_exceptions=False)
    client.cookies.set("medhub_csrf", "tok")
    client.headers["X-CSRF-Token"] = "tok"
    return client, admin


class _WorkerView:
    """A ``delay`` stand-in that does what a worker does first: read the row on its own connection.

    ``ready`` narrows what must be committed: the resend's account exists already, its new token
    must be stored.
    """

    def __init__(self, pg_engine, model: type, *ready: object) -> None:
        self._engine = pg_engine
        self._model = model
        self._ready = ready
        self.calls: list[tuple[tuple, bool]] = []

    def __call__(self, *args: object) -> None:
        with self._engine.connect() as conn:
            row = conn.execute(
                select(self._model.id).where(
                    self._model.id == uuid.UUID(str(args[0])), *self._ready
                )
            ).first()
        self.calls.append((args, row is not None))


def _create_account(client: TestClient):
    return client.post(
        "/api/v1/accounts",
        json={"email": f"{uuid.uuid4().hex}@example.com", "userType": "PATIENT"},
    )


def _create_appointment(client: TestClient, doctor: Account, patient: Account):
    when = (datetime.now(UTC) + timedelta(days=3)).isoformat()
    return client.post(
        "/api/v1/appointments",
        json={"doctorId": str(doctor.id), "patientId": str(patient.id), "scheduledAt": when},
    )


# --- AC 1: the worker finds the row -------------------------------------------------------------


def test_the_worker_finds_the_account_when_it_is_created(pg_engine, world) -> None:
    client, _ = world
    view = _WorkerView(pg_engine, Account)
    with patch(ACTIVATION, side_effect=view):
        response = _create_account(client)
    assert response.status_code == 201
    assert len(view.calls) == 1
    args, visible = view.calls[0]
    assert args[0] == response.json()["id"]
    assert visible, "the task was queued before the account was committed (PRB-113)"


def test_the_worker_finds_the_account_when_the_activation_is_resent(
    factory, pg_engine, world
) -> None:
    client, _ = world
    target = _account(factory, UserType.PATIENT, status=AccountStatus.INACTIVE)
    view = _WorkerView(pg_engine, Account, Account.activation_token_hash.is_not(None))
    with patch(ACTIVATION, side_effect=view):
        response = client.post(f"/api/v1/accounts/{target.id}/resend-activation")
    assert response.status_code == 202
    assert len(view.calls) == 1
    assert view.calls[0][1], "the resend was queued before its token was committed (PRB-113)"
    with factory() as check:
        assert check.get(Account, target.id).activation_token_hash is not None


def test_the_worker_finds_the_appointment_when_it_is_created(factory, pg_engine, world) -> None:
    client, _ = world
    doctor = _account(factory, UserType.DOCTOR)
    patient = _account(factory, UserType.PATIENT)
    view = _WorkerView(pg_engine, Appointment)
    with patch(APPOINTMENT, side_effect=view):
        response = _create_appointment(client, doctor, patient)
    assert response.status_code == 201
    assert len(view.calls) == 1
    args, visible = view.calls[0]
    assert args == (response.json()["id"],)
    assert visible, "the task was queued before the appointment was committed (PRB-113)"


# --- AC 2: a rolled-back request queues nothing -------------------------------------------------


def _fail_audit_of(*actions: str):
    """Make ``AuditService.record`` raise for the given actions: a failure after the call site."""
    real = AuditService.record

    def _record(self, *args, **kwargs):
        if str(kwargs.get("action")) in actions:
            raise RuntimeError("forced failure after the mail call site")
        return real(self, *args, **kwargs)

    return patch.object(AuditService, "record", _record)


def test_a_resend_that_rolls_back_queues_nothing(factory, world) -> None:
    client, _ = world
    target = _account(factory, UserType.PATIENT, status=AccountStatus.INACTIVE)
    with (
        patch(ACTIVATION) as delay,
        _fail_audit_of("ACTIVATION_LINK_RESENT", "AuditAction.ACTIVATION_LINK_RESENT"),
    ):
        response = client.post(f"/api/v1/accounts/{target.id}/resend-activation")
    assert response.status_code == 500
    delay.assert_not_called()
    with factory() as check:
        assert check.get(Account, target.id).activation_token_hash is None


def test_an_appointment_that_rolls_back_queues_nothing(factory, world) -> None:
    client, _ = world
    doctor = _account(factory, UserType.DOCTOR)
    patient = _account(factory, UserType.PATIENT)
    with (
        patch(APPOINTMENT) as delay,
        _fail_audit_of("APPOINTMENT_CREATE", "AuditAction.APPOINTMENT_CREATE"),
    ):
        response = _create_appointment(client, doctor, patient)
    assert response.status_code == 500
    delay.assert_not_called()
    with factory() as check:
        assert check.execute(select(Appointment)).scalars().all() == []


def test_an_account_whose_response_fails_queues_nothing(factory, world) -> None:
    client, _ = world
    with (
        patch(ACTIVATION) as delay,
        patch(
            "app.api.routers.accounts.AccountResponse.model_validate",
            side_effect=RuntimeError("forced failure after the mail call site"),
        ),
    ):
        response = _create_account(client)
    assert response.status_code == 500
    delay.assert_not_called()
    with factory() as check:
        assert (
            check.execute(select(Account).where(Account.user_type == UserType.PATIENT)).all() == []
        )


# --- AC 2: a broker that refuses inside the hook ------------------------------------------------

_BROKER_DOWN = RuntimeError("redis://:hunter2@broker:6379/0 unreachable")


def _one_warning(caplog: pytest.LogCaptureFixture, identifier: str, *private: str) -> None:
    records = [r for r in caplog.records if r.name == "app.workers.dispatch"]
    assert len(records) == 1
    assert records[0].levelno == logging.WARNING
    assert identifier in records[0].getMessage()
    assert records[0].exc_info is None
    for text in ("hunter2", *private):
        assert text not in caplog.text


def test_a_broker_that_refuses_leaves_the_account_created(
    factory, world, caplog, monkeypatch
) -> None:
    monkeypatch.setattr(logging.getLogger("app.workers.dispatch"), "disabled", False)
    client, _ = world
    email = f"{uuid.uuid4().hex}@example.com"
    with (
        patch(ACTIVATION, side_effect=_BROKER_DOWN),
        caplog.at_level(logging.WARNING, logger="app.workers.dispatch"),
    ):
        response = client.post("/api/v1/accounts", json={"email": email, "userType": "PATIENT"})
    assert response.status_code == 201
    with factory() as check:
        account = check.execute(select(Account).where(Account.email == email)).scalar_one()
    _one_warning(caplog, str(account.id), email, account.activation_token_hash or "-")


def test_a_broker_that_refuses_leaves_the_resend_accepted(
    factory, world, caplog, monkeypatch
) -> None:
    monkeypatch.setattr(logging.getLogger("app.workers.dispatch"), "disabled", False)
    client, _ = world
    target = _account(factory, UserType.PATIENT, status=AccountStatus.INACTIVE)
    with (
        patch(ACTIVATION, side_effect=_BROKER_DOWN),
        caplog.at_level(logging.WARNING, logger="app.workers.dispatch"),
    ):
        response = client.post(f"/api/v1/accounts/{target.id}/resend-activation")
    assert response.status_code == 202
    _one_warning(caplog, str(target.id), target.email)


def test_a_broker_that_refuses_leaves_the_appointment_created(
    factory, world, caplog, monkeypatch
) -> None:
    monkeypatch.setattr(logging.getLogger("app.workers.dispatch"), "disabled", False)
    client, _ = world
    doctor = _account(factory, UserType.DOCTOR)
    patient = _account(factory, UserType.PATIENT)
    with (
        patch(APPOINTMENT, side_effect=_BROKER_DOWN),
        caplog.at_level(logging.WARNING, logger="app.workers.dispatch"),
    ):
        response = _create_appointment(client, doctor, patient)
    assert response.status_code == 201
    _one_warning(caplog, response.json()["id"], doctor.email, patient.email)
