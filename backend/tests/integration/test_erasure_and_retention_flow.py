"""TASK-110, flow 3: a patient's erasure, the retrieval code and the retention sweep, over HTTP.

SR-024 AC 1 to 3 and AC 7 to 9, SR-034 AC 5 to 7, RISK-002. Real application, PostgreSQL and
Redis (see ``conftest``): a patient with entries and files, the erasure through the delete route,
the retrieval with the e-mailed code, the deadline passed, the scheduled sweep and the refused
retrieval. The files live in ``MemoryObjectStore`` and are deleted by the same pass the lifespan
loop runs. The unit-level cases are TC-004.2, TC-004.3 and TC-004.8 to TC-004.13.
"""

from __future__ import annotations

import uuid

from sqlalchemy import select, text

from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.anonymized_dataset import AnonymizedDataset
from app.db.models.attachment import Attachment
from app.db.models.clinical import ClinicalEntry
from app.db.models.pending_object_deletion import PendingObjectDeletion
from app.workers.retention_tasks import erase_expired_anonymized_datasets
from tests.integration.conftest import Stack

PDF, PNG = b"%PDF scan 1", b"\x89PNG letter"
ENTRIES = (
    ("2025-11-02T16:45:00Z", "Cough for two weeks, chest clear."),
    ("2026-03-14T09:30:00Z", "Follow-up: cough resolved."),
)


def _retrieve(stack: Stack, code: str):
    return stack.anonymous().post("/anonymized-data/retrieve", json={"retrievalCode": code})


def test_erase_retrieve_deadline_passes_sweep_retrieval_refused(stack: Stack) -> None:
    admin = stack.signed_in(stack.seed(UserType.SYSADMIN))
    patient_account = stack.seed(UserType.PATIENT, first_name="Marguerite", surname="Okonkwo")
    doctor_account = stack.seed(UserType.DOCTOR, first_name="Bartholomew", surname="Vandersloot")
    other_patient_account = stack.seed(UserType.PATIENT)
    patient = stack.signed_in(patient_account)
    doctor = stack.signed_in(doctor_account)
    pid = str(patient_account.id)
    patient_cookie = patient.session_cookie
    assert patient_cookie and stack.redis.exists(f"session:{patient_cookie}") == 1

    # a patient with entries and files, all through the API (a doctor the patient granted access)
    for who in (patient_account, other_patient_account):
        granted = stack.signed_in(who).post(
            "/consents", json={"doctorId": str(doctor_account.id), "source": "MANUAL"}
        )
        assert granted.status_code == 201, granted.text
    entry_ids = []
    for occurred_at, description in ENTRIES:
        created = doctor.post(
            f"/patients/{pid}/clinical-entries",
            json={"occurredAt": occurred_at, "description": description},
        )
        assert created.status_code == 201, created.text
        entry_ids.append(created.json()["id"])
    other_entry = doctor.post(
        f"/patients/{other_patient_account.id}/clinical-entries",
        json={"occurredAt": "2026-01-05T08:00:00Z", "description": "Another patient."},
    ).json()["id"]
    uploaded = [
        stack.upload(doctor, entry_ids[0], "okonkwo-chest.pdf", "application/pdf", PDF),
        stack.upload(doctor, entry_ids[1], "marguerite-letter.png", "image/png", PNG),
    ]
    assert [r.status_code for r in uploaded] == [201, 201]
    stack.upload(doctor, other_entry, "keep.pdf", "application/pdf", b"%PDF other")
    with stack.db() as s:
        patient_keys = set(
            s.execute(select(Attachment.storage_key).where(Attachment.patient_id == uuid.UUID(pid)))
            .scalars()
            .all()
        )
    assert len(patient_keys) == 2 and patient_keys <= set(stack.store.objects)
    assert len(stack.store.objects) == 3
    download = doctor.get(f"/attachments/{uploaded[0].json()['id']}")
    assert download.status_code == 200 and download.content == PDF

    # delete: the confirmation is the row's own e-mail and type (SR-034 AC 6)
    wrong = admin.delete(
        f"/accounts/{pid}",
        json={"confirmEmail": "other@example.com", "confirmAccountType": "PATIENT"},
    )
    assert wrong.status_code == 400
    erased = admin.delete(
        f"/accounts/{pid}",
        json={"confirmEmail": patient_account.email, "confirmAccountType": "PATIENT"},
    )
    assert erased.status_code == 200, erased.text
    dataset_id = erased.json()["datasetId"]
    address, code = stack.retrieval_code(dataset_id)
    assert address == patient_account.email  # the e-mail is the only place the code is delivered

    # the person is gone (SR-024 AC 2, SR-034 AC 5, AC 7): no session, no sign-in, no row left
    assert patient.get("/me").status_code == 401
    assert stack.redis.exists(f"session:{patient_cookie}") == 0
    assert stack.anonymous().login(patient_account.email).status_code == 401
    with stack.db() as s:
        account = s.get(Account, patient_account.id)
        assert account.status == AccountStatus.DELETED
        assert (account.first_name, account.surname, account.password_hash) == (None, None, None)
        assert patient_account.email not in account.email
        left = s.execute(select(ClinicalEntry).where(ClinicalEntry.patient_id == account.id))
        assert left.scalars().all() == []
        assert s.execute(select(Attachment).where(Attachment.patient_id == account.id)).all() == []
        assert {k for (k,) in s.execute(select(PendingObjectDeletion.storage_key))} == patient_keys
    # the same address can be registered again (SR-034 AC 7)
    again = admin.post("/accounts", json={"email": patient_account.email, "userType": "PATIENT"})
    assert again.status_code == 201, again.text

    # the files go with the pass the loop runs after the response (SR-024 AC 9); the other
    # patient's stay
    result = stack.drain()
    assert (result.deleted, result.failed) == (2, 0)
    assert not patient_keys & set(stack.store.objects) and len(stack.store.objects) == 1

    # retrieve with the code: every entry, in full, by month, files only as removed (SR-024 AC 7, 8)
    retrieved = _retrieve(stack, code)
    assert retrieved.status_code == 200, retrieved.text
    assert retrieved.json()["datasetId"] == dataset_id
    kept = retrieved.json()["payload"]["clinical_entries"]
    assert [(e["month"], e["text"]) for e in kept] == [
        ("2025-11", ENTRIES[0][1]),
        ("2026-03", ENTRIES[1][1]),
    ]
    assert [e["files"] for e in kept] == [
        [{"content_type": "application/pdf", "size": len(PDF), "removed": True}],
        [{"content_type": "image/png", "size": len(PNG), "removed": True}],
    ]
    for needle in ("Marguerite", "Okonkwo", patient_account.email, pid, "okonkwo-chest"):
        assert needle not in retrieved.text
    assert _retrieve(stack, "not-the-code").status_code == 401

    # the deadline passes: the dataset is already refused as expired, before any sweep
    with stack.factory() as s:
        s.execute(
            text("UPDATE anonymized_dataset SET retention_deadline = now() - interval '1 day'")
        )
        s.commit()
    assert _retrieve(stack, code).status_code == 404

    # the retention sweep erases it, once, and audits it (SR-024 AC 4)
    swept = erase_expired_anonymized_datasets.apply().get()
    assert swept == {"erased": 1, "failed": 0}
    with stack.db() as s:
        assert s.execute(select(AnonymizedDataset)).scalars().all() == []
    assert stack.audit_actions().count("ANONYMIZED_DATASET_ERASED") == 1
    assert erase_expired_anonymized_datasets.apply().get() == {"erased": 0, "failed": 0}

    # nothing can retrieve it any more: the code is now an unknown code
    assert _retrieve(stack, code).status_code == 401
    actions = stack.audit_actions()
    for expected in ("ACCOUNT_DELETED", "DATA_ANONYMIZED", "ANONYMIZED_RETRIEVAL"):
        assert expected in actions
