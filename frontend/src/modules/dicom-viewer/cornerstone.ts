// The only file of the application that imports `@cornerstonejs/*` (ADR-0025 decision 9). Component
// tests mock this module; it is never imported under jsdom without its packages mocked.
import { RenderingEngine, cache, imageLoader, init as initCore, Enums } from "@cornerstonejs/core";
import type { Types } from "@cornerstonejs/core";
import { init as initLoader, wadouri } from "@cornerstonejs/dicom-image-loader";
import { Enums as MetadataEnums, utilities as metadataUtilities } from "@cornerstonejs/metadata";
import { DecodeError, NoWebGlError } from "./errors";

const ENGINE_ID = "medhub-dicom-viewer";
const VIEWPORT_ID = "medhub-dicom-viewer-stack";
/** Decode workers (ADR-0025 decision 6): at most two, so a study never starves the page. */
const MAX_WEB_WORKERS = 2;

let initialized = false;
let engine: RenderingEngine | undefined;
/** The image ids this adapter added to the loader's file list and has not removed yet. */
const addedImageIds = new Set<string>();
/** Bumped by `purge`: a `showStudy` that finds it changed was superseded and stops quietly. */
let generation = 0;
let webGlAvailable: boolean | undefined;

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
  initialized = true;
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

/**
 * Shows one DICOM object in a new stack viewport on `element`: the bytes are handed to the loader
 * unchanged (RISK-003), and Cornerstone applies the object's modality LUT and its default window
 * (no VOI is set here; ADR-0025 decision 3). Multi-frame objects show frame 0. Rejects with
 * `NoWebGlError` or `DecodeError`; never leaves a partly decoded image on screen.
 *
 * Every study gets a new `dicomfile:<n>` id: the loader's file list is never reset while the
 * viewer runs, so a load still in flight when the user leaves can only write under its own id,
 * never into the next study's (SR-017 AC 12, RISK-001).
 */
export async function showStudy(element: HTMLElement, bytes: ArrayBuffer): Promise<void> {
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
  const imageId = wadouri.fileManager.add(new Blob([bytes]));
  addedImageIds.add(imageId);
  try {
    // `setStack` resolves even when the image fails to load (it reports an event instead), so the
    // load is awaited first: a parse or decode failure rejects here and nothing is drawn.
    const image = await imageLoader.loadAndCacheImage(imageId);
    assertComplete(image);
    if (mine !== generation) return discard(imageId);
    await viewport.setStack([imageId], 0);
  } catch (error) {
    if (mine !== generation) return discard(imageId);
    throw new DecodeError(error);
  }
  if (mine !== generation) return discard(imageId);
  viewport.render();
}

/**
 * Destroys the rendering engine and empties every Cornerstone store that holds the object: the
 * image cache, the loader's file and data set caches and the metadata cache (patient name and ID
 * included). Called on unmount and when the displayed attachment changes (RISK-001, SR-017 AC 12).
 * The loader's file list is not reset (its ids would repeat): only this adapter's files are removed.
 */
export function purge(): void {
  generation += 1;
  engine?.destroy();
  engine = undefined;
  for (const imageId of [...addedImageIds]) discard(imageId);
  cache.purgeCache();
  wadouri.dataSetCacheManager.purge();
  metadataUtilities.clearCacheData();
}
