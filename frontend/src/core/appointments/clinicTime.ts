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

export type ClinicWallTime = { iso: string } | { problem: "invalid" | "skipped" | "repeated" };

const DAY_MS = 86_400_000;

/**
 * Reads the `datetime-local` value `typed` (`2031-05-16T09:30`) as clock time in `zone`. The result
 * is the time with that zone's offset on that date (`2031-05-16T09:30:00+02:00`), or the reason it
 * cannot be sent: the text is not a date and time (`invalid`), the time does not exist because the
 * clocks go forward (`skipped`), or it happens twice because the clocks go back (`repeated`): the
 * text alone would not say which hour was meant, so neither is guessed.
 */
export function clinicWallTime(typed: string, zone: string): ClinicWallTime {
  const match = WALL_TIME.exec(typed);
  if (!match) return { problem: "invalid" };
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  if (Number.isNaN(wallAsUtc)) return { problem: "invalid" };
  // The offsets in force a day before and a day after bracket any clock change on that day.
  const offsets = new Set([offsetMs(zone, wallAsUtc - DAY_MS), offsetMs(zone, wallAsUtc + DAY_MS)]);
  const found = [...offsets].filter(
    (offset) => wallClockAsUtc(zone, wallAsUtc - offset) === wallAsUtc
  );
  if (found.length === 0) return { problem: "skipped" };
  if (found.length > 1) return { problem: "repeated" };
  return { iso: `${typed}:00${offsetText(found[0])}` };
}

/** `clinicWallTime`'s ISO string, or null when the time cannot be sent. */
export function clinicWallTimeToIso(typed: string, zone: string): string | null {
  const result = clinicWallTime(typed, zone);
  return "iso" in result ? result.iso : null;
}

/**
 * The instant as clock time in `zone`, with the zone named, written as the notification mail
 * writes it so the two read the same: `Friday 16 May 2031 at 09:30 (Europe/Madrid)`. The locale is
 * fixed: the browser's own would change the order, the calendar and the digits.
 */
export function formatClinicTime(instant: string, zone: string): string {
  const part: Record<string, string> = {};
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: "h23",
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  for (const { type, value } of format.formatToParts(new Date(instant))) part[type] = value;
  return `${part.weekday} ${part.day} ${part.month} ${part.year} at ${part.hour}:${part.minute} (${zone})`;
}
