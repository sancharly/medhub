import { parseDicom } from "dicom-parser";
import { DecodeError, UnsupportedTransferSyntaxError } from "./errors";
import { everyFrameIsComplete } from "./everyFrameComplete";
import { readTransferSyntax } from "./readTransferSyntax";
import { isAllowedTransferSyntax } from "./transferSyntaxes";

/**
 * Why an object must not reach the loader, or `null`: the transfer syntax is not in the allow-list
 * (RISK-003), or a frame of its JPEG-family codestream is cut short. Every object of a series is
 * judged like the opened one (SR-017 AC 5, AC 11).
 */
export function refusalOf(bytes: ArrayBuffer): Error | null {
  const uid = readTransferSyntax(bytes);
  if (uid === null || !isAllowedTransferSyntax(uid)) return new UnsupportedTransferSyntaxError(uid);
  // A truncated codestream would decode to a partly black image without an error.
  return everyFrameIsComplete(bytes, uid) ? null : new DecodeError();
}

/**
 * The Series Instance UID (0020,000E) of an object, read from its header without decoding any pixel
 * data, or `null` when it is missing or the header cannot be parsed.
 */
export function readSeriesInstanceUid(bytes: ArrayBuffer): string | null {
  try {
    const uid = parseDicom(new Uint8Array(bytes), { untilTag: "x7fe00010" }).string("x0020000e");
    return uid ? uid : null;
  } catch {
    return null;
  }
}
