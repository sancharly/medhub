"""TC-009.10 (real DB): appointment, module and identity authorization decisions are audited.

Requests go through ``create_app()`` with the real ``get_db`` against a PostgreSQL container
(SR-023 AC 7: actor, action, target, outcome, time and address on every decision, allowed or
denied; SR-005 AC 3; SR-011 AC 4; TASK-187; identity decisions SR-032 AC 1/4/5,
SR-034 AC 1: TASK-188). The proxy is trusted through ``TRUSTED_PROXIES``.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import fakeredis
import pytest
from fastapi import APIRouter
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_current_user, get_redis
from app.api.errors import ValidationProblem
from app.audit.actions import AuditAction
from app.auth.password import PasswordService
from app.authz.module_guard import ModuleAccessGuard
from app.core.config import get_settings
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.appointment import Appointment, AppointmentState
from app.db.models.audit import AuditLog, AuditOutcome
from app.db.models.base import Base
from app.main import create_app
from app.modules.router_registry import RouterRegistry
from postgres_image import POSTGRES_IMAGE

PROXY = "10.0.0.2"
CLIENT = "203.0.113.7"
HEADERS = {"X-Forwarded-For": CLIENT}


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
    monkeypatch.setenv("TRUSTED_PROXIES", PROXY)
    get_settings.cache_clear()
    maker = sessionmaker(bind=pg_engine)
    yield maker
    get_settings.cache_clear()
    with maker() as s:
        s.execute(delete(AuditLog))
        s.execute(delete(Appointment))
        s.execute(delete(Account))
        s.commit()


@pytest.fixture
def app_(factory):
    application = create_app()
    redis = fakeredis.FakeRedis()
    application.dependency_overrides[get_redis] = lambda: redis
    probe = APIRouter()

    @probe.get("/ping")
    def ping() -> dict:
        return {"pong": True}

    @probe.get("/fail")
    def fail() -> dict:
        raise ValidationProblem("handler refuses")

    RouterRegistry(application).mount("probe", probe)
    return application


def _client(application) -> TestClient:
    return TestClient(application, raise_server_exceptions=False, client=(PROXY, 5000))


def _make_account(factory, user_type: UserType) -> Account:
    acct = Account(
        email=f"{uuid.uuid4().hex}@example.com",
        password_hash=PasswordService().hash("Correct-Horse-Battery-9!"),
        user_type=user_type,
        status=AccountStatus.ACTIVE,
    )
    with factory() as s:
        s.add(acct)
        s.commit()
        s.refresh(acct)
        s.expunge(acct)
    return acct


def _make_appointment(factory, doctor: Account, patient: Account) -> Appointment:
    appt = Appointment(
        doctor_id=doctor.id,
        patient_id=patient.id,
        scheduled_at=datetime.now(UTC) + timedelta(days=1),
        state=AppointmentState.PENDING,
    )
    with factory() as s:
        s.add(appt)
        s.commit()
        s.refresh(appt)
        s.expunge(appt)
    return appt


def _rows(factory, **filters) -> list[AuditLog]:
    with factory() as check:
        stmt = select(AuditLog)
        for col, val in filters.items():
            stmt = stmt.where(getattr(AuditLog, col) == val)
        return list(check.execute(stmt).scalars().all())


def _assert_full_row(
    row: AuditLog,
    actor_id: uuid.UUID,
    action: str,
    target_type: str,
    target_id: str,
    outcome: AuditOutcome,
) -> None:
    assert row.actor_id == actor_id
    assert row.action == action
    assert row.target_type == target_type
    assert row.target_id == target_id
    assert row.outcome == outcome
    assert row.timestamp is not None
    assert row.ip == CLIENT


def test_allowed_appointment_list_writes_one_row(app_, factory) -> None:
    # SR-023 AC 7, SR-005 AC 3
    patient = _make_account(factory, UserType.PATIENT)
    app_.dependency_overrides[get_current_user] = lambda: patient

    resp = _client(app_).get("/api/v1/appointments", headers=HEADERS)

    assert resp.status_code == 200
    rows = _rows(factory, actor_id=patient.id)
    assert len(rows) == 1
    _assert_full_row(
        rows[0], patient.id, AuditAction.AUTHZ_ALLOWED, "appointment", "", AuditOutcome.SUCCESS
    )


def test_denied_appointment_list_writes_one_row(app_, factory) -> None:
    # SR-023 AC 7: an actor with no role is denied the list and the denial is recorded
    actor = MagicMock(spec=Account)
    actor.id = uuid.uuid4()
    actor.user_type = "GUEST"
    actor.status = AccountStatus.ACTIVE
    app_.dependency_overrides[get_current_user] = lambda: actor

    resp = _client(app_).get("/api/v1/appointments", headers=HEADERS)

    assert resp.status_code == 403
    rows = _rows(factory, actor_id=actor.id)
    assert len(rows) == 1
    _assert_full_row(
        rows[0], actor.id, AuditAction.AUTHZ_DENIED, "appointment", "", AuditOutcome.FAILURE
    )


def test_allowed_single_read_writes_one_row(app_, factory) -> None:
    # SR-023 AC 7
    doctor = _make_account(factory, UserType.DOCTOR)
    patient = _make_account(factory, UserType.PATIENT)
    appt = _make_appointment(factory, doctor, patient)
    app_.dependency_overrides[get_current_user] = lambda: patient

    resp = _client(app_).get(f"/api/v1/appointments/{appt.id}", headers=HEADERS)

    assert resp.status_code == 200
    rows = _rows(factory, actor_id=patient.id)
    assert len(rows) == 1
    _assert_full_row(
        rows[0],
        patient.id,
        AuditAction.AUTHZ_ALLOWED,
        "appointment",
        str(appt.id),
        AuditOutcome.SUCCESS,
    )


def test_denied_single_read_is_404_and_writes_denied_row(app_, factory) -> None:
    # SR-011 AC 4 (404 to the client) and SR-023 AC 7 (AUTHZ_DENIED row with address)
    doctor = _make_account(factory, UserType.DOCTOR)
    patient = _make_account(factory, UserType.PATIENT)
    stranger = _make_account(factory, UserType.PATIENT)
    appt = _make_appointment(factory, doctor, patient)
    app_.dependency_overrides[get_current_user] = lambda: stranger

    resp = _client(app_).get(f"/api/v1/appointments/{appt.id}", headers=HEADERS)

    assert resp.status_code == 404
    rows = _rows(factory, actor_id=stranger.id)
    assert len(rows) == 1
    _assert_full_row(
        rows[0],
        stranger.id,
        AuditAction.AUTHZ_DENIED,
        "appointment",
        str(appt.id),
        AuditOutcome.FAILURE,
    )


@pytest.mark.parametrize("enabled", [True, False])
def test_module_access_decision_writes_one_row(app_, factory, enabled: bool) -> None:
    # SR-023 AC 7, SR-015: the guard result is the input, the decision is audited
    doctor = _make_account(factory, UserType.DOCTOR)
    app_.dependency_overrides[get_current_user] = lambda: doctor

    with patch.object(ModuleAccessGuard, "is_module_enabled", return_value=enabled):
        resp = _client(app_).get("/api/v1/modules/probe/ping", headers=HEADERS)

    assert resp.status_code == (200 if enabled else 403)
    rows = _rows(factory, actor_id=doctor.id)
    assert len(rows) == 1
    if enabled:
        _assert_full_row(
            rows[0], doctor.id, AuditAction.AUTHZ_ALLOWED, "module", "probe", AuditOutcome.SUCCESS
        )
    else:
        _assert_full_row(
            rows[0], doctor.id, AuditAction.AUTHZ_DENIED, "module", "probe", AuditOutcome.FAILURE
        )


# --- identity decisions (TASK-188): SR-023 AC 7 on SR-032 / SR-034 decisions -------------

CSRF = {"X-CSRF-Token": "tok"}
CSRF_COOKIE = {"medhub_csrf": "tok"}


def _authz_rows(factory, actor: Account) -> list[AuditLog]:
    return [
        r
        for r in _rows(factory, actor_id=actor.id)
        if r.action in (AuditAction.AUTHZ_ALLOWED, AuditAction.AUTHZ_DENIED)
    ]


def test_denied_creation_admin_to_sysadmin_writes_one_row(app_, factory) -> None:
    # SR-023 AC 7, SR-032 AC 4: ADMIN may not create a SYSADMIN, the denial is recorded
    admin = _make_account(factory, UserType.ADMIN)
    app_.dependency_overrides[get_current_user] = lambda: admin

    resp = _client(app_).post(
        "/api/v1/accounts",
        json={"email": "new@example.com", "user_type": "SYSADMIN"},
        headers={**HEADERS, **CSRF},
        cookies=CSRF_COOKIE,
    )

    assert resp.status_code == 403
    assert resp.json()["detail"] == "ADMIN cannot create SYSADMIN accounts."
    rows = _authz_rows(factory, admin)
    assert len(rows) == 1
    _assert_full_row(
        rows[0],
        admin.id,
        AuditAction.AUTHZ_DENIED,
        "account",
        "user_type:SYSADMIN",
        AuditOutcome.FAILURE,
    )


def test_denied_deactivation_by_non_sysadmin_writes_one_row(app_, factory) -> None:
    # SR-023 AC 7, SR-034 AC 1
    admin = _make_account(factory, UserType.ADMIN)
    target = _make_account(factory, UserType.PATIENT)
    app_.dependency_overrides[get_current_user] = lambda: admin

    resp = _client(app_).post(
        f"/api/v1/accounts/{target.id}/deactivate",
        headers={**HEADERS, **CSRF},
        cookies=CSRF_COOKIE,
    )

    assert resp.status_code == 403
    assert resp.json()["detail"] == "Only SYSADMIN can deactivate accounts."
    rows = _authz_rows(factory, admin)
    assert len(rows) == 1
    _assert_full_row(
        rows[0], admin.id, AuditAction.AUTHZ_DENIED, "account", str(target.id), AuditOutcome.FAILURE
    )


def test_denied_self_deactivation_writes_one_row(app_, factory) -> None:
    # SR-023 AC 7, SR-034 AC 1: a SYSADMIN may not deactivate itself
    sysadmin = _make_account(factory, UserType.SYSADMIN)
    app_.dependency_overrides[get_current_user] = lambda: sysadmin

    resp = _client(app_).post(
        f"/api/v1/accounts/{sysadmin.id}/deactivate",
        headers={**HEADERS, **CSRF},
        cookies=CSRF_COOKIE,
    )

    assert resp.status_code == 403
    assert resp.json()["detail"] == "Cannot deactivate your own account."
    rows = _authz_rows(factory, sysadmin)
    assert len(rows) == 1
    _assert_full_row(
        rows[0],
        sysadmin.id,
        AuditAction.AUTHZ_DENIED,
        "account",
        str(sysadmin.id),
        AuditOutcome.FAILURE,
    )


def test_allowed_deletion_of_own_account_writes_one_row(app_, factory) -> None:
    # SR-023 AC 7, SR-034 AC 1: an account owner may erase their own account
    patient = _make_account(factory, UserType.PATIENT)
    app_.dependency_overrides[get_current_user] = lambda: patient

    # The erasure now enqueues its code e-mail inside the request (SR-024 AC 6): no broker here.
    with patch("app.workers.email_tasks.send_erasure_code_email.delay"):
        resp = _client(app_).request(
            "DELETE",
            f"/api/v1/accounts/{patient.id}",
            json={"confirm_email": patient.email, "confirm_account_type": "PATIENT"},
            headers={**HEADERS, **CSRF},
            cookies=CSRF_COOKIE,
        )

    assert resp.status_code == 200
    rows = _authz_rows(factory, patient)
    assert len(rows) == 1
    _assert_full_row(
        rows[0],
        patient.id,
        AuditAction.AUTHZ_ALLOWED,
        "account",
        str(patient.id),
        AuditOutcome.SUCCESS,
    )


def test_denied_activation_resend_writes_one_row(app_, factory) -> None:
    # SR-023 AC 7, SR-032 AC 1: a PATIENT may not resend an activation
    patient = _make_account(factory, UserType.PATIENT)
    target = _make_account(factory, UserType.PATIENT)
    app_.dependency_overrides[get_current_user] = lambda: patient

    resp = _client(app_).post(
        f"/api/v1/accounts/{target.id}/resend-activation",
        headers={**HEADERS, **CSRF},
        cookies=CSRF_COOKIE,
    )

    assert resp.status_code == 403
    assert resp.json()["detail"] == "Only ADMIN or SYSADMIN can resend activation emails."
    rows = _authz_rows(factory, patient)
    assert len(rows) == 1
    _assert_full_row(
        rows[0],
        patient.id,
        AuditAction.AUTHZ_DENIED,
        "account",
        str(target.id),
        AuditOutcome.FAILURE,
    )


# --- router decisions (TASK-189): SR-023 AC 7, SR-005 AC 1/3 ------------------------------


def test_denied_unlock_writes_one_row(app_, factory) -> None:
    admin = _make_account(factory, UserType.ADMIN)
    target = _make_account(factory, UserType.PATIENT)
    app_.dependency_overrides[get_current_user] = lambda: admin

    resp = _client(app_).post(
        f"/api/v1/accounts/{target.id}/unlock", headers={**HEADERS, **CSRF}, cookies=CSRF_COOKIE
    )

    assert resp.status_code == 403
    assert resp.json()["detail"] == "Only SYSADMIN can unlock accounts."
    rows = _authz_rows(factory, admin)
    assert len(rows) == 1
    _assert_full_row(
        rows[0], admin.id, AuditAction.AUTHZ_DENIED, "account", str(target.id), AuditOutcome.FAILURE
    )


def test_denied_module_list_writes_one_row(app_, factory) -> None:
    doctor = _make_account(factory, UserType.DOCTOR)
    app_.dependency_overrides[get_current_user] = lambda: doctor

    resp = _client(app_).get("/api/v1/modules", headers=HEADERS)

    assert resp.status_code == 403
    assert resp.json()["detail"] == "Only sysadmins may list installed modules."
    rows = _authz_rows(factory, doctor)
    assert len(rows) == 1
    _assert_full_row(
        rows[0], doctor.id, AuditAction.AUTHZ_DENIED, "module", "", AuditOutcome.FAILURE
    )


def test_denied_consent_grant_by_doctor_writes_one_row(app_, factory) -> None:
    doctor = _make_account(factory, UserType.DOCTOR)
    app_.dependency_overrides[get_current_user] = lambda: doctor

    resp = _client(app_).post(
        "/api/v1/consents",
        json={"doctorId": str(uuid.uuid4())},
        headers={**HEADERS, **CSRF},
        cookies=CSRF_COOKIE,
    )

    assert resp.status_code == 403
    assert resp.json()["detail"] == "Only patients may grant consent."
    rows = _authz_rows(factory, doctor)
    assert len(rows) == 1
    _assert_full_row(
        rows[0],
        doctor.id,
        AuditAction.AUTHZ_DENIED,
        "consent",
        str(doctor.id),
        AuditOutcome.FAILURE,
    )


def test_denied_consent_revoke_by_doctor_writes_one_row(app_, factory) -> None:
    # SR-023 AC 7, SR-008: only the patient revokes; the refusal is decided before the lookup
    doctor = _make_account(factory, UserType.DOCTOR)
    app_.dependency_overrides[get_current_user] = lambda: doctor

    resp = _client(app_).delete(
        f"/api/v1/consents/{uuid.uuid4()}", headers={**HEADERS, **CSRF}, cookies=CSRF_COOKIE
    )

    assert resp.status_code == 403
    assert resp.json()["detail"] == "Only patients may revoke consent."
    rows = _authz_rows(factory, doctor)
    assert len(rows) == 1
    _assert_full_row(
        rows[0],
        doctor.id,
        AuditAction.AUTHZ_DENIED,
        "consent",
        str(doctor.id),
        AuditOutcome.FAILURE,
    )


def test_denied_roster_by_patient_writes_one_row(app_, factory) -> None:
    patient = _make_account(factory, UserType.PATIENT)
    app_.dependency_overrides[get_current_user] = lambda: patient

    resp = _client(app_).get("/api/v1/clinical-entries/patients", headers=HEADERS)

    assert resp.status_code == 403
    assert resp.json()["detail"] == "Only doctors can access the patient roster."
    rows = _authz_rows(factory, patient)
    assert len(rows) == 1
    _assert_full_row(
        rows[0], patient.id, AuditAction.AUTHZ_DENIED, "patient_roster", "", AuditOutcome.FAILURE
    )


def test_allowed_consent_list_writes_one_row(app_, factory) -> None:
    patient = _make_account(factory, UserType.PATIENT)
    app_.dependency_overrides[get_current_user] = lambda: patient

    resp = _client(app_).get("/api/v1/me/consents", headers=HEADERS)

    assert resp.status_code == 200
    rows = _authz_rows(factory, patient)
    assert len(rows) == 1
    _assert_full_row(
        rows[0],
        patient.id,
        AuditAction.AUTHZ_ALLOWED,
        "consent",
        str(patient.id),
        AuditOutcome.SUCCESS,
    )


def test_allowed_row_is_kept_when_the_handler_then_fails_prb_060(app_, factory) -> None:
    """PRB-060: an AUTHZ_ALLOWED row is independent (ADR-0016 amendment, SR-023 AC 7).

    The decision was made, so its row stays when the handler then fails and ``get_db`` rolls the
    request transaction back: exactly one AUTHZ_ALLOWED row.
    """
    doctor = _make_account(factory, UserType.DOCTOR)
    app_.dependency_overrides[get_current_user] = lambda: doctor

    with patch.object(ModuleAccessGuard, "is_module_enabled", return_value=True):
        resp = _client(app_).get("/api/v1/modules/probe/fail", headers=HEADERS)

    assert resp.status_code == 400
    rows = _rows(factory, actor_id=doctor.id)
    assert [(r.action, r.outcome, r.target_id) for r in rows] == [
        (AuditAction.AUTHZ_ALLOWED, AuditOutcome.SUCCESS, "probe")
    ]
