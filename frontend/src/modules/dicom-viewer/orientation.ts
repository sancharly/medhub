import { firstItem, groupsFor, type Group } from "./functionalGroups";

/** The anatomical direction at each edge of the image, as DICOM letters (R, L, A, P, H, F). */
export interface Markers {
  top: string;
  bottom: string;
  left: string;
  right: string;
}

/** Direction cosines weaker than this give no letter (an oblique direction names its main axes). */
const MIN_COMPONENT = 0.2;

const OPPOSITE: Record<string, string> = { R: "L", L: "R", A: "P", P: "A", H: "F", F: "H" };
const opposite = (label: string) => [...label].map((letter) => OPPOSITE[letter]).join("");

/**
 * The letters of a direction in the patient coordinate system (x to the patient's left, y to the
 * posterior, z to the head), strongest axis first (PS3.3 C.7.6.1.1.1).
 */
function labelOf([x, y, z]: number[]): string {
  return [
    [x, x > 0 ? "L" : "R"],
    [y, y > 0 ? "P" : "A"],
    [z, z > 0 ? "H" : "F"],
  ]
    .filter(([component]) => Math.abs(component as number) >= MIN_COMPONENT)
    .sort((a, b) => Math.abs(b[0] as number) - Math.abs(a[0] as number))
    .map(([, letter]) => letter)
    .join("");
}

/** From Image Orientation (Patient): the row direction is the right edge, the column direction the bottom. */
function fromImageOrientation(value: unknown): Markers | null {
  if (!Array.isArray(value) || value.length !== 6) return null;
  const cosines = value.map((component) =>
    typeof component === "string" ? Number(component) : component
  );
  if (!cosines.every((component) => typeof component === "number" && Number.isFinite(component))) {
    return null;
  }
  const right = labelOf(cosines.slice(0, 3));
  const bottom = labelOf(cosines.slice(3, 6));
  return right && bottom ? { right, bottom, left: opposite(right), top: opposite(bottom) } : null;
}

/** From Patient Orientation: its first value is the right edge, its second the bottom edge. */
function fromPatientOrientation(value: unknown): Markers | null {
  const values = typeof value === "string" ? value.split("\\") : value;
  if (!Array.isArray(values) || values.length !== 2) return null;
  const [right, bottom] = values.map((one) => (typeof one === "string" ? one.trim() : ""));
  const valid = (label: string) => /^[RLAPHF]+$/.test(label);
  return valid(right) && valid(bottom)
    ? { right, bottom, left: opposite(right), top: opposite(bottom) }
    : null;
}

/** Image Orientation (Patient) held in the Plane Orientation Sequence of one functional group. */
const groupOrientation = (group: Group) =>
  firstItem(group.PlaneOrientationSequence)?.ImageOrientationPatient;

/**
 * The edge markers of an object, for the displayed frame (zero-based): from Image Orientation
 * (Patient) (0020,0037) where the object keeps it, in this order: the top level, the Shared
 * Functional Groups, the Per-frame Functional Groups of that frame (an enhanced object keeps it in
 * one of the groups, so the markers follow the slice); or, when none of them gives any, from Patient
 * Orientation (0020,0020); `null` when nothing does (SR-017 AC 12).
 */
export function orientationMarkers(dataSet: Group, frameIndex = 0): Markers | null {
  return (
    fromImageOrientation(dataSet.ImageOrientationPatient) ??
    groupsFor(dataSet, frameIndex)
      .map((group) => fromImageOrientation(groupOrientation(group)))
      .find((markers) => markers !== null) ??
    fromPatientOrientation(dataSet.PatientOrientation)
  );
}
