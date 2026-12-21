"""Account activation via 72h token (TASK-032).

Token lifecycle:
  issue_activation_token → raw token emailed, sha256 hash stored on account
  activate(token, password) → validate hash + expiry, set password, set ACTIVE
  resend_activation → ADMIN/SYSADMIN only; new token invalidates prior
"""

from __future__ import annotations

import hashlib
import logging
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from app.api.errors import AuthorizationError, NotFoundError, UnauthenticatedError
from app.audit.actions import AuditAction
from app.audit.service import AuditService
from app.auth.password import PasswordService
from app.authz.service import AuthorizationService, Resource
from app.db.models.account import Account, AccountStatus
from app.db.models.audit import AuditOutcome
from app.db.repositories.account_repo import AccountRepository

logger = logging.getLogger(__name__)

TOKEN_EXPIRY_HOURS = 72


def _sha256(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def issue_activation_token(account: Account) -> str:
    """Generate a token, store its sha256 hash on the account, return the raw token.

    The raw token must go only into the email — never logged or returned via API.
    """
    raw_token = secrets.token_urlsafe(32)
    account.activation_token_hash = _sha256(raw_token)
    account.activation_token_expires_at = datetime.now(UTC) + timedelta(hours=TOKEN_EXPIRY_HOURS)
    return raw_token


class ActivationService:
    def __init__(
        self,
        account_repo: AccountRepository,
        password_svc: PasswordService,
        audit_svc: AuditService,
        authz_svc: AuthorizationService,
        group_repo: object = None,
    ) -> None:
        self._repo = account_repo
        self._password_svc = password_svc
        self._audit_svc = audit_svc
        self._authz_svc = authz_svc
        self._group_repo = group_repo

    def activate(self, account_id: uuid.UUID, token: str, password: str) -> Account:
        """Activate an account: validate token, set password, set ACTIVE.

        Raises UnauthenticatedError for any invalid combination (generic — no hint).
        Raises PasswordPolicyError if password policy is violated.
        """
        account = self._repo.get_by_id(account_id)
        if account is None:
            raise UnauthenticatedError("Invalid or expired activation token.")

        if not self._validate_token(account, token):
            self._audit_svc.record(
                actor=None,
                action=AuditAction.ACTIVATION_FAILED,
                target_type="account",
                target_id=str(account.id),
                outcome=AuditOutcome.FAILURE,
                ip=None,
            )
            raise UnauthenticatedError("Invalid or expired activation token.")

        if account.status != AccountStatus.INACTIVE:
            raise UnauthenticatedError("Account is not awaiting activation.")

        # Validate and hash the password
        self._password_svc.validate_policy(account, password, skip_history=True)
        pw_hash = self._password_svc.hash(password)

        account.password_hash = pw_hash
        account.status = AccountStatus.ACTIVE
        account.password_changed_at = datetime.now(UTC)

        # Invalidate the token
        account.activation_token_hash = None
        account.activation_token_expires_at = None

        # Sync automatic group memberships based on user_type
        if self._group_repo is not None:
            from app.db.repositories.group_repo import GroupRepository  # noqa: PLC0415
            from app.groups.auto_membership import sync_automatic_membership  # noqa: PLC0415

            if isinstance(self._group_repo, GroupRepository):
                sync_automatic_membership(account, self._group_repo)

        self._audit_svc.record(
            actor=account.id,
            action=AuditAction.ACCOUNT_ACTIVATED,
            target_type="account",
            target_id=str(account.id),
            outcome=AuditOutcome.SUCCESS,
            ip=None,
        )

        return account

    def find_account_for_token(self, token: str) -> Account | None:
        """The account whose activation link this token is, or None for a wrong, expired or used
        one. One indexed lookup by the token hash, so it reads at most one row (SR-026 AC 6).
        """
        account = self._repo.get_by_activation_token_hash(_sha256(token))
        if account is None or not self._validate_token(account, token):
            return None
        return account

    def resend_activation(self, actor: Account, account_id: uuid.UUID) -> str:
        """Re-issue an activation token. ADMIN or SYSADMIN only.

        Returns the raw token (caller must email it — never expose via API response).
        """
        decision = self._authz_svc.decide(
            actor,
            "activation:resend",
            Resource(
                resource_type="account",
                owner_id=account_id,
                patient_id=None,
                resource_id=str(account_id),
            ),
        )
        if not decision.allow:
            raise AuthorizationError("Only ADMIN or SYSADMIN can resend activation emails.")

        account = self._repo.get_by_id(account_id)
        if account is None:
            raise NotFoundError(f"Account {account_id} not found.")

        raw_token = issue_activation_token(account)

        # Email delivery is best-effort; the token is already stored so the admin can retry
        try:
            from app.db.crypto import encrypt  # noqa: PLC0415
            from app.workers.dispatch import enqueue_after_commit  # noqa: PLC0415
            from app.workers.email_tasks import send_activation_email  # noqa: PLC0415

            # The token reaches the broker only as a field-encryption envelope (PRB-074); the task
            # is queued once the request has committed, so a rolled-back resend sends nothing
            enqueue_after_commit(
                self._repo.session, send_activation_email, str(account.id), encrypt(raw_token)
            )
        except Exception:
            logger.warning(
                "Failed to enqueue resend activation email for account %s",
                account.id,
            )

        self._audit_svc.record(
            actor=actor.id,
            action=AuditAction.ACTIVATION_LINK_RESENT,
            target_type="account",
            target_id=str(account.id),
            outcome=AuditOutcome.SUCCESS,
            ip=None,
        )

        return raw_token

    def _validate_token(self, account: Account, token: str) -> bool:
        if account.activation_token_hash is None or account.activation_token_expires_at is None:
            return False
        if datetime.now(UTC) > account.activation_token_expires_at:
            return False
        expected = _sha256(token)
        return secrets.compare_digest(account.activation_token_hash, expected)
