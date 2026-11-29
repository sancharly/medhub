import { describe, it, expect } from "vitest";
import { everyFrameIsComplete } from "./everyFrameComplete";
import { dicomBytes, encapsulatedDicomBytes, encapsulatedFramesBytes } from "./testFixtures";

// TC-020.5 (RISK-003, SR-017 AC 5): a truncated JPEG-family codestream is refused before decode.

const JPEG_LOSSLESS_SV1 = "1.2.840.10008.1.2.4.70";
const JPEG_LS = "1.2.840.10008.1.2.4.80";
const JPEG_2000 = "1.2.840.10008.1.2.4.90";
const body = [0xff, 0xd8, 1, 2, 3, 4, 5, 6, 7, 8];

describe("everyFrameIsComplete", () => {
  it.each([
    ["JPEG Lossless SV1", JPEG_LOSSLESS_SV1],
    ["JPEG-LS", JPEG_LS],
    ["JPEG 2000", JPEG_2000],
  ])("accepts a %s frame that ends with the end-of-image marker", (_n, uid) => {
    expect(everyFrameIsComplete(encapsulatedDicomBytes(uid, [...body, 0xff, 0xd9]), uid)).toBe(
      true
    );
  });

  it("accepts the marker followed by one padding byte (odd-length stream)", () => {
    const stream = [...body.slice(0, 9), 0xff, 0xd9]; // 11 bytes: the fixture adds the pad byte
    expect(everyFrameIsComplete(encapsulatedDicomBytes(JPEG_LS, stream), JPEG_LS)).toBe(true);
  });

  it.each([JPEG_LOSSLESS_SV1, JPEG_LS, JPEG_2000])("refuses a truncated %s frame", (uid) => {
    expect(everyFrameIsComplete(encapsulatedDicomBytes(uid, body), uid)).toBe(false);
    expect(everyFrameIsComplete(encapsulatedDicomBytes(uid, [...body, 0xff]), uid)).toBe(false);
    // The end marker is 0xFF 0xD9: a stream ending in 0xFF and another marker byte is not complete.
    expect(everyFrameIsComplete(encapsulatedDicomBytes(uid, [...body, 0xff, 0xd0]), uid)).toBe(
      false
    );
    // And the other way round: a last byte 0xD9 without the 0xFF before it is not the marker either.
    expect(everyFrameIsComplete(encapsulatedDicomBytes(uid, [...body, 0x12, 0xd9]), uid)).toBe(
      false
    );
  });

  it("refuses an object with no pixel data, and one that cannot be parsed", () => {
    expect(everyFrameIsComplete(dicomBytes(JPEG_2000), JPEG_2000)).toBe(false);
    expect(everyFrameIsComplete(new Uint8Array([1, 2, 3]).buffer, JPEG_2000)).toBe(false);
  });

  it("does not judge syntaxes without a JPEG-family codestream", () => {
    expect(everyFrameIsComplete(dicomBytes("1.2.840.10008.1.2.1"), "1.2.840.10008.1.2.1")).toBe(
      true
    );
    expect(everyFrameIsComplete(dicomBytes("1.2.840.10008.1.2.5"), "1.2.840.10008.1.2.5")).toBe(
      true
    );
  });

  // QA-R1-1 of TASK-103: every frame is a slice, so every frame is judged, cut where the loader cuts it.
  describe("multi-frame objects", () => {
    const good1 = [0xff, 0xd8, 1, 1, 1, 1, 0xff, 0xd9];
    const good2 = [0xff, 0xd8, 2, 2, 2, 2, 0xff, 0xd9];
    const cut = (frame: number[]) => frame.slice(0, frame.length - 2); // the end marker is missing

    describe.each([
      ["with an empty offset table", false],
      ["with an offset table", true],
    ])("%s", (_name, offsetTable) => {
      const ts = JPEG_LOSSLESS_SV1;
      const check = (frames: number[][][]) =>
        everyFrameIsComplete(encapsulatedFramesBytes(ts, frames, { offsetTable }), ts);

      it("accepts complete frames", () => {
        expect(check([[good1], [good2]])).toBe(true);
      });
      it("accepts complete frames of odd length (a padding byte follows the marker)", () => {
        const odd = [0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]; // 7 bytes: the item holds one padding byte
        expect(check([[odd], [odd]])).toBe(true);
      });
      it("refuses a truncated first frame (the last frame alone was judged before)", () => {
        expect(check([[cut(good1)], [good2]])).toBe(false);
      });
      it("refuses a truncated second frame", () => {
        expect(check([[good1], [cut(good2)]])).toBe(false);
      });
      it("refuses a truncated middle frame of three", () => {
        expect(check([[good1], [cut(good2)], [good1]])).toBe(false);
      });
    });

    describe.each([
      ["with an empty offset table", false],
      ["with an offset table", true],
    ])("frames in several fragments, %s", (_name, offsetTable) => {
      const ts = JPEG_LS;
      const check = (frames: number[][][]) =>
        everyFrameIsComplete(encapsulatedFramesBytes(ts, frames, { offsetTable }), ts);
      const split = (frame: number[]) => [frame.slice(0, 4), frame.slice(4)];

      it("accepts complete frames", () => {
        expect(check([split(good1), split(good2)])).toBe(true);
      });
      it("refuses a second frame whose last fragment lacks the end marker", () => {
        expect(check([split(good1), [good2.slice(0, 4), good2.slice(4, 6)]])).toBe(false);
      });
    });
  });
});
