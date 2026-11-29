import { describe, it, expect, vi, beforeEach } from "vitest";
import { dicomBytes } from "./testFixtures";

// TC-020.6 (SR-017 AC 12, RISK-001), against the REAL file manager and data set cache of
// `@cornerstonejs/dicom-image-loader` 5.17.2 (QA-R1-1 of TASK-102). Only the rendering engine and the
// image decode (a Web Worker, unavailable in jsdom) are replaced: `loadAndCacheImage` runs the real
// `dataSetCacheManager.load` with the real `loadFileRequest` on the file the adapter added. The
// packages need Node >= 22.13 (`dcmjs`), so the case is skipped on older Node (the Node 20 compatibility run).

const nodeMajor = Number(process.versions.node.split(".")[0]);

const state = vi.hoisted(() => ({
  gate: undefined as Promise<void> | undefined,
  /** The real `wadouri`, set by the test before the first `showStudy` (see the mock below). */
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
        // Not imported in the factory (the loader imports core: a deadlock) and not awaited here
        // (the real `loadAndCacheImage` starts its read synchronously, before any purge).
        const wadouri = state.wadouri!;
        const { url } = wadouri.parseImageId(imageId);
        const dataSet = wadouri.dataSetCacheManager.load(url, wadouri.loadFileRequest, imageId);
        await state.gate;
        await dataSet;
        // Decoding needs a Web Worker, so the image itself is a stand-in.
        return { rows: 1, columns: 1, getPixelData: () => new Uint8Array(1) };
      },
    },
  };
});
vi.mock("@cornerstonejs/dicom-image-loader", async (importOriginal) => {
  const real = await importOriginal<typeof import("@cornerstonejs/dicom-image-loader")>();
  return { ...real, init: () => undefined };
});

// The tools are not under test here (`cornerstone.realTools.test.ts` runs the real ones).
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

const EXPLICIT_LE = "1.2.840.10008.1.2.1";
const IMPLICIT_LE = "1.2.840.10008.1.2";

async function transferSyntaxOf(
  url: string,
  wadouri: { dataSetCacheManager: { get(u: string): unknown } }
) {
  const dataSet = wadouri.dataSetCacheManager.get(url) as
    | { string(tag: string): string }
    | undefined;
  return dataSet?.string("x00020010");
}

describe.skipIf(nodeMajor < 24)("adapter against the real loader caches", () => {
  beforeEach(() => {
    state.gate = undefined;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
  });

  it("a load that finishes after the purge never becomes the next study's data set", async () => {
    vi.resetModules();
    const { showStudy, purge } = await import("./cornerstone");
    const { wadouri } = await import("@cornerstonejs/dicom-image-loader");
    state.wadouri = wadouri;

    let open!: () => void;
    state.gate = new Promise<void>((resolve) => (open = resolve));
    const a = showStudy(document.createElement("div"), dicomBytes(EXPLICIT_LE));
    purge(); // the user leaves while study A is still being read and parsed
    const gateA = state.gate;
    state.gate = undefined;
    // A's read and parse finish after the purge and write A's data set (what QA-R1-1 reproduced).
    await vi.waitFor(() => expect(wadouri.dataSetCacheManager.isLoaded("0")).toBe(true));
    const b = showStudy(document.createElement("div"), dicomBytes(IMPLICIT_LE));
    open();
    await gateA;
    // B's object has no pixel data and no metadata in this harness, so its identity cannot be read.
    await Promise.allSettled([a, b]);

    // The ids differ, study B has its own data set, and A's late write is gone.
    expect(wadouri.dataSetCacheManager.getInfo().numberOfDataSetsCached).toBe(1);
    const ids = [...Array(8).keys()]
      .map(String)
      .filter((u) => wadouri.dataSetCacheManager.isLoaded(u));
    expect(ids).toHaveLength(1);
    expect(await transferSyntaxOf(ids[0], wadouri)).toBe(IMPLICIT_LE);
    purge();
    expect(wadouri.dataSetCacheManager.getInfo().numberOfDataSetsCached).toBe(0);
  });
});
