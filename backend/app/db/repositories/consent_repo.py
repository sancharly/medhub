"""ConsentGrant repository."""

import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models.account import Account
from app.db.models.consent import ConsentGrant, ConsentSourceType
from app.db.repositories.base import Repository


class ConsentRepository(Repository[ConsentGrant]):
    def __init__(self, session: Session) -> None:
        super().__init__(session, ConsentGrant)

    def list_active_for_patient(self, patient_id: uuid.UUID) -> list[ConsentGrant]:
        result = self._session.execute(
            select(ConsentGrant).where(
                ConsentGrant.patient_id == patient_id,
                ConsentGrant.active.is_(True),
            )
        )
        return list(result.scalars().all())

    def get_active_manual(self, patient_id: uuid.UUID, doctor_id: uuid.UUID) -> ConsentGrant | None:
        return self._session.execute(
            select(ConsentGrant).where(
                ConsentGrant.patient_id == patient_id,
                ConsentGrant.doctor_id == doctor_id,
                ConsentGrant.source_type == ConsentSourceType.MANUAL,
                ConsentGrant.active.is_(True),
            )
        ).scalar_one_or_none()

    def add_manual(self, grant: ConsentGrant) -> ConsentGrant:
        """Insert a MANUAL grant, or return the pair's active one (PRB-118).

        The partial unique index ``uq_consent_grant_active_manual`` decides under concurrency: the
        loser of two simultaneous inserts waits for the winner, fails inside the savepoint and
        reads the winner's row.
        """
        try:
            with self._session.begin_nested():
                self.add(grant)
        except IntegrityError:
            existing = self.get_active_manual(grant.patient_id, grant.doctor_id)
            if existing is None:
                raise
            return existing
        return grant

    def list_active_for_patient_doctor(
        self, patient_id: uuid.UUID, doctor_id: uuid.UUID
    ) -> list[ConsentGrant]:
        result = self._session.execute(
            select(ConsentGrant).where(
                ConsentGrant.patient_id == patient_id,
                ConsentGrant.doctor_id == doctor_id,
                ConsentGrant.active.is_(True),
            )
        )
        return list(result.scalars().all())

    def list_patients_for_doctor(self, doctor_id: uuid.UUID) -> list[Account]:
        """Return distinct patient Account rows with an active consent for this doctor."""
        result = self._session.execute(
            select(Account)
            .join(ConsentGrant, ConsentGrant.patient_id == Account.id)
            .where(
                ConsentGrant.doctor_id == doctor_id,
                ConsentGrant.active.is_(True),
            )
            .distinct()
        )
        return list(result.scalars().all())
