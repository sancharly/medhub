import { describe, it, expect } from "vitest";
import { orientationMarkers } from "./orientation";

// TC-020.7 (SR-017 AC 12, RISK-003): the markers on the image edges, from Image Orientation
// (Patient) (0020,0037) or, when the object has none, Patient Orientation (0020,0020).

describe("orientationMarkers from Image Orientation (Patient)", () => {
  it.each([
    ["axial", [1, 0, 0, 0, 1, 0], { right: "L", left: "R", bottom: "P", top: "A" }],
    ["sagittal", [0, 1, 0, 0, 0, -1], { right: "P", left: "A", bottom: "F", top: "H" }],
    ["coronal", [1, 0, 0, 0, 0, -1], { right: "L", left: "R", bottom: "F", top: "H" }],
    ["axial, flipped", [-1, 0, 0, 0, -1, 0], { right: "R", left: "L", bottom: "A", top: "P" }],
    // Rotated 45 degrees in the axial plane: both axes named, the stronger first.
    [
      "oblique (45 degrees)",
      [0.7071, 0.7071, 0, -0.7071, 0.7071, 0],
      { right: "LP", left: "RA", bottom: "RP", top: "LA" },
    ],
    [
      "oblique (strong and weak axis)",
      [0.9, 0.3, 0, 0, 0.3, -0.9],
      { right: "LP", left: "RA", bottom: "FP", top: "HA" },
    ],
    // Mirrored left to right: the patient's right is the image's right edge.
    ["mirrored (row -1)", [-1, 0, 0, 0, 1, 0], { right: "R", left: "L", bottom: "P", top: "A" }],
    // A component below 0.2 gives no letter.
    ["almost axial", [1, 0.1, 0, -0.1, 1, 0], { right: "L", left: "R", bottom: "P", top: "A" }],
  ])("%s", (_name, cosines, markers) => {
    expect(orientationMarkers({ ImageOrientationPatient: cosines })).toEqual(markers);
  });

  it("reads numbers given as strings", () => {
    expect(orientationMarkers({ ImageOrientationPatient: ["1", "0", "0", "0", "1", "0"] })).toEqual(
      {
        right: "L",
        left: "R",
        bottom: "P",
        top: "A",
      }
    );
  });

  it("rejects a list that is not exactly six values", () => {
    expect(orientationMarkers({ ImageOrientationPatient: [1, 0, 0, 0, 1, 0, 0] })).toBeNull();
    expect(
      orientationMarkers({
        ImageOrientationPatient: [1, 0, 0, 0, 1, 0, 0],
        PatientOrientation: ["R", "A"],
      })?.right
    ).toBe("R");
  });

  it("prefers it over Patient Orientation", () => {
    expect(
      orientationMarkers({
        ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
        PatientOrientation: ["R", "A"],
      })?.right
    ).toBe("L");
  });
});

describe("orientationMarkers from Patient Orientation", () => {
  it("uses it when the object has no Image Orientation (Patient)", () => {
    expect(orientationMarkers({ PatientOrientation: ["L", "P"] })).toEqual({
      right: "L",
      left: "R",
      bottom: "P",
      top: "A",
    });
    expect(orientationMarkers({ PatientOrientation: "A\\FR" })).toEqual({
      right: "A",
      left: "P",
      bottom: "FR",
      top: "HL",
    });
  });

  it("uses it when Image Orientation (Patient) is empty or not six numbers", () => {
    for (const bad of [
      [],
      [1, 0, 0, 0, 1],
      ["a", 0, 0, 0, 1, 0],
      [0, 0, 0, 0, 0, 0],
      "1\\0\\0\\0\\1\\0",
    ]) {
      expect(
        orientationMarkers({ ImageOrientationPatient: bad, PatientOrientation: ["R", "H"] })
      ).toEqual({
        right: "R",
        left: "L",
        bottom: "H",
        top: "F",
      });
    }
  });
});

describe("orientationMarkers with nothing to derive them from", () => {
  it.each([
    [{}],
    [{ PatientOrientation: [] }],
    [{ PatientOrientation: "" }],
    [{ PatientOrientation: ["L"] }],
    [{ PatientOrientation: ["L", ""] }],
    [{ PatientOrientation: ["X", "Y"] }],
    [{ ImageOrientationPatient: [0, 0, 0, 0, 0, 0] }],
  ])("is null for %j", (dataSet) => {
    expect(orientationMarkers(dataSet)).toBeNull();
  });
});

// QA-R1-1 of TASK-242: an enhanced CT or MR object keeps Image Orientation (Patient) in the Plane
// Orientation Sequence of its Shared or Per-frame Functional Groups, not at the top level.
describe("orientationMarkers of enhanced objects (functional groups)", () => {
  const group = (cosines: number[]) => ({
    PlaneOrientationSequence: [{ ImageOrientationPatient: cosines }],
  });
  const AXIAL = [1, 0, 0, 0, 1, 0];
  const MIRRORED = [-1, 0, 0, 0, 1, 0];
  const SAGITTAL = [0, 1, 0, 0, 0, -1];

  it("reads the Shared Functional Groups, mirrored included", () => {
    expect(orientationMarkers({ SharedFunctionalGroupsSequence: [group(MIRRORED)] })).toEqual({
      right: "R",
      left: "L",
      bottom: "P",
      top: "A",
    });
  });

  it("reads a sequence given as one item rather than a list", () => {
    expect(
      orientationMarkers({
        SharedFunctionalGroupsSequence: {
          PlaneOrientationSequence: { ImageOrientationPatient: AXIAL },
        },
      })?.right
    ).toBe("L");
  });

  it("reads a single-item Per-frame sequence given as an object, for frame 0 only (QA-R2-3, N6)", () => {
    const dataSet = {
      PerFrameFunctionalGroupsSequence: {
        PlaneOrientationSequence: { ImageOrientationPatient: SAGITTAL },
      },
    };
    expect(orientationMarkers(dataSet, 0)?.right).toBe("P");
    expect(orientationMarkers(dataSet, 1)).toBeNull();
  });

  it("takes the valid orientation of the frame's group when the Shared group's is malformed (QA-R2-3, N10)", () => {
    const dataSet = {
      SharedFunctionalGroupsSequence: [group([1, 0, 0])],
      PerFrameFunctionalGroupsSequence: [group(SAGITTAL)],
    };
    expect(orientationMarkers(dataSet, 0)).toEqual({
      right: "P",
      left: "A",
      bottom: "F",
      top: "H",
    });
  });

  it("reads the Per-frame Functional Groups of the displayed frame, so the markers follow the slice", () => {
    const dataSet = {
      PerFrameFunctionalGroupsSequence: [group(AXIAL), group(SAGITTAL), group(MIRRORED)],
    };
    expect(orientationMarkers(dataSet, 0)?.right).toBe("L");
    expect(orientationMarkers(dataSet, 1)).toEqual({
      right: "P",
      left: "A",
      bottom: "F",
      top: "H",
    });
    expect(orientationMarkers(dataSet, 2)?.right).toBe("R");
    expect(orientationMarkers(dataSet)?.right).toBe("L"); // frame 0 by default
  });

  it("looks in the top level, then the Shared groups, then the frame's group, then Patient Orientation", () => {
    const shared = { SharedFunctionalGroupsSequence: [group(MIRRORED)] };
    const perFrame = { PerFrameFunctionalGroupsSequence: [group(SAGITTAL)] };
    expect(
      orientationMarkers({
        ImageOrientationPatient: AXIAL,
        ...shared,
        ...perFrame,
        PatientOrientation: ["A", "F"],
      })?.right
    ).toBe("L");
    expect(
      orientationMarkers({ ...shared, ...perFrame, PatientOrientation: ["A", "F"] })?.right
    ).toBe("R");
    expect(orientationMarkers({ ...perFrame, PatientOrientation: ["A", "F"] })?.right).toBe("P");
    expect(orientationMarkers({ ...perFrame, PatientOrientation: ["A", "F"] }, 1)?.right).toBe("A");
  });

  it.each([
    ["no functional groups", {}],
    [
      "empty groups",
      { SharedFunctionalGroupsSequence: [{}], PerFrameFunctionalGroupsSequence: [{}] },
    ],
    [
      "an empty Plane Orientation Sequence",
      { SharedFunctionalGroupsSequence: [{ PlaneOrientationSequence: [] }] },
    ],
    ["an unusable orientation", { SharedFunctionalGroupsSequence: [group([1, 0, 0])] }],
  ])("is null for %s", (_name, dataSet) => {
    expect(orientationMarkers(dataSet)).toBeNull();
  });
});
