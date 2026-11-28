import { describe, it, expect, vi, beforeEach } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { frameAnatomyGroup, identityDicomBytes, planeOrientationGroup } from "./testFixtures";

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
  /** The identity of the displayed object, as the viewport derives it. */
  const readIdentity = (frameIndex = 0) => {
    const dataSet = cs.readDataSet();
    return dataSet && identityOf(dataSet, frameIndex);
  };
  return { ...cs, readIdentity };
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
