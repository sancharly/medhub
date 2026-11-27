/** A minimal DICOM Part 10 byte sequence for tests: preamble, "DICM" and a file meta group. */
export function dicomBytes(
  transferSyntax: string | null,
  { preamble = true }: { preamble?: boolean } = {}
): ArrayBuffer {
  const parts: number[] = [];
  if (preamble) parts.push(...new Array<number>(128).fill(0), ...Buffer.from("DICM", "ascii"));
  if (transferSyntax !== null) {
    const value = Buffer.from(
      transferSyntax.length % 2 ? `${transferSyntax}\0` : transferSyntax,
      "ascii"
    );
    // (0002,0010) UI, explicit VR little endian: tag, VR, 16-bit length, value.
    parts.push(0x02, 0x00, 0x10, 0x00, ...Buffer.from("UI", "ascii"), value.length & 0xff, 0x00);
    parts.push(...value);
  }
  // A dataset element after the file meta group: (0008,0060) CS "CT".
  parts.push(0x08, 0x00, 0x60, 0x00, ...Buffer.from("CS", "ascii"), 0x02, 0x00, 0x43, 0x54);
  return new Uint8Array(parts).buffer;
}

/** An explicit VR little endian object with one encapsulated frame (empty basic offset table). */
export function encapsulatedDicomBytes(transferSyntax: string, codestream: number[]): ArrayBuffer {
  const head = new Uint8Array(dicomBytes(transferSyntax));
  // Drop the "(0008,0060) CS" dataset element `dicomBytes` appends (10 bytes).
  const meta = Array.from(head.slice(0, head.length - 10));
  const padded = codestream.length % 2 ? [...codestream, 0] : codestream;
  const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  const parts = [
    ...meta,
    // (7FE0,0010) OB, undefined length
    0xe0,
    0x7f,
    0x10,
    0x00,
    ...Buffer.from("OB", "ascii"),
    0,
    0,
    0xff,
    0xff,
    0xff,
    0xff,
    // empty basic offset table item, one fragment item, sequence delimitation item
    0xfe,
    0xff,
    0x00,
    0xe0,
    ...u32(0),
    0xfe,
    0xff,
    0x00,
    0xe0,
    ...u32(padded.length),
    ...padded,
    0xfe,
    0xff,
    0xdd,
    0xe0,
    ...u32(0),
  ];
  return new Uint8Array(parts).buffer;
}
