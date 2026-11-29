# ADR-0025: The DICOM viewer loads the whole object through the module endpoint and decodes it in the browser, within a client transfer-syntax allow-list

## Status

Accepted (2026-11-27, accepted by the project owner at the phase 8 plan gate, GitHub sancharly/medhub#29).
Proposed the same day by the Software Architect role (viewer phase Plan stage).
Refines [ADR-0008](0008-dicom-storage-and-viewing.md), which chooses Cornerstone3D in the browser but
leaves open how bytes reach it, which viewport is used, which transfer syntaxes the browser decodes, and
what the bundle needs (workers, WebAssembly); ADR-0008's decision is unchanged. The human's Plan-stage
decisions of 2026-11-27 are reflected: H-2 (b) for the allow-list (decision 4), H-4 for the SPA CSP
(decision 6), H-6 for the pin and the codec pin confirmed at the plan gate (decision 10).

**Editorial correction (2026-11-27, TASK-102, QA-R1-6; no decision changed).** Decisions 4 and 10 named the
lossless JPEG decoder `jpeg-lossless-decoder-js`. The package `frontend/package-lock.json` resolves, and the loader
imports, is the scoped `@cornerstonejs/jpeg-lossless-decoder-js` 2.2.1 (the unscoped npm package of the other name
is not installed). The two decisions now use the scoped name; the version, the pin rule and everything else are as
accepted.

**Editorial note (2026-11-27, TASK-102, QA-R2-5; no decision changed).** Decision 9 says Cornerstone is never
imported under jsdom. That is no longer true of the test suite: `cornerstone.realLoader.test.ts` (TS-020 TC-020.6)
imports the real `@cornerstonejs/core`, with its rendering engine and image load replaced, and the real
`@cornerstonejs/dicom-image-loader` under Vitest's jsdom environment, to run the adapter against the loader's own
file manager and data set cache; it runs on Node >= 22.13 only and skips itself on the Node 20 compatibility run.
The decision stands: `cornerstone.ts` remains the only application file that imports `@cornerstonejs/*`, the
component tests still mock it, and rendered pixels are still verified only in a browser (TASK-246). Read decision
9's second sentence as "component tests never import Cornerstone"; TS-020's matching sentence is corrected in
TASK-246.

**Editorial note (2026-11-28, TASK-247, decision of the human; no decision changed).** The CSP directive list of
decision 6 now also includes `style-src 'self' 'unsafe-inline'`. With `style-src 'self'` the app renders
unstyled: MUI/Emotion creates its `<style>` elements empty and fills them at run time, so the browser offers
only the hash of the empty string and no usable hash can be listed, and static nginx cannot supply a nonce. The
human accepted `'unsafe-inline'` for styles as a recorded deviation (style injection only, not script
execution). Scripts stay strict: `script-src 'self' 'wasm-unsafe-eval'` plus one `sha256` for the inline theme
script, no `'unsafe-inline'` and no `'unsafe-eval'`; `test_spa_csp.py` pins both. Fonts are not inlined into the
CSS any more (TASK-247 stops Vite inlining the small font face), so `font-src 'self'` stays strict with no
`data:` source. The decision itself is unchanged; see RISK-001 for the residual.

**Editorial note (2026-11-29, TASK-246, QA-R1-4 of TASK-247; no decision changed).** Decision 6 listed `data:` in
`img-src` without a reason. TASK-246 ran the application and the viewer (sign-in page, profile, patients, entries, the
27 reference objects (every one but the three damaged), a 20-slice series, the controls and a drag, a refusal) in Chromium, Firefox and WebKit through the
reverse proxy with `img-src 'self' blob:` and no `data:`: no `securitypolicyviolation` event in any engine. The same
run with `img-src 'self'` raised `img-src blob` in all three, so `blob:` is needed (the cursor of the active tool) and
`data:` is not. The only `data:` image sources in the build are an SVG filter for Cornerstone's CPU rendering path
(`computeWorker` and the viewer chunk), which the GPU `StackViewport` does not use, and the loader's decode of a
JPEG Baseline object through an `<img>`, which the client allow-list refuses before the loader, and the SVG cursors of
`@cornerstonejs/tools`' `ClickSegmentTool` (`regionSegmentHoverCursors.js`, in the viewer chunk), a tool the adapter does not register. The policy is therefore
`img-src 'self' blob:` in the four copies (`frontend/nginx.conf` and the three SPA locations of
`infra/reverse-proxy/nginx.conf`) and in `infra/tests/test_spa_csp.py`. The API's own policy
(`backend/app/core/security_middleware.py`) is a different policy and is unchanged.

## Context

- The module endpoint `GET /api/v1/modules/dicom-viewer/studies/{attachment_id}` (ADD-015) serves two
  things: the stored object byte-for-byte as `application/dicom` (SR-017 AC 8), and, with `?frame=N`,
  the decoded samples of one frame as `application/octet-stream` for five lossless transfer syntaxes only
  (SR-017 AC 9, AC 10; CR-008 D-3, D-4). The frame response carries no metadata (no rescale, no VOI, no
  geometry).
- RISK-003's first control is "render only from the authoritative DICOM object served by the backend, no
  client-side re-encoding". ADD-022 1.1 and RISK-003 1.7 ("Risks introduced by controls", CR-008) already
  state that the viewer takes the whole object and decodes in the browser.
- Cornerstone3D 5.x (`@cornerstonejs/core`, `@cornerstonejs/dicom-image-loader`) decodes in Web Workers;
  compressed syntaxes use WebAssembly codecs (CharLS, OpenJPEG, OpenJPH, libjpeg-turbo, libjxl) and a JS
  JPEG-lossless decoder that the loader imports on demand. The loader can fetch by itself (`wadouri:`
  image ids, its own XHR) or read objects handed to it (`dicomfile:` ids through `wadouri.fileManager`).
- Cornerstone3D keeps decoded pixels and parsed metadata (including patient name and ID) in its own
  in-memory cache, outside TanStack Query. RISK-001's control "no clinical data outlives the client
  session" clears only the query cache today.
- The SPA document is served by the frontend nginx (`frontend/nginx.conf`) behind the reverse proxy
  (`infra/reverse-proxy/nginx.conf`); neither sets a `Content-Security-Policy`. The CSP in
  `backend/app/core/security_middleware.py` is set only on API responses. A CSP on the SPA document
  (SR-031 AC 2) would have to allow what the viewer needs; today none applies. This is PRB-097, fixed in
  this phase by TASK-247 under CR-009 (decision H-4).
- The initial JavaScript payload is bounded at 165 kB gzip (SR-026 AC 7); it measured 160.44 kB in
  CR-007. Cornerstone3D and vtk.js are several MB minified.
- SR-017 and SR-018 need a 2-D stack with window/level, zoom, pan and slice navigation. No requirement
  asks for multiplanar reconstruction or 3-D.

## Decision

1. **Whole object, one fetch path.** The viewer fetches each study with `ApiClient` from
   `GET /api/v1/modules/dicom-viewer/studies/{attachment_id}` without `frame` (cookie credentials, the
   client's RFC 7807 error handling), as an `ArrayBuffer`, and hands it to the loader through
   `wadouri.fileManager` (`dicomfile:` image ids). The loader never fetches by itself: no `wadouri:` or
   `wadors:` URL ids, no request to any other path (SR-016 AC 3, SR-017 AC 11). The frame path
   (`?frame=N`) is not used by the viewer.
2. **Stack viewport only.** One `RenderingEngine` with one `StackViewport` (`ViewportType.STACK`). No
   volume viewport, no MPR, no 3-D; the volume loader and `SharedArrayBuffer` are not used, so no
   cross-origin isolation headers are needed.
3. **Cornerstone's pixel pipeline, not ours.** Modality LUT (Rescale Slope/Intercept), VOI LUT and the
   default window/level from Window Center/Width (first value pair) are applied by Cornerstone3D; with no
   window in the object the viewport's computed default (min/max of the modality-LUT output) is used. The
   viewer neither rescales nor re-encodes pixels.
4. **Client transfer-syntax allow-list, checked before decoding.** After the fetch the viewer reads
   (0002,0010) from the file meta information with `dicom-parser` and passes the object to the loader only
   if the UID is in a data table `transferSyntaxes.ts`. Any other UID, or none, shows an explicit refusal
   naming the UID, no image, and the Download link stays available (SR-017 AC 11). The initial table
   (decision H-2 (b), 2026-11-27): the five syntaxes of CR-008 D-3 plus the lossless JPEG family — JPEG Lossless
   Process 14 (1.2.840.10008.1.2.4.57), JPEG Lossless SV1 (1.2.840.10008.1.2.4.70), JPEG-LS Lossless
   (1.2.840.10008.1.2.4.80) and JPEG 2000 Lossless Only (1.2.840.10008.1.2.4.90). Lossy syntaxes are
   refused until a lossy-compression indicator exists as a risk control (RISK-003). The three codecs that
   decode the four compressed entries are relied-on SOUP with their own records, created by TASK-102:
   `@cornerstonejs/jpeg-lossless-decoder-js` (.4.57, .4.70; SOUP-045), `@cornerstonejs/codec-charls` (.4.80; SOUP-046)
   and `@cornerstonejs/codec-openjpeg` (.4.90; SOUP-047). Adding a syntax is a table entry plus a
   reference-image test case and a SOUP review of its codec.
5. **Fail closed on ambiguous series geometry.** Slices of one series are ordered by the projection of
   Image Position (Patient) on the normal of Image Orientation (Patient). When a slice lacks position or
   orientation, orientations differ, or two slices share a position, the viewer orders by Instance Number
   and shows a visible notice that the order is not geometric; it never interleaves two Series Instance
   UIDs in one stack (TASK-243).
6. **Workers and WebAssembly are same-origin build assets.** Vite emits the loader's decode worker as an
   ES module worker (`worker.format: "es"`) and the codec `.wasm` files as hashed assets in `dist/`,
   served by the frontend nginx with `Content-Type: application/wasm`. Nothing is loaded from a CDN, no
   `blob:` worker is required. `@cornerstonejs/dicom-image-loader` is excluded from Vite's dependency
   pre-bundling and `dicom-parser` included, the configuration Cornerstone documents for Vite. Any CSP set
   on the SPA document must therefore allow at least `script-src 'self' 'wasm-unsafe-eval'`,
   `worker-src 'self'`, `connect-src 'self'` and `img-src 'self' blob:`; the theme script inline in
   `index.html` needs its hash. TASK-247 (CR-009, PRB-097) sets this policy on the SPA in
   `frontend/nginx.conf` and the reverse proxy's SPA locations after TASK-102, and the viewer is verified
   under it (TASK-247, TASK-246).
7. **The viewer is one lazy chunk.** Every import of `@cornerstonejs/*` is inside
   `frontend/src/modules/dicom-viewer/`, behind the module's `lazyComponent` (ADR-0026). The registry, the
   route and the attachment action stay out of that chunk, so the initial payload stays within SR-026 AC 7
   and `LAZY_GROUPS` in `frontend/scripts/check-bundle-budget.mjs` names the viewer chunk.
8. **No PHI left behind.** On unmount of the viewer route, and whenever the displayed attachment changes,
   the viewer destroys its rendering engine and purges Cornerstone's image cache and
   `wadouri.fileManager`. The session-end path unmounts the signed-in tree (`SessionActivityProvider`),
   so this also runs at the inactivity timeout (RISK-001).
9. **One adapter boundary.** All calls into Cornerstone3D go through one module
   (`frontend/src/modules/dicom-viewer/cornerstone.ts`). Component tests mock that module; Cornerstone is
   never imported under jsdom. Real rendering is verified on a started stack in a browser (TASK-246).
10. **Exact pins.** The `@cornerstonejs/*` 5.x framework packages (`core`, `dicom-image-loader`,
    `metadata`, `utils`, `tools`) are pinned exactly at **5.17.2** (`--save-exact`; their peer
    dependencies require equal versions; decision H-6): the newest 5.x release published at least 14
    days before 2026-11-27 whose anomaly review is clean, re-checked when TASK-102 starts; a different
    result goes back to the human. The codec packages (`@cornerstonejs/codec-*` and
    `@cornerstonejs/jpeg-lossless-decoder-js`) have their own version lines and are pinned exactly at the version
    `frontend/package-lock.json` resolves: `@cornerstonejs/codec-charls` 1.2.7,
    `@cornerstonejs/codec-openjpeg` 1.3.6, `@cornerstonejs/jpeg-lossless-decoder-js` 2.2.1 for the three relied-on
    codecs (confirmed by the human at the plan gate, 2026-11-27), and the version the lock resolves for
    the codecs shipped but never invoked. The committed lock file and `npm ci` hold these versions; each
    `soup_version` is that exact version, never a range. If the install resolves a different codec
    version, the change goes back to the human like a framework version. Each direct dependency, and
    each relied-on codec, gets its `soup` record in the task that adds it.

## Consequences

### Positive

- One path for bytes, the same one the backend tests prove byte-identical (TS-019 TC-019.10); the
  authorization and audit of every study read stay on the server (SR-005, SR-023).
- Pixel scaling and windowing come from the vetted engine ADR-0008 chose; MedHub adds no scaling code.
- The client allow-list mirrors the backend's refusal principle: an object the viewer cannot show
  faithfully is refused loudly, never shown partly or guessed.
- Stack-only keeps the bundle, the test surface and the browser requirements (no `SharedArrayBuffer`)
  small.
- The adapter boundary keeps the Vitest suite on jsdom and independent of WebGL and of the Node engine
  floors of some Cornerstone dependencies (`dcmjs` 0.52.0 declares Node >= 22.13, `codec-libjxl` 1.1.1
  Node >= 24).

### Negative

- The whole object crosses the network even when only one frame is shown first; for a large multi-frame
  object the first image appears only after the whole object has arrived (SR-026 AC 3 is measured on a
  started stack, TASK-246). Per-file series render the selected slice first, the rest progressively.
- Lossy-compressed studies (JPEG Baseline, lossy JPEG 2000, HTJ2K lossy) cannot be viewed in-app until a
  lossy indicator control exists; clinicians download them instead (RISK-007, information delay).
- Cornerstone3D brings 63 packages into `frontend/package-lock.json` (measured with
  `npm install --package-lock-only` on 2026-11-27), among them WASM codecs MedHub cannot review at source
  level. Three codecs decode allow-listed objects and carry their own SOUP records (SOUP-045 to
  SOUP-047); the other codecs are shipped but never invoked and are covered in the `dicom-image-loader`
  SOUP record.
- No MPR or 3-D; adding them later is a new decision (volume viewport, cross-origin isolation).
- Unit tests cannot show correct rendering; that evidence comes only from the browser-level reference
  tests of TASK-246 and later TASK-111.

### Neutral

- The frame path stays available for other consumers and remains verified by TS-019; the viewer simply
  does not use it.
- Cornerstone's release cadence is several versions a day; the exact pin and the 14-day rule trade
  freshness for a version with some field exposure.

## Alternatives considered

- **Server-decoded frames (`?frame=N`) with a custom Cornerstone image loader.** No WebAssembly in the
  browser and the backend allow-list applies by construction. Rejected: the frame response carries no
  rescale, VOI or geometry, so the client would still need the whole object (or a new metadata endpoint)
  for correct scaling and ordering, and MedHub would own a custom loader that maps raw samples into
  Cornerstone images, the hand-rolled pixel handling ADR-0008 rejects. Only five syntaxes would be
  viewable.
- **The loader's own XHR (`wadouri:` ids pointing at the module endpoint).** Less code. Rejected: a
  second fetch path outside `ApiClient` (error handling, the 401 to sign-in path) that the "only the
  module endpoint" tests would have to police separately.
- **All syntaxes the loader can decode, lossy included.** Most complete. Rejected for now: a lossy image
  shown without an indicator is exactly the misinterpretation RISK-003 describes; it can be added later
  with a lossy indicator SR.
- **Only the five backend syntaxes in the browser.** No codec ever runs. Rejected (H-2 option (a), not
  chosen by the human): common CT and MR archives use lossless JPEG or JPEG 2000, which would then need
  download.
- **Volume viewport for CT/MR.** Enables MPR. Rejected: no requirement needs it; it adds the volume loader,
  memory pressure and a larger test matrix.

## References

- Requirements: SR-015, SR-016, SR-017 (AC 1 to AC 5, AC 8, AC 11), SR-018, SR-019, SR-026 (AC 3, AC 7),
  SR-031 (AC 2)
- Risks: RISK-003, RISK-001, RISK-007, RISK-010
- Problem resolution: PRB-097, CR-009
- Records: ADD-015, ADD-021, ADD-022, TASK-100 to TASK-103, TASK-242, TASK-243, TASK-246, TASK-247
- SOUP: SOUP-038 to SOUP-043, SOUP-045 to SOUP-047 (created by TASK-102 and TASK-103)
- Related: ADR-0003, ADR-0005, ADR-0008, ADR-0026
