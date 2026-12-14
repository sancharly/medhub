"""TASK-110, flow 2: an account from creation to deactivation and back, over HTTP.

SR-032 AC 1, SR-033 AC 1 to 6 and AC 8, SR-034 AC 1 to 4 and AC 8, RISK-002. Real application,
PostgreSQL and Redis (see ``conftest``). The sign-in is the real route: a pending account is
refused, the e-mailed token is read from what the application handed to Celery, and a session
opened before the deactivation is refused afterwards. The unit-level cases are TC-003.3 and
TC-003.4.
"""

from __future__ import annotations

import time
import uuid

from sqlalchemy import select

from app.db.models.account import Account, AccountStatus, UserType
from tests.integration.conftest import PASSWORD, Stack

# SR-034 AC 2: sessions are invalid within this many seconds of the deactivation
LIMIT_SECONDS = 30


def _status(stack: Stack, account_id: str) -> AccountStatus:
    with stack.db() as s:
        return (
            s.execute(select(Account).where(Account.id == uuid.UUID(account_id)))
            .scalar_one()
            .status
        )


def test_create_activate_log_in_deactivate_reactivate_log_in(stack: Stack) -> None:
    admin = stack.signed_in(stack.seed(UserType.SYSADMIN))
    email = f"new.doctor.{uuid.uuid4().hex[:6]}@example.com"

    # create (SR-032 AC 1): pending, and nobody can sign in with it (SR-033 AC 8)
    created = admin.post(
        "/accounts",
        json={"email": email, "userType": "DOCTOR", "firstName": "Nia", "surname": "Newdoctor"},
    )
    assert created.status_code == 201, created.text
    account_id = created.json()["id"]
    assert created.json()["state"] == "INACTIVE"
    assert stack.anonymous().login(email, PASSWORD).status_code == 401
    # nobody without an administrator's session creates one (SR-032 AC 1)
    body = {"email": f"x.{email}", "userType": "DOCTOR"}
    # (an anonymous client is stopped by the CSRF check before the session check: 403)
    assert stack.anonymous().post("/accounts", json=body).status_code in (401, 403)
    doctor = stack.signed_in(stack.seed(UserType.DOCTOR))
    assert doctor.post("/accounts", json=body).status_code == 403
    with stack.db() as s:
        assert s.execute(select(Account).where(Account.email == body["email"])).first() is None

    # activate (SR-033 AC 1, 3 to 5): the e-mail holds the token, once; the password is confirmed
    assert len(stack.sent("workers.send_activation_email")) == 1
    token = stack.activation_token(uuid.UUID(account_id))
    visitor = stack.anonymous()
    assert visitor.get(f"/activation/{token}").json() == {"valid": True, "accountId": account_id}
    mismatch = visitor.post(
        f"/activation/{token}",
        json={"accountId": account_id, "password": PASSWORD, "confirmPassword": PASSWORD + "x"},
    )
    assert mismatch.status_code == 400
    weak = visitor.post(
        f"/activation/{token}",
        json={"accountId": account_id, "password": "short", "confirmPassword": "short"},
    )
    assert weak.status_code in (400, 422)  # a password that breaks the SR-025 rules (SR-033 AC 3)
    assert _status(stack, account_id) == AccountStatus.INACTIVE
    activated = visitor.post(
        f"/activation/{token}",
        json={"accountId": account_id, "password": PASSWORD, "confirmPassword": PASSWORD},
    )
    assert activated.status_code == 204, activated.text
    assert _status(stack, account_id) == AccountStatus.ACTIVE
    reuse = stack.anonymous().post(
        f"/activation/{token}",
        json={"accountId": account_id, "password": PASSWORD, "confirmPassword": PASSWORD},
    )
    assert reuse.status_code == 401  # single use (SR-033 AC 5)

    # log in (SR-033 AC 6) and use the session
    user = stack.anonymous()
    login = user.login(email, PASSWORD)
    assert login.status_code == 200, login.text
    assert login.json()["user"]["userType"] == "DOCTOR"
    assert user.get("/me").status_code == 200
    stale_cookie = user.session_cookie

    # deactivate (SR-034 AC 1, 2): the open session is refused within the limit, as is a new login
    started = time.monotonic()
    assert admin.post(f"/accounts/{account_id}/deactivate").status_code == 204
    assert user.get("/me").status_code == 401
    assert time.monotonic() - started < LIMIT_SECONDS
    assert _status(stack, account_id) == AccountStatus.DEACTIVATED
    assert stack.anonymous().login(email, PASSWORD).status_code == 401
    assert stack.redis.exists(f"session:{stale_cookie}") == 0
    # the propagation the worker runs consumes the message the request sent and changes nothing
    (kill,) = stack.sent("workers.propagate_session_kill")
    from app.workers.session_tasks import propagate_session_kill  # noqa: PLC0415

    propagate_session_kill.apply(args=kill).get()
    assert "SESSION_KILL_PROPAGATED" in stack.audit_actions()
    assert _status(stack, account_id) == AccountStatus.DEACTIVATED
    assert stack.redis.exists(f"account_sessions:{account_id}") == 0
    assert user.get("/me").status_code == 401

    # reactivate (SR-034 AC 4): the same credentials, no new activation e-mail
    assert admin.post(f"/accounts/{account_id}/reactivate").status_code == 204
    back = stack.anonymous()
    assert back.login(email, PASSWORD).status_code == 200
    assert back.get("/me").status_code == 200
    assert len(stack.sent("workers.send_activation_email")) == 1

    # every step is audited by identifier, never by address (SR-033 AC 9, SR-034 AC 8); the
    # link-sent row is written by the e-mail worker, which this suite does not run
    actions = stack.audit_actions()
    for expected in (
        "ACCOUNT_CREATED",
        "ACCOUNT_ACTIVATED",
        "ACCOUNT_DEACTIVATED",
        "ACCOUNT_REACTIVATED",
    ):
        assert actions.count(expected) == 1, expected
    with stack.db() as s:
        from app.db.models.audit import AuditLog  # noqa: PLC0415

        rows = s.execute(select(AuditLog)).scalars().all()
        assert not any(
            email in repr([getattr(r, c.name) for c in AuditLog.__table__.columns]) for r in rows
        )


def test_only_a_system_administrator_deactivates_and_the_refusal_changes_nothing(
    stack: Stack,
) -> None:
    """SR-034 AC 1: another user type is refused, the target keeps its session and its status."""
    doctor_account = stack.seed(UserType.DOCTOR)
    patient_account = stack.seed(UserType.PATIENT)
    patient = stack.signed_in(patient_account)
    doctor = stack.signed_in(doctor_account)

    refused = doctor.post(f"/accounts/{patient_account.id}/deactivate")

    assert refused.status_code == 403
    assert _status(stack, str(patient_account.id)) == AccountStatus.ACTIVE
    assert patient.get("/me").status_code == 200
