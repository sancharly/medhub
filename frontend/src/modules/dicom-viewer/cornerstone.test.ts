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
  };
  const viewport = { setStack: vi.fn(), render: vi.fn(), setProperties: vi.fn() };
  const engine = {
    enableElement: vi.fn(),
    getViewport: vi.fn(() => viewport),
    destroy: vi.fn(),
  };
  const urlOf = (imageId: string) => imageId.slice(imageId.indexOf(":") + 1);
  return {
    loader,
    viewport,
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
      return { rows: 4, columns: 4, getPixelData: () => new Uint16Array(loader.samples) };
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
    clearCacheData: vi.fn(() => loader.metadata.clear()),
    clearTypedCacheData: vi.fn((_type: string, imageId: string) => loader.metadata.delete(imageId)),
  };
});

vi.mock("@cornerstonejs/core", () => ({
  RenderingEngine: mocks.RenderingEngine,
  init: mocks.initCore,
  cache: { purgeCache: mocks.purgeCache, removeImageLoadObject: mocks.removeImageLoadObject },
  imageLoader: { loadAndCacheImage: mocks.loadAndCacheImage },
  Enums: { ViewportType: { STACK: "stack" } },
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
  });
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
