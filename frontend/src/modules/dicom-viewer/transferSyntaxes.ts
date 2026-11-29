/**
 * Transfer syntaxes the viewer decodes in the browser (ADR-0025 decision 4, decision H-2 (b)). Any
 * other UID, or none, is refused before the object reaches the loader. Adding a syntax is an entry
 * here, a reference-image test case and a SOUP review of its codec.
 */
export interface TransferSyntax {
  uid: string;
  name: string;
}

export const TRANSFER_SYNTAXES: readonly TransferSyntax[] = [
  // The five syntaxes the backend frame path decodes (SR-017 AC 9).
  { uid: "1.2.840.10008.1.2", name: "Implicit VR Little Endian" },
  { uid: "1.2.840.10008.1.2.1", name: "Explicit VR Little Endian" },
  { uid: "1.2.840.10008.1.2.1.99", name: "Deflated Explicit VR Little Endian" },
  { uid: "1.2.840.10008.1.2.2", name: "Explicit VR Big Endian" },
  { uid: "1.2.840.10008.1.2.5", name: "RLE Lossless" },
  // Lossless compressed syntaxes (SOUP-045 to SOUP-047).
  { uid: "1.2.840.10008.1.2.4.57", name: "JPEG Lossless, Process 14" },
  { uid: "1.2.840.10008.1.2.4.70", name: "JPEG Lossless, Process 14, Selection Value 1" },
  { uid: "1.2.840.10008.1.2.4.80", name: "JPEG-LS Lossless" },
  { uid: "1.2.840.10008.1.2.4.90", name: "JPEG 2000 Lossless Only" },
];

export function isAllowedTransferSyntax(uid: string | null): boolean {
  return uid !== null && TRANSFER_SYNTAXES.some((syntax) => syntax.uid === uid);
}
