---
id: SOUP-039
type: soup
title: Cornerstone3D DICOM image loader (@cornerstonejs/dicom-image-loader)
status: in_review
version: "1.1"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-12-21"
manufacturer: Cornerstone.js (cornerstonejs organisation)
soup_version: 5.17.2
anomaly_review: "2026-12-21"
anomaly_source: OSV.dev; GitHub Advisory Database; https://github.com/cornerstonejs/cornerstone3D/security/advisories; https://github.com/cornerstonejs/cornerstone3D/issues; https://github.com/cornerstonejs/codecs/issues; npm audit --omit=dev (2026-12-21); https://api.osv.dev/v1/querybatch
links:
  - target: ADD-022
    relation: relates_to
tags:
  - soup
  - layer:frontend
  - class:B
---

# SOUP-039 — Cornerstone3D DICOM image loader (@cornerstonejs/dicom-image-loader) 5.17.2

## Functional and performance requirements

Used through `frontend/src/modules/dicom-viewer/cornerstone.ts`: `init({ maxWebWorkers: 2 })` (registers the
loaders and the decode worker, at most two instances), `wadouri.fileManager.add(Blob)` (a `dicomfile:<n>` image id
for the bytes the module endpoint served, never a URL), and on every unmount and study change
`wadouri.fileManager.remove` (only the files this adapter added), `wadouri.dataSetCacheManager.unload` and
`wadouri.dataSetCacheManager.purge()`. `fileManager.purge()` is not used (see the behaviour found below). Relied on:

- parsing the object, reading the modality LUT (Rescale Slope, Rescale Intercept), the VOI (Window Center and
  Width, first pair) and the pixel module (rows, columns, bits, pixel representation, photometric
  interpretation), and decoding the pixel data in the module worker `decodeImageFrameWorker`;
- **bit-exact decoding** of the nine allow-listed transfer syntaxes (`transferSyntaxes.ts`): Implicit and
  Explicit VR Little Endian, Explicit VR Big Endian, RLE Lossless and Deflated Explicit VR Little Endian (its
  inflate uses `pako` 2.1.0) in the loader itself, and the four lossless compressed syntaxes through the codecs
  of SOUP-045 (JPEG Lossless .4.57 and .4.70), SOUP-046 (JPEG-LS Lossless .4.80) and SOUP-047 (JPEG 2000 Lossless
  Only .4.90). The decoded samples must equal the encoded ones (RISK-003);
- an object that cannot be parsed or decoded rejects the load, and no partial image is produced.

Not relied on: the `wadouri:` and `wadors:` URL schemes and the loader's own XHR (the viewer never lets the
loader fetch, SR-017 AC 11), the lossy decoders, PET and RT dose scaling. **Codecs shipped but never invoked:**
`@cornerstonejs/codec-openjph` 2.4.11 (HTJ2K), `@cornerstonejs/codec-libjpeg-turbo-8bit` 1.2.7 (JPEG Baseline 8
bit) and `@cornerstonejs/codec-libjxl` 1.1.1 (JPEG XL). Their `.wasm` files are emitted into `dist/assets/`, but an
object in any of their syntaxes is refused before it reaches the loader (TC-020.5: .4.50, .4.51, .4.81, .4.91,
.4.201 to .4.203 and any unknown UID), so none of them runs. Their versions are the ones the lock resolves; they
need no review of anomalies for a function that is not called, only monitoring.

**Behaviour found by QA and in the browser (round 2, 2026-11-27).**

- `wadouri.fileManager.add` returns `dicomfile:<n>` from an index, and `fileManager.purge()` resets that index, so
  after a purge the next object is `dicomfile:0` again. `dataSetCacheManager.load(uri)` keeps one entry per
  `uri`, and a load still in flight when `dataSetCacheManager.purge()` runs finishes later and writes its data set
  into the emptied map. QA reproduced, against the real 5.17.2 loader, a second study that was handed the first
  study's data set (its transfer syntax and metadata). MedHub therefore never calls `fileManager.purge()` while
  the viewer runs: every study gets a new id, only the file this adapter added is removed (`fileManager.remove`),
  and when a superseded load settles its data set, cached image and metadata are unloaded
  (`dataSetCacheManager.unload`, `cache.removeImageLoadObject`, `clearTypedCacheData`). Verified by
  `cornerstone.test.ts` (a loader model with the index reset and the late write) and
  `cornerstone.realLoader.test.ts` (the real file manager and data set cache; a mutant that restores the old
  behaviour fails it with the first study's transfer syntax).
- `decodeJPEG2000` calls `decoder.decode()` and does not check the outcome: an OpenJPEG failure is logged to the
  console and the loader returns an image whose pixel buffer is empty, shown as a black image (SOUP-047).
  An uncompressed object whose pixel data is shorter than rows times columns gives a short buffer (WebGL
  "ArrayBufferView not big enough"). MedHub refuses an image with fewer samples than rows times columns after
  `loadAndCacheImage` (`assertComplete` in `cornerstone.ts`).
- The loader needs `dicom-parser` to be a CommonJS-interop import under Vitest; `vitest.config.ts` inlines it and the
  loader for the one real-loader test, which runs on Node 24 only.

## Required hardware and software environment

A browser with WebGL 2, ES module workers and WebAssembly (the viewer refuses with "This browser cannot
display images" when WebGL is missing, SR-019). React 18 (SOUP-025) hosts the viewer; Vite 5 bundles it as the
lazy chunk of `frontend/src/modules/dicom-viewer/ViewerPage.tsx` (build tooling, not SOUP). Development and CI
run Node 24.22.2 (decision H-7); the Vitest suite runs on Node 20.19.0 as well because the Cornerstone
packages are mocked there (ADR-0025 decision 9). Licence: MIT.

Peers (all exact): `@cornerstonejs/core` 5.17.2 (SOUP-038), `@cornerstonejs/metadata` 5.17.2 (SOUP-040),
`dicom-parser` 1.8.21 (SOUP-042). Relied-on codecs: SOUP-045 to SOUP-047. Other dependencies: `pako` 2.1.0
(MIT), `uuid` 9.0.1 (MIT), `comlink` 4.4.2 and the codecs above. The decode worker is an ES module worker
(`worker.format: "es"` in `frontend/vite.config.ts`, ADR-0025 decision 6); `.wasm` files are same-origin hashed
assets served by the frontend nginx as `application/wasm`. Pinned exactly at 5.17.2 (`npm install --save-exact`, decision H-6) in `frontend/package.json` and held by `frontend/package-lock.json` and `npm ci`. Published 2026-11-13T00:46Z.

## Anomaly list review

**Reviewed 2026-11-27** for Cornerstone3D DICOM image loader (@cornerstonejs/dicom-image-loader) 5.17.2 (TASK-102, viewer phase #29; Software Developer role, for the
Software Architect's and the human's approval).

### Sources checked

Published information and local reads only: nothing was fetched from a component's repository to be built
or run. The one executed probe (SOUP-040) ran the installed `dcmjs` build in a scratch Node process on a
198-byte object written for the purpose.

- OSV.dev, npm ecosystem, `POST https://api.osv.dev/v1/querybatch` with the 56 packages that `npm install`
  added to `frontend/package-lock.json`, each at its locked version: no vulnerability for any
  `@cornerstonejs/*` package, `dicom-parser`, `@kitware/vtk.js`, `dcmjs`, `pako` 2.1.0, `gl-matrix` or
  `loglevel`; hits only for `adm-zip` 0.5.17 (8 advisories), `fflate` 0.7.3 (1) and `uuid` 9.0.1 (1),
  evaluated in SOUP-040, SOUP-038 and SOUP-039.
- GitHub Advisory Database, `GET https://api.github.com/advisories?ecosystem=npm&affects=<package>@<version>`:
  none for every package named in this record (control: `uuid@9.0.1` returned its two advisories).
- Repository security advisories (`GET /repos/<owner>/<repo>/security-advisories`): none published for
  `cornerstonejs/cornerstone3D`, `cornerstonejs/codecs`, `cornerstonejs/JPEGLosslessDecoderJS` and
  `cornerstonejs/dicomParser`; two for `dcmjs-org/dcmjs` (SOUP-040).
- npm registry metadata (`npm view <package>@<version>`): not deprecated; the `integrity` of
  `frontend/package-lock.json` equals the registry's (first 24 characters compared); publication date as
  stated below.
- `npm audit --omit=dev` (Node 24.22.2, npm 11.19.1, 2026-11-27): flags the packages as high (through
  `dcmjs` and `adm-zip`, and `uuid`) or moderate (through `fflate`); each is evaluated in the record of the
  package that declares the dependency. Reachability was judged from the installed sources and from the
  built bundle (`npm run build`: markers of the vulnerable code searched in
  `dist/assets/ViewerPage-*.js` and the decode worker), not from the audit alone.
- Open issues of `cornerstonejs/cornerstone3D`, `cornerstonejs/codecs` and `cornerstonejs/dicomParser`
  (GitHub issue search, 2026-11-27), read for rendering, scaling, windowing, decoding and cache problems.
- Release notes of `cornerstone3D` v5.17.2 (2026-11-13): "correct CPU image coordinates on high-DPI displays
  and stop the labelmap render loop at mount" (planar viewport and labelmap code MedHub does not use).

### Findings

**One anomaly is hazard-relevant and unresolved: cornerstone3D #757, an object in JPEG Lossless SV1
(1.2.840.10008.1.2.4.70, an allow-listed syntax) displayed too bright.** OSV, the GitHub Advisory Database and
the repository advisories list nothing for 5.17.2, but the issue tracker does:

- **#757** "[Bug] dicom-image-loader: Image all white - wrong min/max pixel values" (open since 2023-08-29,
  reported against loader 1.11.3). For one object in 1.2.840.10008.1.2.4.70 the loader's `minPixelValue` and
  `maxPixelValue` (26624 and 30613) differ from the file's Smallest and Largest Image Pixel Value (8192 and
  24575), so the window (16384/16384) shows the image white. A maintainer's investigation (2023-10-14)
  pointed at the JPEG Lossless codec (SOUP-045); the reporter proposed a change on 2026-08-13 (a screenshot,
  not a merged fix). Whether 5.17.2 is affected: not reproduced by TASK-246 (see the 2026-11-29 entry; the report's own example file was not fetched). It touches RISK-003 (wrong default window or values for a
  decoded object). **Reported to the human as a PRB candidate and as an input to RISK-003 (TASK-102 adds only
  the SOUP links to RISK-003; the score and controls are the Risk stage's).** Control: TASK-246 decodes a generated object in .4.70 with known sample values and checks marked
  pixels within the tolerance, so a codec that changes values or a loader that computes a wrong range is seen
  before release; until then the .4.70 path is unverified in a browser.
- **#1925** "[Bug] When rescale slope is <1 an image is not displayed correctly" (open since 2025-03-21, label
  "Awaiting Reproduction", no maintainer reply): a Rescale Slope such as 0.01 is reported to be treated as 0,
  giving a black image. In the installed 5.17.2 source `createImage.js` uses the slope as given when it is
  non-zero and `getScalingParameters.js` normalises only a missing slope, so the code read does not show the
  defect; not executed. Wrong scaling is the RISK-003 cause "incorrect pixel scaling", so a fixture with a
  fractional Rescale Slope is added to the TASK-246 reference cases (reported to the human with #757).
- #3140 (PET SUV scaling lost for Part 10 instances) concerns modality PT, outside SR-017 (CT, MR, CR, DX).
  #3099 (CPU rendering) is not on the viewer's path. #2332 (cine module metadata differs) is not used.
- **`uuid` 9.0.1 (declared dependency; GHSA-w5hq-g745-h8pq: missing buffer bounds check in v3, v5 and v6 when a
  `buf` argument is given).** Not reachable: no file of the installed loader imports `uuid`, and the built chunk
  holds only Cornerstone's own `uuidv4` helper, not the `uuid` package.
- `pako` 2.1.0: no advisory (OSV, GitHub Advisory Database). The Deflated syntax is bounded on the server
  (SR-017 AC 10, 1 GiB decoded); in the browser the inflate runs in the worker on an object of at most 150 MiB
  stored.
- Codecs not invoked (`codec-openjph` 2.4.11, `codec-libjpeg-turbo-8bit` 1.2.7, `codec-libjxl` 1.1.1): OSV and
  the GitHub Advisory Database list nothing for them; `codec-libjxl` declares `engines.node >= 24`, which only
  concerns Node, not the browser build. The `cornerstonejs/codecs` open issues (#69, #80, #98, #99) were read for
  all codecs: #69 (J2K subsampling) is in SOUP-047; #98 (HTJ2K lossless *encode* changes 16-bit colour and 32-bit
  grey values) concerns `codec-openjph`, whose encoder MedHub never calls; #80 and #99 (SQ length, licence text)
  do not concern decoding.

No other hazard-relevant anomaly was found for 5.17.2.

### Re-review of 2026-12-21 (TASK-275, PRB-132, CR-012 D-23)

**`uuid` 9.0.1 (declared dependency, exact pin; GHSA-w5hq-g745-h8pq, moderate, v3/v5/v6 with a `buf` argument; fixed in 11.1.1, a major version): no fix inside the
pin, unchanged in the lock. Not reachable (re-checked):** no file of the installed loader's `dist` mentions `uuid`, and the source-map package list of the
built bundle does not contain `uuid`; the loader's own `uuidv4` helper is Cornerstone code. `npm audit` lists `@cornerstonejs/dicom-image-loader` only through
`uuid`, `@cornerstonejs/core` and `@cornerstonejs/metadata` (SOUP-038, SOUP-040).

Sources: OSV `POST https://api.osv.dev/v1/querybatch` with the 181 production packages of the new `frontend/package-lock.json`; `npm audit --omit=dev` (npm 10.8.2, 2026-12-21; 12 advisories after the refresh, 1 high); the GitHub Advisory Database entries cited. Reachability was judged from a `vite build --sourcemap` of the new lock: the list of `node_modules` packages in its source maps contains `dcmjs`, `fflate`, `@kitware/vtk.js` and `react-router`, and none of `adm-zip`, `uuid`, `shelljs`, `glob`, `js-yaml`, `brace-expansion`, `postcss`, `nanoid` or `source-map-js`. Version of this item unchanged (5.17.2).

## Monitoring

Per [PLAN-002](../plans/PLAN-002-maintenance-plan.md): reviewed at every dependency change, before every
release and at most 365 days apart (`soup_anomaly_max_age_days`), by the Software Architect role with the
human accountable. Releases of `@cornerstonejs/dicom-image-loader` are read for changes to scaling, VOI and the decoders of the allow-listed syntaxes, and #757 and #1925 are re-read at each release. Hazard-relevant anomalies go to `risk-management` (RISK-003); defects affecting
MedHub become PRBs.

## Change log

- 2026-11-27 — Record created at 5.17.2 by TASK-102 (viewer phase #29): new runtime dependency, exact pin by
  the human (H-6). First anomaly-list review. Impact analysis: RISK-003 1.8 (client allow-list control), RISK-001
  (cache purge), RISK-010. #757 and #1925 handed to `risk-management` (RISK-003).
- 2026-11-27 — Round 2 of TASK-102 (QA-R1-1, smoke run): the id reuse after `fileManager.purge()` and the late
  data-set write recorded as relied-on behaviour with their controls; the unchecked JPEG 2000 decode and short
  pixel buffers recorded. Version unchanged; impact: RISK-001, RISK-003.
- 2026-11-29 — TASK-246 (reference images in Chromium 159, Firefox 159, WebKit 27.2, TS-020 TC-020.11): **#757 not reproduced** with loader 5.17.2
  and codec 2.2.1: JPEG Lossless SV1 objects over the full stored range (0 to 65535) and over a narrow one (2000 to 2099), with and without a declared window,
  rendered with the window the viewport should hold (the declared one, or the image's own minimum and maximum), exact values, grey levels within +-1, the same
  picture as the uncompressed control; **#1925 not reproduced**: Rescale Slope 0.5 (intercept -100) and 0.25 (intercept 50), uncompressed and SV1, rendered with
  the cached samples equal to stored x slope + intercept and no black image. Both stay known anomalies (no PRB) and are re-read at each release. The
  objects are synthetic and small (128 x 128); the reporter's own file for #757 was not fetched. Impact: RISK-003.
- 2026-12-21 — Anomaly review repeated for the lock refresh of TASK-275 (PRB-132): `uuid` 9.0.1 advisory still without a fix inside the exact pin, still not in the bundle; item version unchanged (5.17.2). Record 1.0 → 1.1, approval record removed for re-approval.
