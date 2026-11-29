import {
  createJPEGBasicOffsetTable,
  parseDicom,
  readEncapsulatedImageFrame,
  type ByteArray,
  type DataSet,
} from "dicom-parser";

/** The JPEG-family syntaxes of the allow-list: each codestream ends with an EOI or EOC marker. */
const CODESTREAM_SYNTAXES = new Set([
  "1.2.840.10008.1.2.4.57",
  "1.2.840.10008.1.2.4.70",
  "1.2.840.10008.1.2.4.80",
  "1.2.840.10008.1.2.4.90",
]);

/**
 * Frame `index` of an encapsulated object, cut at the same boundaries the loader uses
 * (`wadouri/getEncapsulatedImageFrame.js` of `@cornerstonejs/dicom-image-loader`): a basic offset
 * table when there is one; else, when the fragments are not one per frame, the boundaries found in
 * the JPEG streams; else fragment `index`. Checking another boundary than the decoder's would judge a
 * different stream from the one that is drawn.
 */
function frameBytes(dataSet: DataSet, index: number): ByteArray {
  const pixelData = dataSet.elements.x7fe00010;
  const frames = dataSet.intString("x00280008") || 1;
  if (pixelData.basicOffsetTable?.length) {
    return readEncapsulatedImageFrame(dataSet, pixelData, index);
  }
  if (frames !== pixelData.fragments?.length) {
    const table = createJPEGBasicOffsetTable(dataSet, pixelData);
    return readEncapsulatedImageFrame(dataSet, pixelData, index, table);
  }
  const fragment = pixelData.fragments[index];
  // Fragments follow the (empty) basic offset table item: an 8-byte header and no content.
  const start = pixelData.dataOffset + 8 + fragment.offset + 8;
  return dataSet.byteArray.slice(start, start + fragment.length);
}

/**
 * False when any frame of an encapsulated JPEG, JPEG-LS or JPEG 2000 object does not end with the
 * end-of-image marker (0xFFD9, optionally followed by one padding byte): the stream was cut short.
 * The lossless JPEG decoder returns a full-size image with the missing rows black and no error for a
 * truncated stream, which would show as a partly decoded image (RISK-003); every frame is a slice
 * that can be shown (TASK-103), so every frame is judged, not one. Syntaxes without a codestream,
 * and unparsable objects, are not judged here: the loader refuses the unparsable ones. A corrupted
 * but complete stream cannot be told apart this way.
 */
export function everyFrameIsComplete(bytes: ArrayBuffer, transferSyntax: string): boolean {
  if (!CODESTREAM_SYNTAXES.has(transferSyntax)) return true;
  try {
    const dataSet = parseDicom(new Uint8Array(bytes));
    const pixelData = dataSet.elements.x7fe00010;
    if (!pixelData?.fragments?.length) return false;
    const frames = dataSet.intString("x00280008") || 1;
    for (let index = 0; index < frames; index += 1) {
      const frame = frameBytes(dataSet, index);
      const end = frame[frame.length - 1] === 0 ? frame.length - 1 : frame.length;
      if (!(end >= 2 && frame[end - 2] === 0xff && frame[end - 1] === 0xd9)) return false;
    }
    return true;
  } catch {
    return false;
  }
}
