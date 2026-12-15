// The clinic's time zone (SR-010 AC 1, SR-035 AC 2, CR-012 D-15, PRB-117): an appointment time is
// typed, shown and mailed as clock time in the clinic's IANA zone, whatever zone the browser is
// in. Intl does the zone arithmetic, so there is no date library.

const WALL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

const partsFormat = new Map<string, Intl.DateTimeFormat>();

function formatterFor(zone: string): Intl.DateTimeFormat {
  let format = partsFormat.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    partsFormat.set(zone, format);
  }
  return format;
}

/** The wall clock of `zone` at `instant`, read as if it were UTC: `wallAsUtc - instant` is the offset. */
function wallClockAsUtc(zone: string, instant: number): number {
  const part: Record<string, number> = {};
  for (const { type, value } of formatterFor(zone).formatToParts(instant)) {
    part[type] = Number(value);
  }
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
}

const offsetMs = (zone: string, instant: number) => wallClockAsUtc(zone, instant) - instant;

function offsetText(ms: number): string {
  const sign = ms < 0 ? "-" : "+";
  const minutes = Math.abs(ms) / 60_000;
  const pad = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return `${sign}${pad(minutes / 60)}:${pad(minutes % 60)}`;
}

/**
 * Reads the `datetime-local` value `typed` (`2031-05-16T09:30`) as clock time in `zone` and returns
 * it with that zone's offset on that date (`2031-05-16T09:30:00+02:00`). Returns null when the text
 * is not a date and time, or when that time does not exist in the zone (the hour skipped when the
 * clocks go forward). A time that happens twice (the clocks go back) is the second occurrence.
 */
export function clinicWallTimeToIso(typed: string, zone: string): string | null {
  const match = WALL_TIME.exec(typed);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  if (Number.isNaN(wallAsUtc)) return null;
  // The offset in force depends on the instant, which depends on the offset: settle it in two steps.
  let offset = offsetMs(zone, wallAsUtc);
  offset = offsetMs(zone, wallAsUtc - offset);
  const instant = wallAsUtc - offset;
  if (wallClockAsUtc(zone, instant) !== wallAsUtc) return null;
  return `${typed}:00${offsetText(offset)}`;
}

/** The instant as clock time in `zone`, with the zone named: `5/16/2031, 9:30:00 AM (Europe/Madrid)`. */
export function formatClinicTime(instant: string, zone: string): string {
  return `${new Date(instant).toLocaleString(undefined, { timeZone: zone })} (${zone})`;
}
