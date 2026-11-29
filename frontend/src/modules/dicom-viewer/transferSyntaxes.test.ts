import { describe, it, expect } from "vitest";
import { isAllowedTransferSyntax, TRANSFER_SYNTAXES } from "./transferSyntaxes";
import { readTransferSyntax } from "./readTransferSyntax";
import { dicomBytes } from "./testFixtures";

// TC-020.5 (SR-017 AC 11, RISK-003): the client transfer-syntax allow-list, ADR-0025 decision 4.

const ALLOWED = [
  "1.2.840.10008.1.2",
  "1.2.840.10008.1.2.1",
  "1.2.840.10008.1.2.1.99",
  "1.2.840.10008.1.2.2",
  "1.2.840.10008.1.2.5",
  "1.2.840.10008.1.2.4.57",
  "1.2.840.10008.1.2.4.70",
  "1.2.840.10008.1.2.4.80",
  "1.2.840.10008.1.2.4.90",
];

const REFUSED = [
  "1.2.840.10008.1.2.4.50", // JPEG Baseline
  "1.2.840.10008.1.2.4.51", // JPEG Extended
  "1.2.840.10008.1.2.4.81", // JPEG-LS near-lossless
  "1.2.840.10008.1.2.4.91", // JPEG 2000
  "1.2.840.10008.1.2.4.201", // HTJ2K lossless
  "1.2.840.10008.1.2.4.202", // HTJ2K RPCL lossless
  "1.2.840.10008.1.2.4.203", // HTJ2K
  "1.2.3.4.5.unknown",
  "1.2.840.10008.1.2.4.9", // a prefix of an allowed UID
  "",
];

describe("transfer-syntax allow-list", () => {
  it("holds exactly the nine syntaxes of decision H-2 (b)", () => {
    expect(TRANSFER_SYNTAXES.map((s) => s.uid)).toEqual(ALLOWED);
  });

  it.each(ALLOWED)("accepts %s", (uid) => {
    expect(isAllowedTransferSyntax(uid)).toBe(true);
  });

  it.each(REFUSED)("refuses %j", (uid) => {
    expect(isAllowedTransferSyntax(uid)).toBe(false);
  });

  it("refuses a missing transfer syntax", () => {
    expect(isAllowedTransferSyntax(null)).toBe(false);
  });
});

describe("readTransferSyntax", () => {
  it.each([...ALLOWED, ...REFUSED.filter(Boolean)])("reads %s from the file meta group", (uid) => {
    expect(readTransferSyntax(dicomBytes(uid))).toBe(uid);
  });

  it("returns null without (0002,0010)", () => {
    expect(readTransferSyntax(dicomBytes(null))).toBeNull();
  });

  it("returns null without the DICM preamble", () => {
    expect(readTransferSyntax(dicomBytes("1.2.840.10008.1.2.1", { preamble: false }))).toBeNull();
  });

  it("returns null for empty bytes", () => {
    expect(readTransferSyntax(new ArrayBuffer(0))).toBeNull();
  });
});
