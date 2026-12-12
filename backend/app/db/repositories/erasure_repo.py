"""Rows an account erasure moves or removes (SR-024 AC 7 to AC 9, SR-034 AC 5, TASK-116)."""

import uuid

from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.db.models.appointment import Appointment
from app.db.models.attachment import Attachment
from app.db.models.clinical import ClinicalEntry
from app.db.models.notification import InAppNotification
from app.db.models.password_history import PasswordHistory
from app.db.models.pending_object_deletion import PendingObjectDeletion


class ErasureRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def entries_with_attachments(
        self, patient_id: uuid.UUID
    ) -> list[tuple[ClinicalEntry, list[Attachment]]]:
        """The patient's entries in ``occurred_at`` order, each with its attachments."""
        entries = list(
            self._session.execute(
                select(ClinicalEntry)
                .where(ClinicalEntry.patient_id == patient_id)
                .order_by(ClinicalEntry.occurred_at, ClinicalEntry.id)
            ).scalars()
        )
        by_entry: dict[uuid.UUID, list[Attachment]] = {entry.id: [] for entry in entries}
        attachments = self._session.execute(
            select(Attachment)
            .where(Attachment.clinical_entry_id.in_(list(by_entry)))
            .order_by(Attachment.created_at, Attachment.id)
        ).scalars()
        for attachment in attachments:
            by_entry[attachment.clinical_entry_id].append(attachment)
        return [(entry, by_entry[entry.id]) for entry in entries]

    def add_pending_deletions(self, storage_keys: list[str]) -> None:
        self._session.add_all(PendingObjectDeletion(storage_key=key) for key in storage_keys)
        self._session.flush()

    def delete_attachments_and_entries(
        self, pairs: list[tuple[ClinicalEntry, list[Attachment]]]
    ) -> None:
        """Delete the given attachments, then the given entries (and nothing else)."""
        for _, attachments in pairs:
            for attachment in attachments:
                self._session.delete(attachment)
        self._session.flush()
        for entry, _ in pairs:
            self._session.delete(entry)
        self._session.flush()

    def delete_notifications_of_appointments_of(self, account_id: uuid.UUID) -> None:
        """Notifications of the appointments where the account is the patient or the doctor."""
        appointments = select(Appointment.id).where(
            or_(Appointment.patient_id == account_id, Appointment.doctor_id == account_id)
        )
        self._session.execute(
            delete(InAppNotification).where(InAppNotification.appointment_id.in_(appointments))
        )
        self._session.flush()

    def delete_password_history(self, account_id: uuid.UUID) -> None:
        self._session.execute(
            delete(PasswordHistory).where(PasswordHistory.account_id == account_id)
        )
        self._session.flush()
