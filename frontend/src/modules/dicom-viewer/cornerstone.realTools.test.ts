import { describe, it, expect, vi, beforeEach } from "vitest";
import { multiFrameDicomBytes } from "./testFixtures";

// TC-021.1 (SR-018 AC 1 to AC 3) and TC-021.2 (frame count, SR-018 AC 4; RISK-003) against the REAL `@cornerstonejs/tools` 5.17.2 (TASK-102's
// lesson: tests with every package mocked missed defects of the real ones). The tool group, its tools,
// bindings and configuration are the library's own; only the rendering engine's WebGL part (the
// viewport and the image decode, which need a browser) is replaced. The packages need Node >= 22.13
// (`dcmjs`), so the cases are skipped on older Node (the Node 20 compatibility run).

const nodeMajor = Number(process.versions.node.split(".")[0]);

const state = vi.hoisted(() => ({
  /** Objects whose metadata the stand-in loader has added already. */
  added: new Set<string>(),
  /** The real loader and metadata packages, set by the test (not importable inside the factory). */
  wadouri: undefined as typeof import("@cornerstonejs/dicom-image-loader").wadouri | undefined,
  addPart10: undefined as
    | typeof import("@cornerstonejs/metadata").utilities.addDicomPart10Instance
    | undefined,
  setStack: undefined as ((ids: string[], index: number) => Promise<string>) | undefined,
}));

vi.mock("@cornerstonejs/core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@cornerstonejs/core")>();
  const viewport = {
    setStack: async (ids: string[], index: number) => state.setStack?.(ids, index) ?? "",
    render: () => undefined,
    // Nothing is drawn in this harness, so the adapter publishes no state.
    getCornerstoneImage: () => undefined,
    getProperties: () => ({}),
    getImageIds: () => [],
  };
  const engine = {
    id: "medhub-dicom-viewer",
    enableElement() {},
    getViewport: () => viewport,
    destroy() {},
  };
  return {
    ...real,
    init: () => true,
    RenderingEngine: class {
      enableElement = engine.enableElement;
      getViewport = engine.getViewport;
      destroy = engine.destroy;
    },
    // The tool group looks its engine up in the library; the tools package is inlined (vitest.config.ts)
    // so that it sees this module instead of the real one.
    getRenderingEngines: () => [engine],
    getRenderingEngine: () => ({ ...engine, renderViewport() {}, renderViewports() {} }),
    imageLoader: {
      ...real.imageLoader,
      // The real loader parses the object into naturalized metadata before it decodes it; the decode
      // (a Web Worker) is the one part that is replaced.
      loadAndCacheImage: async (imageId: string) => {
        const { url } = state.wadouri!.parseImageId(imageId);
        const bytes = (await state.wadouri!.loadFileRequest(url)) as ArrayBuffer;
        if (!state.added.has(url)) await state.addPart10!(`dicomfile:${url}`, bytes);
        state.added.add(url);
        return { rows: 1, columns: 1, getPixelData: () => new Uint8Array(1) };
      },
    },
  };
});
vi.mock("@cornerstonejs/dicom-image-loader", async (importOriginal) => {
  const real = await importOriginal<typeof import("@cornerstonejs/dicom-image-loader")>();
  return { ...real, init: () => undefined };
});

const GROUP = "medhub-dicom-viewer-tools";

async function shown(bytes: ArrayBuffer = multiFrameDicomBytes(1)) {
  vi.resetModules();
  const cs = await import("./cornerstone");
  const { ToolGroupManager } = await import("@cornerstonejs/tools");
  state.added.clear();
  state.wadouri = (await import("@cornerstonejs/dicom-image-loader")).wadouri;
  const metadata = await import("@cornerstonejs/metadata");
  metadata.registerDefaultProviders(); // what the loader's `init` does, which is replaced here
  state.addPart10 = metadata.utilities.addDicomPart10Instance;
  await cs.showStudy(document.createElement("div"), bytes);
  return { ...cs, group: () => ToolGroupManager.getToolGroup(GROUP)! };
}

describe.skipIf(nodeMajor < 24)("adapter against the real tools package", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
    // The tools draw cursors from SVG blobs, which jsdom cannot make URLs of.
    URL.createObjectURL = () => "blob:cursor";
  });

  it("holds exactly window/level, pan, zoom and stack scroll, with the zoom limits", async () => {
    const { group, purge } = await shown();
    const toolGroup = group();
    expect(Object.keys(toolGroup.toolOptions).sort()).toEqual([
      "Pan",
      "StackScroll",
      "WindowLevel",
      "Zoom",
    ]);
    const zoom = toolGroup.getToolInstance("Zoom") as { configuration: Record<string, number> };
    expect([zoom.configuration.minZoomScale, zoom.configuration.maxZoomScale]).toEqual([0.1, 20]);
    expect(toolGroup.getViewportIds()).toEqual(["medhub-dicom-viewer-stack"]);
    purge();
  });

  it("activates the tools with the bindings of tools.ts: primary and one finger window/level, middle pan, right, Ctrl+wheel and two fingers zoom, wheel scroll", async () => {
    const { group, purge } = await shown();
    const options = (name: string) => group().getToolOptions(name);
    expect(options("WindowLevel")).toMatchObject({
      mode: "Active",
      bindings: [{ mouseButton: 1 }, { numTouchPoints: 1 }],
    });
    expect(options("Pan")).toMatchObject({ mode: "Active", bindings: [{ mouseButton: 4 }] });
    expect(options("Zoom")).toMatchObject({
      mode: "Active",
      bindings: [
        { mouseButton: 2 },
        { mouseButton: 524288, modifierKey: 17 },
        { numTouchPoints: 2 },
      ],
    });
    expect(options("StackScroll")).toMatchObject({
      mode: "Active",
      bindings: [{ mouseButton: 524288 }],
    });
    purge();
  });

  it("moves the primary button to the selected tool without keeping its old bindings", async () => {
    const { group, setPrimaryTool, purge } = await shown();
    setPrimaryTool("pan");
    const options = (name: string) => group().getToolOptions(name);
    expect(options("Pan").bindings).toEqual([
      { mouseButton: 4 },
      { mouseButton: 1 },
      { numTouchPoints: 1 },
    ]);
    expect(options("WindowLevel").mode).toBe("Passive");
    expect(options("WindowLevel").bindings).toEqual([]);

    setPrimaryTool("zoom");
    expect(options("Pan").bindings).toEqual([{ mouseButton: 4 }]);
    expect(options("Zoom").bindings).toEqual([
      { mouseButton: 2 },
      { mouseButton: 524288, modifierKey: 17 },
      { numTouchPoints: 2 },
      { mouseButton: 1 },
      { numTouchPoints: 1 },
    ]);
    purge();
  });

  it("removes the tool group when the study is purged", async () => {
    const { purge } = await shown();
    const { ToolGroupManager } = await import("@cornerstonejs/tools");
    expect(ToolGroupManager.getToolGroup(GROUP)).toBeDefined();
    purge();
    expect(ToolGroupManager.getToolGroup(GROUP)).toBeUndefined();
  });

  // The frame count is read from what the real loader and metadata packages hold after the first image
  // is loaded (the smoke run found 1 of 1 for an 8-frame object when it was read from the data set cache).
  it("makes each frame of a multi-frame object a slice, from the loader's own metadata", async () => {
    const stacks: string[][] = [];
    state.setStack = async (ids) => {
      stacks.push(ids);
      return ids[0];
    };
    const { purge } = await shown(multiFrameDicomBytes(3));
    expect(stacks).toHaveLength(1);
    expect(stacks[0].map((id) => id.replace(/^dicomfile:\d+/, ""))).toEqual([
      "",
      "?frame=2",
      "?frame=3",
    ]);
    purge();
    state.setStack = undefined;
  });

  it("makes a one-frame object a stack of one", async () => {
    const stacks: string[][] = [];
    state.setStack = async (ids) => {
      stacks.push(ids);
      return ids[0];
    };
    const { purge } = await shown(multiFrameDicomBytes(1));
    expect(stacks[0]).toHaveLength(1);
    purge();
    state.setStack = undefined;
  });

  // `cornerstone.test.ts` models these conversions; here they are the real ones (SR-018 AC 1, RISK-003).
  it("converts between a window and the viewport's limits as DICOM does", async () => {
    const { utilities, Enums } = await import("@cornerstonejs/core");
    expect(utilities.windowLevel.toWindowLevel(-160, 239)).toEqual({
      windowWidth: 400,
      windowCenter: 40,
    });
    expect(utilities.windowLevel.toLowHighRange(400, 40, Enums.VOILUTFunctionType.LINEAR)).toEqual({
      lower: -160,
      upper: 239,
    });
    expect(Enums.VOILUTFunctionType.LINEAR_EXACT).toBe("LINEAR_EXACT");
  });
});
