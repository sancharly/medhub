import {
  parseDicom,
  readEncapsulatedPixelData,
  readEncapsulatedPixelDataFromFragments,
} from "dicom-parser";

/** The JPEG-family syntaxes of the allow-list: each codestream ends with an EOI or EOC marker. */
const CODESTREAM_SYNTAXES = new Set([
  "1.2.840.10008.1.2.4.57",
  "1.2.840.10008.1.2.4.70",
  "1.2.840.10008.1.2.4.80",
  "1.2.840.10008.1.2.4.90",
]);

/**
 * False when frame 0 of an encapsulated JPEG, JPEG-LS or JPEG 2000 object does not end with the
 * end-of-image marker (0xFFD9, optionally followed by one padding byte): the stream was cut short.
 * The lossless JPEG decoder returns a full-size image with the missing rows black and no error for a
 * truncated stream, which would show as a partly decoded image (RISK-003, found by the TASK-102
 * smoke run). Syntaxes without a codestream, and unparsable objects, are not judged here: the loader
 * refuses the unparsable ones. A corrupted but complete stream cannot be told apart this way.
 */
export function firstFrameIsComplete(bytes: ArrayBuffer, transferSyntax: string): boolean {
  if (!CODESTREAM_SYNTAXES.has(transferSyntax)) return true;
  try {
    const dataSet = parseDicom(new Uint8Array(bytes));
    const pixelData = dataSet.elements.x7fe00010;
    const fragments = pixelData?.fragments;
    if (!pixelData || !fragments?.length) return false;
    const frame =
      (dataSet.intString("x00280008") ?? 1) > 1
        ? readEncapsulatedPixelData(dataSet, pixelData, 0)
        : readEncapsulatedPixelDataFromFragments(dataSet, pixelData, 0, fragments.length);
    const end = frame[frame.length - 1] === 0 ? frame.length - 1 : frame.length;
    return end >= 2 && frame[end - 2] === 0xff && frame[end - 1] === 0xd9;
  } catch {
    return false;
  }
}
