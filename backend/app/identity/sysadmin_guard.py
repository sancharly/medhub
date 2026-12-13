"""One rule for deactivation and erasure: keep one active system administrator (SR-034 AC 9).

Both paths call ``refuse_removing_last_active_sysadmin`` before they change anything. For a
SYSADMIN target it first takes a transaction-scoped advisory lock (new key, see
``AccountRepository``), so "A deactivates B" and "B erases itself" cannot both see the other as
active. The lock comes before the account-row lock of the erasure and nothing waits for the lock
while holding that row lock, so the two cannot deadlock. Other account types take no lock.

The refusal writes one FAILURE audit row (independent, ADR-0016) with the actor and the target's
account id only, and raises a 409. The request's transaction then rolls back, releasing the lock.
"""

from __future__ import annotations

import uuid

from app.api.errors import LastActiveSystemAdministratorProblem
from app.audit.service import AuditService
from app.db.models.account import Account, UserType
from app.db.models.audit import AuditOutcome
from app.db.repositories.account_repo import AccountRepository


def refuse_removing_last_active_sysadmin(
    accounts: AccountRepository,
    audit_svc: AuditService,
    *,
    actor_id: uuid.UUID,
    target: Account,
    action: str,
) -> None:
    """Raise when ``target`` is the only ACTIVE system administrator; ``action`` is audited."""
    if target.user_type != UserType.SYSADMIN:
        return
    accounts.lock_sysadmin_removals()
    # A target that is not ACTIVE (deactivated, pending, erased) is not in the list: removing it
    # removes no active administrator.
    if accounts.active_sysadmin_ids() != [target.id]:
        return
    audit_svc.record(
        actor=actor_id,
        action=action,
        target_type="account",
        target_id=str(target.id),
        outcome=AuditOutcome.FAILURE,
        ip=None,
    )
    raise LastActiveSystemAdministratorProblem()
