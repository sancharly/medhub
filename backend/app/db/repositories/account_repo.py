"""Account repository."""

import uuid

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.db.models.account import Account, AccountStatus, UserType
from app.db.repositories.base import Repository

# Transaction-scoped advisory lock taken by every change that can remove an active system
# administrator (SR-034 AC 9). It differs from the bootstrap command's key (0x4D485359).
_SYSADMIN_REMOVAL_LOCK_KEY = 0x4D485341


class AccountRepository(Repository[Account]):
    def __init__(self, session: Session) -> None:
        super().__init__(session, Account)

    def get_by_id(self, id: uuid.UUID) -> Account | None:
        return self.get(id)

    def get_by_id_for_update(self, id: uuid.UUID) -> Account | None:
        """The account row, locked until the transaction ends (blocks writes that reference it)."""
        result = self._session.execute(
            select(Account)
            .where(Account.id == id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    def get_by_id_for_key_share(self, id: uuid.UUID) -> Account | None:
        """The account row, ``FOR KEY SHARE`` until the transaction ends, and as committed now.

        Waits for a running erasure's ``FOR UPDATE``; ``populate_existing`` then shows its status.
        """
        result = self._session.execute(
            select(Account)
            .where(Account.id == id)
            .with_for_update(key_share=True)
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    def get_by_email(self, email: str) -> Account | None:
        result = self._session.execute(select(Account).where(Account.email == email))
        return result.scalar_one_or_none()

    def get_by_activation_token_hash(self, token_hash: str) -> Account | None:
        """The account that holds this activation token hash: one indexed lookup (PRB-130)."""
        result = self._session.execute(
            select(Account).where(Account.activation_token_hash == token_hash)
        )
        return result.scalar_one_or_none()

    def count(self) -> int:
        return self._session.execute(select(func.count()).select_from(Account)).scalar_one()

    def list_page(self, offset: int, limit: int) -> list[Account]:
        """One page of the accounts by surname, first name, then id, ignoring case (TASK-266).

        An account without a name comes last. The id makes the order total, so pages never overlap.
        """
        result = self._session.execute(
            select(Account)
            .order_by(
                func.lower(Account.surname).asc().nulls_last(),
                func.lower(Account.first_name).asc().nulls_last(),
                Account.id,
            )
            .offset(offset)
            .limit(limit)
        )
        return list(result.scalars())

    def lock_sysadmin_removals(self) -> None:
        """Wait for, then hold until the transaction ends, the lock of every change that removes
        an active system administrator. The next statement sees what the previous holder committed.
        """
        self._session.execute(
            text("SELECT pg_advisory_xact_lock(:key)"), {"key": _SYSADMIN_REMOVAL_LOCK_KEY}
        )

    def active_sysadmin_ids(self) -> list[uuid.UUID]:
        """The ids of the ACTIVE system administrators, as committed now (a PENDING one is not)."""
        result = self._session.execute(
            select(Account.id).where(
                Account.user_type == UserType.SYSADMIN, Account.status == AccountStatus.ACTIVE
            )
        )
        return list(result.scalars())
