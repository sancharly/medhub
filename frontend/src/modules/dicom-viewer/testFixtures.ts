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

/** An explicit VR little endian element: short VRs carry a 16-bit length, OW a 32-bit one. */
function element(group: number, tag: number, vr: string, value: number[]): number[] {
  const head = [group & 255, group >> 8, tag & 255, tag >> 8, ...Buffer.from(vr, "ascii")];
  if (vr === "OW") {
    const n = value.length;
    return [...head, 0, 0, n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24, ...value];
  }
  return [...head, value.length & 255, value.length >> 8, ...value];
}

/**
 * A complete explicit VR little endian Part 10 object (file meta group length included, which the
 * loader's own parser requires) of 16-bit grey frames of 2 x 2 pixels; the pixels of frame `n`
 * (1-based) are all `n`, so a frame can be told from the others.
 */
export function multiFrameDicomBytes(frames: number): ArrayBuffer {
  const us = (n: number) => [n & 255, n >> 8];
  const text = (s: string) => Array.from(Buffer.from(s.length % 2 ? `${s} ` : s, "ascii"));
  const transferSyntax = element(0x0002, 0x0010, "UI", text("1.2.840.10008.1.2.1"));
  const groupLength = element(0x0002, 0x0000, "UL", [transferSyntax.length, 0, 0, 0]);
  const pixels = Array.from({ length: frames }, (_, i) => [i + 1, 0, i + 1, 0, i + 1, 0, i + 1, 0]);
  const parts = [
    ...new Array<number>(128).fill(0),
    ...Buffer.from("DICM", "ascii"),
    ...groupLength,
    ...transferSyntax,
    ...element(0x0008, 0x0060, "CS", text("CT")),
    ...element(0x0028, 0x0002, "US", us(1)),
    ...element(0x0028, 0x0004, "CS", text("MONOCHROME2")),
    ...element(0x0028, 0x0008, "IS", text(String(frames))),
    ...element(0x0028, 0x0010, "US", us(2)),
    ...element(0x0028, 0x0011, "US", us(2)),
    ...element(0x0028, 0x0100, "US", us(16)),
    ...element(0x0028, 0x0101, "US", us(16)),
    ...element(0x0028, 0x0102, "US", us(15)),
    ...element(0x0028, 0x0103, "US", us(0)),
    ...element(0x7fe0, 0x0010, "OW", pixels.flat()),
  ];
  return new Uint8Array(parts).buffer;
}

/**
 * An explicit VR little endian object with `NumberOfFrames` encapsulated frames; each frame is a list
 * of fragments. The basic offset table is empty, or holds the offset of each frame's first fragment.
 */
export function encapsulatedFramesBytes(
  transferSyntax: string,
  frames: number[][][],
  { offsetTable = false }: { offsetTable?: boolean } = {}
): ArrayBuffer {
  const head = Array.from(new Uint8Array(dicomBytes(transferSyntax)));
  const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  const item = (data: number[]) => {
    const padded = data.length % 2 ? [...data, 0] : data;
    return [0xfe, 0xff, 0x00, 0xe0, ...u32(padded.length), ...padded];
  };
  const offsets: number[] = [];
  const fragmentItems: number[] = [];
  for (const fragments of frames) {
    offsets.push(fragmentItems.length);
    for (const fragment of fragments) fragmentItems.push(...item(fragment));
  }
  const table = offsetTable ? offsets.flatMap(u32) : [];
  const text = String(frames.length).padEnd(2, " ");
  return new Uint8Array([
    ...head.slice(0, head.length - 10), // without the "(0008,0060) CS" element `dicomBytes` appends
    ...element(0x0028, 0x0008, "IS", Array.from(Buffer.from(text, "ascii"))),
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
    0xfe,
    0xff,
    0x00,
    0xe0,
    ...u32(table.length),
    ...table, // the basic offset table item
    ...fragmentItems,
    0xfe,
    0xff,
    0xdd,
    0xe0,
    ...u32(0),
  ]).buffer;
}

/** The text of a string-valued element, padded to an even length as DICOM requires. */
const textValue = (s: string) => Array.from(Buffer.from(s.length % 2 ? `${s} ` : s, "ascii"));

/** A sequence element of explicit VR little endian with undefined lengths; each item is its element bytes. */
function sequence(group: number, tag: number, items: number[][]): number[] {
  const head = [group & 255, group >> 8, tag & 255, tag >> 8, ...Buffer.from("SQ", "ascii"), 0, 0];
  const undefinedLength = [0xff, 0xff, 0xff, 0xff];
  return [
    ...head,
    ...undefinedLength,
    ...items.flatMap((item) => [
      ...[0xfe, 0xff, 0x00, 0xe0, ...undefinedLength], // item
      ...item,
      ...[0xfe, 0xff, 0x0d, 0xe0, 0, 0, 0, 0], // item delimiter
    ]),
    ...[0xfe, 0xff, 0xdd, 0xe0, 0, 0, 0, 0], // sequence delimiter
  ];
}

/**
 * The content of one functional group item of an enhanced object: a Plane Orientation Sequence
 * (0020,9116) holding Image Orientation (Patient) (0020,0037), or nothing for `null`.
 */
export function planeOrientationGroup(cosines: number[] | null): number[] {
  if (!cosines) return [];
  const orientation = element(0x0020, 0x0037, "DS", textValue(cosines.join("\\")));
  return sequence(0x0020, 0x9116, [orientation]);
}

/**
 * The content of one functional group item of an enhanced object: a Plane Position Sequence
 * (0020,9113) holding Image Position (Patient) (0020,0032), or nothing for `null`.
 */
export function planePositionGroup(position: number[] | null): number[] {
  if (!position) return [];
  const value = element(0x0020, 0x0032, "DS", textValue(position.join("\\")));
  return sequence(0x0020, 0x9113, [value]);
}

/**
 * The content of one functional group item holding a Frame Anatomy Sequence (0020,9071) with Frame
 * Laterality (0020,9072), or nothing for `null`. Concatenate it before `planeOrientationGroup` (tag order).
 */
export function frameAnatomyGroup(laterality: string | null): number[] {
  if (laterality === null) return [];
  return sequence(0x0020, 0x9071, [element(0x0020, 0x9072, "CS", textValue(laterality))]);
}

/**
 * A complete explicit VR little endian Part 10 object of 2 x 2 grey frames that also holds the
 * given string-valued attributes, `[group, element, VR, value]`, which are written in tag order.
 * An attribute left out of the list is absent from the object; an empty value gives a zero-length element.
 * `frames` (default 1) sets the number of frames, and `sequences` adds sequence elements of enhanced
 * objects, `[group, element, items]`, each item being the bytes of its elements.
 */
export function identityDicomBytes(
  attributes: [number, number, string, string][],
  {
    frames = 1,
    sequences = [],
  }: { frames?: number; sequences?: [number, number, number[][]][] } = {}
): ArrayBuffer {
  const us = (n: number) => [n & 255, n >> 8];
  const transferSyntax = element(0x0002, 0x0010, "UI", textValue("1.2.840.10008.1.2.1"));
  const groupLength = element(0x0002, 0x0000, "UL", [transferSyntax.length, 0, 0, 0]);
  const body: [number, number, number[]][] = [
    [0x0008, 0x0060, element(0x0008, 0x0060, "CS", textValue("CT"))],
    [0x0028, 0x0002, element(0x0028, 0x0002, "US", us(1))],
    [0x0028, 0x0004, element(0x0028, 0x0004, "CS", textValue("MONOCHROME2"))],
    [0x0028, 0x0010, element(0x0028, 0x0010, "US", us(2))],
    [0x0028, 0x0011, element(0x0028, 0x0011, "US", us(2))],
    [0x0028, 0x0100, element(0x0028, 0x0100, "US", us(16))],
    [0x0028, 0x0101, element(0x0028, 0x0101, "US", us(16))],
    [0x0028, 0x0102, element(0x0028, 0x0102, "US", us(15))],
    [0x0028, 0x0103, element(0x0028, 0x0103, "US", us(0))],
    [0x7fe0, 0x0010, element(0x7fe0, 0x0010, "OW", new Array<number>(8 * frames).fill(1))],
    ...(frames > 1
      ? [
          [0x0028, 0x0008, element(0x0028, 0x0008, "IS", textValue(String(frames)))] as [
            number,
            number,
            number[],
          ],
        ]
      : []),
    ...attributes.map(([group, tag, vr, value]): [number, number, number[]] => [
      group,
      tag,
      element(group, tag, vr, textValue(value)),
    ]),
    ...sequences.map(([group, tag, items]): [number, number, number[]] => [
      group,
      tag,
      sequence(group, tag, items),
    ]),
  ];
  body.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return new Uint8Array([
    ...new Array<number>(128).fill(0),
    ...Buffer.from("DICM", "ascii"),
    ...groupLength,
    ...transferSyntax,
    ...body.flatMap(([, , bytes]) => bytes),
  ]).buffer;
}
