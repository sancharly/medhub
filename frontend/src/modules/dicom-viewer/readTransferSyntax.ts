import { readPart10Header } from "dicom-parser";

/**
 * The Transfer Syntax UID (0002,0010) from the file meta information of a DICOM Part 10 object, or
 * null when there is no preamble, no file meta information or no such element. Only the file meta
 * group is read: no dataset element and no pixel data (ADR-0025 decision 4).
 */
export function readTransferSyntax(bytes: ArrayBuffer): string | null {
  try {
    const uid = readPart10Header(new Uint8Array(bytes)).string("x00020010");
    return uid ? uid : null;
  } catch {
    // dicom-parser throws strings for a missing preamble or a truncated header.
    return null;
  }
}
