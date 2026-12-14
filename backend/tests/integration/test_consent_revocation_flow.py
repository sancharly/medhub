"""PRB-118 (TASK-263): the patient's list shows what gives access and a revoke that changes nothing
is refused, over HTTP.

SR-008 AC 3 and AC 4, SR-036 AC 4 and AC 7, RISK-001. Real application, PostgreSQL and Redis (see
``conftest``); the doctor's access is read as the doctor reads it. Unit-level cases are TC-002.3.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select

from app.db.models.account import UserType
from app.db.models.consent import ConsentGrant
from tests.integration.conftest import Api, Stack

SCHEDULED = (datetime.now(UTC) + timedelta(days=3)).isoformat()


class World:
    """A patient, the doctor under test and a doctor who writes an entry to read."""

    def __init__(self, stack: Stack) -> None:
        self.stack = stack
        self.patient_account = stack.seed(UserType.PATIENT, first_name="Pia", surname="Patient")
        self.doctor_account = stack.seed(UserType.DOCTOR, first_name="Dora", surname="Doctor")
        self.other_account = stack.seed(UserType.PATIENT, first_name="Otto", surname="Other")
        writer = stack.seed(UserType.DOCTOR, first_name="Wanda", surname="Writer")
        self.admin = stack.signed_in(stack.seed(UserType.SYSADMIN))
        self.patient = stack.signed_in(self.patient_account)
        self.other = stack.signed_in(self.other_account)
        self.doctor = stack.signed_in(self.doctor_account)
        self.pid = str(self.patient_account.id)
        self.did = str(self.doctor_account.id)
        assert (
            self.patient.post(
                "/consents", json={"doctorId": str(writer.id), "source": "MANUAL"}
            ).status_code
            == 201
        )
        created = stack.signed_in(writer).post(
            f"/patients/{self.pid}/clinical-entries",
            json={"occurredAt": "2026-03-01T09:00:00Z", "description": "Annual review."},
        )
        assert created.status_code == 201, created.text

    def doctor_reads(self) -> int:
        return self.doctor.get(f"/patients/{self.pid}/clinical-entries").status_code

    def grant(self, api: Api | None = None) -> tuple[int, str]:
        response = (api or self.patient).post(
            "/consents", json={"doctorId": self.did, "source": "MANUAL"}
        )
        return response.status_code, response.json()["id"]

    def listed(self) -> list[dict]:
        listed = self.patient.get("/me/consents")
        assert listed.status_code == 200
        return [g for g in listed.json() if g["doctorId"] == self.did]

    def count(self, action: str) -> int:
        return len(self.stack.audit_rows(action))

    def active_rows(self) -> int:
        with self.stack.db() as s:
            return s.scalar(
                select(func.count())
                .select_from(ConsentGrant)
                .where(ConsentGrant.doctor_id == self.doctor_account.id, ConsentGrant.active)
            )


@pytest.fixture
def world(stack: Stack) -> World:
    return World(stack)


def test_grant_revoke_grant_lists_one_row_and_a_stale_revoke_is_refused(world: World) -> None:
    """PRB-118 reproduction (SR-008 AC 3 and AC 4, SR-036 AC 7): the revoked row is no longer
    listed, the DELETE of it answers 409 and changes nothing, and revoking the listed row ends
    the doctor's access on the next request."""
    _, first = world.grant()
    assert world.patient.delete(f"/consents/{first}").status_code == 204
    status, second = world.grant()
    assert status == 201 and second != first

    listed = world.listed()
    assert [g["id"] for g in listed] == [second] and listed[0]["active"] is True

    revoked_before = world.count("CONSENT_REVOKED")
    stale = world.patient.delete(f"/consents/{first}")
    assert stale.status_code == 409
    assert stale.headers["content-type"].startswith("application/problem+json")
    assert stale.json()["type"].endswith("consent-grant-not-active")
    assert world.count("CONSENT_REVOKED") == revoked_before
    assert world.doctor_reads() == 200 and [g["id"] for g in world.listed()] == [second]

    assert world.patient.delete(f"/consents/{second}").status_code == 204
    assert world.doctor_reads() == 403
    assert world.listed() == []


def test_the_grant_of_another_patient_is_still_a_404(world: World) -> None:
    """SR-008 AC 3: ownership is checked before the state of the grant."""
    _, grant = world.grant()
    assert world.other.delete(f"/consents/{grant}").status_code == 404
    assert world.patient.delete(f"/consents/{grant}").status_code == 204
    assert world.other.delete(f"/consents/{grant}").status_code == 404  # revoked, still not theirs


def test_a_second_manual_grant_returns_the_existing_one(world: World) -> None:
    """One active manual grant per doctor: the second answer is the first row, one audit row,
    and one revoke ends the access."""
    granted = world.count("CONSENT_GRANTED")
    status, first = world.grant()
    assert status == 201
    status, again = world.grant()
    assert status == 201 and again == first
    assert world.count("CONSENT_GRANTED") == granted + 1
    assert [g["id"] for g in world.listed()] == [first]

    assert world.patient.delete(f"/consents/{first}").status_code == 204
    assert world.doctor_reads() == 403


def test_two_simultaneous_manual_grants_leave_one_active_row(world: World) -> None:
    """The same under concurrency: two connections, two requests at once."""
    second_session = world.stack.signed_in(world.patient_account)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(world.grant, [world.patient, second_session]))
    assert [status for status, _ in results] == [201, 201]
    assert results[0][1] == results[1][1]
    assert world.active_rows() == 1
    assert world.patient.delete(f"/consents/{results[0][1]}").status_code == 204
    assert world.doctor_reads() == 403


def test_an_appointment_grant_beside_a_manual_one_is_not_merged(world: World) -> None:
    """SR-036 AC 4: appointment grants are per appointment; the manual grant is a source of its
    own and a revoke of it leaves the appointment's access."""
    _, manual = world.grant()
    created = world.admin.post(
        "/appointments",
        json={"doctorId": world.did, "patientId": world.pid, "scheduledAt": SCHEDULED},
    )
    assert created.status_code == 201, created.text
    confirmed = world.patient.post(f"/appointments/{created.json()['id']}/confirm")
    assert confirmed.status_code == 200, confirmed.text
    assert len(world.listed()) == 2

    assert world.patient.delete(f"/consents/{manual}").status_code == 204
    assert world.doctor_reads() == 200
    assert [g["sourceType"] for g in world.listed()] == ["APPOINTMENT"]
