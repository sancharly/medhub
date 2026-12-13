"""Account erasure — anonymize + retrieval code (TASK-035).

Flow:
  delete(actor, account_id) → confirmation step (caller confirms at API boundary)
  erase(account_id) → sever PII, re-key clinical data, generate retrieval code,
                       email it, store only Argon2id hash, set 5-year retention
  retrieve_anonymized(code) → verify hash, return dataset

Re-keying (SR-024 AC 7 to AC 9, ADR-0027, TASK-116): for a PATIENT the clinical entries move into
the dataset's encrypted ``clinical_entries`` column (month, text, and per file only the content
type, size and a removed marker), every storage key is recorded in ``pending_object_deletion`` and
the entry and attachment rows are deleted. Everything is database work in the request's
transaction, in this order: lock the account, read the entries, add the dataset, record the keys,
delete the rows, enqueue the e-mail, audit, end the sessions. A failure at any step raises and
``get_db`` rolls the transaction back, so nothing changes; the e-mail task sends only once the
dataset row is committed (PRB-083). The sessions live in Redis and cannot be rolled back: a failure
of the end-sessions step, or of the commit after it, leaves every database row as it was but ends
the user's sessions. No file is touched here: TASK-253 deletes them afterwards.
"""

from __future__ import annotations

import json
import logging
import re
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from app.api.errors import (
    AuthorizationError,
    ErasureNotificationUnavailableProblem,
    NotFoundError,
    UnauthenticatedError,
)
from app.audit.actions import AuditAction
from app.audit.service import AuditService
from app.auth.password import PasswordService
from app.auth.session import SessionService
from app.authz.service import AuthorizationService, Resource
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.anonymized_dataset import AnonymizedDataset
from app.db.models.attachment import Attachment
from app.db.models.audit import AuditOutcome
from app.db.models.clinical import ClinicalEntry
from app.db.repositories.account_repo import AccountRepository
from app.db.repositories.anonymized_dataset_repo import AnonymizedDatasetRepository
from app.db.repositories.erasure_repo import ErasureRepository
from app.identity.sysadmin_guard import refuse_removing_last_active_sysadmin

logger = logging.getLogger(__name__)

_RETENTION_YEARS = 5


_MEDIA_TYPE = re.compile(r"[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*")


def _media_type(content_type: str) -> str:
    """The lowercased ``type/subtype`` of a client-supplied content type, parameters dropped.

    The header is the client's: ``application/pdf; name="Jane Doe 1980-05-17.pdf"`` would carry a
    name, a date and a file name into the dataset (SR-024 AC 8).
    """
    media = content_type.split(";", 1)[0].strip().lower()
    return media if _MEDIA_TYPE.fullmatch(media) else "application/octet-stream"


def _rekeyed_entry(entry: ClinicalEntry, attachments: list[Attachment]) -> dict[str, Any]:
    """One entry as it is kept: the month (UTC), the full text and, per file, no identifying field.

    Nothing else is copied: no id, day, time, author, file name, storage key, checksum or DICOM
    value (SR-024 AC 8). The text is kept verbatim, as SR-024 AC 8 says.
    """
    return {
        "month": entry.occurred_at.astimezone(UTC).strftime("%Y-%m"),
        "text": entry.description,
        "files": [
            {"content_type": _media_type(a.content_type), "size": a.size, "removed": True}
            for a in attachments
        ],
    }


def retrieval_payload(dataset: AnonymizedDataset) -> dict[str, Any]:
    """The payload a retrieval returns: the stored payload plus the clinical entries, if any."""
    payload: dict[str, Any] = dict(dataset.payload or {})
    if dataset.clinical_entries is not None:
        payload["clinical_entries"] = json.loads(dataset.clinical_entries)
    return payload


@dataclass
class ErasureResult:
    dataset_id: uuid.UUID
    # Raw retrieval code — caller emails this; it is NEVER stored anywhere else
    retrieval_code: str


class ErasureService:
    def __init__(
        self,
        account_repo: AccountRepository,
        dataset_repo: AnonymizedDatasetRepository,
        session_svc: SessionService,
        password_svc: PasswordService,
        audit_svc: AuditService,
        authz_svc: AuthorizationService,
        erasure_repo: ErasureRepository,
    ) -> None:
        self._account_repo = account_repo
        self._dataset_repo = dataset_repo
        self._session_svc = session_svc
        self._password_svc = password_svc
        self._audit_svc = audit_svc
        self._authz_svc = authz_svc
        self._erasure_repo = erasure_repo

    def delete(self, actor: Account, account_id: uuid.UUID) -> ErasureResult:
        """Erase an account. Caller confirms intent at API layer.

        SYSADMIN only (or the account owner for self-deletion via API confirmation flow).
        """
        decision = self._authz_svc.decide(
            actor,
            "account:delete",
            Resource(
                resource_type="account",
                owner_id=account_id,
                patient_id=None,
                resource_id=str(account_id),
            ),
        )
        if not decision.allow:
            raise AuthorizationError("Only SYSADMIN or the account owner can request erasure.")

        return self._erase(account_id, requested_by=actor.id)

    def _erase(self, account_id: uuid.UUID, requested_by: uuid.UUID) -> ErasureResult:
        # The last active system administrator is refused before any lock on its row and before
        # any change (SR-034 AC 9); the advisory lock is taken here, ahead of the row lock below.
        target = self._account_repo.get_by_id(account_id)
        if target is not None:
            refuse_removing_last_active_sysadmin(
                self._account_repo,
                self._audit_svc,
                actor_id=requested_by,
                target=target,
                action=AuditAction.ACCOUNT_DELETED,
            )
        # The lock also holds back a concurrent insert of an entry for this patient, so none can
        # appear between the read below and the delete. A second erasure waits here and then finds
        # the account erased.
        account = self._account_repo.get_by_id_for_update(account_id)
        if account is None or account.status == AccountStatus.DELETED:
            raise NotFoundError(f"Account {account_id} not found.")

        # Capture PII before severing (email needed for retrieval code delivery)
        original_email = account.email
        payload: dict[str, Any] = {
            "original_user_type": account.user_type.value,
            "erasure_requested_at": datetime.now(UTC).isoformat(),
        }

        # Re-key a patient's clinical entries (SR-024 AC 7): read them now, delete them below
        is_patient = account.user_type == UserType.PATIENT
        pairs = self._erasure_repo.entries_with_attachments(account_id) if is_patient else []
        clinical_entries = (
            json.dumps([_rekeyed_entry(e, atts) for e, atts in pairs], ensure_ascii=False)
            if is_patient
            else None
        )

        # Sever all PII and credentials
        account.email = f"erased-{account_id}@deleted.invalid"
        account.password_hash = None
        account.first_name = None
        account.surname = None
        account.date_of_birth = None
        account.fhir_extensions = None
        account.activation_token_hash = None
        account.activation_token_expires_at = None
        account.status = AccountStatus.DELETED

        # Generate retrieval code — raw value goes to email only, never stored
        raw_code = secrets.token_urlsafe(32)
        code_hash = self._password_svc.hash(raw_code)

        # Create anonymized dataset (5-year retention)
        retention_deadline = datetime.now(UTC) + timedelta(days=_RETENTION_YEARS * 365)
        dataset = AnonymizedDataset(
            code_hash=code_hash,
            payload=payload,
            retention_deadline=retention_deadline,
            clinical_entries=clinical_entries,
        )
        self._dataset_repo.add(dataset)

        # The originals go in the same transaction as the dataset that now holds the text. The keys
        # are recorded before the rows that name them are deleted (SR-024 AC 9, ADR-0027).
        if is_patient:
            self._erasure_repo.add_pending_deletions(
                [a.storage_key for _, attachments in pairs for a in attachments]
            )
            self._erasure_repo.delete_attachments_and_entries(pairs)
        # Rendered e-mails with the patient's and the doctor's names (TASK-116) and credentials
        # (SR-034 AC 5) of any erased account
        self._erasure_repo.delete_notifications_of_appointments_of(account_id)
        self._erasure_repo.delete_password_history(account_id)

        # Enqueue the retrieval-code e-mail BEFORE anything outside the database changes (SR-024
        # AC 6, D-5, D-11): if it cannot be queued the erasure fails as a whole, the request's
        # transaction rolls back and the sessions stay valid. The code and the address are passed
        # to the task encrypted, and the raw code is never persisted. The task sends it only once
        # the dataset row is visible, i.e. this transaction committed (PRB-083): if the commit then
        # fails the row never appears and the task drops the code instead of e-mailing an erasure
        # that did not happen.
        try:
            from app.db.crypto import encrypt  # noqa: PLC0415
            from app.workers.email_tasks import send_erasure_code_email  # noqa: PLC0415

            # Address and code reach the broker only as field-encryption envelopes (PRB-074)
            send_erasure_code_email.delay(
                encrypt(original_email), encrypt(raw_code), str(dataset.id)
            )
        except Exception as exc:
            # No exc_info and no exception text: they can carry the broker URL or the address.
            logger.warning(
                "Failed to enqueue erasure code email for dataset %s; erasure rolled back",
                dataset.id,
            )
            raise ErasureNotificationUnavailableProblem() from exc

        self._audit_svc.record(
            actor=requested_by,
            action=AuditAction.ACCOUNT_DELETED,
            target_type="account",
            target_id=str(account_id),
            outcome=AuditOutcome.SUCCESS,
            ip=None,
        )
        self._audit_svc.record(
            actor=requested_by,
            action=AuditAction.DATA_ANONYMIZED,
            target_type="anonymized_dataset",
            target_id=str(dataset.id),
            outcome=AuditOutcome.SUCCESS,
            ip=None,
        )

        # Last: the sessions live outside the database and cannot be put back by a rollback, so
        # nothing that can fail runs after this (the commit itself aside)
        self._session_svc.invalidate_all(account_id)

        return ErasureResult(dataset_id=dataset.id, retrieval_code=raw_code)

    def retrieve_anonymized(self, code: str) -> AnonymizedDataset:
        """Look up an anonymized dataset by retrieval code.

        Uses Argon2id verify to find the matching hash.
        Lost/wrong code → generic denial; no recovery path.
        Expired datasets (past retention_deadline) are treated as not found.
        """
        # We can't do a direct hash lookup because Argon2id is non-deterministic.
        # The stored hash is Argon2id; we must scan all datasets and verify.
        # In practice the dataset count after erasure is very small.
        all_datasets = self._dataset_repo.list()
        for dataset in all_datasets:
            if self._password_svc.verify(dataset.code_hash, code):
                if dataset.retention_deadline < datetime.now(UTC):
                    raise NotFoundError("Anonymized dataset has expired.")
                self._audit_svc.record(
                    actor=None,
                    action=AuditAction.ANONYMIZED_RETRIEVAL,
                    target_type="anonymized_dataset",
                    target_id=str(dataset.id),
                    outcome=AuditOutcome.SUCCESS,
                    ip=None,
                )
                return dataset

        raise UnauthenticatedError("Invalid retrieval code.")
