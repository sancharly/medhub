import { describe, it, expect } from "vitest";
import { SeriesRefusedError } from "./errors";
import {
  FRAME_ORDER_NOTICE,
  INSTANCE_ORDER_NOTICE,
  orderSlices,
  seriesInstanceUidOf,
  slicesOf,
  type Slice,
} from "./series";

// TC-020.8 (SR-017 AC 3; RISK-003; ADR-0025 decision 5): the ordering rule and its fallback, on
// generated metadata (no pixel data is decoded).

const AXIAL = [1, 0, 0, 0, 1, 0];
const SAGITTAL = [0, 1, 0, 0, 0, -1];
const OBLIQUE = [1, 0, 0, 0, Math.SQRT1_2, Math.SQRT1_2];

/** A single-frame slice; `at` is its Image Position (Patient), `null` for none. */
function slice(
  name: string,
  instanceNumber: number | null,
  position: number[] | null,
  orientation: number[] | null = AXIAL,
  extra: Partial<Slice> = {}
): Slice {
  return {
    imageId: name,
    objectIndex: Number(name.replace(/\D/g, "")) || 0,
    frame: 0,
    frameCount: 1,
    instanceNumber,
    position,
    orientation,
    ...extra,
  };
}
const ids = (result: { slices: Slice[] }) => result.slices.map((one) => one.imageId);

describe("orderSlices: by position along the normal (ADR-0025 decision 5)", () => {
  it("sorts shuffled axial slices by the position along z, ascending", () => {
    const shuffled = [30, 0, 20, 10, 40].map((z, i) => slice(`s${i}`, i, [-100, -100, z]));
    const result = orderSlices(shuffled);
    expect(result.slices.map((one) => one.position![2])).toEqual([0, 10, 20, 30, 40]);
    expect(result.notice).toBeNull();
  });

  it("sorts sagittal slices by the dot product with their own normal, here -x", () => {
    // normal = row x column = (-1, 0, 0): the position along it grows as x falls.
    const result = orderSlices(
      [5, -20, 12, 0].map((x, i) => slice(`s${i}`, i, [x, 0, 0], SAGITTAL))
    );
    expect(result.slices.map((one) => one.position![0])).toEqual([12, 5, 0, -20]);
    expect(result.notice).toBeNull();
  });

  it("sorts oblique slices by the dot product, not by one coordinate", () => {
    // The normal is (0, -sin, cos) of 45 degrees: y and z both count.
    const along = (p: number[]) => (p[2] - p[1]) * Math.SQRT1_2;
    const positions = [
      [0, 10, 0],
      [0, 0, 5],
      [0, -3, 1],
      [0, 20, 30],
    ];
    const result = orderSlices(positions.map((p, i) => slice(`s${i}`, 4 - i, p, OBLIQUE)));
    expect(result.slices.map((one) => along(one.position!))).toEqual(
      positions.map(along).sort((a, b) => a - b)
    );
    expect(result.notice).toBeNull();
  });

  it("is not changed by the Instance Numbers: reversed numbers give the same geometric order", () => {
    const forward = [0, 1, 2, 3].map((i) => slice(`s${i}`, i, [0, 0, i * 5]));
    const reversed = [0, 1, 2, 3].map((i) => slice(`s${i}`, 100 - i, [0, 0, i * 5]));
    expect(ids(orderSlices(reversed))).toEqual(ids(orderSlices(forward)));
    expect(ids(orderSlices(reversed))).toEqual(["s0", "s1", "s2", "s3"]);
  });

  it("accepts orientations that agree within 1e-3 and positions that are more than 1e-3 apart", () => {
    const result = orderSlices([
      slice("s0", 1, [0, 0, 0.002], AXIAL),
      slice("s1", 2, [0, 0, 0], [1, 0, 0, 0, 1, 0.0005]),
    ]);
    expect(ids(result)).toEqual(["s1", "s0"]);
    expect(result.notice).toBeNull();
  });

  it("does not need to order one slice", () => {
    const one = [slice("s0", 1, null, null)];
    expect(orderSlices(one)).toEqual({ slices: one, notice: null });
  });
});

describe("orderSlices: ambiguous geometry falls back to the Instance Number, with a notice (RISK-003)", () => {
  it("names a slice with no position, and orders by Instance Number", () => {
    const result = orderSlices([
      slice("s0", 3, [0, 0, 0]),
      slice("s1", 1, null),
      slice("s2", 2, [0, 0, 20]),
    ]);
    expect(ids(result)).toEqual(["s1", "s2", "s0"]);
    expect(result.notice?.headline).toBe(INSTANCE_ORDER_NOTICE);
    expect(result.notice?.headline).toBe("Slice order taken from instance numbers");
    expect(result.notice?.details).toEqual(["no image position: instance 1"]);
  });

  it("names a slice with no orientation", () => {
    const result = orderSlices([slice("s0", 2, [0, 0, 0], null), slice("s1", 1, [0, 0, 5])]);
    expect(ids(result)).toEqual(["s1", "s0"]);
    expect(result.notice?.details).toEqual(["no image orientation: instance 2"]);
  });

  it("falls back when the orientations differ by more than 1e-3", () => {
    const result = orderSlices([
      slice("s0", 2, [0, 0, 0], AXIAL),
      slice("s1", 1, [0, 0, 5], [1, 0, 0, 0, 1, 0.0011]),
    ]);
    expect(ids(result)).toEqual(["s1", "s0"]);
    expect(result.notice?.details).toEqual(["the image orientations differ"]);
  });

  it("falls back, and lists the slices that share a position, within 1e-3 mm", () => {
    const result = orderSlices([
      slice("s0", 5, [0, 0, 0]),
      slice("s1", 4, [0, 0, 10]),
      slice("s2", 3, [0, 0, 10.0009]),
      slice("s3", 2, [0, 0, 30]),
      slice("s4", 1, [5, 5, 30]),
    ]);
    expect(ids(result)).toEqual(["s4", "s3", "s2", "s1", "s0"]);
    expect(result.notice?.details).toEqual([
      "slices share a position: instance 3, instance 4",
      "slices share a position: instance 1, instance 2",
    ]);
  });

  it("gives every reason, not only the first", () => {
    const result = orderSlices([
      slice("s0", 1, null, AXIAL),
      slice("s1", 2, [0, 0, 0], [0, 1, 0, 0, 0, -1]),
      slice("s2", 3, [0, 0, 5], null),
    ]);
    expect(result.notice?.details).toEqual([
      "no image position: instance 1",
      "no image orientation: instance 3",
      "the image orientations differ",
    ]);
  });

  it("names a slice with no Instance Number by its file", () => {
    const result = orderSlices([
      slice("s0", 1, [0, 0, 0]),
      slice("s1", 2, [0, 0, 5], null),
      slice("s2", 3, [0, 0, 1]),
    ]);
    expect(result.notice?.details).toEqual(["no image orientation: instance 2"]);
    const unnumbered = slice("s7", null, null, AXIAL);
    expect(() => orderSlices([slice("s0", 1, [0, 0, 0]), unnumbered])).toThrow(
      /no instance number: file 8/
    );
  });

  it("shortens a long list of slices", () => {
    const many = Array.from({ length: 12 }, (_, i) => slice(`s${i}`, i + 1, null));
    expect(orderSlices(many).notice?.details[0]).toBe(
      "no image position: instance 1, instance 2, instance 3, instance 4, instance 5, instance 6, instance 7, instance 8 and 4 more"
    );
  });

  it("refuses the series when the geometry is ambiguous and a slice has no Instance Number", () => {
    expect(() => orderSlices([slice("s0", null, null), slice("s1", 2, [0, 0, 0])])).toThrow(
      SeriesRefusedError
    );
  });

  it("refuses the series when two files share an Instance Number and the geometry is ambiguous", () => {
    expect(() =>
      orderSlices([slice("s0", 7, null), slice("s1", 7, [0, 0, 0]), slice("s2", 8, [0, 0, 1])])
    ).toThrow(/shared instance numbers: 7/);
  });

  it("does not refuse a series with a good geometry for want of Instance Numbers", () => {
    const result = orderSlices([slice("s0", null, [0, 0, 5]), slice("s1", null, [0, 0, 0])]);
    expect(ids(result)).toEqual(["s1", "s0"]);
    expect(result.notice).toBeNull();
  });
});

describe("orderSlices: one multi-frame object (frame order checked with the same rule)", () => {
  const frames = (positions: (number[] | null)[], orientation: number[] | null = AXIAL) =>
    positions.map((position, frame) =>
      slice(`f${frame}`, 1, position, orientation, {
        objectIndex: 0,
        frame,
        frameCount: positions.length,
      })
    );

  it("keeps the frame order, with no notice, when the positions run one way, up or down", () => {
    for (const z of [
      [0, 5, 10],
      [10, 5, 0],
    ]) {
      const result = orderSlices(frames(z.map((value) => [0, 0, value])));
      expect(ids(result)).toEqual(["f0", "f1", "f2"]);
      expect(result.notice).toBeNull();
    }
  });

  it("keeps the frame order and shows the notice when the positions do not run one way", () => {
    const result = orderSlices(frames([0, 10, 5].map((z) => [0, 0, z])));
    expect(ids(result)).toEqual(["f0", "f1", "f2"]);
    expect(result.notice).toEqual({
      headline: FRAME_ORDER_NOTICE,
      details: ["the frame positions do not run one way along the slice normal"],
    });
  });

  it("shows the notice for a frame with no position, one that repeats a position, or mixed orientations", () => {
    expect(orderSlices(frames([[0, 0, 0], null, [0, 0, 5]])).notice?.details).toEqual([
      "no image position: instance 1 frame 2",
    ]);
    expect(
      orderSlices(
        frames([
          [0, 0, 0],
          [0, 0, 5],
          [0, 0, 5],
        ])
      ).notice?.details
    ).toEqual(["slices share a position: instance 1 frame 2, instance 1 frame 3"]);
    expect(
      orderSlices(
        frames(
          [
            [0, 0, 0],
            [0, 0, 5],
          ],
          null
        )
      ).notice?.details
    ).toEqual(["no image orientation: instance 1 frame 1, instance 1 frame 2"]);
  });

  it("does not judge an object that gives no position for any frame", () => {
    const result = orderSlices(frames([null, null, null], null));
    expect(ids(result)).toEqual(["f0", "f1", "f2"]);
    expect(result.notice).toBeNull();
  });
});

describe("orderSlices: several objects, some multi-frame", () => {
  it("orders the frames of an enhanced object among the slices by position", () => {
    const enhanced = [0, 1].map((frame) =>
      slice(`e${frame}`, 9, [0, 0, 10 + frame * 10], AXIAL, {
        objectIndex: 1,
        frame,
        frameCount: 2,
      })
    );
    const result = orderSlices([
      slice("s0", 1, [0, 0, 30]),
      ...enhanced,
      slice("s2", 3, [0, 0, 0]),
    ]);
    expect(ids(result)).toEqual(["s2", "e0", "e1", "s0"]);
  });

  it("keeps the frames of one object together in frame order in the Instance Number fallback", () => {
    const enhanced = [0, 1].map((frame) =>
      slice(`e${frame}`, 2, null, AXIAL, { objectIndex: 1, frame, frameCount: 2 })
    );
    const result = orderSlices([slice("s0", 3, null), ...enhanced, slice("s2", 1, null)]);
    expect(ids(result)).toEqual(["s2", "e0", "e1", "s0"]);
    expect(result.notice?.headline).toBe(INSTANCE_ORDER_NOTICE);
  });
});

describe("slicesOf: the slices of one naturalized object", () => {
  const ids = ["dicomfile:4", "dicomfile:4?frame=2"];

  it("reads a single-frame object from its top level, numbers or strings", () => {
    const [one] = slicesOf(
      {
        InstanceNumber: "12",
        ImagePositionPatient: ["-1.5", "2", 3],
        ImageOrientationPatient: [1, 0, 0, "0", 1, 0],
      },
      ["dicomfile:4"],
      2
    );
    expect(one).toEqual({
      imageId: "dicomfile:4",
      objectIndex: 2,
      frame: 0,
      frameCount: 1,
      instanceNumber: 12,
      position: [-1.5, 2, 3],
      orientation: [1, 0, 0, 0, 1, 0],
    });
  });

  it("reads an Instance Number given as a number, as the loader gives it, and as text", () => {
    const [number, text, zero] = [12, " 7 ", 0].map(
      (InstanceNumber) => slicesOf({ InstanceNumber }, ["dicomfile:4"], 0)[0].instanceNumber
    );
    expect([number, text, zero]).toEqual([12, 7, 0]);
  });

  it("reads Instance Number, position and orientation as absent when missing, empty or malformed", () => {
    for (const dataSet of [
      {},
      { InstanceNumber: "", ImagePositionPatient: [1, 2], ImageOrientationPatient: [1, 0, 0] },
      { InstanceNumber: "x", ImagePositionPatient: [1, "a", 3], ImageOrientationPatient: "1\\0" },
    ]) {
      const [one] = slicesOf(dataSet, ["dicomfile:4"], 0);
      expect([one.instanceNumber, one.position, one.orientation]).toEqual([null, null, null]);
    }
  });

  it("reads each frame's position from its Per-frame Functional Group, and the orientation from the shared one", () => {
    const frame = (z: number) => ({
      PlanePositionSequence: [{ ImagePositionPatient: [0, 0, z] }],
    });
    const result = slicesOf(
      {
        // A top-level position of a multi-frame object is not any frame's position.
        ImagePositionPatient: [9, 9, 9],
        SharedFunctionalGroupsSequence: [
          { PlaneOrientationSequence: [{ ImageOrientationPatient: AXIAL }] },
        ],
        PerFrameFunctionalGroupsSequence: [frame(4), frame(8)],
      },
      ids,
      0
    );
    expect(result.map((one) => [one.imageId, one.frame, one.position, one.orientation])).toEqual([
      ["dicomfile:4", 0, [0, 0, 4], AXIAL],
      ["dicomfile:4?frame=2", 1, [0, 0, 8], AXIAL],
    ]);
  });

  it("reads the orientation of a frame from the top level before the groups, and a malformed shared one does not hide a per-frame one (N10)", () => {
    const withTop = slicesOf(
      {
        ImageOrientationPatient: SAGITTAL,
        PerFrameFunctionalGroupsSequence: [
          { PlaneOrientationSequence: [{ ImageOrientationPatient: AXIAL }] },
          {},
        ],
      },
      ids,
      0
    );
    expect(withTop.map((one) => one.orientation)).toEqual([SAGITTAL, SAGITTAL]);

    const malformedShared = slicesOf(
      {
        SharedFunctionalGroupsSequence: [
          { PlaneOrientationSequence: [{ ImageOrientationPatient: [1, 0, 0] }] },
        ],
        PerFrameFunctionalGroupsSequence: [
          { PlaneOrientationSequence: [{ ImageOrientationPatient: AXIAL }] },
          {},
        ],
      },
      ids,
      0
    );
    expect(malformedShared.map((one) => one.orientation)).toEqual([AXIAL, null]);
  });

  it("reads a one-item Per-frame sequence that the loader gives as an object (N6)", () => {
    const [one] = slicesOf(
      {
        PerFrameFunctionalGroupsSequence: {
          PlanePositionSequence: { ImagePositionPatient: [1, 2, 3] },
          PlaneOrientationSequence: { ImageOrientationPatient: AXIAL },
        },
      },
      ["dicomfile:4"],
      0
    );
    expect([one.position, one.orientation]).toEqual([[1, 2, 3], AXIAL]);
  });
});

describe("seriesInstanceUidOf", () => {
  it("is the value without its padding, and null when absent or empty", () => {
    expect(seriesInstanceUidOf({ SeriesInstanceUID: "1.2.3\0" })).toBe("1.2.3");
    expect(seriesInstanceUidOf({ SeriesInstanceUID: " " })).toBeNull();
    expect(seriesInstanceUidOf({})).toBeNull();
  });
});
