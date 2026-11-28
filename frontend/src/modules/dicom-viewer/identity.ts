import { firstItem, groupsFor } from "./functionalGroups";
import { orientationMarkers, type Markers } from "./orientation";

/** What is shown for a value the object does not hold, or holds empty (SR-017 AC 12). */
export const NOT_IN_FILE = "not in file";

/** The identity values of the displayed object, each ready to show: its text, or `NOT_IN_FILE`. */
export interface Identity {
  patientName: string;
  patientId: string;
  birthDate: string;
  studyDate: string;
  studyDescription: string;
  seriesNumber: string;
  seriesDescription: string;
  laterality: string;
  /** The orientation markers of the image edges, or `null` when the object gives none. */
  markers: Markers | null;
}

/** DICOM pads values with spaces or NUL to an even length; the padding is not part of the value. */
const unpad = (value: string) => value.replace(/[ \0]+$/, "");

/** The text of a value as stored, or `undefined` when it is absent or empty. Zero is a value. */
function text(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return unpad(value) || undefined;
  if (Array.isArray(value)) {
    const parts = value.map(text).filter((part): part is string => part !== undefined);
    return parts.length ? parts.join("\\") : undefined;
  }
  return undefined;
}

/** One group of a DICOM Person Name: its non-empty components (`Family^Given^...`) joined by ", ". */
function personNameGroup(group: unknown): string | undefined {
  const raw = typeof group === "string" ? group : undefined;
  const groups = raw === undefined ? [] : raw.split("=");
  return (
    groups
      .map((one) =>
        one
          .split("^")
          .map(unpad)
          .filter((component) => component.trim() !== "")
          .join(", ")
      )
      .filter((one) => one !== "")
      .join(" = ") || undefined
  );
}

/** Patient's Name as the loader gives it: a string, or `{ Alphabetic, Ideographic, Phonetic }`. */
function personName(value: unknown): string | undefined {
  const one = Array.isArray(value) ? value[0] : value;
  if (one && typeof one === "object") {
    const groups = one as Record<string, unknown>;
    return (
      ["Alphabetic", "Ideographic", "Phonetic"]
        .map((name) => personNameGroup(groups[name]))
        .filter((group): group is string => group !== undefined)
        .join(" = ") || undefined
    );
  }
  return personNameGroup(one);
}

const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/**
 * A DICOM DA value of eight digits that is an existing calendar date (leap years included) as
 * YYYY-MM-DD; any other present value exactly as stored, never converted or guessed (SR-017 AC 12).
 */
export function formatBirthDate(stored: string | undefined): string {
  if (stored === undefined) return NOT_IN_FILE;
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(stored);
  if (match) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const days = [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
    if (month >= 1 && month <= 12 && day >= 1 && day <= days) {
      return `${match[1]}-${match[2]}-${match[3]}`;
    }
  }
  return stored;
}

/**
 * Image Laterality (0020,0062), else Laterality (0020,0060), else the Frame Laterality (0020,9072) of
 * the Frame Anatomy Sequence of the displayed frame (Shared Functional Groups first, then Per-frame).
 */
function lateralityOf(dataSet: Record<string, unknown>, frameIndex: number): string | undefined {
  return (
    text(dataSet.ImageLaterality) ??
    text(dataSet.Laterality) ??
    groupsFor(dataSet, frameIndex)
      .map((group) => text(firstItem(group.FrameAnatomySequence)?.FrameLaterality))
      .find((value) => value !== undefined)
  );
}

/**
 * The identity of one object from its naturalized data set, for the frame on screen (zero-based; only
 * the orientation markers can differ between frames); nothing comes from anywhere else.
 */
export function identityOf(dataSet: Record<string, unknown>, frameIndex = 0): Identity {
  const shown = (value: string | undefined) => value ?? NOT_IN_FILE;
  return {
    patientName: shown(personName(dataSet.PatientName)),
    patientId: shown(text(dataSet.PatientID)),
    birthDate: formatBirthDate(text(dataSet.PatientBirthDate)),
    studyDate: shown(text(dataSet.StudyDate)),
    studyDescription: shown(text(dataSet.StudyDescription)),
    seriesNumber: shown(text(dataSet.SeriesNumber)),
    seriesDescription: shown(text(dataSet.SeriesDescription)),
    laterality: shown(lateralityOf(dataSet, frameIndex)),
    markers: orientationMarkers(dataSet, frameIndex),
  };
}
