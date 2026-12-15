"""The clinic's time zone: how an appointment time is written as text (SR-010 AC 1, SR-035 AC 2).

An appointment time is stored as an instant. Every place that shows it, in the web app and in the
notification, shows the clock time in the clinic's zone (``CLINIC_TIME_ZONE``) with the zone named.
"""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def zone_problem(name: str) -> str | None:
    """Why ``name`` cannot be the clinic's zone, or ``None`` when it can.

    Only an IANA ``Region/City`` name carries the daylight-saving rules: a fixed offset ("+01:00",
    "Etc/GMT+5") or an abbreviation ("CET", "UTC") is refused, though the tz database lists some of
    them. ``Etc/UTC`` is the one ``Etc/`` name accepted, for a clinic on UTC.
    """
    text = name.strip()
    if not text:
        return "CLINIC_TIME_ZONE is required"
    known = f"CLINIC_TIME_ZONE {text!r} is not a known IANA time zone"
    if "/" not in text:
        return known + " name (use the Region/City form, for example Europe/Madrid)"
    if text.startswith("Etc/") and text != "Etc/UTC":
        return f"CLINIC_TIME_ZONE {text!r} is a fixed offset, not a Region/City time zone"
    try:
        ZoneInfo(text)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return known
    return None


def format_clinic_time(instant: datetime, zone: str) -> str:
    """The instant as clock time in ``zone``, with the zone named: ``Friday 16 May 2031 at 09:30
    (Europe/Madrid)``. The web app writes the same clock time and the same label."""
    local = instant.astimezone(ZoneInfo(zone))
    return f"{local.strftime('%A %d %B %Y at %H:%M')} ({zone})"
