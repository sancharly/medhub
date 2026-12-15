"""TASK-268 (PRB-117, CR-012 D-15): the appointment time is an unambiguous instant, shown in the
clinic's time zone with the zone named.

SR-010 AC 1, AC 3, SR-035 AC 2, RISK-009 (TS-006, TC-006.x). Requests go through ``create_app()``
with the real ``get_db`` against a PostgreSQL container, as in ``test_mail_after_commit``; the
notification task runs for real on the stored row and only the SMTP send is captured.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_current_user
from app.auth.password import PasswordService
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.appointment import Appointment
from app.db.models.audit import AuditLog
from app.db.models.base import Base
from app.db.models.notification import InAppNotification
from app.main import create_app
from postgres_image import POSTGRES_IMAGE

DELAY = "app.workers.email_tasks.send_appointment_notification.delay"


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
    with maker() as s:
        for model in (InAppNotification, Appointment, AuditLog, Account):
            s.execute(delete(model))
        s.commit()


def _account(factory, user_type: UserType, **extra: object) -> Account:
    acct = Account(
        email=f"{uuid.uuid4().hex}@example.com",
        password_hash=PasswordService().hash("Correct-Horse-Battery-9!"),
        user_type=user_type,
        status=AccountStatus.ACTIVE,
        **extra,
    )
    with factory() as s:
        s.add(acct)
        s.commit()
        s.refresh(acct)
        s.expunge(acct)
    return acct


@pytest.fixture
def world(factory):
    admin = _account(factory, UserType.SYSADMIN)
    doctor = _account(factory, UserType.DOCTOR, surname="Casas")
    patient = _account(factory, UserType.PATIENT, first_name="Pia")
    application = create_app()
    application.dependency_overrides[get_current_user] = lambda: admin
    client = TestClient(application, raise_server_exceptions=False)
    client.cookies.set("medhub_csrf", "tok")
    client.headers["X-CSRF-Token"] = "tok"
    return client, doctor, patient


def _post(client: TestClient, doctor: Account, patient: Account, when: str):
    with patch(DELAY):
        return client.post(
            "/api/v1/appointments",
            json={"doctorId": str(doctor.id), "patientId": str(patient.id), "scheduledAt": when},
        )


def _stored(factory) -> list[datetime]:
    with factory() as s:
        return [row.scheduled_at for row in s.scalars(select(Appointment))]


# --- AC 1: a date and time with no zone is refused, nothing is created -------------------------


@pytest.mark.parametrize(
    "when", ["2031-05-16T09:30", "2031-05-16T09:30:00", "2031-05-16 09:30:00", "2031-05-16"]
)
def test_a_date_time_without_an_offset_is_refused_and_nothing_is_stored(
    world, factory, when: str
) -> None:
    client, doctor, patient = world
    response = _post(client, doctor, patient, when)
    # The API's request-validation answer (RFC 7807, 400), naming the field
    assert response.status_code == 400
    assert [e["field"] for e in response.json()["errors"]] == ["scheduledAt"]
    assert _stored(factory) == []


# --- AC 2: the stored instant is the typed wall time in the clinic's zone ----------------------


@pytest.mark.parametrize(
    ("typed", "instant"),
    [
        # CEST, UTC+2
        ("2031-05-16T09:30:00+02:00", datetime(2031, 5, 16, 7, 30, tzinfo=UTC)),
        # CET, UTC+1, the evening before the change to summer time (30 March 2031)
        ("2031-03-29T23:30:00+01:00", datetime(2031, 3, 29, 22, 30, tzinfo=UTC)),
        # the first minute after the change: 03:00 CEST is 01:00Z
        ("2031-03-30T03:00:00+02:00", datetime(2031, 3, 30, 1, 0, tzinfo=UTC)),
        # the night the clocks go back (26 October 2031): 02:30 CEST, then 02:30 CET
        ("2031-10-26T02:30:00+02:00", datetime(2031, 10, 26, 0, 30, tzinfo=UTC)),
        ("2031-10-26T02:30:00+01:00", datetime(2031, 10, 26, 1, 30, tzinfo=UTC)),
        # UTC is still a stated zone
        ("2031-05-16T07:30:00Z", datetime(2031, 5, 16, 7, 30, tzinfo=UTC)),
    ],
)
def test_the_stored_instant_is_the_time_typed_in_the_clinic_zone(
    world, factory, typed: str, instant: datetime
) -> None:
    client, doctor, patient = world
    response = _post(client, doctor, patient, typed)
    assert response.status_code == 201, response.text
    assert _stored(factory) == [instant]
    assert datetime.fromisoformat(response.json()["scheduledAt"]) == instant


# --- AC 3: the in-app notification and the e-mail state the same clock time and zone -----------


@pytest.mark.parametrize(
    ("typed", "shown"),
    [
        ("2031-05-16T09:30:00+02:00", "Friday 16 May 2031 at 09:30 (Europe/Madrid)"),
        ("2031-03-30T03:00:00+02:00", "Sunday 30 March 2031 at 03:00 (Europe/Madrid)"),
        ("2031-10-26T02:30:00+01:00", "Sunday 26 October 2031 at 02:30 (Europe/Madrid)"),
    ],
)
def test_the_notification_and_the_mail_show_the_clinic_time_and_zone(
    world, factory, typed: str, shown: str
) -> None:
    from app.workers.email_tasks import send_appointment_notification  # noqa: PLC0415

    client, doctor, patient = world
    appointment_id = _post(client, doctor, patient, typed).json()["id"]
    sent = []
    with patch("app.workers.email_tasks._send_smtp", side_effect=sent.append):
        send_appointment_notification.run(appointment_id)  # type: ignore[attr-defined]
    assert len(sent) == 1
    assert f"scheduled for {shown}." in sent[0].body
    with factory() as s:
        message = s.scalars(select(InAppNotification.message)).one()
    assert f"scheduled for {shown}." in message
    assert "UTC" not in message


def test_the_mail_uses_the_configured_zone_not_a_fixed_one(
    world, factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The same stored instant is written in whichever zone the clinic configures."""
    from app.core.config import get_settings  # noqa: PLC0415
    from app.workers.email_tasks import send_appointment_notification  # noqa: PLC0415

    client, doctor, patient = world
    appointment_id = _post(client, doctor, patient, "2031-05-16T16:45:00+02:00").json()["id"]
    monkeypatch.setenv("CLINIC_TIME_ZONE", "America/New_York")
    get_settings.cache_clear()
    sent = []
    with patch("app.workers.email_tasks._send_smtp", side_effect=sent.append):
        send_appointment_notification.run(appointment_id)  # type: ignore[attr-defined]
    assert "scheduled for Friday 16 May 2031 at 10:45 (America/New_York)." in sent[0].body
