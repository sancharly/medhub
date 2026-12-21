"""TASK-271 (PRB-125, CR-012 D-21, D-22): ``GET /patients/{patient_id}/attachments``.

Real PostgreSQL on the runtime role, the real services and the real ``get_db``. Covers the access
matrix (same decisions as the per-entry list), the union of the per-entry lists in the stated order,
the audit rows of D-22 (one ``AUTHZ_ALLOWED`` and one ``ATTACHMENT_ACCESS`` row targeting the
patient, whatever the number of entries), a failed commit, a constant number of statements and the
two indexes (SR-026 AC 6) on a seeded database.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, event, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_current_user
from app.audit.actions import AuditAction
from app.audit.service import AuditFieldError, AuditService
from app.auth.password import PasswordService
from app.db import roles
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.attachment import Attachment
from app.db.models.audit import AuditLog, AuditOutcome
from app.db.models.base import Base
from app.db.models.clinical import ClinicalEntry
from app.db.models.consent import ConsentGrant, ConsentSourceType
from app.db.repositories.account_repo import AccountRepository
from app.db.repositories.session import DbSession
from app.main import create_app
from postgres_image import POSTGRES_IMAGE


@pytest.fixture(scope="module")
def pg_engine():
    with PostgresContainer(POSTGRES_IMAGE) as container:
        engine = create_engine(container.get_connection_url())
        Base.metadata.create_all(engine)
        yield engine
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture(scope="module")
def runtime_engine(pg_engine):
    roles.apply(pg_engine, "medhub_app", "runtime-pw-4k9x2m7q")
    engine = create_engine(
        pg_engine.url.set(username="medhub_app", password="runtime-pw-4k9x2m7q"),
        pool_size=2,
        max_overflow=0,
    )
    yield engine
    engine.dispose()


class World:
    """Accounts, entries and attachments made on the owner connection, and a client per actor."""

    def __init__(self, owner: sessionmaker, runtime_engine) -> None:
        self.owner = owner
        self.runtime_engine = runtime_engine

    def account(self, user_type: UserType) -> Account:
        acct = Account(
            email=f"{uuid.uuid4().hex}@example.com",
            password_hash=PasswordService().hash("Correct-Horse-Battery-9!"),
            user_type=user_type,
            status=AccountStatus.ACTIVE,
        )
        with self.owner() as s:
            s.add(acct)
            s.commit()
            s.refresh(acct)
            s.expunge(acct)
        return acct

    def consent(self, patient: Account, doctor: Account, *, active: bool = True) -> None:
        with self.owner() as s:
            s.add(
                ConsentGrant(
                    patient_id=patient.id,
                    doctor_id=doctor.id,
                    source_type=ConsentSourceType.MANUAL,
                    active=active,
                )
            )
            s.commit()

    def entries(
        self, patient: Account, doctor: Account, per_entry: list[int]
    ) -> list[tuple[uuid.UUID, list[uuid.UUID]]]:
        """One entry per item of ``per_entry``, with that many attachments: (entry id, ids)."""
        made = []
        base = datetime.now(UTC)
        with self.owner() as s:
            for i, count in enumerate(per_entry):
                entry = ClinicalEntry(
                    patient_id=patient.id,
                    author_doctor_id=doctor.id,
                    occurred_at=base - timedelta(minutes=i),
                    description=f"entry {i}",
                )
                s.add(entry)
                s.flush()
                ids = []
                for j in range(count):
                    att = Attachment(
                        clinical_entry_id=entry.id,
                        patient_id=patient.id,
                        filename=f"f{i}-{j}.bin",
                        content_type="application/octet-stream",
                        size=1,
                        storage_key=f"attachments/{uuid.uuid4()}",
                        checksum="0" * 64,
                    )
                    s.add(att)
                    s.flush()
                    ids.append(att.id)
                made.append((entry.id, ids))
            s.commit()
        return made

    def client(self, actor: Account | None) -> TestClient:
        application = create_app()
        if actor is not None:

            def _actor(db: DbSession) -> Account:
                return AccountRepository(db).get_by_id(actor.id)  # type: ignore[return-value]

            application.dependency_overrides[get_current_user] = _actor
        return TestClient(application, raise_server_exceptions=False, client=("203.0.113.7", 5000))

    def audit(self) -> list[AuditLog]:
        with self.owner() as s:
            rows = s.execute(select(AuditLog).order_by(AuditLog.timestamp, AuditLog.id)).scalars()
            return list(rows)

    def clear_audit(self) -> None:
        with self.owner() as s:
            s.execute(delete(AuditLog))
            s.commit()


@pytest.fixture
def world(pg_engine, runtime_engine, monkeypatch):
    monkeypatch.setattr("app.db.repositories.session.get_engine", lambda: runtime_engine)
    owner = sessionmaker(bind=pg_engine)
    yield World(owner, runtime_engine)
    with owner() as s:
        for model in (AuditLog, Attachment, ClinicalEntry, ConsentGrant, Account):
            s.execute(delete(model))
        s.commit()


def _get(world: World, actor: Account | None, patient: Account):
    return world.client(actor).get(f"/api/v1/patients/{patient.id}/attachments")


# --- access: the decisions of the per-entry list -------------------------------------------------


def test_access_matrix_matches_the_per_entry_list(world: World) -> None:
    doctor, other_doctor = world.account(UserType.DOCTOR), world.account(UserType.DOCTOR)
    revoked_doctor = world.account(UserType.DOCTOR)
    patient, other_patient = world.account(UserType.PATIENT), world.account(UserType.PATIENT)
    admin, sysadmin = world.account(UserType.ADMIN), world.account(UserType.SYSADMIN)
    world.consent(patient, doctor)
    world.consent(patient, revoked_doctor, active=False)
    entry_id, _ = world.entries(patient, doctor, [1])[0]

    allowed = {
        "patient, own id": patient,
        "doctor with an active consent": doctor,
    }
    denied = {
        "another patient": other_patient,
        "doctor without consent": other_doctor,
        "doctor whose consent was revoked": revoked_doctor,
        "administrator": admin,
        "system administrator": sysadmin,
    }
    for name, actor in allowed.items():
        assert _get(world, actor, patient).status_code == 200, name
    for name, actor in denied.items():
        resp = _get(world, actor, patient)
        assert resp.status_code == 403, name
        # the per-entry list refuses the same callers in the same way
        per_entry = world.client(actor).get(f"/api/v1/clinical-entries/{entry_id}/attachments")
        assert per_entry.status_code == 403, name
        assert {**resp.json(), "instance": ""} == {**per_entry.json(), "instance": ""}, name
    assert _get(world, None, patient).status_code == 401


# --- content: the union of the per-entry lists, in order ----------------------------------------


def test_result_is_the_union_of_the_per_entry_lists_in_order(world: World) -> None:
    doctor, patient = world.account(UserType.DOCTOR), world.account(UserType.PATIENT)
    other = world.account(UserType.PATIENT)
    world.consent(patient, doctor)
    made = world.entries(patient, doctor, [2, 0, 3, 1])
    world.entries(other, doctor, [2])  # another patient's attachments must not appear

    resp = _get(world, patient, patient)
    assert resp.status_code == 200
    listed = resp.json()

    per_entry: list[dict] = []
    client = world.client(patient)
    for entry_id, _ in made:
        per_entry += client.get(f"/api/v1/clinical-entries/{entry_id}/attachments").json()
    assert sorted(a["id"] for a in listed) == sorted(a["id"] for a in per_entry)
    assert len(listed) == 6
    assert {a["clinicalEntryId"] for a in listed} == {str(e) for e, ids in made if ids}
    # by entry, then createdAt, then id
    keys = [(a["clinicalEntryId"], a["createdAt"], a["id"]) for a in listed]
    assert keys == sorted(keys)


# --- audit: one decision row and one access row per call, whatever the number of entries --------


@pytest.mark.parametrize("entries", [0, 1, 50])
def test_an_allowed_call_writes_two_rows(world: World, entries: int) -> None:
    doctor, patient = world.account(UserType.DOCTOR), world.account(UserType.PATIENT)
    world.consent(patient, doctor)
    world.entries(patient, doctor, [1] * entries)
    world.clear_audit()

    assert _get(world, doctor, patient).status_code == 200

    rows = world.audit()
    assert [(r.action, r.outcome) for r in rows] == [
        (AuditAction.AUTHZ_ALLOWED, AuditOutcome.SUCCESS),
        (AuditAction.ATTACHMENT_ACCESS, AuditOutcome.SUCCESS),
    ]
    decision, access = rows
    assert (decision.target_type, decision.target_id) == ("attachment", str(patient.id))
    assert (access.target_type, access.target_id) == ("patient", str(patient.id))
    assert access.actor_id == doctor.id and access.ip == "203.0.113.7"


def test_a_denied_call_writes_a_decision_row_and_no_access_row(world: World) -> None:
    doctor, patient = world.account(UserType.DOCTOR), world.account(UserType.PATIENT)
    world.entries(patient, doctor, [1, 1])
    world.clear_audit()

    assert _get(world, doctor, patient).status_code == 403

    assert [(r.action, r.outcome) for r in world.audit()] == [
        (AuditAction.AUTHZ_DENIED, AuditOutcome.FAILURE)
    ]


def test_the_per_entry_list_still_writes_its_two_rows(world: World) -> None:
    doctor, patient = world.account(UserType.DOCTOR), world.account(UserType.PATIENT)
    world.consent(patient, doctor)
    ((entry_id, _),) = world.entries(patient, doctor, [1])
    world.clear_audit()

    resp = world.client(doctor).get(f"/api/v1/clinical-entries/{entry_id}/attachments")

    assert resp.status_code == 200
    rows = world.audit()
    assert [(r.action, r.target_type, r.target_id) for r in rows] == [
        (AuditAction.AUTHZ_ALLOWED, "attachment", str(patient.id)),
        (AuditAction.ATTACHMENT_ACCESS, "attachment", str(entry_id)),
    ]


def test_a_failed_commit_serves_nothing_and_stores_no_access_row(world: World, monkeypatch) -> None:
    doctor, patient = world.account(UserType.DOCTOR), world.account(UserType.PATIENT)
    world.consent(patient, doctor)
    world.entries(patient, doctor, [1])
    world.clear_audit()

    def _boom(self: Session) -> None:
        raise OperationalError("COMMIT", {}, Exception("connection lost"))

    monkeypatch.setattr(Session, "commit", _boom)
    resp = _get(world, doctor, patient)
    monkeypatch.undo()

    assert 500 <= resp.status_code < 600
    assert "filename" not in resp.text
    assert AuditAction.ATTACHMENT_ACCESS not in [r.action for r in world.audit()]


def test_the_audit_writer_accepts_patient_with_a_uuid_only() -> None:
    service = AuditService(MagicMock())
    kwargs = dict(
        actor=uuid.uuid4(),
        action=AuditAction.ATTACHMENT_ACCESS,
        outcome=AuditOutcome.SUCCESS,
        ip=None,
    )
    service.record(target_type="patient", target_id=str(uuid.uuid4()), **kwargs)
    for bad in ("not-a-uuid", f"{uuid.uuid4()}:{uuid.uuid4()}", "a" * 40):
        with pytest.raises(AuditFieldError):
            service.record(target_type="patient", target_id=bad, **kwargs)


# --- cost: constant statements, both indexes ------------------------------------------------------


def _statements(world: World, actor: Account, patient: Account) -> list[tuple[str, tuple]]:
    seen: list[tuple[str, tuple]] = []

    def _capture(conn, cursor, statement, parameters, context, executemany):
        seen.append((statement, parameters))

    event.listen(world.runtime_engine, "before_cursor_execute", _capture)
    try:
        assert _get(world, actor, patient).status_code == 200
    finally:
        event.remove(world.runtime_engine, "before_cursor_execute", _capture)
    return seen


def test_statement_count_does_not_depend_on_the_number_of_entries(world: World) -> None:
    doctor = world.account(UserType.DOCTOR)
    counts = {}
    for entries in (1, 50):
        patient = world.account(UserType.PATIENT)
        world.consent(patient, doctor)
        world.entries(patient, doctor, [1] * entries)
        counts[entries] = len(_statements(world, doctor, patient))
    assert counts[1] == counts[50]


def test_the_two_lookups_use_their_indexes(world: World, pg_engine) -> None:
    doctor = world.account(UserType.DOCTOR)
    patients = [world.account(UserType.PATIENT) for _ in range(100)]
    world.consent(patients[0], doctor)
    with world.owner() as s:  # 100 patients x 100 entries x 1 attachment: 10 000 rows, as TC-018.5
        entries = [
            ClinicalEntry(
                id=uuid.uuid4(),
                patient_id=patient.id,
                author_doctor_id=doctor.id,
                occurred_at=datetime.now(UTC),
                description=f"entry {i}",
            )
            for patient in patients
            for i in range(100)
        ]
        s.add_all(entries)
        s.flush()
        s.add_all(
            Attachment(
                clinical_entry_id=entry.id,
                patient_id=entry.patient_id,
                filename="f.bin",
                content_type="application/octet-stream",
                size=1,
                storage_key=f"attachments/{uuid.uuid4()}",
                checksum="0" * 64,
            )
            for entry in entries
        )
        s.commit()
    with pg_engine.begin() as conn:
        conn.execute(text("ANALYZE"))

    statements = _statements(world, doctor, patients[0])
    lookups = [
        (sql, params)
        for sql, params in statements
        if sql.lstrip().upper().startswith("SELECT")
        and ("FROM clinical_entry" in sql or "FROM attachment" in sql)
    ]
    assert len(lookups) == 2
    plans = []
    with pg_engine.connect() as conn:
        for sql, params in lookups:
            plan = "\n".join(row[0] for row in conn.exec_driver_sql("EXPLAIN " + sql, params))
            plans.append(plan)
    assert "ix_clinical_entry_patient_id" in plans[0] and "Seq Scan" not in plans[0]
    assert "ix_attachment_clinical_entry_id" in plans[1] and "Seq Scan" not in plans[1]
