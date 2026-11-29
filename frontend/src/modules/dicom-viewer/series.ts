import { firstItem, groupsFor, type Group } from "./functionalGroups";
import { SeriesRefusedError } from "./errors";

/** Positions and direction cosines closer than this are the same (ADR-0025 decision 5). */
const TOLERANCE = 1e-3;
/** The most slices named in one line of a notice. */
const MAX_LISTED = 8;

/** One image of a series: a single-frame object, or one frame of a multi-frame object. */
export interface Slice {
  imageId: string;
  /** The position of the object among the objects of the series, and the frame within it (zero-based). */
  objectIndex: number;
  frame: number;
  frameCount: number;
  instanceNumber: number | null;
  /** Image Position (Patient), or `null` when the object does not give a valid one for this slice. */
  position: number[] | null;
  /** Image Orientation (Patient), or `null` likewise. */
  orientation: number[] | null;
}

/** What the viewer tells the user when it could not confirm the slice order from the geometry. */
export interface SeriesNotice {
  headline: string;
  details: string[];
}

export const INSTANCE_ORDER_NOTICE = "Slice order taken from instance numbers";
export const FRAME_ORDER_NOTICE =
  "Slice order is the order of the frames in the file; their positions do not confirm it";

/** The text of an attribute's value (a string, with DICOM padding removed), or `null` when absent or empty. */
function textOf(value: unknown): string | null {
  const one = Array.isArray(value) ? value[0] : value;
  const text = typeof one === "string" ? one.replace(/[ \0]+$/, "") : "";
  return text === "" ? null : text;
}

/** An Integer String value as the loader gives it (a number, or text), or `null` when absent, empty or not a number. */
function integerOf(value: unknown): number | null {
  const one = Array.isArray(value) ? value[0] : value;
  const converted = typeof one === "string" && one.trim() !== "" ? Number(one) : one;
  return typeof converted === "number" && Number.isFinite(converted) ? converted : null;
}

/** The Series Instance UID (0020,000E) of a data set, or `null` when it holds none. */
export function seriesInstanceUidOf(dataSet: Group): string | null {
  return textOf(dataSet.SeriesInstanceUID);
}

/** `length` finite numbers from an array (numbers or numeric strings) or a `\`-separated string. */
function numbers(value: unknown, length: number): number[] | null {
  const parts = typeof value === "string" ? value.split("\\") : value;
  if (!Array.isArray(parts) || parts.length !== length) return null;
  const converted = parts.map((part) =>
    typeof part === "string" && part.trim() !== "" ? Number(part) : part
  );
  return converted.every((part) => typeof part === "number" && Number.isFinite(part))
    ? (converted as number[])
    : null;
}

/**
 * The slices of one object, from its naturalized data set: one per image id, in frame order. Position
 * and orientation are read where the object keeps them: the top level (for a single-frame object
 * its Image Position (Patient); for a multi-frame one only the orientation) and then the functional
 * groups of the frame, the Shared Functional Groups first.
 */
export function slicesOf(dataSet: Group, imageIds: string[], objectIndex: number): Slice[] {
  const instanceNumber = integerOf(dataSet.InstanceNumber);
  return imageIds.map((imageId, frame) => {
    const groups = groupsFor(dataSet, frame);
    const fromGroups = <T>(read: (group: Group) => T | null) =>
      groups.map(read).find((found) => found !== null) ?? null;
    const position =
      (imageIds.length === 1 ? numbers(dataSet.ImagePositionPatient, 3) : null) ??
      fromGroups((group) =>
        numbers(firstItem(group.PlanePositionSequence)?.ImagePositionPatient, 3)
      );
    const orientation =
      numbers(dataSet.ImageOrientationPatient, 6) ??
      fromGroups((group) =>
        numbers(firstItem(group.PlaneOrientationSequence)?.ImageOrientationPatient, 6)
      );
    return {
      imageId,
      objectIndex,
      frame,
      frameCount: imageIds.length,
      instanceNumber,
      position,
      orientation,
    };
  });
}

const cross = ([a, b, c]: number[], [d, e, f]: number[]) => [
  b * f - c * e,
  c * d - a * f,
  a * e - b * d,
];
const dot = (a: number[], b: number[]) =>
  a.reduce((sum, value, index) => sum + value * b[index], 0);

/** How a slice is named in a notice: its Instance Number, else its place among the files. */
function label(slice: Slice): string {
  const base =
    slice.instanceNumber !== null
      ? `instance ${slice.instanceNumber}`
      : `file ${slice.objectIndex + 1}`;
  return slice.frameCount > 1 ? `${base} frame ${slice.frame + 1}` : base;
}

/** The slices named in a notice, by Instance Number, so the text does not depend on the order they arrived in. */
function listOf(slices: Slice[]): string {
  const sorted = [...slices].sort(
    (a, b) =>
      (a.instanceNumber ?? Infinity) - (b.instanceNumber ?? Infinity) ||
      a.objectIndex - b.objectIndex ||
      a.frame - b.frame
  );
  const names = sorted.slice(0, MAX_LISTED).map(label).join(", ");
  return slices.length > MAX_LISTED ? `${names} and ${slices.length - MAX_LISTED} more` : names;
}

/**
 * Why the geometry cannot order the slices, one sentence each; empty when it can: every slice has a
 * position and an orientation, the orientations agree within 1e-3 and no two slices share a position
 * within 1e-3 mm along the normal.
 */
function geometryProblems(slices: Slice[]): string[] {
  const problems: string[] = [];
  const noPosition = slices.filter((slice) => !slice.position);
  if (noPosition.length) problems.push(`no image position: ${listOf(noPosition)}`);
  const noOrientation = slices.filter((slice) => !slice.orientation);
  if (noOrientation.length) problems.push(`no image orientation: ${listOf(noOrientation)}`);
  const oriented = slices.filter((slice) => slice.orientation);
  const first = oriented[0]?.orientation;
  if (
    first &&
    oriented.some((slice) => slice.orientation!.some((c, i) => Math.abs(c - first[i]) > TOLERANCE))
  ) {
    problems.push("the image orientations differ");
  }
  if (first) {
    const normal = cross(first.slice(0, 3), first.slice(3, 6));
    const along = slices
      .filter((slice) => slice.position)
      .map((slice) => ({ slice, at: dot(slice.position!, normal) }))
      .sort((a, b) => a.at - b.at);
    const shared: Slice[][] = [];
    let group: Slice[] = [];
    along.forEach((entry, index) => {
      if (index > 0 && Math.abs(entry.at - along[index - 1].at) < TOLERANCE) {
        if (!group.length) group.push(along[index - 1].slice);
        group.push(entry.slice);
      } else {
        if (group.length) shared.push(group);
        group = [];
      }
    });
    if (group.length) shared.push(group);
    for (const slices of shared) problems.push(`slices share a position: ${listOf(slices)}`);
  }
  return problems;
}

/** Position along the slice normal (the dot product of Image Position (Patient) with it). */
function alongNormal(slice: Slice): number {
  const [row, column] = [slice.orientation!.slice(0, 3), slice.orientation!.slice(3, 6)];
  return dot(slice.position!, cross(row, column));
}

/**
 * Orders the slices of one series (ADR-0025 decision 5; RISK-003).
 *
 * Several objects: by the position along the normal of Image Orientation (Patient). If any slice lacks
 * a position or an orientation, the orientations differ, or two slices share a position, by Instance
 * Number, with a notice that names the reasons; never silently. When the Instance Numbers cannot order
 * them either (missing, or shared by two objects) no order can be stated and the series is refused.
 *
 * One multi-frame object: its frames stay in frame order. When any frame has a position, the same
 * checks are made, and the frame positions must also run one way along the normal; otherwise the
 * frame order is kept with a notice. An object with no frame position at all is not judged.
 */
export function orderSlices(slices: Slice[]): { slices: Slice[]; notice: SeriesNotice | null } {
  if (slices.length < 2) return { slices, notice: null };
  const oneObject = slices.every((slice) => slice.objectIndex === slices[0].objectIndex);
  if (oneObject && slices.every((slice) => !slice.position)) return { slices, notice: null };

  const problems = geometryProblems(slices);
  if (oneObject) {
    if (!problems.length) {
      const steps = slices.slice(1).map((slice, i) => alongNormal(slice) - alongNormal(slices[i]));
      if (!(steps.every((step) => step > 0) || steps.every((step) => step < 0))) {
        problems.push("the frame positions do not run one way along the slice normal");
      }
    }
    return {
      slices,
      notice: problems.length ? { headline: FRAME_ORDER_NOTICE, details: problems } : null,
    };
  }
  if (!problems.length) {
    return { slices: [...slices].sort((a, b) => alongNormal(a) - alongNormal(b)), notice: null };
  }

  const owners = new Map<number, Set<number>>();
  for (const slice of slices) {
    if (slice.instanceNumber !== null) {
      owners.set(
        slice.instanceNumber,
        (owners.get(slice.instanceNumber) ?? new Set()).add(slice.objectIndex)
      );
    }
  }
  const missing = slices.filter((slice) => slice.instanceNumber === null);
  const shared = [...owners].filter(([, objects]) => objects.size > 1).map(([number]) => number);
  if (missing.length || shared.length) {
    throw new SeriesRefusedError(
      `its slice geometry is ambiguous (${problems.join("; ")}) and its instance numbers cannot order it` +
        (missing.length ? ` (no instance number: ${listOf(missing)})` : "") +
        (shared.length ? ` (shared instance numbers: ${shared.join(", ")})` : "")
    );
  }
  const byInstance = [...slices].sort(
    (a, b) => a.instanceNumber! - b.instanceNumber! || a.frame - b.frame
  );
  return { slices: byInstance, notice: { headline: INSTANCE_ORDER_NOTICE, details: problems } };
}
