import { describe, it, expect, vi, beforeEach } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  frameAnatomyGroup,
  identityDicomBytes,
  planeOrientationGroup,
  planePositionGroup,
} from "./testFixtures";

// TC-020.7 (SR-017 AC 12, RISK-003), against the REAL metadata provider of `@cornerstonejs/*` 5.17.2:
// the objects below are parsed by the same code that serves the viewer in the browser (dcmjs, via
// `addDicomPart10Instance`), and the adapter's `readDataSet` and `readIdentity` run unchanged on what
// it holds. Only the rendering engine and the pixel decode (a Web Worker, unavailable in jsdom) are
// replaced: the stand-in `loadAndCacheImage` does what the loader does before decoding, which is to
// add the file to the metadata provider under the image id. The packages need Node >= 22.13
// (`dcmjs`), so the cases are skipped on older Node (the Node 20 compatibility run).

const nodeMajor = Number(process.versions.node.split(".")[0]);

const state = vi.hoisted(() => ({
  wadouri: undefined as typeof import("@cornerstonejs/dicom-image-loader").wadouri | undefined,
}));

vi.mock("@cornerstonejs/core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@cornerstonejs/core")>();
  const viewport = { setStack: async () => "", render: () => undefined };
  return {
    ...real,
    init: () => true,
    RenderingEngine: class {
      enableElement() {}
      getViewport() {
        return viewport;
      }
      destroy() {}
    },
    imageLoader: {
      ...real.imageLoader,
      loadAndCacheImage: async (imageId: string) => {
        const { wadouri } = state;
        const { utilities } = await import("@cornerstonejs/metadata");
        const file = wadouri!.fileManager.get(Number(wadouri!.parseImageId(imageId).url)) as Blob;
        // jsdom's Blob has no `arrayBuffer`.
        const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(reader.error);
          reader.readAsArrayBuffer(file);
        });
        await utilities.addDicomPart10Instance(imageId, bytes);
        return { rows: 1, columns: 1, getPixelData: () => new Uint8Array(1) };
      },
    },
  };
});
vi.mock("@cornerstonejs/dicom-image-loader", async (importOriginal) => {
  const real = await importOriginal<typeof import("@cornerstonejs/dicom-image-loader")>();
  return { ...real, init: () => undefined };
});
vi.mock("@cornerstonejs/tools", () => {
  const tool = (toolName: string) =>
    class {
      static toolName = toolName;
    };
  const group = { addTool() {}, addViewport() {}, setToolActive() {}, setToolPassive() {} };
  return {
    init: () => undefined,
    addTool: () => undefined,
    WindowLevelTool: tool("WindowLevel"),
    PanTool: tool("Pan"),
    ZoomTool: tool("Zoom"),
    StackScrollTool: tool("StackScroll"),
    ToolGroupManager: { createToolGroup: () => group, destroyToolGroup: () => undefined },
    Enums: { MouseBindings: {}, KeyboardBindings: {} },
  };
});

type Attributes = Parameters<typeof identityDicomBytes>[0];

const FULL: Attributes = [
  [0x0008, 0x0020, "DA", "20200102"],
  [0x0008, 0x1030, "LO", "Head CT"],
  [0x0010, 0x0010, "PN", "Doe^Jane^^^"],
  [0x0010, 0x0020, "LO", "ID-123"],
  [0x0010, 0x0030, "DA", "19700131"],
  [0x0020, 0x0011, "IS", "0"],
  [0x0008, 0x103e, "LO", "Axial"],
  [0x0020, 0x0062, "CS", "L"],
  [0x0020, 0x0037, "DS", "1\\0\\0\\0\\1\\0"],
];

/** A fresh copy of the adapter and the identity reader over it, with the real providers registered. */
async function adapter() {
  vi.resetModules();
  const { wadouri } = await import("@cornerstonejs/dicom-image-loader");
  const { registerDefaultProviders } = await import("@cornerstonejs/metadata");
  registerDefaultProviders(); // what the loader's `init` does in the browser
  state.wadouri = wadouri;
  const cs = await import("./cornerstone");
  const { identityOf } = await import("./identity");
  /** The image id of the object shown last, which is what the viewport reads the identity by. */
  let shownId = "dicomfile:0";
  const showStudy: typeof cs.showStudy = async (element, bytes) => {
    const loaded = await cs.showStudy(element, bytes);
    if (loaded) shownId = loaded.imageIds[0];
    return loaded;
  };
  /** The identity of the displayed object, as the viewport derives it. */
  const readIdentity = (frameIndex = 0) => {
    const dataSet = cs.readDataSet(shownId);
    return dataSet && identityOf(dataSet, frameIndex);
  };
  return { ...cs, showStudy, readIdentity };
}

describe.skipIf(nodeMajor < 24)("identity read from the real metadata provider", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
  });

  it("reads every AC 12 attribute of a displayed object, and the zero Series Number", async () => {
    const { showStudy, purge, readIdentity } = await adapter();
    await showStudy(document.createElement("div"), identityDicomBytes(FULL));

    expect(readIdentity()).toEqual({
      patientName: "Doe, Jane",
      patientId: "ID-123",
      birthDate: "1970-01-31",
      studyDate: "20200102",
      studyDescription: "Head CT",
      seriesNumber: "0",
      seriesDescription: "Axial",
      laterality: "L",
      markers: { right: "L", left: "R", bottom: "P", top: "A" },
    });
    purge();
    expect(readIdentity()).toBeUndefined();
  });

  it("says 'not in file' for absent and for zero-length attributes, and falls back to the second laterality and the Patient Orientation", async () => {
    const { showStudy, purge, readIdentity } = await adapter();
    await showStudy(
      document.createElement("div"),
      identityDicomBytes([
        [0x0010, 0x0010, "PN", ""],
        [0x0010, 0x0030, "DA", ""],
        [0x0020, 0x0020, "CS", "R\\H"],
        [0x0020, 0x0060, "CS", "R"],
        [0x0020, 0x0062, "CS", ""],
      ])
    );

    expect(readIdentity()).toEqual({
      patientName: "not in file",
      patientId: "not in file",
      birthDate: "not in file",
      studyDate: "not in file",
      studyDescription: "not in file",
      seriesNumber: "not in file",
      seriesDescription: "not in file",
      laterality: "R",
      markers: { right: "R", left: "L", bottom: "H", top: "F" },
    });
    purge();
  });

  it("shows an invalid birth date as stored", async () => {
    const { showStudy, purge, readIdentity } = await adapter();
    await showStudy(
      document.createElement("div"),
      identityDicomBytes([[0x0010, 0x0030, "DA", "19810229"]])
    );
    expect(readIdentity()?.birthDate).toBe("19810229");
    purge();
  });

  it("shows only B's identity when B is displayed after A, none of A's", async () => {
    const { showStudy, purge, readIdentity } = await adapter();
    await showStudy(document.createElement("div"), identityDicomBytes(FULL));
    expect(readIdentity()?.patientId).toBe("ID-123");
    purge();
    await showStudy(
      document.createElement("div"),
      identityDicomBytes([[0x0010, 0x0020, "LO", "ID-B"]])
    );

    const identity = readIdentity();
    expect(identity?.patientId).toBe("ID-B");
    expect(identity?.patientName).toBe("not in file");
    expect(identity?.birthDate).toBe("not in file");
    expect(identity?.markers).toBeNull();
    purge();
  });
  // QA-R1-1 of TASK-242: enhanced objects keep Image Orientation (Patient) in the functional groups.
  it("reads Image Orientation (Patient) from the Shared Functional Groups, mirrored included", async () => {
    const { showStudy, purge, readIdentity } = await adapter();
    await showStudy(
      document.createElement("div"),
      identityDicomBytes([], {
        frames: 2,
        sequences: [[0x5200, 0x9229, [planeOrientationGroup([-1, 0, 0, 0, 1, 0])]]],
      })
    );
    expect(readIdentity()?.markers).toEqual({ right: "R", left: "L", bottom: "P", top: "A" });
    expect(readIdentity(1)?.markers?.right).toBe("R");
    purge();
  });

  it("reads Image Orientation (Patient) from the Per-frame Functional Groups of the displayed frame", async () => {
    const { showStudy, purge, readIdentity } = await adapter();
    await showStudy(
      document.createElement("div"),
      identityDicomBytes([], {
        frames: 2,
        sequences: [
          [
            0x5200,
            0x9230,
            [planeOrientationGroup([1, 0, 0, 0, 1, 0]), planeOrientationGroup([0, 1, 0, 0, 0, -1])],
          ],
        ],
      })
    );
    expect(readIdentity(0)?.markers).toEqual({ right: "L", left: "R", bottom: "P", top: "A" });
    expect(readIdentity(1)?.markers).toEqual({ right: "P", left: "A", bottom: "F", top: "H" });
    purge();
  });

  it("prefers the top level, then the shared group, over the per-frame group and Patient Orientation", async () => {
    const { showStudy, purge, readIdentity } = await adapter();
    await showStudy(
      document.createElement("div"),
      identityDicomBytes([[0x0020, 0x0020, "CS", "A\\F"]], {
        frames: 2,
        sequences: [
          [0x5200, 0x9229, [planeOrientationGroup([-1, 0, 0, 0, 1, 0])]],
          [
            0x5200,
            0x9230,
            [planeOrientationGroup([0, 1, 0, 0, 0, -1]), planeOrientationGroup(null)],
          ],
        ],
      })
    );
    expect(readIdentity(0)?.markers?.right).toBe("R");
    purge();
  });

  // The human's decision of 2026-11-28: SR-017 AC 12 names Frame Laterality (0020,9072) of enhanced objects.
  it("reads Frame Laterality from the Shared Functional Groups and from the Per-frame ones, by frame", async () => {
    const { showStudy, purge, readIdentity } = await adapter();
    await showStudy(
      document.createElement("div"),
      identityDicomBytes([], {
        frames: 2,
        sequences: [
          [0x5200, 0x9229, [frameAnatomyGroup("R")]],
          [
            0x5200,
            0x9230,
            [
              [...frameAnatomyGroup("L"), ...planeOrientationGroup([1, 0, 0, 0, 1, 0])],
              planeOrientationGroup([0, 1, 0, 0, 0, -1]),
            ],
          ],
        ],
      })
    );
    // The shared group is read before the per-frame one, as for the orientation.
    expect(readIdentity(0)?.laterality).toBe("R");
    purge();
    await showStudy(
      document.createElement("div"),
      identityDicomBytes([], {
        frames: 2,
        sequences: [[0x5200, 0x9230, [frameAnatomyGroup("L"), frameAnatomyGroup("R")]]],
      })
    );
    expect(readIdentity(0)?.laterality).toBe("L");
    expect(readIdentity(1)?.laterality).toBe("R");
    purge();
  });

  // pydicom's own test object (Enhanced CT, 2 frames, shared Image Orientation (Patient) [-1 0 0 0 1 0]),
  // from the local pydicom install; nothing is downloaded, and the case is skipped where it is absent.
  const enhancedCt = join(homedir(), ".pydicom/data/eCT_Supplemental.dcm");
  it.skipIf(!existsSync(enhancedCt))(
    "shows the markers of pydicom's Enhanced CT test object",
    async () => {
      const { showStudy, purge, readIdentity } = await adapter();
      const bytes = readFileSync(enhancedCt);
      await showStudy(
        document.createElement("div"),
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
      );
      expect(readIdentity()?.markers).toEqual({ right: "R", left: "L", bottom: "P", top: "A" });
      purge();
    }
  );
});

// TC-020.8, TC-020.9 (SR-017 AC 3; RISK-003): the slices of a series read from the REAL metadata
// provider, to show that the geometry attributes reach `series.ts` in the form it reads (numbers for
// DS and IS, sequences as arrays or objects) and that the order comes out right on real data.
describe.skipIf(nodeMajor < 24)("series geometry read from the real metadata provider", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
  });

  const SERIES = "1.2.840.99.7";

  /** One single-frame slice: its Instance Number, and Image Position (Patient) and Orientation as text. */
  const sliceFile = (
    n: number,
    position: string | null,
    orientation: string | null,
    series = SERIES
  ) =>
    identityDicomBytes([
      [0x0020, 0x000e, "UI", series],
      [0x0020, 0x0013, "IS", String(n)],
      ...(position ? ([[0x0020, 0x0032, "DS", position]] as Attributes) : []),
      ...(orientation ? ([[0x0020, 0x0037, "DS", orientation]] as Attributes) : []),
    ]);

  /** Shows the first file, loads the others, and orders what the loader holds with `series.ts`. */
  async function orderedImageIds(files: ArrayBuffer[]) {
    const cs = await adapter();
    const { orderSlices, slicesOf } = await import("./series");
    const first = await cs.showStudy(document.createElement("div"), files[0]);
    const loaded = [first!];
    for (const file of files.slice(1)) loaded.push((await cs.loadObject(file))!);
    const result = orderSlices(
      loaded.flatMap((object, index) => slicesOf(object.dataSet, object.imageIds, index))
    );
    cs.purge();
    return {
      order: result.slices.map((slice) =>
        loaded.findIndex((o) => o.imageIds.includes(slice.imageId))
      ),
      notice: result.notice,
    };
  }

  it("orders shuffled axial slices by position, whatever their Instance Numbers", async () => {
    const z = [20, 0, 40, 10, 30];
    const files = z.map((value, i) =>
      sliceFile(5 - i, `-120.5\\-120.5\\${value}`, "1\\0\\0\\0\\1\\0")
    );
    const { order, notice } = await orderedImageIds(files);
    expect(order.map((index) => z[index])).toEqual([0, 10, 20, 30, 40]);
    expect(notice).toBeNull();
  });

  it("orders sagittal slices by the normal of their own orientation", async () => {
    const x = [4, -8, 12];
    const files = x.map((value, i) => sliceFile(i + 1, `${value}\\0\\0`, "0\\1\\0\\0\\0\\-1"));
    const { order } = await orderedImageIds(files);
    expect(order.map((index) => x[index])).toEqual([12, 4, -8]); // the normal points to -x
  });

  it("falls back to the Instance Number, with the notice, when a slice has no position", async () => {
    const files = [
      sliceFile(2, "0\\0\\10", "1\\0\\0\\0\\1\\0"),
      sliceFile(3, "0\\0\\0", "1\\0\\0\\0\\1\\0"),
      sliceFile(1, null, "1\\0\\0\\0\\1\\0"),
    ];
    const { order, notice } = await orderedImageIds(files);
    expect(order).toEqual([2, 0, 1]);
    expect(notice?.headline).toBe("Slice order taken from instance numbers");
    expect(notice?.details).toEqual(["no image position: instance 1"]);
  });

  it("checks the frame order of an enhanced object against the per-frame positions", async () => {
    const enhanced = (z: number[]) =>
      identityDicomBytes([[0x0020, 0x000e, "UI", SERIES]], {
        frames: z.length,
        sequences: [
          [0x5200, 0x9229, [planeOrientationGroup([1, 0, 0, 0, 1, 0])]],
          [0x5200, 0x9230, z.map((value) => planePositionGroup([0, 0, value]))],
        ],
      });
    expect((await orderedImageIds([enhanced([0, 5, 10])])).notice).toBeNull();
    const shuffled = await orderedImageIds([enhanced([0, 10, 5])]);
    expect(shuffled.notice?.headline).toMatch(/order of the frames in the file/);
    expect(shuffled.order).toEqual([0, 0, 0]); // all three frames are the one object, in frame order
  });

  it("reads the Series Instance UID of a loaded object as the one its header names", async () => {
    const cs = await adapter();
    const { seriesInstanceUidOf } = await import("./series");
    const { readSeriesInstanceUid } = await import("./objectCheck");
    const bytes = sliceFile(1, "0\\0\\0", "1\\0\\0\\0\\1\\0");
    const object = await cs.showStudy(document.createElement("div"), bytes);
    expect(seriesInstanceUidOf(object!.dataSet)).toBe(SERIES);
    expect(readSeriesInstanceUid(bytes)).toBe(SERIES);
    cs.purge();
  });
});
