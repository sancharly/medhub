import { describe, expect, it } from "vitest";
import { clinicWallTimeToIso, formatClinicTime } from "./clinicTime";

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

  it("takes the second occurrence of a time that happens twice when the clocks go back", () => {
    expect(clinicWallTimeToIso("2031-10-26T02:30", CLINIC)).toBe("2031-10-26T02:30:00+01:00");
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
  it("shows the clock time in the clinic zone and names the zone, not the browser's zone", () => {
    expect(formatClinicTime("2031-05-16T07:30:00Z", CLINIC)).toBe(
      "5/16/2031, 9:30:00 AM (Europe/Madrid)"
    );
  });

  it("shows the same wall time as typed on both sides of a clock change", () => {
    expect(formatClinicTime("2031-03-30T00:59:00Z", CLINIC)).toBe(
      "3/30/2031, 1:59:00 AM (Europe/Madrid)"
    );
    expect(formatClinicTime("2031-03-30T01:00:00Z", CLINIC)).toBe(
      "3/30/2031, 3:00:00 AM (Europe/Madrid)"
    );
    expect(formatClinicTime("2031-10-26T01:30:00Z", CLINIC)).toBe(
      "10/26/2031, 2:30:00 AM (Europe/Madrid)"
    );
  });
});
