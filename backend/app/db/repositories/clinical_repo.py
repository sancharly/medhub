"""ClinicalEntry repository."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.account import Account, AccountStatus
from app.db.models.clinical import ClinicalEntry
from app.db.repositories.base import Repository


class ClinicalRepository(Repository[ClinicalEntry]):
    def __init__(self, session: Session) -> None:
        super().__init__(session, ClinicalEntry)

    def list_for_patient(self, patient_id: uuid.UUID) -> list[ClinicalEntry]:
        result = self._session.execute(
            select(ClinicalEntry).where(ClinicalEntry.patient_id == patient_id)
        )
        return list(result.scalars().all())

    def ids_for_patient(self, patient_id: uuid.UUID) -> list[uuid.UUID]:
        """The ids of the patient's entries (the lookup by ``ix_clinical_entry_patient_id``)."""
        result = self._session.execute(
            select(ClinicalEntry.id).where(ClinicalEntry.patient_id == patient_id)
        )
        return list(result.scalars().all())

    def list_for_patient_ordered(self, patient_id: uuid.UUID) -> list[ClinicalEntry]:
        result = self._session.execute(
            select(ClinicalEntry)
            .where(ClinicalEntry.patient_id == patient_id)
            .order_by(ClinicalEntry.occurred_at.desc())
        )
        return list(result.scalars().all())

    def lock_patient_for_write(self, patient_id: uuid.UUID) -> bool:
        """Lock the patient's account row ``FOR KEY SHARE`` and say whether a write may follow.

        The lock lasts until the transaction ends and conflicts with the erasure's ``FOR UPDATE``
        (TASK-116), so an erasure waits for a write already in progress and a write that starts
        after the erasure sees the DELETED status here: ``False`` for no such account or a DELETED
        one (TASK-253, TASK-116 QA H-1). ``populate_existing`` makes a status changed while this
        waited visible.
        """
        status = self._session.execute(
            select(Account.status)
            .where(Account.id == patient_id)
            .with_for_update(key_share=True, of=Account)
            .execution_options(populate_existing=True)
        ).scalar_one_or_none()
        return status is not None and status != AccountStatus.DELETED
