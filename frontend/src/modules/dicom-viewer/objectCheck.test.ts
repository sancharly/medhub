import { describe, it, expect } from "vitest";
import { DecodeError, UnsupportedTransferSyntaxError } from "./errors";
import { readSeriesInstanceUid, refusalOf } from "./objectCheck";
import { dicomBytes, encapsulatedDicomBytes, identityDicomBytes } from "./testFixtures";

// TC-020.9 (RISK-003): what is read from an object's header before it is decoded.

describe("readSeriesInstanceUid", () => {
  it("reads the Series Instance UID from the header, without its padding", () => {
    expect(readSeriesInstanceUid(identityDicomBytes([[0x0020, 0x000e, "UI", "1.2.3.4"]]))).toBe(
      "1.2.3.4"
    );
  });

  it("is null when the object names no series, or is not a DICOM object", () => {
    expect(readSeriesInstanceUid(identityDicomBytes([]))).toBeNull();
    expect(readSeriesInstanceUid(new Uint8Array([1, 2, 3, 4]).buffer)).toBeNull();
    expect(readSeriesInstanceUid(new ArrayBuffer(0))).toBeNull();
  });
});

describe("refusalOf", () => {
  it("accepts an allowed transfer syntax", () => {
    expect(refusalOf(dicomBytes("1.2.840.10008.1.2.1"))).toBeNull();
  });

  it("refuses a transfer syntax outside the allow-list, naming it, and an object with none", () => {
    const refusal = refusalOf(dicomBytes("1.2.840.10008.1.2.4.50"));
    expect(refusal).toBeInstanceOf(UnsupportedTransferSyntaxError);
    expect((refusal as UnsupportedTransferSyntaxError).uid).toBe("1.2.840.10008.1.2.4.50");
    expect(refusalOf(dicomBytes(null))).toBeInstanceOf(UnsupportedTransferSyntaxError);
  });

  it("refuses a JPEG-family codestream that is cut short, as not decodable", () => {
    const cut = encapsulatedDicomBytes("1.2.840.10008.1.2.4.70", [0xff, 0xd8, 1, 2, 3, 4]);
    expect(refusalOf(cut)).toBeInstanceOf(DecodeError);
    const whole = encapsulatedDicomBytes("1.2.840.10008.1.2.4.70", [0xff, 0xd8, 1, 2, 0xff, 0xd9]);
    expect(refusalOf(whole)).toBeNull();
  });
});
