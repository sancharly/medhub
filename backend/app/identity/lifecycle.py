"""Account deactivate/reactivate lifecycle (TASK-033)."""

from __future__ import annotations

import logging
import uuid

from app.api.errors import (
    AccountNotActiveProblem,
    AccountNotDeactivatedProblem,
    AuthorizationError,
)
from app.audit.actions import AuditAction
from app.audit.service import AuditService
from app.auth.session import SessionService
from app.authz.service import AuthorizationService, Resource
from app.db.models.account import Account, AccountStatus
from app.db.models.audit import AuditOutcome
from app.db.repositories.account_repo import AccountRepository
from app.identity.sysadmin_guard import refuse_removing_last_active_sysadmin

logger = logging.getLogger(__name__)


def _target(account_id: uuid.UUID) -> Resource:
    return Resource(
        resource_type="account",
        owner_id=account_id,
        patient_id=None,
        resource_id=str(account_id),
    )


class LifecycleService:
    def __init__(
        self,
        account_repo: AccountRepository,
        session_svc: SessionService,
        audit_svc: AuditService,
        authz_svc: AuthorizationService,
    ) -> None:
        self._repo = account_repo
        self._session_svc = session_svc
        self._audit_svc = audit_svc
        self._authz_svc = authz_svc

    def deactivate(self, actor: Account, account_id: uuid.UUID) -> None:
        """Deactivate an ACTIVE account. SYSADMIN only. Rejects self-deactivation.

        Kills all existing sessions synchronously, then enqueues propagation.
        """
        decision = self._authz_svc.decide(actor, "account:deactivate", _target(account_id))
        if not decision.allow:
            if decision.basis == "SELF":
                raise AuthorizationError("Cannot deactivate your own account.")
            raise AuthorizationError("Only SYSADMIN can deactivate accounts.")

        account = self._repo.get_by_id(account_id)
        if account is None:
            from app.api.errors import NotFoundError  # noqa: PLC0415

            raise NotFoundError(f"Account {account_id} not found.")

        # The last-administrator rule takes its advisory lock before the row lock below, as the
        # erasure does, so the two cannot deadlock.
        refuse_removing_last_active_sysadmin(
            self._repo,
            self._audit_svc,
            actor_id=actor.id,
            target=account,
            action=AuditAction.ACCOUNT_DEACTIVATED,
        )
        # Only an ACTIVE account is deactivated, read under the row lock so a deactivation racing
        # an erasure waits for it and then sees DELETED (SR-034 AC 1, PRB-115).
        account = self._repo.get_by_id_for_update(account_id)
        if account is None or account.status != AccountStatus.ACTIVE:
            self._audit_svc.record(
                actor=actor.id,
                action=AuditAction.ACCOUNT_DEACTIVATED,
                target_type="account",
                target_id=str(account_id),
                outcome=AuditOutcome.FAILURE,
                ip=None,
            )
            raise AccountNotActiveProblem()
        account.status = AccountStatus.DEACTIVATED

        # Flush status change to DB before killing Redis sessions; ensures the account
        # is seen as DEACTIVATED by any DB read, even before the transaction commits.
        self._repo.flush()

        # Kill sessions synchronously
        self._session_svc.invalidate_all(account_id)

        # Enqueue async propagation task
        try:
            from app.workers.session_tasks import propagate_session_kill  # noqa: PLC0415

            propagate_session_kill.delay(str(account_id))
        except Exception:
            # Best-effort; sync invalidation already done. Id only: a broker exception can carry
            # the connection URL, so no exc_info.
            logger.warning("Failed to enqueue session-kill propagation for account %s", account_id)

        self._audit_svc.record(
            actor=actor.id,
            action=AuditAction.ACCOUNT_DEACTIVATED,
            target_type="account",
            target_id=str(account_id),
            outcome=AuditOutcome.SUCCESS,
            ip=None,
        )

    def reactivate(self, actor: Account, account_id: uuid.UUID) -> None:
        """Reactivate a DEACTIVATED account only. SYSADMIN only (SR-034 AC 4)."""
        decision = self._authz_svc.decide(actor, "account:reactivate", _target(account_id))
        if not decision.allow:
            raise AuthorizationError("Only SYSADMIN can reactivate accounts.")

        # The row stays locked until the transaction ends, so a reactivation racing an erasure
        # waits for it and then sees DELETED (SR-034 AC 4, PRB-115).
        account = self._repo.get_by_id_for_update(account_id)
        if account is None:
            from app.api.errors import NotFoundError  # noqa: PLC0415

            raise NotFoundError(f"Account {account_id} not found.")

        if account.status != AccountStatus.DEACTIVATED:
            self._audit_svc.record(
                actor=actor.id,
                action=AuditAction.ACCOUNT_REACTIVATED,
                target_type="account",
                target_id=str(account_id),
                outcome=AuditOutcome.FAILURE,
                ip=None,
            )
            raise AccountNotDeactivatedProblem()

        account.status = AccountStatus.ACTIVE

        self._audit_svc.record(
            actor=actor.id,
            action=AuditAction.ACCOUNT_REACTIVATED,
            target_type="account",
            target_id=str(account_id),
            outcome=AuditOutcome.SUCCESS,
            ip=None,
        )
