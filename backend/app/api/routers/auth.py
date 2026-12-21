"""Auth/session API router (TASK-060)."""

from __future__ import annotations

from datetime import UTC, datetime

import redis as redis_lib
from fastapi import APIRouter, Depends, Request, Response, status

from app.api.deps import get_current_user, get_redis, get_session, get_session_service
from app.api.errors import (
    ProblemDetail,
    SessionCapContentionProblem,
    UnauthenticatedError,
    ValidationProblem,
)
from app.api.schemas.auth import (
    LoginRequest,
    LoginResponse,
    MeSummary,
    PasswordChangeRequest,
    SessionExtendResponse,
)
from app.audit.actions import AuditAction
from app.audit.service import AuditService
from app.auth.cookies import clear_session_cookie
from app.auth.csrf import require_csrf
from app.auth.lockout import LockoutService
from app.auth.login import LoginFailure, LoginService
from app.auth.login_rate_limit import LoginRateLimit
from app.auth.password import PasswordPolicyError, PasswordService
from app.auth.session import Session as UserSession
from app.auth.session import SessionCapContentionError, SessionService
from app.core.client_address import client_address
from app.db.models.account import Account
from app.db.models.audit import AuditOutcome
from app.db.repositories.account_repo import AccountRepository
from app.db.repositories.audit_repo import AuditRepository
from app.db.repositories.password_history_repo import PasswordHistoryRepository
from app.db.repositories.session import DbSession

router = APIRouter(prefix="/auth", tags=["auth"])


def _get_login_service(
    db: DbSession,
    r: redis_lib.Redis = Depends(get_redis),
) -> LoginService:
    audit_svc = AuditService(AuditRepository(db))
    password_svc = PasswordService()
    session_svc = SessionService(r)
    return LoginService(AccountRepository(db), password_svc, session_svc, audit_svc)


@router.post(
    "/login",
    response_model=LoginResponse,
    responses={
        429: {"description": "Too many failed sign-in attempts from this client address."},
        503: {"description": "Session cap contention; retry after 1 second."},
    },
)
def login(
    db: DbSession,
    body: LoginRequest,
    request: Request,
    response: Response,
    svc: LoginService = Depends(_get_login_service),
    r: redis_lib.Redis = Depends(get_redis),
) -> LoginResponse:
    """Authenticate; set session+CSRF cookies; return user summary."""
    ip = client_address(request)
    audit_svc = AuditService(AuditRepository(db))
    limit = LoginRateLimit(r, audit_svc)
    # Counted before it is evaluated, so attempts in flight cannot get past the limit; refused
    # before any lookup, password hash or lockout update (SR-042 AC 6). A success is released.
    limit.reserve(ip)
    lockout_svc = LockoutService(r, audit_svc)
    try:
        result = svc.login(body.email, body.password, ip, response, lockout_svc=lockout_svc)
    except SessionCapContentionError as exc:
        limit.release(ip)  # the credentials were right: not a failure
        raise SessionCapContentionProblem() from exc

    if isinstance(result, LoginFailure):
        raise UnauthenticatedError("Invalid credentials.")
    limit.release(ip)  # a success is not counted

    # result is LoginSuccess
    session = result.session
    if session is None:
        raise UnauthenticatedError("Session creation failed.")
    account = AccountRepository(db).get_by_id(session.account_id)
    if account is None:
        raise UnauthenticatedError("Account not found.")

    must_change = PasswordService().is_expired(account)

    return LoginResponse(
        user=MeSummary(
            id=account.id,
            first_name=account.first_name,
            surname=account.surname,
            user_type=account.user_type,
        ),
        must_change_password=must_change,
        evicted_session=result.evicted_session,
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    db: DbSession,
    response: Response,
    request: Request,
    session: UserSession = Depends(get_session),
    svc: SessionService = Depends(get_session_service),
    _csrf: None = Depends(require_csrf),
) -> None:
    """Invalidate session, clear cookie, audit LOGOUT."""
    svc.invalidate(session.session_id)
    clear_session_cookie(response)
    audit_svc = AuditService(AuditRepository(db))
    audit_svc.record(
        actor=session.account_id,
        action=AuditAction.LOGOUT,
        target_type="account",
        target_id=str(session.account_id),
        outcome=AuditOutcome.SUCCESS,
        ip=client_address(request),
    )


@router.post("/session/extend", response_model=SessionExtendResponse)
def extend_session(
    session: UserSession = Depends(get_session),
    svc: SessionService = Depends(get_session_service),
    _csrf: None = Depends(require_csrf),
) -> SessionExtendResponse:
    """TTL was already slid by resolve() in get_session; return the new inactivity deadline."""
    new_expiry = svc.get_inactivity_expiry(session)
    return SessionExtendResponse(
        expires_at=new_expiry, expires_in_seconds=svc.remaining_seconds(session)
    )


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    db: DbSession,
    body: PasswordChangeRequest,
    request: Request,
    actor: Account = Depends(get_current_user),
    session: UserSession = Depends(get_session),
    svc: SessionService = Depends(get_session_service),
    _csrf: None = Depends(require_csrf),
) -> None:
    """Verify current password, validate new, hash+persist, invalidate other sessions."""
    if body.new_password != body.confirm_new_password:
        raise ValidationProblem("New password and confirmation do not match.")

    history_repo = PasswordHistoryRepository(db)
    password_svc = PasswordService(history_repo)

    current_hash = actor.password_hash or ""
    if not password_svc.verify(current_hash, body.current_password):
        # SR-023 AC 1: a FAILURE row is committed on its own transaction (ADR-0016), so it
        # stays when this request rolls back. The target is the account; no password is stored.
        AuditService(AuditRepository(db)).record(
            actor=actor.id,
            action=AuditAction.PASSWORD_CHANGE_FAILED,
            target_type="account",
            target_id=str(actor.id),
            outcome=AuditOutcome.FAILURE,
            ip=client_address(request),
        )
        # Not a 401: that means "no valid session" and the client signs the user out on it.
        raise ValidationProblem(
            "Current password is incorrect.",
            errors=[
                ProblemDetail(
                    field="currentPassword",
                    rule="CURRENT_PASSWORD_INCORRECT",
                    message="Current password is incorrect.",
                )
            ],
        )

    try:
        password_svc.validate_policy(actor, body.new_password)
    except PasswordPolicyError as exc:
        raise ValidationProblem(
            f"Password policy violated: {[v.value for v in exc.violations]}"
        ) from exc

    new_hash = password_svc.hash(body.new_password)
    actor.password_hash = new_hash
    actor.password_changed_at = datetime.now(UTC)
    password_svc.record_history(actor.id, new_hash)
    db.add(actor)
    db.commit()

    # Invalidate all other sessions via the public service method
    for sid in svc.list_account_session_ids(actor.id):
        if sid != session.session_id:
            svc.invalidate(sid)

    audit_svc = AuditService(AuditRepository(db))
    audit_svc.record(
        actor=actor.id,
        action=AuditAction.PASSWORD_CHANGED,
        target_type="account",
        target_id=str(actor.id),
        outcome=AuditOutcome.SUCCESS,
        ip=client_address(request),
    )
