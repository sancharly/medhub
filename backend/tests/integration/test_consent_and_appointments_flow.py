"""TASK-110, flow 1: consent grants and appointments decide a doctor's access, over HTTP.

SR-036 AC 1 to 4 and AC 7 (Cases A, B and C), SR-035 AC 5 to 7, SR-008 AC 2 to 4, SR-006 AC 1 to 3,
RISK-002. Real application, PostgreSQL and Redis (see ``conftest``); the doctor's access is read
as the doctor reads it: ``GET /patients/{id}/clinical-entries`` and the roster, with a session
opened through the login route. The unit-level cases are TC-002.3 and TC-006.2.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.db.models.account import UserType
from app.db.models.consent import ConsentGrant
from tests.integration.conftest import Api, Stack

SCHEDULED = (datetime.now(UTC) + timedelta(days=3)).isoformat()


class World:
    """A patient, the doctor under test, a doctor who writes the entries, and a bystander."""

    def __init__(self, stack: Stack) -> None:
        self.stack = stack
        admin = stack.seed(UserType.SYSADMIN)
        self.patient_account = stack.seed(UserType.PATIENT, first_name="Pia", surname="Patient")
        self.doctor_account = stack.seed(UserType.DOCTOR, first_name="Dora", surname="Doctor")
        writer = stack.seed(UserType.DOCTOR, first_name="Wanda", surname="Writer")
        bystander = stack.seed(UserType.DOCTOR, first_name="Bo", surname="Bystander")
        self.admin = stack.signed_in(admin)
        self.patient = stack.signed_in(self.patient_account)
        self.doctor = stack.signed_in(self.doctor_account)
        self.bystander = stack.signed_in(bystander)
        self.pid = str(self.patient_account.id)
        self.did = str(self.doctor_account.id)

        # The entry the doctor under test must be able to read: written by a doctor the patient
        # granted access to, the only way an entry gets in
        writer_api = stack.signed_in(writer)
        assert (
            self.patient.post(
                "/consents", json={"doctorId": str(writer.id), "source": "MANUAL"}
            ).status_code
            == 201
        )
        created = writer_api.post(
            f"/patients/{self.pid}/clinical-entries",
            json={"occurredAt": "2026-03-01T09:00:00Z", "description": "Annual review."},
        )
        assert created.status_code == 201, created.text
        self.entry_id = created.json()["id"]

    # the doctor under test and a bystander, as they read ---------------------------------------

    def reads(self, doctor: Api) -> int:
        return doctor.get(f"/patients/{self.pid}/clinical-entries").status_code

    def doctor_reads(self) -> int:
        return self.reads(self.doctor)

    def in_roster(self) -> bool:
        listed = self.doctor.get("/clinical-entries/patients")
        assert listed.status_code == 200
        return self.pid in {p["id"] for p in listed.json()}

    # consent and appointments ----------------------------------------------------------------

    def appointment(self) -> str:
        created = self.admin.post(
            "/appointments",
            json={"doctorId": self.did, "patientId": self.pid, "scheduledAt": SCHEDULED},
        )
        assert created.status_code == 201, created.text
        assert created.json()["state"] == "PENDING"
        return created.json()["id"]

    def confirm(self, appointment_id: str) -> None:
        response = self.patient.post(f"/appointments/{appointment_id}/confirm")
        assert response.status_code == 200, response.text
        assert response.json()["state"] == "CONFIRMED"

    def decline(self, appointment_id: str) -> None:
        response = self.patient.post(f"/appointments/{appointment_id}/decline")
        assert response.status_code == 200, response.text
        assert response.json()["state"] == "DECLINED"

    def grant_manually(self) -> str:
        response = self.patient.post("/consents", json={"doctorId": self.did, "source": "MANUAL"})
        assert response.status_code == 201, response.text
        return response.json()["id"]

    def grants(self) -> list[dict]:
        listed = self.patient.get("/me/consents")
        assert listed.status_code == 200
        return [g for g in listed.json() if g["doctorId"] == self.did]

    def active_sources(self) -> list[str]:
        return sorted(
            "MANUAL" if g["sourceType"] == "MANUAL" else f"APPOINTMENT:{g['appointmentId']}"
            for g in self.grants()
            if g["active"]
        )


@pytest.fixture
def world(stack: Stack) -> World:
    return World(stack)


def test_the_flow_starts_with_no_access_for_anyone_but_the_patient(world: World) -> None:
    """The control for every case below: with no grant the doctor is refused, and an unrelated
    doctor never reads (SR-006 AC 3, SR-008 AC 2)."""
    assert world.doctor_reads() == 403
    assert world.reads(world.bystander) == 403
    assert not world.in_roster()
    own = world.patient.get(f"/patients/{world.pid}/clinical-entries")
    assert own.status_code == 200 and len(own.json()) == 1


def test_a_pending_appointment_grants_nothing_until_the_patient_confirms(world: World) -> None:
    """SR-036 AC 3: an appointment that is Pending creates no grant; AC 1 and AC 2: the confirmation
    creates one, with no other action, and the doctor then reads the patient's entries."""
    appointment = world.appointment()
    assert world.doctor_reads() == 403 and world.grants() == []

    world.confirm(appointment)

    assert world.doctor_reads() == 200
    assert world.in_roster()
    assert world.active_sources() == [f"APPOINTMENT:{appointment}"]  # SR-036 AC 7: in the view
    entries = world.doctor.get(f"/patients/{world.pid}/clinical-entries").json()
    assert [e["description"] for e in entries] == ["Annual review."]
    assert world.reads(world.bystander) == 403


def test_case_a_declining_returns_the_doctor_to_no_access(world: World) -> None:
    """SR-036 AC 4, Case A: no prior access, confirmed, then declined -> no access again, at the
    next request, with no other action."""
    appointment = world.appointment()
    world.confirm(appointment)
    assert world.doctor_reads() == 200

    world.decline(appointment)

    assert world.doctor_reads() == 403
    assert not world.in_roster()
    assert world.active_sources() == []
    # the patient's view lists what gives access: the revoked row is gone from it (SR-036 AC 7,
    # PRB-118), and stays in the database and the audit log
    assert world.grants() == []


def test_case_b_declining_keeps_the_access_another_source_gave(world: World) -> None:
    """SR-036 AC 4, Case B: a manual grant first, the confirmation second; the decline removes only
    the appointment's grant and the doctor keeps reading through the manual one."""
    manual = world.grant_manually()
    appointment = world.appointment()
    world.confirm(appointment)
    assert world.active_sources() == sorted(["MANUAL", f"APPOINTMENT:{appointment}"])

    world.decline(appointment)

    assert world.doctor_reads() == 200
    assert world.active_sources() == ["MANUAL"]
    # revoking the remaining source ends it: the next request is refused (SR-008 AC 4)
    assert world.patient.delete(f"/consents/{manual}").status_code == 204
    assert world.doctor_reads() == 403
    assert not world.in_roster()


def test_case_b_with_two_confirmed_appointments_each_decline_removes_only_its_own(
    world: World,
) -> None:
    """SR-036 AC 4, Case B: the other source is a second appointment's confirmation."""
    first, second = world.appointment(), world.appointment()
    world.confirm(first)
    world.confirm(second)

    world.decline(first)
    assert world.doctor_reads() == 200
    assert world.active_sources() == [f"APPOINTMENT:{second}"]

    world.decline(second)
    assert world.doctor_reads() == 403


def test_declining_the_appointment_does_not_remove_the_grant_made_by_hand(world: World) -> None:
    """The manual grant is a source of its own: it comes first here, the decline last, and the
    grants are told apart by source, not by doctor (SR-036 Description)."""
    appointment = world.appointment()
    world.confirm(appointment)
    manual = world.grant_manually()

    world.decline(appointment)

    assert world.doctor_reads() == 200
    still = [g for g in world.grants() if g["active"]]
    assert [g["id"] for g in still] == [manual]


def test_case_c_declining_a_pending_appointment_changes_no_access(world: World) -> None:
    """SR-036 AC 3 and AC 4, Case C, with no other grant: nothing existed, nothing is revoked."""
    appointment = world.appointment()

    world.decline(appointment)

    assert world.doctor_reads() == 403
    assert world.grants() == []


def test_case_c_declining_a_pending_or_declined_appointment_keeps_the_manual_grant(
    world: World,
) -> None:
    """SR-036 AC 3 and AC 4, Case C, with a prior grant: declining an appointment the patient never
    confirmed (Pending) leaves it; declining it again (Declined) is refused and leaves it too."""
    manual = world.grant_manually()
    appointment = world.appointment()

    world.decline(appointment)
    assert world.doctor_reads() == 200
    assert [g["id"] for g in world.grants() if g["active"]] == [manual]

    again = world.patient.post(f"/appointments/{appointment}/decline")
    assert again.status_code == 409
    assert world.doctor_reads() == 200
    assert [g["id"] for g in world.grants() if g["active"]] == [manual]


def test_only_the_patient_confirms_or_declines_and_the_refusal_grants_nothing(
    world: World,
) -> None:
    """SR-035 AC 9 / SR-036 AC 1: the grant follows the patient's confirmation only; the doctor's
    own attempt is refused and creates none."""
    appointment = world.appointment()

    assert world.doctor.post(f"/appointments/{appointment}/confirm").status_code == 403
    assert world.doctor_reads() == 403 and world.grants() == []


def test_a_revocation_takes_effect_on_the_next_request_of_a_session_already_open(
    world: World,
) -> None:
    """SR-008 AC 4: the doctor's session is not touched; the very next read after the 204 is a
    403, then a new grant is read at once (no cached decision)."""
    manual = world.grant_manually()
    assert world.doctor_reads() == 200

    assert world.patient.delete(f"/consents/{manual}").status_code == 204
    assert world.doctor_reads() == 403

    world.grant_manually()
    assert world.doctor_reads() == 200


def test_each_grant_and_revocation_is_audited(world: World) -> None:
    """SR-036 AC 6, SR-008 AC 5: a row for the confirmation's grant and for its revocation."""
    before = world.stack.audit_actions()
    appointment = world.appointment()
    world.confirm(appointment)
    world.decline(appointment)

    added = world.stack.audit_actions()[len(before) :]
    assert added.count("CONSENT_GRANTED") == 1 and added.count("CONSENT_REVOKED") == 1
    assert "APPOINTMENT_CONFIRM" in added and "APPOINTMENT_DECLINE" in added

    # who acted and on what: the patient, on the appointment and on the grant it made
    # (the declined grant is no longer listed, so it is read from the table)
    with world.stack.db() as db:
        grant_id = str(
            db.scalar(select(ConsentGrant.id).where(ConsentGrant.appointment_id == appointment))
        )
    patient_id = world.patient_account.id
    for action, target_type, target_id in (
        ("APPOINTMENT_CONFIRM", "appointment", appointment),
        ("APPOINTMENT_DECLINE", "appointment", appointment),
        ("CONSENT_GRANTED", "consent_grant", grant_id),
        ("CONSENT_REVOKED", "consent_grant", grant_id),
    ):
        (row,) = [r for r in world.stack.audit_rows(action) if r.target_id == target_id]
        assert (row.actor_id, row.target_type) == (patient_id, target_type), action
