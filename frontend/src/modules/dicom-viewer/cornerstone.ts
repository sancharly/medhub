// The only file of the application that imports `@cornerstonejs/*` (ADR-0025 decision 9). Component
// tests mock this module, except `cornerstone.test.ts`, which mocks the three packages, and the
// `cornerstone.real*.test.ts` files, which import the real packages under jsdom (Node 24 in CI).
import {
  RenderingEngine,
  cache,
  imageLoader,
  init as initCore,
  metaData,
  utilities,
  Enums,
} from "@cornerstonejs/core";
import type { Types } from "@cornerstonejs/core";
import { init as initLoader, wadouri } from "@cornerstonejs/dicom-image-loader";
import { Enums as MetadataEnums, utilities as metadataUtilities } from "@cornerstonejs/metadata";
import {
  PanTool,
  StackScrollTool,
  ToolGroupManager,
  WindowLevelTool,
  ZoomTool,
  addTool,
  init as initTools,
  Enums as ToolsEnums,
} from "@cornerstonejs/tools";
import { DecodeError, IdentityUnreadableError, NoWebGlError } from "./errors";
import {
  DEFAULT_PRIMARY_TOOL,
  PAN_STEP,
  TOOL_NAMES,
  WINDOW_STEP,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
  bindingsFor,
  type Binding,
  type PrimaryTool,
  type ToolName,
} from "./tools";

const ENGINE_ID = "medhub-dicom-viewer";
const VIEWPORT_ID = "medhub-dicom-viewer-stack";
const TOOL_GROUP_ID = "medhub-dicom-viewer-tools";
/** Decode workers (ADR-0025 decision 6): at most two, so a study never starves the page. */
const MAX_WEB_WORKERS = 2;

/** What the viewport shows, read from the library after each render (SR-018, RISK-003). */
export interface ViewState {
  /** Window width and center in the units of the displayed image (after the modality LUT). */
  windowWidth: number;
  windowCenter: number;
  /** 1 is the image fitted to the viewport. */
  zoom: number;
  /** Zero-based index of the image that is drawn, not of the one that was asked for. */
  sliceIndex: number;
  sliceCount: number;
  /** The id of the image that is drawn, and its zero-based frame within its own object. */
  imageId: string;
  frameIndex: number;
  primaryTool: PrimaryTool;
}

const TOOL_CLASSES = {
  windowLevel: WindowLevelTool,
  pan: PanTool,
  zoom: ZoomTool,
  stackScroll: StackScrollTool,
} as const;

let initialized = false;
let engine: RenderingEngine | undefined;
let stackViewport: Types.IStackViewport | undefined;
let primaryTool: PrimaryTool = DEFAULT_PRIMARY_TOOL;
let latest: ViewState | undefined;
const listeners = new Set<(state: ViewState) => void>();
/** The element whose render events feed the listeners, and its handler. */
let rendered: { element: HTMLElement; handler: () => void } | undefined;
/** The image ids this adapter added to the loader's file list and has not removed yet. */
const addedImageIds = new Set<string>();
/** Bumped by `purge`: a `showStudy` that finds it changed was superseded and stops quietly. */
let generation = 0;
let webGlAvailable: boolean | undefined;
/** The last `showSlices` call: stack changes run one after the other. */
let stackChange: Promise<void> = Promise.resolve();

/** Probes WebGL 2 once and releases the probe context (browsers cap the number of live contexts). */
function hasWebGl(): boolean {
  if (webGlAvailable === undefined) {
    try {
      const gl = document.createElement("canvas").getContext("webgl2");
      webGlAvailable = gl !== null && gl !== undefined;
      gl?.getExtension?.("WEBGL_lose_context")?.loseContext();
    } catch {
      webGlAvailable = false;
    }
  }
  return webGlAvailable;
}

function ensureInitialized(): void {
  if (initialized) return;
  // One WebGL context is enough for one viewport; the default of seven per engine, with an engine
  // per study, exhausted the browser's contexts after a few study changes (TASK-102 smoke run).
  initCore({ rendering: { webGlContextCount: 1 } } as Parameters<typeof initCore>[0]);
  initLoader({ maxWebWorkers: MAX_WEB_WORKERS });
  initTools();
  for (const name of TOOL_NAMES) addTool(TOOL_CLASSES[name]);
  initialized = true;
}

function toCornerstoneBinding(binding: Binding) {
  const { MouseBindings, KeyboardBindings } = ToolsEnums;
  if ("touches" in binding) return { numTouchPoints: binding.touches };
  const mouseButton = {
    primary: MouseBindings.Primary,
    secondary: MouseBindings.Secondary,
    auxiliary: MouseBindings.Auxiliary,
    wheel: MouseBindings.Wheel,
  }[binding.button];
  return binding.ctrl ? { mouseButton, modifierKey: KeyboardBindings.Ctrl } : { mouseButton };
}

/**
 * Creates the tool group of the viewport with the table of `tools.ts`: the tool group is rebuilt
 * when the primary tool changes, because Cornerstone adds new bindings to the old ones.
 */
function bindTools(primary: PrimaryTool): void {
  ToolGroupManager.destroyToolGroup(TOOL_GROUP_ID);
  const group = ToolGroupManager.createToolGroup(TOOL_GROUP_ID);
  if (!group) return;
  const configuration: Partial<Record<ToolName, object>> = {
    zoom: { minZoomScale: ZOOM_MIN, maxZoomScale: ZOOM_MAX },
  };
  for (const name of TOOL_NAMES) group.addTool(TOOL_CLASSES[name].toolName, configuration[name]);
  group.addViewport(VIEWPORT_ID, ENGINE_ID);
  for (const name of TOOL_NAMES) {
    const toolName = TOOL_CLASSES[name].toolName;
    const bindings = bindingsFor(name, primary).map(toCornerstoneBinding);
    if (bindings.length) group.setToolActive(toolName, { bindings });
    else group.setToolPassive(toolName);
  }
  primaryTool = primary;
}

/**
 * Window width and center as DICOM defines them (the values of the object's Window Width and Center
 * for a LINEAR window, PS3.3 C.11.2.1.2), from the lower and upper limit the viewport holds; the
 * library's own conversion, so a 400 / 40 window reads 400 / 40, not the 399 / 39.5 of its limits.
 */
function windowOf(range: { lower: number; upper: number }, fn?: Enums.VOILUTFunctionType) {
  if (fn === Enums.VOILUTFunctionType.LINEAR_EXACT) {
    return {
      windowWidth: range.upper - range.lower,
      windowCenter: (range.upper + range.lower) / 2,
    };
  }
  return utilities.windowLevel.toWindowLevel(range.lower, range.upper);
}

/** The zero-based frame an image id names: `<object>?frame=<n>` is the n-th (1-based), the plain id the first. */
function frameOf(imageId: string): number {
  const match = /\?frame=(\d+)$/.exec(imageId);
  return match ? Number(match[1]) - 1 : 0;
}

/**
 * Reads what is drawn: the slice is the index of the image the viewport holds (`getCurrentImageIdIndex`
 * is set when a slice is requested, before it is loaded, so it can name a slice that is not on screen).
 */
function readState(viewport: Types.IStackViewport): ViewState | undefined {
  const image = viewport.getCornerstoneImage();
  const { voiRange: range, VOILUTFunction } = viewport.getProperties();
  const imageIds = viewport.getImageIds();
  const sliceIndex = image ? imageIds.indexOf(image.imageId) : -1;
  if (!range || sliceIndex < 0) return undefined;
  const { windowWidth, windowCenter } = windowOf(range, VOILUTFunction);
  return {
    windowWidth,
    windowCenter,
    zoom: viewport.getZoom(),
    sliceIndex,
    sliceCount: imageIds.length,
    imageId: image.imageId,
    frameIndex: frameOf(image.imageId),
    primaryTool,
  };
}

function publish(): void {
  latest = stackViewport && readState(stackViewport);
  if (latest) for (const listener of listeners) listener(latest);
}

/**
 * Calls `listener` with the view state after every render of the current study, and at once with the
 * latest state when there is one. A purge forgets the state, so a new study never shows the old one
 * (SR-017 AC 12). Returns the unsubscribe function.
 */
export function subscribe(listener: (state: ViewState) => void): () => void {
  listeners.add(listener);
  if (latest) listener(latest);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The loaders can report success for an object they could not decode: the JPEG 2000 codec logs its
 * error and hands back an empty buffer, and an uncompressed object with short pixel data gives a
 * short one. Either would show as a black image, so an image with fewer samples than rows times
 * columns is refused (SR-017 AC 5; found by the TASK-102 smoke run).
 */
function assertComplete(image: Types.IImage): void {
  const samples = image.getPixelData().length;
  if (!(image.rows > 0 && image.columns > 0 && samples >= image.rows * image.columns)) {
    throw new Error(`decoded ${samples} samples for ${image.rows} x ${image.columns} pixels`);
  }
}

/**
 * Removes everything the loader holds for one image id: the data set it parsed, the cached image
 * and the metadata of the object, and the file itself. Each call is safe when the entry is absent.
 */
function discard(imageId: string): void {
  const { url } = wadouri.parseImageId(imageId);
  while (wadouri.dataSetCacheManager.isLoaded(url)) wadouri.dataSetCacheManager.unload(url);
  try {
    cache.removeImageLoadObject(imageId);
  } catch {
    // Not cached: the load failed or never finished.
  }
  metadataUtilities.clearTypedCacheData(MetadataEnums.MetadataModules.NATURALIZED, imageId);
  wadouri.fileManager.remove(Number(url));
  addedImageIds.delete(imageId);
}

/** One DICOM object the loader holds: the ids of its frames, in frame order, and its data set. */
export interface LoadedObject {
  imageIds: string[];
  dataSet: Record<string, unknown>;
}

/**
 * Hands one object to the loader and decodes every frame completely, so a slice reached later by
 * scrolling is one that has been checked (`ownIds` collects the ids as they are added, so the caller
 * can discard them). Returns false when the study was purged meanwhile.
 */
async function loadFrames(bytes: ArrayBuffer, mine: number, ownIds: string[]): Promise<boolean> {
  const imageId = wadouri.fileManager.add(new Blob([bytes]));
  addedImageIds.add(imageId);
  ownIds.push(imageId);
  assertComplete(await imageLoader.loadAndCacheImage(imageId));
  const frames = numberOfFrames(imageId);
  for (let frame = 2; frame <= frames; frame += 1) {
    if (mine !== generation) return false;
    const frameId = `${imageId}?frame=${frame}`;
    ownIds.push(frameId);
    addedImageIds.add(frameId);
    assertComplete(await imageLoader.loadAndCacheImage(frameId));
  }
  return mine === generation;
}

/** The loaded object with its data set; an object whose data set cannot be read is refused (SR-017 AC 12). */
function loadedObject(ownIds: string[]): LoadedObject {
  const dataSet = naturalized(ownIds[0]);
  if (!dataSet) throw new IdentityUnreadableError();
  return { imageIds: [...ownIds], dataSet };
}

/**
 * Shows one DICOM object in a new stack viewport on `element`: the bytes are handed to the loader
 * unchanged (RISK-003), and Cornerstone applies the object's modality LUT and its default window
 * (no VOI is set here; ADR-0025 decision 3). The frames of a multi-frame object are the slices of the
 * stack, shown from the first; each is decoded and checked before anything is drawn, and so is the
 * readability of its data set, which the identity panel needs (SR-017 AC 12). Rejects with
 * `NoWebGlError`, `DecodeError` or `IdentityUnreadableError`; never leaves a partly decoded image on
 * screen. Resolves with nothing when the study was purged meanwhile.
 *
 * Every study gets a new `dicomfile:<n>` id: the loader's file list is never reset while the
 * viewer runs, so a load still in flight when the user leaves can only write under its own id,
 * never into the next study's (SR-017 AC 12, RISK-001).
 */
export async function showStudy(
  element: HTMLElement,
  bytes: ArrayBuffer
): Promise<LoadedObject | undefined> {
  if (!hasWebGl()) throw new NoWebGlError();
  ensureInitialized();
  const mine = generation;

  engine = new RenderingEngine(ENGINE_ID);
  engine.enableElement({
    viewportId: VIEWPORT_ID,
    type: Enums.ViewportType.STACK,
    element: element as HTMLDivElement,
  });
  const viewport = engine.getViewport(VIEWPORT_ID) as Types.IStackViewport;
  // Only this call's ids are discarded when it is superseded: a later study owns the others.
  const ownIds: string[] = [];
  let loaded: LoadedObject;
  try {
    // `setStack` resolves even when the image fails to load (it reports an event instead), so every
    // frame is loaded and checked first: a parse or decode failure rejects here and nothing is drawn.
    if (!(await loadFrames(bytes, mine, ownIds))) return superseded(ownIds);
    loaded = loadedObject(ownIds);
    await viewport.setStack(ownIds, 0);
  } catch (error) {
    if (mine !== generation) return superseded(ownIds);
    throw error instanceof IdentityUnreadableError ? error : new DecodeError(error);
  }
  if (mine !== generation) return superseded(ownIds);
  stackViewport = viewport;
  bindTools(DEFAULT_PRIMARY_TOOL);
  const handler = () => publish();
  element.addEventListener(Enums.Events.IMAGE_RENDERED, handler);
  rendered = { element, handler };
  viewport.render();
  return loaded;
}

/** The study was purged while this call was working: its ids are discarded and nothing is returned. */
function superseded(ownIds: string[]): undefined {
  discardAll(ownIds);
  return undefined;
}

/**
 * Loads one more object of the series that is shown (a slice, or an enhanced object) without
 * displaying it: every frame is decoded and checked, and its data set must be readable. It is
 * shown by `showSlices`. Rejects with `DecodeError` or `IdentityUnreadableError`; resolves with
 * nothing when the study was purged meanwhile.
 */
export async function loadObject(bytes: ArrayBuffer): Promise<LoadedObject | undefined> {
  const mine = generation;
  const ownIds: string[] = [];
  try {
    if (!(await loadFrames(bytes, mine, ownIds))) return superseded(ownIds);
    return loadedObject(ownIds);
  } catch (error) {
    if (mine !== generation) return superseded(ownIds);
    throw error instanceof IdentityUnreadableError ? error : new DecodeError(error);
  }
}

/**
 * Replaces the stack by `imageIds` (the loaded slices, in the order to show) and keeps the image that
 * is on screen: the same image id stays drawn, whatever index it now has, and the window, zoom and pan
 * the user set stay. Calls run one after the other (SR-026 AC 3; RISK-003).
 */
export function showSlices(imageIds: string[]): Promise<void> {
  const mine = generation;
  const run = stackChange.then(async () => {
    const viewport = stackViewport;
    if (!viewport || mine !== generation) return;
    const index = imageIds.indexOf(viewport.getCornerstoneImage()?.imageId ?? "");
    if (index < 0) throw new DecodeError(new Error("The image on screen is not in the new stack"));
    const { voiRange, isComputedVOI } = viewport.getProperties();
    const [zoom, pan] = [viewport.getZoom(), viewport.getPan()];
    await viewport.setStack(imageIds, index);
    if (mine !== generation) return;
    // A window the user set stays; the default window of the image is not forced on the other slices.
    if (voiRange && !isComputedVOI) viewport.setProperties({ voiRange });
    viewport.setZoom(zoom);
    viewport.setPan(pan);
    viewport.render();
  });
  // A failed change refuses the series, but must not refuse the next change or the next study.
  stackChange = run.catch(() => undefined);
  return run;
}

/**
 * The frame count of the object behind `imageId`. The loader (5.x, the `dicomfile:` scheme) keeps the
 * parsed object as naturalized metadata, not in its data set cache, once the first image is loaded.
 */
function numberOfFrames(imageId: string): number {
  const natural = metaData.get(MetadataEnums.MetadataModules.NATURALIZED, imageId) as
    | { NumberOfFrames?: unknown }
    | undefined;
  const frames = Number(natural?.NumberOfFrames);
  return Number.isInteger(frames) && frames > 1 ? frames : 1;
}

/** The naturalized data set of the object whose first frame is `imageId`, or `undefined` when the provider holds none. */
function naturalized(imageId: string): Record<string, unknown> | undefined {
  const natural = metaData.get(MetadataEnums.MetadataModules.NATURALIZED, imageId);
  return natural && typeof natural === "object" ? (natural as Record<string, unknown>) : undefined;
}

/**
 * The naturalized data set (attribute name to value, as the loader's metadata provider holds it) of
 * the object that holds the image `imageId` (a frame id or the object's own), or `undefined` when
 * that image is not one this study loaded or the provider holds none. It is read by the id of the
 * image on screen, which is never reused, so it can only be that object's own data (SR-017 AC 12,
 * RISK-003); the viewer takes the identity values from it and from nowhere else.
 */
export function readDataSet(imageId: string): Record<string, unknown> | undefined {
  const object = imageId.split("?")[0];
  return addedImageIds.has(object) ? naturalized(object) : undefined;
}

function discardAll(imageIds: string[]): void {
  for (const imageId of imageIds) discard(imageId);
}

/**
 * Destroys the rendering engine and empties every Cornerstone store that holds the object: the
 * image cache, the loader's file and data set caches and the metadata cache (patient name and ID
 * included). Called on unmount and when the displayed attachment changes (RISK-001, SR-017 AC 12).
 * The loader's file list is not reset (its ids would repeat): only this adapter's files are removed.
 */
export function purge(): void {
  generation += 1;
  stackChange = Promise.resolve();
  rendered?.element.removeEventListener(Enums.Events.IMAGE_RENDERED, rendered.handler);
  rendered = undefined;
  stackViewport = undefined;
  latest = undefined;
  primaryTool = DEFAULT_PRIMARY_TOOL;
  ToolGroupManager.destroyToolGroup(TOOL_GROUP_ID);
  engine?.destroy();
  engine = undefined;
  for (const imageId of [...addedImageIds]) discard(imageId);
  cache.purgeCache();
  wadouri.dataSetCacheManager.purge();
  metadataUtilities.clearCacheData();
}

type Direction = 1 | -1;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Selects the tool of the primary mouse button and of one finger (SR-018 AC 1 to AC 3). */
export function setPrimaryTool(tool: PrimaryTool): void {
  if (!stackViewport) return;
  bindTools(tool);
  publish();
}

/** Zooms in (1) or out (-1) by one step around the center of the viewport (SR-018 AC 2). */
export function zoomBy(direction: Direction): void {
  if (!stackViewport) return;
  const factor = direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
  stackViewport.setZoom(clamp(stackViewport.getZoom() * factor, ZOOM_MIN, ZOOM_MAX));
  stackViewport.render();
}

/** Moves the image one step to the left, right, up or down on the screen (SR-018 AC 3). */
export function panBy(direction: "left" | "right" | "up" | "down"): void {
  if (!stackViewport) return;
  const { clientWidth, clientHeight } = stackViewport.element;
  const [x, y] = stackViewport.getPan();
  const dx = { left: -1, right: 1, up: 0, down: 0 }[direction] * clientWidth * PAN_STEP;
  const dy = { left: 0, right: 0, up: -1, down: 1 }[direction] * clientHeight * PAN_STEP;
  stackViewport.setPan([x + dx, y + dy]);
  stackViewport.render();
}

/**
 * Widens (1) or narrows (-1) the window, or raises (1) or lowers (-1) its center, by a tenth of the
 * current width (SR-018 AC 1). The width never goes below 1.
 */
export function adjustWindow(target: "width" | "center", direction: Direction): void {
  if (!stackViewport) return;
  const { voiRange: range, VOILUTFunction } = stackViewport.getProperties();
  if (!range) return;
  const { windowWidth, windowCenter } = windowOf(range, VOILUTFunction);
  const step = windowWidth * WINDOW_STEP * direction;
  const width = target === "width" ? Math.max(1, windowWidth + step) : windowWidth;
  const center = target === "center" ? windowCenter + step : windowCenter;
  stackViewport.setProperties({
    voiRange: utilities.windowLevel.toLowHighRange(width, center, VOILUTFunction),
  });
  stackViewport.render();
}

/** Moves to the next (1) or previous (-1) slice; it stops at the first and the last (SR-018 AC 4). */
export function scrollBy(delta: Direction): void {
  if (stackViewport) utilities.scroll(stackViewport, { delta, loop: false });
}

/** Goes to a zero-based slice, limited to the stack (SR-018 AC 4). */
export function scrollTo(index: number): void {
  if (!stackViewport) return;
  const target = clamp(Math.round(index), 0, stackViewport.getImageIds().length - 1);
  // The slice shown is read from the viewport after the render, so a failed load changes nothing.
  stackViewport.setImageIdIndex(target).catch(() => undefined);
}

/** Restores the default window of the displayed object, the fitted zoom and the centered pan. */
export function resetView(): void {
  if (!stackViewport) return;
  stackViewport.resetProperties();
  stackViewport.resetCamera({ resetPan: true, resetZoom: true });
  stackViewport.render();
}

/**
 * Verification hook (TASK-246, TS-020 TC-020.11 to TC-020.13). Present only in a build made with
 * `vite build --mode verify`: `import.meta.env.MODE` is replaced when Vite builds, so the production
 * build holds none of this block (asserted on `dist/` by `tests/dicom-reference/check-dist.mjs`).
 * It only reads: what the viewport holds, the grey levels drawn on its canvas and the sizes of the
 * Cornerstone stores. It changes nothing.
 */
if (import.meta.env.MODE === "verify") {
  type Point = { x: number; y: number };
  type Cached = Types.IImage & { preScale?: unknown };
  const fileCount = () => {
    let count = 0;
    for (let index = 0; index < 4096; index += 1) if (wadouri.fileManager.get(index)) count += 1;
    return count;
  };
  const hook = {
    /** What the viewport holds, or `null` when no viewport is shown. */
    state() {
      const viewport = stackViewport;
      const image = viewport?.getCornerstoneImage() as Cached | undefined;
      if (!viewport || !image) return null;
      const { voiRange, VOILUTFunction, invert } = viewport.getProperties();
      return {
        imageId: viewport.getCurrentImageId(),
        imageIds: viewport.getImageIds().length,
        rows: image.rows,
        columns: image.columns,
        samples: image.getPixelData().length,
        slope: image.slope,
        intercept: image.intercept,
        preScale: image.preScale ?? null,
        photometric: image.photometricInterpretation,
        voiRange: voiRange ?? null,
        voiFunction: VOILUTFunction ?? null,
        invert: invert ?? null,
      };
    },
    /** The cached image's samples and the viewport's own scalar data at image pixels (column x, row y). */
    values(points: Point[]) {
      const viewport = stackViewport;
      const image = viewport?.getCornerstoneImage();
      if (!viewport || !image) return null;
      const cached = image.getPixelData();
      const scalar = viewport.getImageData()?.scalarData;
      const at = (data: ArrayLike<number> | undefined, p: Point) =>
        data?.[p.y * image.columns + p.x];
      return points.map((p) => ({ cached: at(cached, p), scalar: at(scalar, p) }));
    },
    /** The grey level drawn on the viewport canvas at image pixels, read right after a render. */
    grey(points: Point[]) {
      const viewport = stackViewport;
      if (!viewport) return Promise.resolve(null);
      return new Promise<number[][]>((resolve) => {
        const read = () => {
          viewport.element.removeEventListener(Enums.Events.IMAGE_RENDERED, read);
          const canvas = viewport.getCanvas();
          const copy = document.createElement("canvas");
          copy.width = canvas.width;
          copy.height = canvas.height;
          const context = copy.getContext("2d", { willReadFrequently: true })!;
          context.drawImage(canvas, 0, 0);
          const ratio = canvas.width / canvas.clientWidth;
          const imageData = viewport.getImageData()!.imageData;
          resolve(
            points.map((p) => {
              const world = (
                imageData as unknown as { indexToWorld(index: number[]): number[] }
              ).indexToWorld([p.x, p.y, 0]) as Types.Point3;
              const [cx, cy] = viewport.worldToCanvas(world);
              const { data } = context.getImageData(
                Math.round(cx * ratio),
                Math.round(cy * ratio),
                1,
                1
              );
              return [data[0], data[1], data[2], data[3]];
            })
          );
        };
        viewport.element.addEventListener(Enums.Events.IMAGE_RENDERED, read);
        viewport.render();
      });
    },
    /** The sizes of the stores `purge` empties. */
    stores() {
      return {
        engine: engine !== undefined,
        viewport: stackViewport !== undefined,
        images: (cache as unknown as { _imageCache: Map<string, unknown> })._imageCache.size,
        cacheBytes: cache.getCacheSize(),
        files: fileCount(),
        dataSets: wadouri.dataSetCacheManager.getInfo?.().numberOfDataSetsCached,
      };
    },
  };
  (window as unknown as { __medhubVerify: typeof hook }).__medhubVerify = hook;
}
