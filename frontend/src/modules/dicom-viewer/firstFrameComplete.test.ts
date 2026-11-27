import { describe, it, expect } from "vitest";
import { firstFrameIsComplete } from "./firstFrameComplete";
import { dicomBytes, encapsulatedDicomBytes } from "./testFixtures";

// TC-020.5 (RISK-003, SR-017 AC 5): a truncated JPEG-family codestream is refused before decode.

const JPEG_LOSSLESS_SV1 = "1.2.840.10008.1.2.4.70";
const JPEG_LS = "1.2.840.10008.1.2.4.80";
const JPEG_2000 = "1.2.840.10008.1.2.4.90";
const body = [0xff, 0xd8, 1, 2, 3, 4, 5, 6, 7, 8];

describe("firstFrameIsComplete", () => {
  it.each([
    ["JPEG Lossless SV1", JPEG_LOSSLESS_SV1],
    ["JPEG-LS", JPEG_LS],
    ["JPEG 2000", JPEG_2000],
  ])("accepts a %s frame that ends with the end-of-image marker", (_n, uid) => {
    expect(firstFrameIsComplete(encapsulatedDicomBytes(uid, [...body, 0xff, 0xd9]), uid)).toBe(
      true
    );
  });

  it("accepts the marker followed by one padding byte (odd-length stream)", () => {
    const stream = [...body.slice(0, 9), 0xff, 0xd9]; // 11 bytes: the fixture adds the pad byte
    expect(firstFrameIsComplete(encapsulatedDicomBytes(JPEG_LS, stream), JPEG_LS)).toBe(true);
  });

  it.each([JPEG_LOSSLESS_SV1, JPEG_LS, JPEG_2000])("refuses a truncated %s frame", (uid) => {
    expect(firstFrameIsComplete(encapsulatedDicomBytes(uid, body), uid)).toBe(false);
    expect(firstFrameIsComplete(encapsulatedDicomBytes(uid, [...body, 0xff]), uid)).toBe(false);
  });

  it("refuses an object with no pixel data, and one that cannot be parsed", () => {
    expect(firstFrameIsComplete(dicomBytes(JPEG_2000), JPEG_2000)).toBe(false);
    expect(firstFrameIsComplete(new Uint8Array([1, 2, 3]).buffer, JPEG_2000)).toBe(false);
  });

  it("does not judge syntaxes without a JPEG-family codestream", () => {
    expect(firstFrameIsComplete(dicomBytes("1.2.840.10008.1.2.1"), "1.2.840.10008.1.2.1")).toBe(
      true
    );
    expect(firstFrameIsComplete(dicomBytes("1.2.840.10008.1.2.5"), "1.2.840.10008.1.2.5")).toBe(
      true
    );
  });
});
