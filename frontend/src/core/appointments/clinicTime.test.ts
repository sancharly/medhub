import { afterEach, describe, expect, it, vi } from "vitest";
import { clinicWallTime, clinicWallTimeToIso, formatClinicTime } from "./clinicTime";

// TASK-268 (PRB-117, SR-010 AC 1, SR-035 AC 2): the typed time is clock time in the clinic's zone,
// whatever zone the browser is in. vitest.config.ts puts the browser in America/New_York.
const CLINIC = "Europe/Madrid";

describe("clinicWallTimeToIso", () => {
  it("the test runs in a browser zone that is not the clinic's", () => {
    expect(new Date(2031, 4, 16, 9, 30).getTimezoneOffset()).toBe(240);
  });

  it.each([
    // summer time (CEST, +02:00)
    ["2031-05-16T09:30", "2031-05-16T09:30:00+02:00"],
    // winter time (CET, +01:00)
    ["2031-01-10T09:30", "2031-01-10T09:30:00+01:00"],
    // clocks go forward on 30 March 2031 at 02:00 -> 03:00
    ["2031-03-29T23:30", "2031-03-29T23:30:00+01:00"],
    ["2031-03-30T01:59", "2031-03-30T01:59:00+01:00"],
    ["2031-03-30T03:00", "2031-03-30T03:00:00+02:00"],
    // clocks go back on 26 October 2031 at 03:00 -> 02:00
    ["2031-10-25T23:30", "2031-10-25T23:30:00+02:00"],
    ["2031-10-26T01:59", "2031-10-26T01:59:00+02:00"],
    ["2031-10-26T03:00", "2031-10-26T03:00:00+01:00"],
  ])("%s in the clinic zone is sent as %s", (typed, sent) => {
    expect(clinicWallTimeToIso(typed, CLINIC)).toBe(sent);
  });

  it("sends the same instant the offset states", () => {
    const sent = clinicWallTimeToIso("2031-05-16T09:30", CLINIC);
    expect(new Date(sent as string).toISOString()).toBe("2031-05-16T07:30:00.000Z");
  });

  it("refuses a time that does not exist because the clocks go forward", () => {
    expect(clinicWallTimeToIso("2031-03-30T02:30", CLINIC)).toBeNull();
  });

  it("refuses a time that happens twice because the clocks go back", () => {
    expect(clinicWallTimeToIso("2031-10-26T02:30", CLINIC)).toBeNull();
    expect(clinicWallTimeToIso("2031-10-26T02:00", CLINIC)).toBeNull();
    expect(clinicWallTimeToIso("2031-10-26T02:59", CLINIC)).toBeNull();
  });

  it("says why a time is refused", () => {
    expect(clinicWallTime("2031-03-30T02:30", CLINIC)).toEqual({ problem: "skipped" });
    expect(clinicWallTime("2031-10-26T02:30", CLINIC)).toEqual({ problem: "repeated" });
    expect(clinicWallTime("tomorrow", CLINIC)).toEqual({ problem: "invalid" });
    expect(clinicWallTime("2031-10-26T03:30", CLINIC)).toEqual({
      iso: "2031-10-26T03:30:00+01:00",
    });
  });

  it("handles a zone behind UTC and a half-hour zone", () => {
    expect(clinicWallTimeToIso("2031-07-01T09:30", "America/New_York")).toBe(
      "2031-07-01T09:30:00-04:00"
    );
    expect(clinicWallTimeToIso("2031-07-01T09:30", "Asia/Kolkata")).toBe(
      "2031-07-01T09:30:00+05:30"
    );
  });

  it("returns null for text that is not a date and time", () => {
    expect(clinicWallTimeToIso("", CLINIC)).toBeNull();
    expect(clinicWallTimeToIso("tomorrow", CLINIC)).toBeNull();
  });
});

describe("formatClinicTime", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes the clinic's clock time as the mail does, naming the zone, not the browser's", () => {
    expect(formatClinicTime("2031-05-16T07:30:00Z", CLINIC)).toBe(
      "Friday 16 May 2031 at 09:30 (Europe/Madrid)"
    );
  });

  it("writes the 24-hour clock and a two-digit day, as the mail does", () => {
    expect(formatClinicTime("2031-05-06T14:45:00Z", CLINIC)).toBe(
      "Tuesday 06 May 2031 at 16:45 (Europe/Madrid)"
    );
    expect(formatClinicTime("2031-05-06T22:05:00Z", CLINIC)).toBe(
      "Wednesday 07 May 2031 at 00:05 (Europe/Madrid)"
    );
  });

  it("shows the same wall time as typed on both sides of a clock change", () => {
    expect(formatClinicTime("2031-03-30T00:59:00Z", CLINIC)).toBe(
      "Sunday 30 March 2031 at 01:59 (Europe/Madrid)"
    );
    expect(formatClinicTime("2031-03-30T01:00:00Z", CLINIC)).toBe(
      "Sunday 30 March 2031 at 03:00 (Europe/Madrid)"
    );
    expect(formatClinicTime("2031-10-26T01:30:00Z", CLINIC)).toBe(
      "Sunday 26 October 2031 at 02:30 (Europe/Madrid)"
    );
  });

  it.each(["th-TH", "fa-IR", "ar-EG", "ja-JP-u-ca-japanese"])(
    "does not depend on the browser's locale (%s)",
    (locale) => {
      // A browser whose default locale is this one: the Buddhist, Persian or Japanese calendar and
      // non-Latin digits must not reach the page.
      const original = Intl.DateTimeFormat;
      vi.spyOn(Intl, "DateTimeFormat").mockImplementation(
        ((l?: unknown, o?: object) =>
          new original(l === undefined ? locale : (l as string), o)) as never
      );
      const toLocale = Date.prototype.toLocaleString;
      vi.spyOn(Date.prototype, "toLocaleString").mockImplementation(function (
        this: Date,
        l?: Intl.LocalesArgument,
        o?: Intl.DateTimeFormatOptions
      ) {
        return toLocale.call(this, l === undefined ? locale : l, o);
      });
      expect(formatClinicTime("2031-05-16T07:30:00Z", CLINIC)).toBe(
        "Friday 16 May 2031 at 09:30 (Europe/Madrid)"
      );
    }
  );
});
