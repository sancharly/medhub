"""Account repository."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.account import Account
from app.db.repositories.base import Repository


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
