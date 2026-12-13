"""TASK-116 (CR-012 D-1, D-2): erasing a patient moves the clinical text into the dataset.

SR-024 AC 7 to AC 9, SR-022 AC 2, SR-034 AC 5, ADR-0027, TS-004. Requests go through
``create_app()`` with the real ``get_db`` (the request's own transaction and commit) against a
PostgreSQL container, with real repositories, so a rollback is PostgreSQL's. Only the broker
(``.delay``) and Redis (fakeredis) are replaced.

The world holds a patient and a doctor to erase, and a second patient and a second doctor whose
rows must come out of every erasure unchanged. The fixture keeps the patient's and the doctor's
names, e-mail addresses, birth date, ids, file names, storage keys, full dates and DICOM values out
of the entries' free text on purpose: SR-024 AC 8 keeps the text verbatim, so a name typed into the
text is the one stated exception (``test_a_name_in_the_free_text_is_kept``).
"""

from __future__ import annotations

import json
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any
from unittest.mock import patch

import fakeredis
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_current_user, get_redis, get_session_service
from app.auth.session import SessionService
from app.db.crypto import decrypt
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.anonymized_dataset import AnonymizedDataset
from app.db.models.appointment import Appointment, AppointmentState
from app.db.models.attachment import Attachment
from app.db.models.base import Base
from app.db.models.clinical import ClinicalEntry
from app.db.models.notification import InAppNotification
from app.db.models.password_history import PasswordHistory
from app.db.models.pending_object_deletion import PendingObjectDeletion
from app.db.repositories.anonymized_dataset_repo import AnonymizedDatasetRepository
from app.db.repositories.erasure_repo import ErasureRepository
from app.main import create_app
from postgres_image import POSTGRES_IMAGE
from tests.fake_key_store import FakeKeyStore

_TABLES = (
    "audit_log",
    "pending_object_deletion",
    "anonymized_dataset",
    "in_app_notification",
    "password_history",
    "appointment",
    "attachment",
    "clinical_entry",
    "consent_grant",
    "account",
)
_DELAY = "app.workers.email_tasks.send_erasure_code_email.delay"


@pytest.fixture(scope="module")
def pg_engine():
    with PostgresContainer(POSTGRES_IMAGE) as container:
        engine = create_engine(container.get_connection_url())
        Base.metadata.create_all(engine)
        yield engine
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def factory(pg_engine, monkeypatch) -> Iterator[sessionmaker[Session]]:
    monkeypatch.setattr("app.db.repositories.session.get_engine", lambda: pg_engine)
    maker = sessionmaker(bind=pg_engine)
    yield maker
    with pg_engine.begin() as conn:
        conn.execute(text("TRUNCATE " + ", ".join(_TABLES) + " CASCADE"))


@dataclass
class World:
    client: TestClient
    factory: sessionmaker[Session]
    redis: fakeredis.FakeRedis
    admin: Account
    patient: Account
    doctor: Account
    other_patient: Account
    other_doctor: Account
    patient_entries: list[uuid.UUID] = field(default_factory=list)
    patient_attachments: list[uuid.UUID] = field(default_factory=list)
    patient_keys: list[str] = field(default_factory=list)
    other_keys: list[str] = field(default_factory=list)
    store: FakeKeyStore = field(default_factory=FakeKeyStore)
    patient_notifications: list[uuid.UUID] = field(default_factory=list)
    doctor_notifications: list[uuid.UUID] = field(default_factory=list)
    patient_appointments: list[uuid.UUID] = field(default_factory=list)
    needles: dict[str, str] = field(default_factory=dict)

    def erase(self, target: Account):
        return self.client.request(
            "DELETE",
            f"/api/v1/accounts/{target.id}",
            json={"confirmEmail": target.email, "confirmAccountType": target.user_type.value},
        )


def _account(s: Session, user_type: UserType, **extra: Any) -> Account:
    acct = Account(
        email=f"{uuid.uuid4().hex[:8]}@example.com",
        password_hash="$argon2id$stored-hash",
        user_type=user_type,
        status=AccountStatus.ACTIVE,
        **extra,
    )
    s.add(acct)
    s.flush()
    return acct


def _entry(s: Session, patient: Account, doctor: Account, when: datetime, body: str) -> uuid.UUID:
    entry = ClinicalEntry(
        patient_id=patient.id, author_doctor_id=doctor.id, occurred_at=when, description=body
    )
    s.add(entry)
    s.flush()
    return entry.id


def _file(
    s: Session,
    entry: uuid.UUID,
    patient: Account,
    name: str,
    content_type: str,
    size: int,
    created: datetime,
    dicom: dict[str, object] | None = None,
) -> tuple[uuid.UUID, str]:
    key = f"attachments/{patient.id}/{uuid.uuid4()}/{name}"
    row = Attachment(
        clinical_entry_id=entry,
        patient_id=patient.id,
        filename=name,
        content_type=content_type,
        size=size,
        storage_key=key,
        checksum="c" * 64,
        dicom_metadata=dicom,
        created_at=created,
    )
    s.add(row)
    s.flush()
    return row.id, key


def _appointment(s: Session, patient: Account, doctor: Account, message: str) -> uuid.UUID:
    appt = Appointment(
        patient_id=patient.id,
        doctor_id=doctor.id,
        scheduled_at=datetime(2026, 2, 3, 10, 0, tzinfo=UTC),
        state=AppointmentState.CONFIRMED,
    )
    s.add(appt)
    s.flush()
    note = InAppNotification(
        recipient_account_id=patient.id, appointment_id=appt.id, message=message
    )
    s.add(note)
    s.flush()
    return note.id


# Entries out of order on purpose: the dataset lists them by occurred_at
TEXTS = (
    "Exertional chest pain, referred for imaging.",
    "Follow-up: pain resolved, continue current medication.",
    "Annual review, no new complaints.",
)


@pytest.fixture
def world(factory, pg_engine, monkeypatch, request) -> World:
    texts = getattr(request, "param", TEXTS)
    admin_id = None
    with factory() as s:
        admin = _account(s, UserType.SYSADMIN)
        patient = _account(
            s,
            UserType.PATIENT,
            first_name="Marguerite",
            surname="Okonkwo",
            date_of_birth=date(1980, 5, 17),
            fhir_extensions={"identifier": "mrn-okonkwo-884213"},
        )
        doctor = _account(s, UserType.DOCTOR, first_name="Bartholomew", surname="Vandersloot")
        other_patient = _account(
            s, UserType.PATIENT, first_name="Quentin", surname="Abernathy",
            date_of_birth=date(1991, 1, 9),
        )  # fmt: skip
        other_doctor = _account(s, UserType.DOCTOR, first_name="Imogen", surname="Featherstone")
        admin_id = admin.id
        w = World(
            client=None,  # type: ignore[arg-type]
            factory=factory,
            redis=fakeredis.FakeRedis(),
            admin=admin,
            patient=patient,
            doctor=doctor,
            other_patient=other_patient,
            other_doctor=other_doctor,
        )

        # the patient: three entries, the first inserted last; files on two of them
        e_mar = _entry(s, patient, doctor, datetime(2024, 3, 14, 9, 30, tzinfo=UTC), texts[0])
        e_nov = _entry(
            s, patient, other_doctor, datetime(2023, 11, 2, 16, 45, tzinfo=UTC), texts[1]
        )
        e_jan = _entry(s, patient, doctor, datetime(2025, 1, 29, 8, 5, tzinfo=UTC), texts[2])
        w.patient_entries = [e_mar, e_nov, e_jan]
        dicom = {
            "PatientName": "Okonkwo^Marguerite",
            "PatientID": "MRN-884213",
            "StudyDate": "20240314",
            "StudyInstanceUID": "1.2.826.0.1.3680043.8.498.1234",
            "InstitutionName": "Saint Quimby Hospital",
        }
        files = [
            _file(s, e_mar, patient, "okonkwo-ct-chest.dcm", "application/dicom", 2048,
                  datetime(2024, 3, 14, 10, 0, tzinfo=UTC), dicom),
            _file(s, e_mar, patient, "marguerite-referral.png", "image/png", 512,
                  datetime(2024, 3, 14, 10, 5, tzinfo=UTC)),
            _file(s, e_jan, patient, "scan-2025-01-29.pdf", "application/pdf", 4096,
                  datetime(2025, 1, 29, 9, 0, tzinfo=UTC)),
            # the client's header, parameters included (M-2): name, birth date and file name
            _file(s, e_nov, patient, "okonkwo-letter.pdf",
                  'Application/PDF; name="Marguerite Okonkwo 1980-05-17 okonkwo-letter.pdf"', 100,
                  datetime(2023, 11, 2, 17, 0, tzinfo=UTC)),
        ]  # fmt: skip
        w.patient_attachments = [f[0] for f in files]
        w.patient_keys = [f[1] for f in files]

        # the other patient, with the same doctor and the other one: must not change
        o1 = _entry(s, other_patient, doctor, datetime(2024, 3, 20, 9, 0, tzinfo=UTC), "Other A")
        o2 = _entry(
            s, other_patient, other_doctor, datetime(2024, 4, 1, 9, 0, tzinfo=UTC), "Other B"
        )
        _file(s, o1, other_patient, "abernathy-xray.dcm", "application/dicom", 999,
              datetime(2024, 3, 20, 9, 5, tzinfo=UTC), {"PatientName": "Abernathy^Quentin"},
        )  # fmt: skip
        _file(
            s,
            o2,
            other_patient,
            "notes.pdf",
            "application/pdf",
            77,
            datetime(2024, 4, 1, 9, 5, tzinfo=UTC),
        )
        s.add(PendingObjectDeletion(storage_key="attachments/earlier-erasure/old.bin"))

        # appointments: patient+doctor, patient+other doctor, other patient+doctor,
        # other patient+other doctor
        w.patient_notifications = [
            _appointment(s, patient, doctor,
                         "Dear Marguerite, Dr Vandersloot confirmed your visit."),
            _appointment(s, patient, other_doctor,
                         "Dear Marguerite, Dr Featherstone confirmed your visit."),
        ]  # fmt: skip
        w.doctor_notifications = [
            w.patient_notifications[0],
            _appointment(s, other_patient, doctor,
                         "Dear Quentin, Dr Vandersloot confirmed your visit."),
        ]  # fmt: skip
        _appointment(s, other_patient, other_doctor, "Dear Quentin, Dr Featherstone")
        w.patient_appointments = [
            a.id for a in s.scalars(select(Appointment).where(Appointment.patient_id == patient.id))
        ]
        for who in (patient, doctor, other_patient, other_doctor, admin):
            for i in range(2):
                s.add(PasswordHistory(account_id=who.id, password_hash=f"$argon2id$h{i}"))
        s.commit()
        w.other_keys = list(
            s.scalars(
                select(Attachment.storage_key).where(Attachment.patient_id == other_patient.id)
            )
        )
        for acct in (admin, patient, doctor, other_patient, other_doctor):
            s.refresh(acct)
            s.expunge(acct)

    w.needles = {
        "first name": "marguerite",
        "surname": "okonkwo",
        "doctor first name": "bartholomew",
        "doctor surname": "vandersloot",
        "email": patient.email,
        "email local part": patient.email.split("@")[0],
        "doctor email": doctor.email,
        "birth date iso": "1980-05-17",
        "birth date eu": "17/05/1980",
        "birth date dots": "17.05.1980",
        "birth date compact": "19800517",
        "patient id": str(patient.id),
        "doctor id": str(doctor.id),
        "other doctor id": str(other_doctor.id),
        **{f"entry id {i}": str(i_) for i, i_ in enumerate(w.patient_entries)},
        **{f"attachment id {i}": str(i_) for i, i_ in enumerate(w.patient_attachments)},
        "file name dicom": "okonkwo-ct-chest.dcm",
        "file name png": "marguerite-referral.png",
        "file name pdf": "scan-2025-01-29.pdf",
        **{f"appointment id {i}": str(i_) for i, i_ in enumerate(w.patient_appointments)},
        **{f"notification id {i}": str(i_) for i, i_ in enumerate(w.patient_notifications)},
        "content type parameter name": "name=",
        "content type file name": "okonkwo-letter",
        "fhir extension": "mrn-okonkwo",
        "entry time 1": "09:30:00",
        "entry time 2": "16:45:00",
        "entry time 3": "08:05:00",
        **{f"storage key {i}": k for i, k in enumerate(w.patient_keys)},
        "storage prefix": "attachments/",
        "date iso": "2024-03-14",
        "date eu": "14/03/2024",
        "date dots": "14.03.2024",
        "date compact": "20240314",
        "date long": "14 march 2024",
        "second date": "2023-11-02",
        "third date": "2025-01-29",
        "dicom name": "okonkwo^marguerite",
        "dicom id": "mrn-884213",
        "dicom uid": "1.2.826.0.1.3680043.8.498.1234",
        "dicom institution": "saint quimby",
        "dicom key": "studyinstanceuid",
        "checksum": "c" * 64,
    }

    # TASK-253: the background deletion after the response reaches this store, not a real one. It
    # starts down, so the rows of TASK-116's tests stay pending; the deletion tests bring it up.
    w.store = FakeKeyStore(
        [*w.patient_keys, *w.other_keys, "attachments/earlier-erasure/old.bin"], down=True
    )
    monkeypatch.setattr("app.identity.object_deletion._default_store", lambda: w.store)

    sessions = SessionService(w.redis)
    w.sessions = sessions  # type: ignore[attr-defined]
    w.live = {a.id: sessions.create_session(a).session for a in (patient, doctor)}  # type: ignore[attr-defined]

    from celery import _state as celery_state  # noqa: PLC0415

    monkeypatch.setattr(celery_state._tls, "current_app", None, raising=False)
    from app.workers.celery_app import celery_app  # noqa: PLC0415

    celery_app.set_default()
    celery_app.set_current()

    application = create_app()
    application.dependency_overrides[get_current_user] = lambda: _fresh_admin(factory, admin_id)
    application.dependency_overrides[get_session_service] = lambda: sessions
    application.dependency_overrides[get_redis] = lambda: w.redis
    w.client = TestClient(application, raise_server_exceptions=False)
    w.client.cookies.set("medhub_csrf", "tok")
    w.client.headers["X-CSRF-Token"] = "tok"
    return w


def _fresh_admin(factory, admin_id: uuid.UUID) -> Account:
    with factory() as s:
        acct = s.get(Account, admin_id)
        s.expunge(acct)
        return acct


# --- snapshots ---------------------------------------------------------------------------------


def _snapshot(factory) -> dict[str, dict[Any, Any]]:
    """Every row of every table the erasure can touch, by id."""
    with factory() as s:
        snap: dict[str, dict[Any, Any]] = {
            "account": {
                a.id: (
                    a.email,
                    a.status,
                    a.first_name,
                    a.surname,
                    a.date_of_birth,
                    a.password_hash,
                    json.dumps(a.fhir_extensions),
                )
                for a in s.scalars(select(Account))
            },
            "entry": {
                e.id: (e.patient_id, e.author_doctor_id, e.occurred_at, e.description)
                for e in s.scalars(select(ClinicalEntry))
            },
            "attachment": {
                a.id: (
                    a.clinical_entry_id,
                    a.patient_id,
                    a.filename,
                    a.storage_key,
                    json.dumps(a.dicom_metadata, sort_keys=True),
                )
                for a in s.scalars(select(Attachment))
            },
            "appointment": {
                a.id: (a.patient_id, a.doctor_id) for a in s.scalars(select(Appointment))
            },
            "notification": {
                n.id: (n.appointment_id, n.message) for n in s.scalars(select(InAppNotification))
            },
            "history": {
                h.id: (h.account_id, h.password_hash) for h in s.scalars(select(PasswordHistory))
            },
            "pending": {p.id: p.storage_key for p in s.scalars(select(PendingObjectDeletion))},
            "dataset": {d.id: d.code_hash for d in s.scalars(select(AnonymizedDataset))},
            "erasure_audit": {
                r[0]: r[1]
                for r in s.execute(
                    text(
                        "SELECT id, action FROM audit_log "
                        "WHERE action IN ('ACCOUNT_DELETED', 'DATA_ANONYMIZED')"
                    )
                )
            },
        }
    return snap


def _without(rows: dict[Any, Any], removed: set[Any]) -> dict[Any, Any]:
    return {k: v for k, v in rows.items() if k not in removed}


# --- failure points ----------------------------------------------------------------------------


@contextmanager
def _fail_after(cls: type, name: str, when: Callable[..., bool] = lambda *a, **k: True):
    """Run the real method (its changes are in the transaction), then raise."""
    original = getattr(cls, name)

    def wrapper(self, *args, **kwargs):
        result = original(self, *args, **kwargs)
        if when(*args, **kwargs):
            raise RuntimeError("injected failure")
        return result

    with patch.object(cls, name, wrapper):
        yield


def _audit_of(action: str) -> Callable[..., bool]:
    return lambda *a, **k: k.get("action") == action


def _failure_points() -> dict[str, Callable[[], Any]]:
    from app.audit.service import AuditService  # noqa: PLC0415

    return {
        "read the entries": lambda: _fail_after(ErasureRepository, "entries_with_attachments"),
        "add the dataset": lambda: _fail_after(AnonymizedDatasetRepository, "add"),
        "record the keys": lambda: _fail_after(ErasureRepository, "add_pending_deletions"),
        "delete the rows": lambda: _fail_after(ErasureRepository, "delete_attachments_and_entries"),
        "delete the notifications": lambda: _fail_after(
            ErasureRepository, "delete_notifications_of_appointments_of"
        ),
        "delete the password history": lambda: _fail_after(
            ErasureRepository, "delete_password_history"
        ),
        "audit the deletion": lambda: _fail_after(
            AuditService, "record", _audit_of("ACCOUNT_DELETED")
        ),
        "audit the anonymization": lambda: _fail_after(
            AuditService, "record", _audit_of("DATA_ANONYMIZED")
        ),
        "end the sessions": lambda: _fail_after(SessionService, "invalidate_all"),
    }


@pytest.mark.parametrize("point", list(_failure_points()))
def test_a_failure_at_any_step_changes_nothing(world: World, point: str) -> None:
    """SR-024 AC 9: the step ran, then failed: every row is as it was, nothing is pending."""
    before = _snapshot(world.factory)

    with patch(_DELAY), _failure_points()[point]():
        response = world.erase(world.patient)

    assert response.status_code == 500, response.text
    assert _snapshot(world.factory) == before


def test_a_failure_to_enqueue_the_e_mail_changes_nothing(world: World) -> None:
    """SR-024 AC 6 and AC 9: the broker is down after every database step has run."""
    before = _snapshot(world.factory)

    with patch(_DELAY, side_effect=ConnectionError("broker down")):
        response = world.erase(world.patient)

    assert response.status_code == 503
    assert _snapshot(world.factory) == before
    assert world.redis.exists(f"session:{world.live[world.patient.id].session_id}")  # type: ignore[attr-defined]


def test_a_failure_of_the_commit_changes_nothing(world: World, pg_engine) -> None:
    """SR-024 AC 9: every step succeeded and the request's own commit fails."""
    before = _snapshot(world.factory)
    commit = Session.commit

    def failing_commit(self: Session) -> None:
        if self.get_bind() is pg_engine:  # the request session; the audit pool is another engine
            raise RuntimeError("commit failed")
        commit(self)

    with patch(_DELAY), patch.object(Session, "commit", failing_commit):
        response = world.erase(world.patient)

    assert response.status_code == 500, response.text
    assert _snapshot(world.factory) == before


# --- success -----------------------------------------------------------------------------------


def _retrieve(world: World, code: str):
    return world.client.post("/api/v1/anonymized-data/retrieve", json={"retrievalCode": code})


def _erase_and_retrieve(world: World, target: Account) -> tuple[Any, dict[str, Any], str]:
    with patch(_DELAY) as delay:
        response = world.erase(target)
    assert response.status_code == 200, response.text
    code = decrypt(delay.call_args.args[1])
    retrieved = _retrieve(world, code)
    assert retrieved.status_code == 200, retrieved.text
    return response, retrieved.json(), code


def test_retrieval_returns_every_entry_in_full_by_month_with_files_removed(world: World) -> None:
    """SR-024 AC 7: text, month and year, and per file only type, size and the removed marker."""
    _, body, _ = _erase_and_retrieve(world, world.patient)

    assert body["payload"]["original_user_type"] == "PATIENT"
    assert body["payload"]["clinical_entries"] == [
        {
            "month": "2023-11",
            "text": TEXTS[1],
            "files": [{"content_type": "application/pdf", "size": 100, "removed": True}],
        },
        {
            "month": "2024-03",
            "text": TEXTS[0],
            "files": [
                {"content_type": "application/dicom", "size": 2048, "removed": True},
                {"content_type": "image/png", "size": 512, "removed": True},
            ],
        },
        {
            "month": "2025-01",
            "text": TEXTS[2],
            "files": [{"content_type": "application/pdf", "size": 4096, "removed": True}],
        },
    ]


def test_nothing_that_identifies_the_patient_or_the_doctor_is_stored_or_returned(
    world: World,
) -> None:
    """SR-024 AC 8: search the stored row (ciphertext column, its decrypted JSON, the plain JSONB
    payload) and the API response for each name, address, date, id, file name, key and DICOM value.
    """
    _, body, _ = _erase_and_retrieve(world, world.patient)

    with world.factory() as s:
        row = s.execute(text("SELECT * FROM anonymized_dataset")).mappings().one()
    raw_column = row["clinical_entries"]
    haystacks = {
        "API response": json.dumps(body, ensure_ascii=False),
        "whole stored row": json.dumps({k: str(v) for k, v in row.items()}),
        "decrypted clinical_entries": decrypt(raw_column),
        "plain JSONB payload": json.dumps(row["payload"]),
        "raw clinical_entries column": raw_column,
    }
    assert raw_column.startswith("mh1:")
    for place, haystack in haystacks.items():
        lowered = haystack.lower()
        for label, needle in world.needles.items():
            assert needle.lower() not in lowered, f"{label} found in {place}"
    # control: the search can find what is there (the text and a month)
    assert TEXTS[0].lower() in haystacks["decrypted clinical_entries"].lower()
    assert "2024-03" in haystacks["API response"]


@pytest.mark.parametrize(
    "world", [("Her sister Marguerite Okonkwo came along.", "b", "c")], indirect=True
)
def test_a_name_in_the_free_text_is_kept(world: World) -> None:
    """SR-024 AC 8's stated exception: entry text is kept verbatim, whatever it says. Only the text
    carries the name; everywhere else the search above still finds nothing."""
    _, body, _ = _erase_and_retrieve(world, world.patient)

    texts = [e["text"] for e in body["payload"]["clinical_entries"]]
    assert "Her sister Marguerite Okonkwo came along." in texts
    without_text = json.dumps(
        [{k: v for k, v in e.items() if k != "text"} for e in body["payload"]["clinical_entries"]]
    ).lower()
    assert "marguerite" not in without_text and "okonkwo" not in without_text


def test_the_stored_column_is_ciphertext_in_sql(world: World) -> None:
    """SR-022 AC 2: the entries are an ``mh1`` envelope in the table; the payload holds none."""
    _erase_and_retrieve(world, world.patient)

    with world.factory() as s:
        raw, payload = s.execute(
            text("SELECT clinical_entries, payload::text FROM anonymized_dataset")
        ).one()
    assert raw.startswith("mh1:")
    for body in TEXTS:
        assert body not in raw and body not in payload
    assert "clinical" not in payload and "month" not in payload


def test_after_the_erasure_the_originals_are_gone_and_only_the_patients_rows(
    world: World,
) -> None:
    """SR-024 AC 9: no entry or attachment of the patient remains, every key is pending, and every
    other row (another patient's entries and files, the doctors' accounts and appointments, the
    older pending row, other accounts' password history) is exactly as it was."""
    before = _snapshot(world.factory)
    _erase_and_retrieve(world, world.patient)
    after = _snapshot(world.factory)

    removed_entries = set(world.patient_entries)
    removed_files = set(world.patient_attachments)
    assert after["entry"] == _without(before["entry"], removed_entries)
    assert after["attachment"] == _without(before["attachment"], removed_files)
    assert not [e for e in after["entry"].values() if e[0] == world.patient.id]
    assert not [a for a in after["attachment"].values() if a[1] == world.patient.id]
    # the doctor's authored entries for the other patient stay
    assert [e for e in after["entry"].values() if e[1] == world.doctor.id]

    new_pending = set(after["pending"].values()) - set(before["pending"].values())
    assert new_pending == set(world.patient_keys)
    assert set(before["pending"].items()) <= set(after["pending"].items())
    assert len(after["pending"]) == len(before["pending"]) + len(world.patient_keys)

    # accounts: only the patient's row changed; appointments are not touched (CR-012 D-2)
    assert _without(after["account"], {world.patient.id}) == _without(
        before["account"], {world.patient.id}
    )
    assert after["account"][world.patient.id][1] == AccountStatus.DELETED
    assert after["account"][world.patient.id][6] == "null"  # fhir_extensions cleared (L-5)
    assert after["appointment"] == before["appointment"]
    assert len(after["dataset"]) == 1
    assert {a for a in after["erasure_audit"].values()} == {"ACCOUNT_DELETED", "DATA_ANONYMIZED"}

    # notifications of the patient's appointments and the patient's password history are gone;
    # the other patient's (also with the same doctor) stay
    assert after["notification"] == _without(
        before["notification"], set(world.patient_notifications)
    )
    assert after["history"] == _without(
        before["history"], {h for h, (a, _) in before["history"].items() if a == world.patient.id}
    )
    assert not world.redis.exists(
        f"session:{world.live[world.patient.id].session_id}"  # type: ignore[attr-defined]
    )
    assert world.redis.exists(f"session:{world.live[world.doctor.id].session_id}")  # type: ignore[attr-defined]


def test_a_patient_without_entries_gets_an_empty_list(world: World) -> None:
    """A patient with no entries is still a patient: the list is there and empty, and no other row
    changes."""
    with world.factory() as s:
        loner = _account(s, UserType.PATIENT, first_name="Lone", surname="Wolf")
        s.commit()
        s.refresh(loner)
        s.expunge(loner)
    before = _snapshot(world.factory)

    _, body, _ = _erase_and_retrieve(world, loner)

    assert body["payload"]["clinical_entries"] == []
    after = _snapshot(world.factory)
    assert after["entry"] == before["entry"] and after["attachment"] == before["attachment"]
    assert after["pending"] == before["pending"]


@pytest.mark.parametrize("who", ["doctor", "sysadmin"])
def test_other_account_types_lose_notifications_and_password_history_only(
    world: World, who: str
) -> None:
    """Only a PATIENT is re-keyed. An erased doctor's authored entries, their attachments and
    the appointments stay (they belong to the patients, CR-012 D-2); the dataset has no clinical
    list; the account's notifications (as patient or doctor) and password history go."""
    target = world.doctor if who == "doctor" else world.admin
    if who == "sysadmin":  # SR-034 AC 9: another active system administrator must remain
        with world.factory() as s:
            _account(s, UserType.SYSADMIN)
            s.commit()
    before = _snapshot(world.factory)

    _, body, _ = _erase_and_retrieve(world, target)

    after = _snapshot(world.factory)
    assert "clinical_entries" not in body["payload"]
    with world.factory() as s:
        assert s.execute(text("SELECT clinical_entries FROM anonymized_dataset")).scalar() is None
    for table in ("entry", "attachment", "appointment", "pending"):
        assert after[table] == before[table], table
    if who == "doctor":
        assert set(before["notification"]) - set(after["notification"]) == set(
            world.doctor_notifications
        )
        # the doctor's authored text is still readable for the patients
        assert any(e[1] == world.doctor.id for e in after["entry"].values())
    else:
        assert after["notification"] == before["notification"]
    assert not [h for h in after["history"].values() if h[0] == target.id]
    assert len([h for h in after["history"].values() if h[0] != target.id]) == len(
        [h for h in before["history"].values() if h[0] != target.id]
    )
    assert _without(after["account"], {target.id}) == _without(before["account"], {target.id})


def test_a_second_erasure_of_the_same_account_is_refused(world: World) -> None:
    """The lock makes a concurrent second request wait and then find the account erased."""
    _erase_and_retrieve(world, world.patient)
    before = _snapshot(world.factory)

    with patch(_DELAY) as delay:
        response = world.erase(world.patient)

    assert response.status_code == 400  # the confirmation no longer matches (the e-mail is gone)
    delay.assert_not_called()
    assert _snapshot(world.factory) == before


def test_service_refuses_an_account_already_erased(world: World) -> None:
    from app.api.errors import NotFoundError  # noqa: PLC0415
    from app.audit.service import AuditService  # noqa: PLC0415
    from app.auth.password import PasswordService  # noqa: PLC0415
    from app.authz.consent import ConsentService  # noqa: PLC0415
    from app.authz.service import AuthorizationService  # noqa: PLC0415
    from app.db.repositories.account_repo import AccountRepository  # noqa: PLC0415
    from app.db.repositories.audit_repo import AuditRepository  # noqa: PLC0415
    from app.db.repositories.consent_repo import ConsentRepository  # noqa: PLC0415
    from app.identity.erasure import ErasureService  # noqa: PLC0415

    _erase_and_retrieve(world, world.patient)
    with world.factory() as s:
        audit = AuditService(AuditRepository(s))
        svc = ErasureService(
            AccountRepository(s),
            AnonymizedDatasetRepository(s),
            SessionService(world.redis),
            PasswordService(),
            audit,
            AuthorizationService(ConsentService(ConsentRepository(s), audit), audit),
            ErasureRepository(s),
        )
        with patch(_DELAY) as delay, pytest.raises(NotFoundError):
            svc.delete(world.admin, world.patient.id)
        delay.assert_not_called()


def test_the_month_is_taken_in_utc(world: World) -> None:
    """The month is the only part of ``occurred_at`` kept: 23:59 UTC on the last day of a month
    stays in that month."""
    with world.factory() as s:
        _entry(
            s,
            world.patient,
            world.doctor,
            datetime(2024, 6, 30, 23, 59, tzinfo=UTC),
            "Late entry",
        )
        s.commit()

    _, body, _ = _erase_and_retrieve(world, world.patient)

    months = [e["month"] for e in body["payload"]["clinical_entries"]]
    assert months == sorted(months) and "2024-06" in months


@pytest.mark.parametrize(
    ("given", "kept"),
    [
        ("image/png", "image/png"),
        ("Application/PDF", "application/pdf"),
        ('application/pdf; name="Jane Doe 1980-05-17.pdf"', "application/pdf"),
        (" application/dicom ;x=1", "application/dicom"),
        ("Jane Doe", "application/octet-stream"),
        ("application/pdf Jane Doe", "application/octet-stream"),
        ("", "application/octet-stream"),
        ("/pdf", "application/octet-stream"),
        ("application/", "application/octet-stream"),
        ('name="Jane Doe 1980-05-17"; application/pdf', "application/octet-stream"),
    ],
)
def test_only_the_media_type_of_a_content_type_is_kept(given: str, kept: str) -> None:
    """SR-024 AC 8: the header is the client's; parameters and non-types are not stored."""
    from app.identity.erasure import _media_type  # noqa: PLC0415

    assert _media_type(given) == kept


# --- the lock and the fresh re-read, behaviourally (M-1) -----------------------------------------


class _Pause:
    """Pauses the first erasure after it has read the entries, until the test lets it go."""

    def __init__(self) -> None:
        self.reached = threading.Event()
        self.resume = threading.Event()
        self._first = True

    @contextmanager
    def installed(self):
        original = ErasureRepository.entries_with_attachments
        pause = self

        def wrapper(self_, *args, **kwargs):
            result = original(self_, *args, **kwargs)
            if pause._first:
                pause._first = False
                pause.reached.set()
                assert pause.resume.wait(30), "the test did not release the erasure"
            return result

        with patch.object(ErasureRepository, "entries_with_attachments", wrapper):
            try:
                yield self
            finally:
                self.resume.set()


def _second_client(world: World) -> TestClient:
    client = TestClient(world.client.app, raise_server_exceptions=False)
    client.cookies.set("medhub_csrf", "tok")
    client.headers["X-CSRF-Token"] = "tok"
    return client


def _in_thread(call):
    box: dict[str, Any] = {}

    def run() -> None:
        try:
            box["response"] = call()
        except BaseException as exc:  # noqa: BLE001 - reported by the assertion that reads it
            box["error"] = exc

    thread = threading.Thread(target=run)
    thread.start()
    return thread, box


def test_an_entry_cannot_be_added_between_the_read_and_the_delete(world: World, pg_engine) -> None:
    """SR-024 AC 9: the erasure is paused after it read the entries; an insert of an entry for the
    patient from another connection waits on the account row and times out, so no entry of the
    patient is left behind. Without the lock the insert commits and survives the erasure."""
    pause = _Pause()
    with patch(_DELAY), pause.installed():
        thread, box = _in_thread(lambda: world.erase(world.patient))
        assert pause.reached.wait(30)
        with pg_engine.connect() as other:
            other.execute(text("SET lock_timeout = '500ms'"))
            with pytest.raises(OperationalError) as caught:
                other.execute(
                    text(
                        "INSERT INTO clinical_entry (id, patient_id, author_doctor_id, "
                        "occurred_at, description) VALUES (gen_random_uuid(), :p, :d, now(), 'x')"
                    ),
                    {"p": world.patient.id, "d": world.doctor.id},
                )
            assert "lock" in str(caught.value.orig).lower()
        pause.resume.set()
        thread.join(30)

    assert box["response"].status_code == 200, box
    with world.factory() as s:
        assert (
            s.scalars(
                select(ClinicalEntry).where(ClinicalEntry.patient_id == world.patient.id)
            ).all()
            == []
        )


def test_two_concurrent_erasures_give_one_dataset_and_one_e_mail(world: World, pg_engine) -> None:
    """D-12: the second request waits on the account lock (seen in ``pg_stat_activity``), then reads
    the committed row afresh and is refused: 200 and 404, one dataset, one e-mail."""
    pause = _Pause()
    second = _second_client(world)
    with patch(_DELAY) as delay, pause.installed():
        first_thread, first = _in_thread(lambda: world.erase(world.patient))
        assert pause.reached.wait(30)
        second_thread, second_box = _in_thread(lambda: _erase_with(second, world.patient))
        waiting = False
        deadline = time.time() + 30
        while time.time() < deadline and not waiting:
            with pg_engine.connect() as conn:
                waiting = bool(
                    conn.execute(
                        text(
                            "SELECT count(*) FROM pg_stat_activity "
                            "WHERE wait_event_type = 'Lock' AND query ILIKE '%FOR UPDATE%'"
                        )
                    ).scalar()
                )
            time.sleep(0.1)
        assert waiting, "the second erasure did not wait on the account lock"
        pause.resume.set()
        first_thread.join(30)
        second_thread.join(30)

    statuses = sorted([first["response"].status_code, second_box["response"].status_code])
    assert statuses == [200, 404], (first, second_box)
    assert delay.call_count == 1
    with world.factory() as s:
        assert len(s.scalars(select(AnonymizedDataset)).all()) == 1


def _erase_with(client: TestClient, target: Account):
    return client.request(
        "DELETE",
        f"/api/v1/accounts/{target.id}",
        json={"confirmEmail": target.email, "confirmAccountType": target.user_type.value},
    )
