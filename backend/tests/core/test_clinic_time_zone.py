"""TASK-268 (PRB-117, CR-012 D-15): the clinic's time zone is a required, validated setting, and
the one place that writes an appointment time as text writes it in that zone, with the zone named.

SR-010 AC 1, SR-035 AC 2, ADD-010, ADD-026, RISK-009 (TS-006).
"""

from __future__ import annotations

import os
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.core.clinic_time import format_clinic_time
from app.core.config import Settings

BACKEND = Path(__file__).resolve().parents[2]
SECRET = "db-pw-8f3k2xq7"  # the password in the baseline DATABASE_URL (tests/conftest.py)


def _settings_error(monkeypatch: pytest.MonkeyPatch, value: str | None) -> str:
    if value is None:
        monkeypatch.delenv("CLINIC_TIME_ZONE")
    else:
        monkeypatch.setenv("CLINIC_TIME_ZONE", value)
    with pytest.raises(ValidationError) as exc:
        Settings()  # type: ignore[call-arg]
    return str(exc.value)


# --- AC 4: start-up refuses a missing or invalid zone ------------------------------------------


def test_a_valid_iana_zone_is_accepted(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CLINIC_TIME_ZONE", "America/Argentina/Buenos_Aires")
    assert Settings().clinic_time_zone == "America/Argentina/Buenos_Aires"  # type: ignore[call-arg]


def test_an_unset_zone_is_refused_naming_the_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    message = _settings_error(monkeypatch, None)
    assert "clinic_time_zone" in message.lower() and "required" in message.lower()


@pytest.mark.parametrize("value", ["", "   "])
def test_an_empty_zone_is_refused_naming_the_setting(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    assert "CLINIC_TIME_ZONE is required" in _settings_error(monkeypatch, value)


def test_an_unknown_zone_is_refused_naming_the_setting_and_the_value(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    message = _settings_error(monkeypatch, "Europe/Madird")
    assert "CLINIC_TIME_ZONE 'Europe/Madird' is not a known IANA time zone" in message


@pytest.mark.parametrize(
    "value",
    [
        "+01:00",
        "UTC+1",
        "CET",
        "CEST",
        "EST",
        "UTC",
        "../etc/passwd",
        "Etc/GMT+5",
        "Etc/GMT-14",
        "Etc/GMT",
    ],
)
def test_a_fixed_offset_or_an_abbreviation_is_refused(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    """Only a Region/City name carries the daylight-saving rules."""
    assert "CLINIC_TIME_ZONE" in _settings_error(monkeypatch, value)


def test_etc_utc_is_the_one_etc_name_accepted(monkeypatch: pytest.MonkeyPatch) -> None:
    """Every other Etc/ name is a fixed offset with its sign inverted (Etc/GMT+5 is UTC-5)."""
    monkeypatch.setenv("CLINIC_TIME_ZONE", "Etc/UTC")
    assert Settings().clinic_time_zone == "Etc/UTC"  # type: ignore[call-arg]


def test_the_message_holds_no_other_setting_value(monkeypatch: pytest.MonkeyPatch) -> None:
    assert SECRET not in _settings_error(monkeypatch, "Europe/Madird")


def _run_entry_point(code: str, zone: str | None) -> subprocess.CompletedProcess[str]:
    env = {k: v for k, v in os.environ.items() if k != "CLINIC_TIME_ZONE"}
    env.update(
        {
            "DATABASE_URL": f"postgresql://user:{SECRET}@localhost:5432/medhub",
            "REDIS_URL": "redis://localhost:6379/0",
            "OBJECT_STORE_ENDPOINT": "http://localhost:9000",
            "OBJECT_STORE_ACCESS_KEY": "test-access-key",
            "OBJECT_STORE_SECRET_KEY": "test-secret-key-24-chars-xx",
            "OBJECT_STORE_BUCKET": "medhub",
            "SMTP_HOST": "localhost",
            "AT_REST_ENCRYPTION_KEY": "dGVzdGtleXRlc3RrZXl0ZXN0a2V5dGVzdGtleTEyMzQ=",
            "AT_REST_ENCRYPTION_KEY_ID": "test",
        }
    )
    if zone is not None:
        env["CLINIC_TIME_ZONE"] = zone
    return subprocess.run(
        [sys.executable, "-c", code], cwd=BACKEND, env=env, capture_output=True, text=True
    )


_API = (
    "import asyncio\n"
    "from app.main import create_app\n"
    "async def go():\n"
    "    app = create_app()\n"
    "    async with app.router.lifespan_context(app):\n"
    "        pass\n"
    "asyncio.run(go())\n"
)
_WORKER = "import app.workers.celery_app\n"


@pytest.mark.parametrize("entry_point", [_API, _WORKER], ids=["api", "worker"])
@pytest.mark.parametrize("zone", [None, "", "Europe/Madird", "+01:00", "CET"])
def test_the_entry_points_exit_non_zero_before_serving(entry_point: str, zone: str | None) -> None:
    proc = _run_entry_point(entry_point, zone)
    assert proc.returncode != 0
    assert "CLINIC_TIME_ZONE" in proc.stderr or "clinic_time_zone" in proc.stderr
    assert SECRET not in proc.stderr


def test_the_worker_entry_point_starts_with_a_valid_zone() -> None:
    assert _run_entry_point(_WORKER, "Europe/Madrid").returncode == 0


# --- AC 2, AC 3: the text of a time, in the clinic's zone, with the zone named -----------------


@pytest.mark.parametrize(
    ("instant", "expected"),
    [
        # CEST (UTC+2): 09:30 typed in Madrid on 16 May is 07:30Z
        (datetime(2031, 5, 16, 7, 30, tzinfo=UTC), "Friday 16 May 2031 at 09:30 (Europe/Madrid)"),
        # CET (UTC+1) either side of the clock change of 30 March 2031 (02:00 -> 03:00 local)
        (datetime(2031, 3, 30, 0, 59, tzinfo=UTC), "Sunday 30 March 2031 at 01:59 (Europe/Madrid)"),
        (datetime(2031, 3, 30, 1, 0, tzinfo=UTC), "Sunday 30 March 2031 at 03:00 (Europe/Madrid)"),
        # CEST -> CET at 03:00 local on 26 October 2031: 02:30 happens twice, 00:30Z and 01:30Z
        (
            datetime(2031, 10, 26, 0, 30, tzinfo=UTC),
            "Sunday 26 October 2031 at 02:30 (Europe/Madrid)",
        ),
        (
            datetime(2031, 10, 26, 1, 30, tzinfo=UTC),
            "Sunday 26 October 2031 at 02:30 (Europe/Madrid)",
        ),
        (
            datetime(2031, 10, 26, 2, 0, tzinfo=UTC),
            "Sunday 26 October 2031 at 03:00 (Europe/Madrid)",
        ),
        # Afternoon, on a 24-hour clock (a 12-hour clock would write 04:45)
        (datetime(2031, 5, 6, 14, 45, tzinfo=UTC), "Tuesday 06 May 2031 at 16:45 (Europe/Madrid)"),
        # A winter date
        (
            datetime(2031, 1, 10, 9, 30, tzinfo=UTC),
            "Friday 10 January 2031 at 10:30 (Europe/Madrid)",
        ),
    ],
)
def test_the_time_is_written_in_the_clinic_zone_with_the_zone_named(
    instant: datetime, expected: str
) -> None:
    assert format_clinic_time(instant, "Europe/Madrid") == expected


def test_another_zone_of_the_clinic_shows_its_own_clock_time() -> None:
    instant = datetime(2031, 5, 16, 7, 30, tzinfo=UTC)
    assert format_clinic_time(instant, "America/New_York") == (
        "Friday 16 May 2031 at 03:30 (America/New_York)"
    )
