"""Lifecycle (deactivate/reactivate/delete) endpoints (TASK-062)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, status

from app.api.deps import get_current_user, get_session_service
from app.api.errors import NotFoundError, ValidationProblem
from app.api.schemas.lifecycle import DeleteConfirmationRequest, DeletionResponse
from app.audit.service import AuditService
from app.auth.csrf import require_csrf
from app.auth.password import PasswordService
from app.auth.session import SessionService
from app.authz.consent import ConsentService
from app.authz.service import AuthorizationService
from app.db.models.account import Account
from app.db.repositories.account_repo import AccountRepository
from app.db.repositories.anonymized_dataset_repo import AnonymizedDatasetRepository
from app.db.repositories.audit_repo import AuditRepository
from app.db.repositories.consent_repo import ConsentRepository
from app.db.repositories.erasure_repo import ErasureRepository
from app.db.repositories.password_history_repo import PasswordHistoryRepository
from app.db.repositories.session import DbSession
from app.identity.erasure import ErasureService
from app.identity.lifecycle import LifecycleService
from app.identity.object_deletion import request_drain

router = APIRouter(prefix="/accounts", tags=["lifecycle"])


def _get_lifecycle_service(
    db: DbSession,
    session_svc: SessionService = Depends(get_session_service),
) -> LifecycleService:
    audit_svc = AuditService(AuditRepository(db))
    authz_svc = AuthorizationService(ConsentService(ConsentRepository(db), audit_svc), audit_svc)
    return LifecycleService(AccountRepository(db), session_svc, audit_svc, authz_svc)


def _get_erasure_service(
    db: DbSession,
    session_svc: SessionService = Depends(get_session_service),
) -> ErasureService:
    audit_svc = AuditService(AuditRepository(db))
    password_svc = PasswordService(PasswordHistoryRepository(db))
    authz_svc = AuthorizationService(ConsentService(ConsentRepository(db), audit_svc), audit_svc)
    return ErasureService(
        AccountRepository(db),
        AnonymizedDatasetRepository(db),
        session_svc,
        password_svc,
        audit_svc,
        authz_svc,
        ErasureRepository(db),
    )


_LAST_SYSADMIN_409 = {
    "description": (
        "The account is the only active system administrator (problem type "
        "last-active-system-administrator); nothing was changed."
    )
}


@router.post(
    "/{account_id}/deactivate",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        409: {
            "description": (
                "The account is the only active system administrator (problem type "
                "last-active-system-administrator) or is not active (problem type "
                "account-not-active); nothing was changed."
            )
        }
    },
)
def deactivate_account(
    account_id: uuid.UUID,
    actor: Account = Depends(get_current_user),
    svc: LifecycleService = Depends(_get_lifecycle_service),
    _csrf: None = Depends(require_csrf),
) -> None:
    svc.deactivate(actor, account_id)


@router.post(
    "/{account_id}/reactivate",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        409: {
            "description": (
                "The account is not deactivated (problem type account-not-deactivated); "
                "nothing was changed."
            )
        }
    },
)
def reactivate_account(
    account_id: uuid.UUID,
    actor: Account = Depends(get_current_user),
    svc: LifecycleService = Depends(_get_lifecycle_service),
    _csrf: None = Depends(require_csrf),
) -> None:
    svc.reactivate(actor, account_id)


@router.delete(
    "/{account_id}",
    response_model=DeletionResponse,
    responses={
        409: _LAST_SYSADMIN_409,
        503: {
            "description": (
                "The retrieval-code e-mail could not be queued; the erasure was rolled back and "
                "nothing changed. Retry after the Retry-After interval."
            )
        },
    },
)
def delete_account(
    db: DbSession,
    account_id: uuid.UUID,
    body: DeleteConfirmationRequest,
    background_tasks: BackgroundTasks,
    actor: Account = Depends(get_current_user),
    svc: ErasureService = Depends(_get_erasure_service),
    _csrf: None = Depends(require_csrf),
) -> DeletionResponse:
    # SR-034.6: verify explicit email+type confirmation against the target account
    target = AccountRepository(db).get_by_id(account_id)
    if target is None:
        raise NotFoundError("Account not found.")
    if target.email != body.confirm_email or target.user_type != body.confirm_account_type:
        raise ValidationProblem(
            "Confirmation email or account type does not match the target account."
        )
    result = svc.delete(actor, account_id)
    # After the response, i.e. after the request's transaction committed (ADR-0023): wake the
    # lifespan loop, which deletes the files. An erasure that rolled back raised above and never
    # gets here; the request thread does no store or database work for it.
    background_tasks.add_task(request_drain)
    return DeletionResponse(
        dataset_id=result.dataset_id,
        message="Account erased. Retrieval code will be emailed.",
    )
