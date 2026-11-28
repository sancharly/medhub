import { describe, it, expect, vi, beforeEach } from "vitest";

// TC-020.2 (SR-017 AC 1, AC 4), TC-020.3 (SR-017 AC 5), TC-020.4 (SR-017 AC 11: bytes unchanged,
// RISK-003) and TC-020.6 (SR-017 AC 12, RISK-001: purge, no id reuse, no late write). The adapter
// runs here against mocked Cornerstone packages whose loader models what the real one does: the
// file list is an index that `purge` resets, a load writes its data set when it settles, and
// `setStack` resolves even when the image failed to load. The real packages are never imported
// under jsdom (ADR-0025 decision 9).

const mocks = vi.hoisted(() => {
  /** The loader's observable state, as in `fileManager.js` and `dataSetCacheManager.js`. */
  const loader = {
    files: [] as (Blob | undefined)[],
    dataSets: new Map<string, string>(),
    images: new Set<string>(),
    metadata: new Set<string>(),
    /** When set, `loadAndCacheImage` waits for it; the result is written when it settles. */
    gate: undefined as Promise<void> | undefined,
    failLoad: false,
    /** Samples the decoded image holds, against 4 x 4 pixels; fewer means a silent decode failure. */
    samples: 16,
    /** NumberOfFrames of the object, read from its data set. */
    frames: 1,
    /** The image ids whose decode returns an incomplete image. */
    shortIds: new Set<string>(),
  };
  /** What the viewport reports; `viewport.getCornerstoneImage` and friends read it. */
  const view = {
    imageId: "dicomfile:0" as string | undefined,
    imageIds: ["dicomfile:0"],
    // Window 400 / center 40 as Cornerstone holds it for a LINEAR window (DICOM C.11.2.1.2).
    range: { lower: -160, upper: 239 } as { lower: number; upper: number } | undefined,
    voiLutFunction: "LINEAR" as string,
    /** True until the user sets a window: the range is then the image's own default. */
    computedVoi: true,
    zoom: 1,
    pan: [0, 0] as [number, number],
    /** What `getCurrentImageIdIndex` says: the requested slice, which is not necessarily drawn. */
    requestedIndex: 0,
  };
  const viewport = {
    element: undefined as HTMLElement | undefined,
    setStack: vi.fn(),
    render: vi.fn(),
    setProperties: vi.fn(),
    resetProperties: vi.fn(),
    resetCamera: vi.fn(),
    setZoom: vi.fn(),
    setPan: vi.fn(),
    setImageIdIndex: vi.fn(async () => ""),
    getZoom: vi.fn(() => view.zoom),
    getPan: vi.fn(() => view.pan),
    getImageIds: vi.fn(() => view.imageIds),
    getCornerstoneImage: vi.fn(() => (view.imageId ? { imageId: view.imageId } : undefined)),
    getProperties: vi.fn(() => ({
      voiRange: view.range,
      VOILUTFunction: view.voiLutFunction,
      isComputedVOI: view.computedVoi,
    })),
    getCurrentImageIdIndex: vi.fn(() => view.requestedIndex),
  };
  const toolGroup = {
    addTool: vi.fn(),
    addViewport: vi.fn(),
    setToolActive: vi.fn(),
    setToolPassive: vi.fn(),
  };
  const engine = {
    enableElement: vi.fn(({ element }: { element: HTMLElement }) => {
      viewport.element = element;
    }),
    getViewport: vi.fn(() => viewport),
    destroy: vi.fn(),
  };
  const urlOf = (imageId: string) => imageId.slice(imageId.indexOf(":") + 1).split("?")[0];
  const toolsInit = vi.fn();
  const toolsAdd = vi.fn();
  const tool = (toolName: string) =>
    class {
      static toolName = toolName;
    };
  return {
    loader,
    view,
    viewport,
    toolGroup,
    toolsInit,
    toolsAdd,
    createToolGroup: vi.fn(() => toolGroup),
    destroyToolGroup: vi.fn(),
    scroll: vi.fn(),
    tools: {
      WindowLevelTool: tool("WindowLevel"),
      PanTool: tool("Pan"),
      ZoomTool: tool("Zoom"),
      StackScrollTool: tool("StackScroll"),
    },
    engine,
    urlOf,
    RenderingEngine: vi.fn(() => engine),
    initCore: vi.fn(),
    initLoader: vi.fn(),
    purgeCache: vi.fn(() => loader.images.clear()),
    removeImageLoadObject: vi.fn((imageId: string) => {
      if (!loader.images.delete(imageId)) throw new Error("not present in imageCache");
    }),
    loadAndCacheImage: vi.fn(async (imageId: string) => {
      await loader.gate;
      if (loader.failLoad) throw new Error("decode failed");
      loader.dataSets.set(urlOf(imageId), `data set of ${imageId}`);
      loader.images.add(imageId);
      loader.metadata.add(imageId);
      const samples = loader.shortIds.has(imageId) ? 0 : loader.samples;
      return { rows: 4, columns: 4, getPixelData: () => new Uint16Array(samples) };
    }),
    fileAdd: vi.fn((blob: Blob) => `dicomfile:${loader.files.push(blob) - 1}`),
    fileRemove: vi.fn((index: number) => {
      loader.files[index] = undefined;
    }),
    filePurge: vi.fn(() => {
      loader.files = [];
    }),
    isLoaded: vi.fn((url: string) => loader.dataSets.has(url)),
    unload: vi.fn((url: string) => loader.dataSets.delete(url)),
    dataSetPurge: vi.fn(() => loader.dataSets.clear()),
    /** The metadata provider: the naturalized data set of the object, whatever id is asked. */
    metaGet: vi.fn((..._query: unknown[]) => ({ NumberOfFrames: loader.frames })),
    clearCacheData: vi.fn(() => loader.metadata.clear()),
    clearTypedCacheData: vi.fn((_type: string, imageId: string) => loader.metadata.delete(imageId)),
  };
});

vi.mock("@cornerstonejs/core", () => ({
  RenderingEngine: mocks.RenderingEngine,
  init: mocks.initCore,
  cache: { purgeCache: mocks.purgeCache, removeImageLoadObject: mocks.removeImageLoadObject },
  imageLoader: { loadAndCacheImage: mocks.loadAndCacheImage },
  utilities: {
    scroll: mocks.scroll,
    // The formulas of `utilities/windowLevel.js` of core 5.17.2 (checked against the real package in
    // `cornerstone.realTools.test.ts`).
    windowLevel: {
      toWindowLevel: (low: number, high: number) => ({
        windowWidth: Math.abs(high - low) + 1,
        windowCenter: (low + high + 1) / 2,
      }),
      toLowHighRange: (width: number, center: number, fn = "LINEAR") =>
        fn === "LINEAR_EXACT"
          ? { lower: center - width / 2, upper: center + width / 2 }
          : { lower: center - 0.5 - (width - 1) / 2, upper: center - 0.5 + (width - 1) / 2 },
    },
  },
  metaData: { get: mocks.metaGet },
  Enums: {
    ViewportType: { STACK: "stack" },
    Events: { IMAGE_RENDERED: "IMAGE_RENDERED" },
    VOILUTFunctionType: { LINEAR: "LINEAR", LINEAR_EXACT: "LINEAR_EXACT" },
  },
}));
vi.mock("@cornerstonejs/tools", () => ({
  ...mocks.tools,
  init: mocks.toolsInit,
  addTool: mocks.toolsAdd,
  ToolGroupManager: {
    createToolGroup: mocks.createToolGroup,
    destroyToolGroup: mocks.destroyToolGroup,
  },
  Enums: {
    MouseBindings: { Primary: 1, Secondary: 2, Auxiliary: 4, Wheel: 524288 },
    KeyboardBindings: { Ctrl: 17 },
  },
}));
vi.mock("@cornerstonejs/dicom-image-loader", () => ({
  init: mocks.initLoader,
  wadouri: {
    parseImageId: (imageId: string) => ({ url: mocks.urlOf(imageId) }),
    fileManager: { add: mocks.fileAdd, remove: mocks.fileRemove, purge: mocks.filePurge },
    dataSetCacheManager: {
      isLoaded: mocks.isLoaded,
      unload: mocks.unload,
      purge: mocks.dataSetPurge,
    },
  },
}));
vi.mock("@cornerstonejs/metadata", () => ({
  Enums: { MetadataModules: { NATURALIZED: "naturalized" } },
  utilities: {
    clearCacheData: mocks.clearCacheData,
    clearTypedCacheData: mocks.clearTypedCacheData,
  },
}));

const BYTES = new Uint8Array([1, 2, 3, 250, 251, 0, 7]).buffer;
const OTHER = new Uint8Array([9, 8, 7]).buffer;

function element() {
  return document.createElement("div");
}

async function blobBytes(blob: Blob): Promise<number[]> {
  return Array.from(
    new Uint8Array(
      await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(blob);
      })
    )
  );
}

/** A fresh copy of the adapter, so its module state (WebGL probe, init, ids) starts clean. */
async function adapter() {
  vi.resetModules();
  const cs = await import("./cornerstone");
  const errors = await import("./errors");
  return { ...cs, ...errors };
}

function gate() {
  let open!: () => void;
  mocks.loader.gate = new Promise<void>((resolve) => (open = resolve));
  return () => {
    mocks.loader.gate = undefined;
    open();
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(mocks.loader, {
    files: [],
    dataSets: new Map(),
    images: new Set(),
    metadata: new Set(),
    gate: undefined,
    failLoad: false,
    samples: 16,
    frames: 1,
    shortIds: new Set(),
  });
  Object.assign(mocks.view, {
    imageId: "dicomfile:0",
    imageIds: ["dicomfile:0"],
    range: { lower: -160, upper: 239 },
    voiLutFunction: "LINEAR",
    computedVoi: true,
    zoom: 1,
    pan: [0, 0],
    requestedIndex: 0,
  });
  mocks.createToolGroup.mockReturnValue(mocks.toolGroup);
  mocks.viewport.setStack.mockResolvedValue("dicomfile:0");
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
});

describe("showStudy", () => {
  it("initialises Cornerstone and the loader with at most two decode workers", async () => {
    const { showStudy } = await adapter();
    await showStudy(element(), BYTES);
    expect(mocks.initCore).toHaveBeenCalled();
    const [options] = mocks.initLoader.mock.calls[0] as [{ maxWebWorkers: number }];
    expect(options.maxWebWorkers).toBeLessThanOrEqual(2);
  });

  it("hands the bytes to the loader unchanged, as one stack viewport frame 0 (SR-017 AC 11, RISK-003)", async () => {
    const { showStudy } = await adapter();
    const target = element();
    await showStudy(target, BYTES);

    const blob = mocks.fileAdd.mock.calls[0][0];
    expect(await blobBytes(blob)).toEqual(Array.from(new Uint8Array(BYTES)));
    expect(mocks.viewport.setStack).toHaveBeenCalledWith(["dicomfile:0"], 0);
    expect(mocks.engine.enableElement).toHaveBeenCalledWith(
      expect.objectContaining({ type: "stack", element: target })
    );
    expect(mocks.viewport.render).toHaveBeenCalledTimes(1);
  });

  it("loads the image before setStack and renders only after both (SR-017 AC 5)", async () => {
    const { showStudy } = await adapter();
    await showStudy(element(), BYTES);
    expect(mocks.loadAndCacheImage).toHaveBeenCalledWith("dicomfile:0");
    expect(mocks.loadAndCacheImage.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.viewport.setStack.mock.invocationCallOrder[0]
    );
    expect(mocks.viewport.setStack.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.viewport.render.mock.invocationCallOrder[0]
    );
  });

  it("sets no VOI: Cornerstone applies the object's modality LUT and default window (SR-017 AC 4)", async () => {
    const { showStudy } = await adapter();
    await showStudy(element(), BYTES);
    const entry = mocks.engine.enableElement.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(entry).sort()).toEqual(["element", "type", "viewportId"]);
    expect(mocks.viewport.setProperties).not.toHaveBeenCalled();
  });

  it("refuses with NoWebGlError, touching no Cornerstone API, when the browser has no WebGL (SR-019)", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const { showStudy, NoWebGlError } = await adapter();
    await expect(showStudy(element(), BYTES)).rejects.toBeInstanceOf(NoWebGlError);
    expect(mocks.fileAdd).not.toHaveBeenCalled();
    expect(mocks.RenderingEngine).not.toHaveBeenCalled();
  });

  it("probes WebGL once and releases the probe context (QA-R1-7)", async () => {
    const loseContext = vi.fn();
    const probe = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue({ getExtension: () => ({ loseContext }) } as never);
    const { showStudy, purge } = await adapter();
    await showStudy(element(), BYTES);
    purge();
    await showStudy(element(), BYTES);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it("rejects with DecodeError and renders nothing when the loader rejects but setStack resolves (SR-017 AC 5)", async () => {
    mocks.loader.failLoad = true; // setStack resolves anyway, as in StackViewport (allSettled)
    const { showStudy, DecodeError } = await adapter();
    await expect(showStudy(element(), BYTES)).rejects.toBeInstanceOf(DecodeError);
    expect(mocks.viewport.render).not.toHaveBeenCalled();
  });

  it.each([0, 15])(
    "rejects with DecodeError and renders nothing when the loader returns %i samples for 16 pixels (silent decode failure)",
    async (samples) => {
      mocks.loader.samples = samples;
      const { showStudy, DecodeError } = await adapter();
      await expect(showStudy(element(), BYTES)).rejects.toBeInstanceOf(DecodeError);
      expect(mocks.viewport.setStack).not.toHaveBeenCalled();
      expect(mocks.viewport.render).not.toHaveBeenCalled();
    }
  );

  it("limits Cornerstone to one WebGL context", async () => {
    const { showStudy } = await adapter();
    await showStudy(element(), BYTES);
    expect(mocks.initCore).toHaveBeenCalledWith({ rendering: { webGlContextCount: 1 } });
  });

  it("rejects with DecodeError when setStack itself rejects", async () => {
    mocks.viewport.setStack.mockRejectedValue(new Error("boom"));
    const { showStudy, DecodeError } = await adapter();
    await expect(showStudy(element(), BYTES)).rejects.toBeInstanceOf(DecodeError);
    expect(mocks.viewport.render).not.toHaveBeenCalled();
  });
});

describe("study change and purge (RISK-001, SR-017 AC 12)", () => {
  it("gives two consecutive studies different image ids, the second never the first's", async () => {
    const { showStudy, purge } = await adapter();
    await showStudy(element(), BYTES);
    purge();
    await showStudy(element(), OTHER);

    const ids = mocks.loadAndCacheImage.mock.calls.map(([id]) => id);
    expect(ids).toEqual(["dicomfile:0", "dicomfile:1"]);
    expect(mocks.filePurge).not.toHaveBeenCalled(); // the index is never reset
  });

  it("destroys the engine and empties the image, file, data set and metadata caches", async () => {
    const { showStudy, purge } = await adapter();
    await showStudy(element(), BYTES);
    expect(mocks.loader.dataSets.size).toBe(1);

    purge();
    expect(mocks.engine.destroy).toHaveBeenCalledTimes(1);
    expect(mocks.loader.files[0]).toBeUndefined();
    expect(mocks.loader.dataSets.size).toBe(0);
    expect(mocks.loader.images.size).toBe(0);
    expect(mocks.loader.metadata.size).toBe(0);
    expect(mocks.purgeCache).toHaveBeenCalled();
    expect(mocks.dataSetPurge).toHaveBeenCalled();
    expect(mocks.clearCacheData).toHaveBeenCalled();
  });

  it("destroys no engine twice when called twice", async () => {
    const { showStudy, purge } = await adapter();
    await showStudy(element(), BYTES);
    purge();
    purge();
    expect(mocks.engine.destroy).toHaveBeenCalledTimes(1);
  });

  it("leaves nothing of study A when its load finishes after the purge, and B is unaffected", async () => {
    const open = gate();
    const { showStudy, purge } = await adapter();
    const a = showStudy(element(), BYTES);
    purge(); // the user leaves while A is still loading
    expect(mocks.loader.dataSets.size).toBe(0);

    await Promise.resolve();
    mocks.loader.gate = undefined;
    const b = showStudy(element(), OTHER); // B starts, and gets its own id
    open(); // A's load now settles and writes its data set
    await Promise.all([a, b]);

    // A wrote "data set of dicomfile:0"; B must never see it, and A's entry must be gone.
    expect(mocks.loadAndCacheImage.mock.calls.map(([id]) => id)).toEqual([
      "dicomfile:0",
      "dicomfile:1",
    ]);
    expect([...mocks.loader.dataSets.keys()]).toEqual(["1"]);
    expect([...mocks.loader.images]).toEqual(["dicomfile:1"]);
    expect([...mocks.loader.metadata]).toEqual(["dicomfile:1"]);
    expect(mocks.viewport.render).toHaveBeenCalledTimes(1);
  });

  it("renders nothing, and caches nothing, when purged while decoding (superseded)", async () => {
    const open = gate();
    const { showStudy, purge } = await adapter();
    const shown = showStudy(element(), BYTES);
    purge();
    open();
    await shown;
    expect(mocks.viewport.render).not.toHaveBeenCalled();
    expect(mocks.loader.dataSets.size).toBe(0);
    expect(mocks.loader.images.size).toBe(0);
  });

  it("also discards a late load that fails after the purge", async () => {
    const open = gate();
    mocks.loader.failLoad = true;
    const { showStudy, purge } = await adapter();
    const shown = showStudy(element(), BYTES);
    purge();
    open();
    await expect(shown).resolves.toBeUndefined();
    expect(mocks.loader.files[0]).toBeUndefined();
  });
});

// TC-021.1 to TC-021.4 (SR-018 AC 1 to AC 4, SR-017 AC 12, RISK-003), the adapter half: the controls
// reach the viewport (.1), the state is read from the drawn image (.2), multi-frame slices (.2), Reset
// (.3) and the purge forgets the state (.4). The real tools are exercised in
// `cornerstone.realTools.test.ts`; here the viewport reports what it likes.

async function shown(frames = 1) {
  mocks.loader.frames = frames;
  mocks.view.imageIds = [
    "dicomfile:0",
    ...Array.from({ length: frames - 1 }, (_, i) => `dicomfile:0?frame=${i + 2}`),
  ];
  const cs = await adapter();
  const target = element();
  await cs.showStudy(target, BYTES);
  const states: import("./cornerstone").ViewState[] = [];
  cs.subscribe((state) => states.push(state));
  const render = () => target.dispatchEvent(new Event("IMAGE_RENDERED"));
  return { ...cs, target, states, render };
}

describe("tool group (SR-018 AC 1 to AC 3)", () => {
  it("registers exactly window/level, pan, zoom and stack scroll: no rotate, flip, invert or measurement", async () => {
    await shown();
    const added = mocks.toolsAdd.mock.calls.map(([tool]) => tool.toolName);
    expect(added.sort()).toEqual(["Pan", "StackScroll", "WindowLevel", "Zoom"]);
    expect(mocks.toolGroup.addTool.mock.calls.map(([name]) => name).sort()).toEqual(added);
    expect(mocks.toolGroup.addViewport).toHaveBeenCalledWith(
      "medhub-dicom-viewer-stack",
      "medhub-dicom-viewer"
    );
  });

  it("binds window/level to the primary button and one finger, pan to the middle button, zoom to the right button, Ctrl+wheel and two fingers, scroll to the wheel", async () => {
    await shown();
    const active = Object.fromEntries(mocks.toolGroup.setToolActive.mock.calls);
    expect(active.WindowLevel.bindings).toEqual([{ mouseButton: 1 }, { numTouchPoints: 1 }]);
    expect(active.Pan.bindings).toEqual([{ mouseButton: 4 }]);
    expect(active.Zoom.bindings).toEqual([
      { mouseButton: 2 },
      { mouseButton: 524288, modifierKey: 17 },
      { numTouchPoints: 2 },
    ]);
    expect(active.StackScroll.bindings).toEqual([{ mouseButton: 524288 }]);
  });

  it("moves the primary button and one finger to the selected tool, rebuilding the group", async () => {
    const { setPrimaryTool } = await shown();
    mocks.toolGroup.setToolActive.mockClear();
    mocks.toolGroup.setToolPassive.mockClear();
    setPrimaryTool("pan");
    expect(mocks.destroyToolGroup).toHaveBeenCalled();
    const active = Object.fromEntries(mocks.toolGroup.setToolActive.mock.calls);
    expect(active.Pan.bindings).toEqual([
      { mouseButton: 4 },
      { mouseButton: 1 },
      { numTouchPoints: 1 },
    ]);
    expect(active.WindowLevel).toBeUndefined();
    expect(mocks.toolGroup.setToolPassive).toHaveBeenCalledWith("WindowLevel");
  });

  it("publishes the selected primary tool, and a purge resets it to window/level (QA-R1-2)", async () => {
    const { setPrimaryTool, subscribe, purge, showStudy } = await shown();
    const seen: string[] = [];
    subscribe((state) => seen.push(state.primaryTool));
    setPrimaryTool("pan");
    expect(seen[seen.length - 1]).toBe("pan");
    setPrimaryTool("zoom");
    expect(seen[seen.length - 1]).toBe("zoom");

    purge();
    const next = element();
    mocks.view.imageIds = ["dicomfile:1"];
    mocks.view.imageId = "dicomfile:1";
    await showStudy(next, OTHER);
    next.dispatchEvent(new Event("IMAGE_RENDERED"));
    expect(seen[seen.length - 1]).toBe("windowLevel");
  });

  it("destroys the tool group on purge", async () => {
    const { purge } = await shown();
    mocks.destroyToolGroup.mockClear();
    purge();
    expect(mocks.destroyToolGroup).toHaveBeenCalledWith("medhub-dicom-viewer-tools");
  });
});

describe("view state (SR-018 AC 4, RISK-003)", () => {
  it("reports the window, zoom and slice of the image that was drawn after each render", async () => {
    const { states, render } = await shown(3);
    mocks.view.imageId = "dicomfile:0?frame=2";
    mocks.view.zoom = 2;
    render();
    expect(states).toEqual([
      {
        windowWidth: 400,
        windowCenter: 40,
        zoom: 2,
        sliceIndex: 1,
        sliceCount: 3,
        imageId: "dicomfile:0?frame=2",
        frameIndex: 1,
        primaryTool: "windowLevel",
      },
    ]);
  });

  it("reads the window as DICOM defines it: 400 / 40 for a LINEAR window, plain limits for LINEAR_EXACT", async () => {
    const { states, render } = await shown();
    render();
    expect([states[0].windowWidth, states[0].windowCenter]).toEqual([400, 40]);
    mocks.view.voiLutFunction = "LINEAR_EXACT";
    mocks.view.range = { lower: -200, upper: 200 };
    render();
    expect([states[1].windowWidth, states[1].windowCenter]).toEqual([400, 0]);
  });

  it("takes the slice from the drawn image, not from the slice that was requested", async () => {
    const { states, render, scrollTo } = await shown(3);
    scrollTo(2);
    mocks.view.requestedIndex = 2; // the viewport records the request first; the image is not drawn yet
    mocks.view.imageId = "dicomfile:0"; // still the first slice on screen
    render();
    expect(states[states.length - 1]?.sliceIndex).toBe(0);
  });

  it("reports nothing before an image is drawn", async () => {
    const { states, render } = await shown();
    mocks.view.imageId = undefined;
    render();
    mocks.view.imageId = "dicomfile:0";
    mocks.view.range = undefined;
    render();
    expect(states).toEqual([]);
  });

  it("gives a late subscriber the latest state at once", async () => {
    const { subscribe, render } = await shown();
    render();
    const seen: unknown[] = [];
    subscribe((state) => seen.push(state));
    expect(seen).toHaveLength(1);
  });

  it("forgets the state of a study at the purge, so the next study starts from its own (SR-017 AC 12)", async () => {
    const { subscribe, purge, showStudy, render, target } = await shown();
    mocks.view.zoom = 4;
    render();
    purge();

    const seen: { zoom: number }[] = [];
    subscribe((state) => seen.push(state));
    expect(seen).toEqual([]); // nothing carried over to a new subscriber
    target.dispatchEvent(new Event("IMAGE_RENDERED"));
    expect(seen).toEqual([]); // the old element no longer drives the state

    mocks.view.zoom = 1;
    mocks.view.imageIds = ["dicomfile:1"];
    mocks.view.imageId = "dicomfile:1";
    const next = element();
    await showStudy(next, OTHER);
    next.dispatchEvent(new Event("IMAGE_RENDERED"));
    expect(seen.map((state) => state.zoom)).toEqual([1]);
  });
});

describe("controls reach the viewport (SR-018 AC 1 to AC 4)", () => {
  it("zooms by one step in or out around the center, within the limits", async () => {
    const { zoomBy } = await shown();
    zoomBy(1);
    expect(mocks.viewport.setZoom).toHaveBeenLastCalledWith(1.25);
    zoomBy(-1);
    expect(mocks.viewport.setZoom).toHaveBeenLastCalledWith(0.8);
    mocks.view.zoom = 19;
    zoomBy(1);
    expect(mocks.viewport.setZoom).toHaveBeenLastCalledWith(20);
    mocks.view.zoom = 0.11;
    zoomBy(-1);
    expect(mocks.viewport.setZoom).toHaveBeenLastCalledWith(0.1);
    expect(mocks.viewport.render).toHaveBeenCalled();
  });

  it("moves the window width and center by a tenth of the width; the width stays at 1 or more", async () => {
    const { adjustWindow } = await shown();
    adjustWindow("width", 1); // 400 -> 440 around 40
    expect(mocks.viewport.setProperties).toHaveBeenLastCalledWith({
      voiRange: { lower: -180, upper: 259 },
    });
    adjustWindow("center", -1); // center 40 -> 0
    expect(mocks.viewport.setProperties).toHaveBeenLastCalledWith({
      voiRange: { lower: -200, upper: 199 },
    });
    mocks.view.range = { lower: 0, upper: 0 }; // width 1
    adjustWindow("width", -1);
    const { voiRange } = mocks.viewport.setProperties.mock.lastCall![0] as {
      voiRange: { lower: number; upper: number };
    };
    expect(voiRange.upper - voiRange.lower + 1).toBe(1);
  });

  it("pans by a tenth of the viewport in the direction named", async () => {
    const { panBy, target } = await shown();
    Object.defineProperty(target, "clientWidth", { value: 500 });
    Object.defineProperty(target, "clientHeight", { value: 300 });
    mocks.view.pan = [10, 20];
    panBy("left");
    expect(mocks.viewport.setPan).toHaveBeenLastCalledWith([-40, 20]);
    panBy("right");
    expect(mocks.viewport.setPan).toHaveBeenLastCalledWith([60, 20]);
    panBy("up");
    expect(mocks.viewport.setPan).toHaveBeenLastCalledWith([10, -10]);
    panBy("down");
    expect(mocks.viewport.setPan).toHaveBeenLastCalledWith([10, 50]);
  });

  it("scrolls by one slice without wrapping, and goes to a slice limited to the stack", async () => {
    const { scrollBy, scrollTo } = await shown(5);
    scrollBy(1);
    expect(mocks.scroll).toHaveBeenLastCalledWith(mocks.viewport, { delta: 1, loop: false });
    scrollBy(-1);
    expect(mocks.scroll).toHaveBeenLastCalledWith(mocks.viewport, { delta: -1, loop: false });
    scrollTo(3);
    expect(mocks.viewport.setImageIdIndex).toHaveBeenLastCalledWith(3);
    scrollTo(-4);
    expect(mocks.viewport.setImageIdIndex).toHaveBeenLastCalledWith(0);
    scrollTo(99);
    expect(mocks.viewport.setImageIdIndex).toHaveBeenLastCalledWith(4);
  });

  it("restores the default window, zoom and pan with Reset", async () => {
    const { resetView } = await shown();
    resetView();
    expect(mocks.viewport.resetProperties).toHaveBeenCalledTimes(1);
    expect(mocks.viewport.resetCamera).toHaveBeenCalledWith({ resetPan: true, resetZoom: true });
  });

  it("does nothing, and throws nothing, before a study is shown and after the purge", async () => {
    const { zoomBy, panBy, adjustWindow, scrollBy, scrollTo, resetView, setPrimaryTool, purge } =
      await adapter();
    const all = () => {
      zoomBy(1);
      panBy("left");
      adjustWindow("width", 1);
      scrollBy(1);
      scrollTo(1);
      resetView();
      setPrimaryTool("zoom");
    };
    expect(all).not.toThrow();
    expect(mocks.viewport.setZoom).not.toHaveBeenCalled();
    expect(mocks.scroll).not.toHaveBeenCalled();
    expect(mocks.createToolGroup).not.toHaveBeenCalled();
    purge();
    expect(all).not.toThrow();
  });
});

describe("multi-frame objects: every frame is a slice (SR-018 AC 4)", () => {
  it("builds the stack from the frames, all decoded before anything is drawn", async () => {
    await shown(3);
    expect(mocks.loadAndCacheImage.mock.calls.map(([id]) => id)).toEqual([
      "dicomfile:0",
      "dicomfile:0?frame=2",
      "dicomfile:0?frame=3",
    ]);
    expect(mocks.viewport.setStack).toHaveBeenCalledWith(
      ["dicomfile:0", "dicomfile:0?frame=2", "dicomfile:0?frame=3"],
      0
    );
    expect(Math.max(...mocks.loadAndCacheImage.mock.invocationCallOrder)).toBeLessThan(
      mocks.viewport.setStack.mock.invocationCallOrder[0]
    );
  });

  it("refuses the whole object, drawing nothing, when a later frame is incomplete (RISK-003)", async () => {
    mocks.loader.frames = 3;
    mocks.loader.shortIds.add("dicomfile:0?frame=3");
    const { showStudy, DecodeError } = await adapter();
    await expect(showStudy(element(), BYTES)).rejects.toBeInstanceOf(DecodeError);
    expect(mocks.viewport.setStack).not.toHaveBeenCalled();
    expect(mocks.viewport.render).not.toHaveBeenCalled();
  });

  it("stops decoding frames, and keeps nothing, when the study is purged meanwhile", async () => {
    mocks.loader.frames = 4;
    const open = gate();
    const { showStudy, purge } = await adapter();
    const pending = showStudy(element(), BYTES);
    purge();
    open();
    await pending;
    expect(mocks.loadAndCacheImage.mock.calls.length).toBe(1);
    expect(mocks.loader.images.size).toBe(0);
    expect(mocks.loader.dataSets.size).toBe(0);
    expect(mocks.viewport.setStack).not.toHaveBeenCalled();
  });

  it("removes the frames of a purged study from the cache and leaves a later study's alone", async () => {
    mocks.loader.frames = 2;
    const { showStudy, purge } = await adapter();
    await showStudy(element(), BYTES);
    expect([...mocks.loader.images]).toEqual(["dicomfile:0", "dicomfile:0?frame=2"]);
    purge();
    expect(mocks.loader.images.size).toBe(0);
  });
});

describe("readDataSet (SR-017 AC 12, RISK-003)", () => {
  it("reads the naturalized data set of the object that holds an image by that image's own id, and of nothing else", async () => {
    const { showStudy, readDataSet } = await adapter();
    expect(readDataSet("dicomfile:0")).toBeUndefined(); // nothing is shown yet
    await showStudy(element(), BYTES);

    mocks.metaGet.mockClear();
    expect(readDataSet("dicomfile:0")).toEqual({ NumberOfFrames: 1 });
    expect(mocks.metaGet).toHaveBeenCalledWith("naturalized", "dicomfile:0");
    // A frame id reads its object; an id this study did not load reads nothing and asks nothing.
    expect(readDataSet("dicomfile:0?frame=2")).toEqual({ NumberOfFrames: 1 });
    mocks.metaGet.mockClear();
    expect(readDataSet("dicomfile:7")).toBeUndefined();
    expect(mocks.metaGet).not.toHaveBeenCalled();
  });

  it("reads the second study by the second study's id, never the first's", async () => {
    const { showStudy, purge, readDataSet } = await adapter();
    await showStudy(element(), BYTES);
    purge();
    await showStudy(element(), OTHER);

    mocks.metaGet.mockClear();
    expect(readDataSet("dicomfile:0")).toBeUndefined();
    readDataSet("dicomfile:1");
    expect(mocks.metaGet).toHaveBeenCalledTimes(1);
    expect(mocks.metaGet).toHaveBeenCalledWith("naturalized", "dicomfile:1");
  });

  it("gives nothing after the purge, and nothing when the provider holds no data set", async () => {
    const { showStudy, purge, readDataSet } = await adapter();
    await showStudy(element(), BYTES);
    mocks.metaGet.mockReturnValueOnce(undefined as never);
    expect(readDataSet("dicomfile:0")).toBeUndefined();
    purge();
    expect(readDataSet("dicomfile:0")).toBeUndefined();
  });

  it("gives nothing for a study that was refused", async () => {
    mocks.loader.failLoad = true;
    const { showStudy, readDataSet } = await adapter();
    await expect(showStudy(element(), BYTES)).rejects.toThrow();
    mocks.metaGet.mockReturnValueOnce(undefined as never); // a failed load leaves no metadata
    expect(readDataSet("dicomfile:0")).toBeUndefined();
  });
});

describe("readDataSet of a superseded study (QA-R1-5 of TASK-242)", () => {
  it("gives nothing for a study purged while its stack was being set", async () => {
    let finish!: (id: string) => void;
    mocks.viewport.setStack.mockImplementationOnce(
      () => new Promise<string>((resolve) => (finish = resolve))
    );
    const { showStudy, purge, readDataSet } = await adapter();
    const shown = showStudy(element(), BYTES);
    await vi.waitFor(() => expect(mocks.viewport.setStack).toHaveBeenCalled());
    purge();
    finish("dicomfile:0");
    await shown;
    expect(readDataSet("dicomfile:0")).toBeUndefined();
    expect(mocks.viewport.render).not.toHaveBeenCalled();
  });
});

describe("the identity of the object is checked before anything is drawn (QA-R2-2 of TASK-242, SR-017 AC 12)", () => {
  it("rejects with IdentityUnreadableError and neither sets the stack nor renders when the data set cannot be read", async () => {
    // The first read is the frame count, the second the identity check.
    mocks.metaGet
      .mockReturnValueOnce({ NumberOfFrames: 1 })
      .mockReturnValueOnce(undefined as never);
    const { showStudy, IdentityUnreadableError } = await adapter();
    await expect(showStudy(element(), BYTES)).rejects.toBeInstanceOf(IdentityUnreadableError);
    expect(mocks.viewport.setStack).not.toHaveBeenCalled();
    expect(mocks.viewport.render).not.toHaveBeenCalled();
  });

  it("resolves with the frames and the data set of the object, once it is drawn", async () => {
    mocks.loader.frames = 2;
    const { showStudy } = await adapter();
    expect(await showStudy(element(), BYTES)).toEqual({
      imageIds: ["dicomfile:0", "dicomfile:0?frame=2"],
      dataSet: { NumberOfFrames: 2 },
    });
    expect(mocks.viewport.render).toHaveBeenCalledTimes(1);
  });
});

describe("loadObject: one more slice of the series (TASK-243; SR-017 AC 3, RISK-003)", () => {
  it("decodes and checks every frame of the object under new ids, and draws nothing", async () => {
    const { showStudy, loadObject } = await adapter();
    await showStudy(element(), BYTES);
    mocks.viewport.setStack.mockClear();
    mocks.viewport.render.mockClear();
    mocks.loader.frames = 2;

    expect(await loadObject(OTHER)).toEqual({
      imageIds: ["dicomfile:1", "dicomfile:1?frame=2"],
      dataSet: { NumberOfFrames: 2 },
    });
    expect(mocks.viewport.setStack).not.toHaveBeenCalled();
    expect(mocks.viewport.render).not.toHaveBeenCalled();
    expect(await blobBytes(mocks.loader.files[1]!)).toEqual(Array.from(new Uint8Array(OTHER)));
  });

  it("rejects with DecodeError when a frame is incomplete, and with IdentityUnreadableError when the data set is unreadable", async () => {
    const { showStudy, loadObject, DecodeError, IdentityUnreadableError } = await adapter();
    await showStudy(element(), BYTES);
    mocks.loader.shortIds.add("dicomfile:1");
    await expect(loadObject(OTHER)).rejects.toBeInstanceOf(DecodeError);

    mocks.metaGet
      .mockReturnValueOnce({ NumberOfFrames: 1 })
      .mockReturnValueOnce(undefined as never);
    await expect(loadObject(OTHER)).rejects.toBeInstanceOf(IdentityUnreadableError);
  });

  it("gives nothing, and keeps nothing, when the study is purged while the object loads", async () => {
    const { showStudy, loadObject, purge } = await adapter();
    await showStudy(element(), BYTES);
    const open = gate();
    const pending = loadObject(OTHER);
    purge();
    open();
    expect(await pending).toBeUndefined();
    expect(mocks.loader.images.size).toBe(0);
    expect(mocks.loader.dataSets.size).toBe(0);
  });
});

describe("showSlices: progressive stack (SR-026 AC 3, RISK-003)", () => {
  async function stackOf(...ids: string[]) {
    const cs = await adapter();
    await cs.showStudy(element(), BYTES);
    mocks.viewport.setStack.mockClear();
    mocks.viewport.render.mockClear();
    mocks.view.imageIds = ["dicomfile:0"];
    mocks.viewport.setStack.mockImplementation(async (imageIds: string[]) => {
      mocks.view.imageIds = imageIds;
      return imageIds[0];
    });
    return { ...cs, ids };
  }

  it("keeps the image on screen: the new stack opens at that image's id, at whatever index it now has", async () => {
    const { showSlices } = await stackOf();
    mocks.view.imageId = "dicomfile:0";
    await showSlices(["dicomfile:1", "dicomfile:0", "dicomfile:2"]);
    expect(mocks.viewport.setStack).toHaveBeenCalledWith(
      ["dicomfile:1", "dicomfile:0", "dicomfile:2"],
      1
    );
    expect(mocks.viewport.render).toHaveBeenCalled();
  });

  it("keeps the window, the zoom and the pan the user set", async () => {
    const { showSlices } = await stackOf();
    mocks.view.computedVoi = false;
    mocks.view.range = { lower: -100, upper: 300 };
    mocks.view.zoom = 2.5;
    mocks.view.pan = [12, -7];
    await showSlices(["dicomfile:0", "dicomfile:1"]);
    expect(mocks.viewport.setProperties).toHaveBeenCalledWith({
      voiRange: { lower: -100, upper: 300 },
    });
    expect(mocks.viewport.setZoom).toHaveBeenCalledWith(2.5);
    expect(mocks.viewport.setPan).toHaveBeenCalledWith([12, -7]);
  });

  it("does not force the opened slice's default window on the other slices when the user set none (QA-R1-2)", async () => {
    const { showSlices } = await stackOf();
    mocks.view.computedVoi = true;
    mocks.view.range = { lower: -100, upper: 300 };
    await showSlices(["dicomfile:0", "dicomfile:1"]);
    expect(mocks.viewport.setProperties).not.toHaveBeenCalled();
    expect(mocks.viewport.setStack).toHaveBeenCalled();
  });

  it("draws nothing more when the study is purged while the stack is being set (S8)", async () => {
    const { showSlices, purge } = await stackOf();
    let finish!: () => void;
    mocks.viewport.setStack.mockImplementationOnce(
      () => new Promise<string>((resolve) => (finish = () => resolve("")))
    );
    mocks.view.computedVoi = false;
    const pending = showSlices(["dicomfile:0", "dicomfile:1"]);
    await vi.waitFor(() => expect(mocks.viewport.setStack).toHaveBeenCalled());
    purge();
    finish();
    await pending;
    expect(mocks.viewport.setProperties).not.toHaveBeenCalled();
    expect(mocks.viewport.setZoom).not.toHaveBeenCalled();
    expect(mocks.viewport.render).not.toHaveBeenCalled();
  });

  it("keeps working after one change failed, in the same study and in the next one (QA-R1-1)", async () => {
    const { showSlices, showStudy, purge } = await stackOf();
    await expect(showSlices(["dicomfile:1", "dicomfile:2"])).rejects.toThrow(); // image not in stack
    mocks.viewport.setStack.mockClear();
    await showSlices(["dicomfile:0", "dicomfile:1"]);
    expect(mocks.viewport.setStack).toHaveBeenCalledTimes(1);

    await expect(showSlices(["dicomfile:9"])).rejects.toThrow();
    purge();
    mocks.view.imageId = "dicomfile:1";
    mocks.view.imageIds = ["dicomfile:1"];
    await showStudy(element(), OTHER);
    mocks.viewport.setStack.mockClear();
    await showSlices(["dicomfile:1", "dicomfile:2"]);
    expect(mocks.viewport.setStack).toHaveBeenCalledWith(["dicomfile:1", "dicomfile:2"], 0);
  });

  it("does not make the next study wait for a change of the previous one that never settles (QA-R1-1)", async () => {
    const { showSlices, showStudy, purge } = await stackOf();
    mocks.viewport.setStack.mockImplementationOnce(() => new Promise<string>(() => undefined));
    void showSlices(["dicomfile:0", "dicomfile:1"]);
    await vi.waitFor(() => expect(mocks.viewport.setStack).toHaveBeenCalled());
    purge();
    mocks.view.imageId = "dicomfile:1";
    mocks.view.imageIds = ["dicomfile:1"];
    await showStudy(element(), OTHER);
    mocks.viewport.setStack.mockClear();
    await showSlices(["dicomfile:1", "dicomfile:2"]);
    expect(mocks.viewport.setStack).toHaveBeenCalledTimes(1);
  });

  it("runs one change after the other, in the order asked", async () => {
    const { showSlices } = await stackOf();
    const order: string[] = [];
    let release!: () => void;
    mocks.viewport.setStack.mockImplementationOnce(async (imageIds: string[]) => {
      await new Promise<void>((resolve) => (release = resolve));
      order.push(`first ${imageIds.length}`);
      return "";
    });
    mocks.viewport.setStack.mockImplementationOnce(async (imageIds: string[]) => {
      order.push(`second ${imageIds.length}`);
      return "";
    });
    const first = showSlices(["dicomfile:0", "dicomfile:1"]);
    const second = showSlices(["dicomfile:0", "dicomfile:1", "dicomfile:2"]);
    await vi.waitFor(() => expect(mocks.viewport.setStack).toHaveBeenCalledTimes(1));
    expect(order).toEqual([]);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(["first 2", "second 3"]);
  });

  it("rejects, and sets no stack, when the image on screen is not in the new stack", async () => {
    const { showSlices, DecodeError } = await stackOf();
    await expect(showSlices(["dicomfile:1", "dicomfile:2"])).rejects.toBeInstanceOf(DecodeError);
    expect(mocks.viewport.setStack).not.toHaveBeenCalled();
  });

  it("does nothing once the study is purged", async () => {
    const { showSlices, purge } = await stackOf();
    purge();
    await showSlices(["dicomfile:0", "dicomfile:1"]);
    expect(mocks.viewport.setStack).not.toHaveBeenCalled();
  });
});
