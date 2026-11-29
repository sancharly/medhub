---
id: "TASK-102"
type: task
title: "DICOM viewer module: Cornerstone3D stack viewport rendering one study from the module endpoint"
status: approved
version: "1.6"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-11-27"
links:
  - target: "SR-017"
    relation: implements
  - target: "SR-016"
    relation: implements
  - target: "SR-026"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "RISK-001"
    relation: mitigates
  - target: "RISK-010"
    relation: mitigates
  - target: "TASK-100"
    relation: relates_to
  - target: "TASK-073"
    relation: relates_to
  - target: "ADD-022"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "frontend", "control:design", "soup"]
---

# TASK-102 — DICOM viewer module: Cornerstone3D stack viewport rendering one study from the module endpoint

- **Software item / unit:** SI-MOD-DICOM-FE `U-DICOMFE-Viewport` (ADD-022).
- **Implements:** SR-017 AC 1 (open and display), AC 2 (CT, MR, X-ray: CR, DX), AC 4 (modality LUT, VOI
  LUT, default window/level from the data), AC 5 (frontend: 403/401 handled, no image), AC 11 (study only
  from the module endpoint), AC 12 (no image or viewport state of a previous study: purge and a new
  viewport on study change; the identity values are TASK-242's); SR-016 AC 3 (data only through authorized interfaces), AC 4 (the viewer is a
  module); SR-026 AC 3 (single-object first image; measured in TASK-246) and AC 7 (viewer chunk lazy).
  ADR-0008, ADR-0025 decisions 1 to 4 and 6 to 10, ADR-0026.
- **Mitigates:** RISK-003 (authoritative object only, no re-encoding; client transfer-syntax allow-list
  before decode; refusal instead of partial display), RISK-001 (Cornerstone cache purged on unmount and
  study change), RISK-010 (new SOUP reviewed and pinned before use).
- **Depends on:** TASK-100 (contract). Parallel with TASK-101 (until TASK-101 merges, reach the route only
  in tests). TASK-073 (backend endpoint) is done.
- **Size:** L by file count, kept as one task because the SOUP records, the Vite configuration and the
  first render must land together (a dependency without its SOUP record is RISK-010). Identity overlay
  (TASK-242) and series ordering (TASK-243) are split out.

## Objective

Add `frontend/src/modules/dicom-viewer/`: a module descriptor with the route
`entries/:entryId/studies/:attachmentId` and the attachment action "Open in viewer" for
`application/dicom`; a lazy viewer page that fetches the one study through the module endpoint, checks
its transfer syntax, and renders it in a Cornerstone3D `StackViewport` with Cornerstone's own modality
and VOI pipeline. Multi-frame objects show frame 0 here; slice navigation is TASK-103, multi-file series
TASK-243.

## SOUP (same commit as the dependency; `soup-management`)

Install with `npm install --save-exact` on Node 24.22.2. Decision H-6: every `@cornerstonejs/*` 5.x
framework package (`core`, `dicom-image-loader`, `metadata`, `utils`, `tools`) is pinned exactly to
**5.17.2** (peers require equal versions). The codec packages are pinned exactly at the version
`frontend/package-lock.json` resolves (confirmed at the plan gate, 2026-11-27; see below). When the task starts,
re-check that 5.17.2 is still the newest 5.x published at least 14 days earlier with a clean anomaly
review; if a newer one qualifies, or 5.17.2 gains a relevant anomaly, stop and return the version choice
to the human instead of changing the pin. Create, each `in_review`, `anomaly_review` = the
review date, links `relates_to` → ADD-022 (ADD-022 is approved; the ADD-side links follow in TASK-245):

| ID | Package | Version (exact pin) | Body must cover |
|---|---|---|---|
| SOUP-038 | `@cornerstonejs/core` | 5.17.2 | rendering engine, StackViewport, cache; transitive `@kitware/vtk.js` 36.4.1 (WebGL rendering — or its own record if the review finds a relied-on anomaly), `gl-matrix` 3.4.3, `comlink` 4.4.2, `loglevel` 1.9.2 |
| SOUP-039 | `@cornerstonejs/dicom-image-loader` | 5.17.2 | parsing, modality/VOI metadata, decode worker; the three relied-on codecs by reference to SOUP-045 to SOUP-047; codecs shipped but never invoked (`codec-openjph` 2.4.11, `codec-libjpeg-turbo-8bit` 1.2.7, `codec-libjxl` 1.1.1), unreachable because their syntaxes are refused before decode; `pako` 2.1.0 (Deflated), `uuid` 9.0.1 (OSV: v3/v5/v6 buffer bounds — check use) |
| SOUP-040 | `@cornerstonejs/metadata` | 5.17.2 | metadata providers; transitive `dcmjs` 0.52.0 and its `adm-zip` 0.5.17 (OSV high: ZIP handling — confirm not reachable in the browser path), `@cornerstonejs/calculate-suv` |
| SOUP-041 | `@cornerstonejs/utils` | 5.17.2 | shared utilities |
| SOUP-042 | `dicom-parser` | 1.8.21 | file meta read for the client allow-list (used directly by MedHub code) |
| SOUP-045 | `@cornerstonejs/jpeg-lossless-decoder-js` | 2.2.1 (exact, as the lock resolves) | decodes JPEG Lossless Process 14 (1.2.840.10008.1.2.4.57) and SV1 (.4.70) in the decode worker; lossless output equal to the encoded samples relied on |
| SOUP-046 | `@cornerstonejs/codec-charls` | 1.2.7 (exact, as the lock resolves) | WebAssembly CharLS, decodes JPEG-LS Lossless (.4.80); `.wasm` asset served as `application/wasm` |
| SOUP-047 | `@cornerstonejs/codec-openjpeg` | 1.3.6 (exact, as the lock resolves) | WebAssembly OpenJPEG, decodes JPEG 2000 Lossless Only (.4.90); `.wasm` asset; the OpenJPEG upstream CVE list reviewed for the bundled version |

Decision H-2 = (b) (2026-11-27): the client allow-list is the five backend syntaxes plus
1.2.840.10008.1.2.4.57, .4.70, .4.80 and .4.90; lossy syntaxes are refused. The three codecs that decode
those four syntaxes are therefore relied on and get their own records (SOUP-045 to SOUP-047), not only a
mention in SOUP-039; SOUP-039's body names them by reference and keeps the codecs that are shipped but
never invoked (`codec-openjph`, `codec-libjpeg-turbo-8bit`, `codec-libjxl`). The codecs are transitive
dependencies of `dicom-image-loader` with their own version lines, so the 5.17.2 pin of decision H-6
does not apply to them: they are pinned exactly at the version `frontend/package-lock.json` resolves
(`@cornerstonejs/codec-charls` 1.2.7, `@cornerstonejs/codec-openjpeg` 1.3.6, `@cornerstonejs/jpeg-lossless-decoder-js`
2.2.1; for the codecs shipped but never invoked, the version the lock resolves), held by the committed
lock and `npm ci`. Each `soup_version` is that exact version, never a range. If the install resolves a
different version of a relied-on codec, stop and return it to the human, as for the framework pin
(ADR-0025 decision 10). SOUP-043
(`@cornerstonejs/tools`) and SOUP-044 (reserved for `@kitware/vtk.js`) are TASK-103's.
Add `relates_to` → SOUP-038, SOUP-039, SOUP-040, SOUP-042, SOUP-045, SOUP-046, SOUP-047 on RISK-003
(draft from this phase; see its version 1.8).

## Files

- `frontend/package.json`, `frontend/package-lock.json` (exact pins).
- `frontend/vite.config.ts`: `worker: { format: "es" }`, `optimizeDeps.exclude:
  ["@cornerstonejs/dicom-image-loader"]`, `optimizeDeps.include: ["dicom-parser"]` (ADR-0025 decision 6).
  Confirm the build emits the decode worker and the `.wasm` assets, and that `frontend/nginx.conf`'s
  image serves `.wasm` as `application/wasm` (add a `types` entry only if it does not).
- `frontend/scripts/check-bundle-budget.mjs`: add `src/modules/dicom-viewer/ViewerPage.tsx` (or the
  chunk's key) to `LAZY_GROUPS`; the initial payload must not grow by any Cornerstone code.
- `frontend/src/modules/dicom-viewer/descriptor.ts` (no Cornerstone import), `ViewerPage.tsx` (lazy
  target), `cornerstone.ts` (the only file importing `@cornerstonejs/*`, ADR-0025 decision 9: `init`,
  loader `init` with `maxWebWorkers` ≤ 2, `fileManager.add`, `RenderingEngine`, `purge`),
  `transferSyntaxes.ts` (allow-list table, ADR-0025 decision 4), `readTransferSyntax.ts` (dicom-parser,
  file meta only), `useStudy.ts` (`apiClient.getDicomStudy(attachmentId): Promise<ArrayBuffer>`),
  `Viewport.tsx`.
- `frontend/src/api/client.ts`: `getDicomStudy` (GET, `credentials: "include"`, `arrayBuffer()`, RFC 7807
  errors through the existing handling). The module route is not in `openapi.json` (module routers are not
  exported), so this method has no generated type; record that in the task.
- `frontend/src/modules/registerModules.ts`: one `register(dicomViewerModule)` line.

## Error surfaces (no image in every case, Download remains on the entry page)

401 → existing sign-in path; 403 → "You do not have access to this study"; 404 → not found; 400 problem →
its detail; transfer syntax not in the table, or none → "This study's encoding (<UID>) cannot be shown
here" (ADR-0025 decision 4); parse or decode error from the loader → "The image could not be decoded",
the partly decoded image never shown; no WebGL context → "This browser cannot display images" (SR-019).

## Tests (write first; `cornerstone.ts` mocked, never imported under jsdom)

`frontend/src/modules/dicom-viewer/*.test.ts(x)`, each naming its SR/AC:
- Only `GET /api/v1/modules/dicom-viewer/studies/<id>` without `frame` is requested (MSW records every
  request; SR-017 AC 11, SR-016 AC 3).
- The bytes handed to `fileManager.add` equal the response bytes (no re-encoding; RISK-003).
- Allow-list: each of the nine table UIDs passes (the five backend syntaxes, .4.57, .4.70, .4.80,
  .4.90); JPEG Baseline (.4.50), JPEG Extended (.4.51), JPEG-LS near-lossless (.4.81), JPEG 2000 (.4.91),
  HTJ2K (.4.201 to .4.203), an unknown UID, no (0002,0010) and no preamble are refused before
  `fileManager.add` is called, with the UID named.
- 401, 403, 404, 400, loader rejection, no WebGL: the stated surface, `render` never called.
- Default VOI: the viewport is created with no explicit VOI override (Cornerstone applies the object's
  Window Center/Width; asserted on the adapter call); no MedHub rescale code path exists.
- Unmount and attachment change call `purge` (cache and `fileManager`; RISK-001).
- Descriptor: `moduleKey === "dicom-viewer"`, the route is lazy, the action applies to
  `application/dicom` only.

## Verification records

- **TS-020** (new, `test-specification`, `verifies` SR-017; tags `level:unit`, `level:system`): TC-020.1
  to TC-020.6 for the cases above (AC 1, AC 4, AC 5, AC 11, allow-list, purge). The reference-image and
  browser cases are added by TASK-246.
- **TS-010**: TC-010.12 (SR-016 AC 4: the viewer is a registered module; SR-016 AC 3: one request path).

## Verification

- Develop and test locally on Node 24.22.2, as CI (decision H-7):
  `cd frontend && npm ci && npm run lint && npm run typecheck && npm test -- --run && npm run build`; the
  budget check passes and `dist/` contains the worker and the `.wasm` files of SOUP-046 and SOUP-047.
  Then a Node 20.19.0 compatibility run of `npm test -- --run` (Cornerstone is mocked, so it must pass);
  record the engine warnings it prints (`dcmjs` needs ≥ 22.13, `codec-libjxl` ≥ 24).
- Manual smoke on a started stack (`infra/` Compose): open a CT, an MR and an X-ray object from the entry
  page, and one object each in JPEG Lossless SV1, JPEG-LS Lossless and JPEG 2000 Lossless; each renders; a
  JPEG Baseline object shows the refusal and stays downloadable. Until TASK-247 lands the SPA has no CSP;
  TASK-247 re-runs this smoke under its policy. Screenshots in the
  task record. The measured reference-image check is TASK-246.
- `traceability-check` on TASK-102, TS-020, TS-010, SOUP-038..042, SOUP-045..047, RISK-003: 0 errors. `graphify update .`.

## Acceptance criteria

- [x] A valid CT, MR and X-ray object opens and renders from the entry page (SR-017 AC 1, AC 2).
- [x] Rendering uses Cornerstone's modality and VOI pipeline with the object's default window (SR-017 AC 4).
- [x] Only the module endpoint is requested; bytes are passed unchanged (SR-017 AC 11, SR-016 AC 3; RISK-003).
- [x] Unsupported syntaxes and every error are refused with no image (RISK-003; SR-017 AC 5).
- [x] Cache purged on unmount and study change (RISK-001); initial payload ≤ 165 kB (SR-026 AC 7).
- [x] SOUP-038 to SOUP-042 and SOUP-045 to SOUP-047 `in_review` with dated anomaly reviews; TS-020 and
      TC-010.12 written.

## Implementation notes (Software Developer role, 2026-11-27)

- **Installed (npm resolved, `frontend/package-lock.json`):** `@cornerstonejs/core`, `dicom-image-loader`,
  `metadata`, `utils` all 5.17.2 (exact, `--save-exact`), `dicom-parser` 1.8.21 (exact); transitive:
  `@cornerstonejs/codec-charls` 1.2.7, `codec-openjpeg` 1.3.6, `jpeg-lossless-decoder-js` 2.2.1, `codec-openjph`
  2.4.11, `codec-libjpeg-turbo-8bit` 1.2.7, `codec-libjxl` 1.1.1, `@kitware/vtk.js` 36.4.1, `dcmjs` 0.52.0,
  `adm-zip` 0.5.17, `fflate` 0.7.3, `uuid` 9.0.1, `pako` 2.1.0 (loader), `gl-matrix` 3.4.3, `comlink` 4.4.2,
  `loglevel` 1.9.2. The codecs match the plan gate. **Name correction:** the lossless decoder in the lock is the
  scoped `@cornerstonejs/jpeg-lossless-decoder-js` 2.2.1 (the task and ADR-0025 call it `jpeg-lossless-decoder-js`);
  SOUP-045 records the scoped name.
- **Files:** `frontend/package.json` and `package-lock.json` (56 packages added; the resolver also moved six existing packages forward in the same install,
  `browserslist` 4.28.2 to 4.29.6, `baseline-browser-mapping` 2.10.38 to 2.11.40, `caniuse-lite`
  1.0.30001799 to 1.0.30001828, `electron-to-chromium` 1.5.376 to 1.5.495, `node-releases` 2.0.48 to 2.0.66 and
  `update-browserslist-db` 1.2.3 to 1.4.0; they were dev-only and are now also reached through the `autoprefixer`
  that `@kitware/vtk.js` declares; none is in the built bundle), `frontend/vite.config.ts`, `frontend/scripts/check-bundle-budget.mjs` (`LAZY_GROUPS` gains
  `src/modules/dicom-viewer/ViewerPage.tsx`), `frontend/src/api/client.ts` (`getDicomStudy`; `request` gains an
  optional `responseType`, default JSON, so the error handling is shared; no generated type, the module route is not
  in `openapi.json`), `frontend/src/modules/registerModules.ts` (one `register` line),
  `frontend/src/modules/registry/ModuleRegistry.ts` (module-key check) and the new
  `frontend/src/modules/dicom-viewer/` (`descriptor.ts`, `ViewerPage.tsx`, `Viewport.tsx`, `useStudy.ts`,
  `cornerstone.ts`, `transferSyntaxes.ts`, `readTransferSyntax.ts`, `errors.ts`, `dicom-parser.d.ts`, tests and
  `testFixtures.ts`). `frontend/nginx.conf` is unchanged: `nginx:1.31.8-alpine` already serves `.wasm` as
  `application/wasm` (its `mime.types` line 55), checked in the image.
- **Design points.** `cornerstone.ts` exposes `showStudy(element, bytes)` and `purge()`; it creates the viewport
  with `type`, `viewportId` and `element` only (no VOI), hands the bytes to `fileManager.add(new Blob([bytes]))`
  unchanged, shows frame 0, and rejects with `NoWebGlError` (checked before any Cornerstone call; the CPU fallback is
  never used) or `DecodeError`. `purge()` destroys the engine and empties the image cache, `fileManager`, the data
  set cache and the metadata cache, and makes a decode that finishes afterwards draw nothing. The study component is
  keyed by the attachment id, so a study change unmounts (purges) first and carries no error over. `useStudy` uses
  TanStack Query with `gcTime: 0` so the bytes leave the query cache with the viewer. A 401 invalidates the `me`
  query, which sends the user to sign-in through `RequireAuth` (the existing path; the 401 handler of
  `queryClient.ts` covers mutations only). The allow-list is read with `readPart10Header` (declared in
  `dicom-parser.d.ts`: it is exported by the package but missing from its types).
- **Findings folded in.** QA-3 of TASK-100: `ModuleRegistry.register` rejects a `moduleKey` that does not match the
  backend pattern `[a-z][a-z0-9_-]{0,63}` (`backend/app/core/module_key.py`, which allows `_` and requires a
  leading letter, wider than the QA note's "lowercase, digits, hyphen"), with tests. QA-4 of TASK-100:
  `composition.test.ts` asserts the scan sees `dicom-viewer` and covers every non-test file under `frontend/src`
  except `registerModules.ts` and the module folders. TASK-101 review: `descriptor.test.ts` asserts the action's `to`
  is an in-app path (never `/api/`).

## Results (2026-11-27, round 1; superseded by the round 2 results below)

- Node 24.22.2: `npm run lint` 0, `npm run typecheck` 0, `npm test -- --run` 50 files, 564 tests passed,
  `npm run build` 0 (the Vite build prints `fs`/`path` "externalized for browser compatibility" warnings from the
  codecs' Node branches; they are not used in the browser). Budget: initial JavaScript **162.38 kB gzip** (510.63
  kB raw), budget 165 kB (161.91 kB after TASK-101: +0.47 kB for the descriptor, the registry check and `client.ts`);
  the viewer is its own lazy chunk `ViewerPage-*.js` of 3,265 kB raw, 911 kB gzip; no Cornerstone code is in the initial chunk.
  `dist/assets/` holds the decode worker `decodeImageFrameWorker-*.js` (211 kB) and the codec `.wasm` files:
  `charlswasm_decode` (SOUP-046, 145 kB), `openjpegwasm_decode` (SOUP-047, 260 kB), and, shipped but never invoked,
  `openjphjs` (300 kB), `libjpegturbowasm_decode` (181 kB) and `jpegxlwasm_decode` (1,091 kB).
- Node 20.19.0: `npm test -- --run` 50 files, 564 tests passed, no engine warning printed by the test run; the
  `npm ci` engine warnings (`dcmjs` >= 22.13, `codec-libjxl` >= 24) were not run on Node 20.
- Prettier check clean on every changed or new file except `frontend/src/api/client.ts`, which was already not
  Prettier-clean before this task; my hunks follow the existing style of that file and Prettier reports nothing
  inside them.
- Negative controls (source changed, test run, source restored): bytes re-encoded, `fileManager.purge()` removed,
  cleanup `purge()` removed, VOI override added, allow-list entry swapped, refusal skipped, `key` of the study
  component removed: each fails the matching case (TS-020).
- **Not done:** the started-stack manual smoke with screenshots (needs the Compose stack and DICOM fixtures in
  every listed syntax; the rendered-pixel evidence is TASK-246), and the execution under a CSP (TASK-247).
  `graphify update .` was run last.

## Implementation note, round 2 (Software Developer role, 2026-11-27)

Answers to QA round 1 and the human's decisions (keep 5.17.2; #757 and #1925 become TASK-246 reference cases;
`dcmjs` override to 0.52.2).

- **QA-R1-1 (CRITICAL), no id reuse.** `cornerstone.ts` no longer calls `wadouri.fileManager.purge()`: every study gets
  a new `dicomfile:<n>`, `purge()` removes only the files this adapter added (`fileManager.remove`), and a
  superseded `showStudy` discards, when it settles, what its late load wrote (`dataSetCacheManager.unload`,
  `cache.removeImageLoadObject`, `clearTypedCacheData` for its id, and its file). Tests: `cornerstone.test.ts` models
  the index reset and the late write (it fails on the old code), and `cornerstone.realLoader.test.ts` runs the adapter
  against the real file manager and data set cache of the 5.17.2 loader (Node >= 24; skipped on Node 20): a mutant
  with the old behaviour fails it with study A's transfer syntax, as QA reproduced. Recorded in SOUP-039 and TC-020.6.
- **QA-R1-2 (HIGH), silent load failure.** `imageLoader.loadAndCacheImage` is awaited before `setStack` inside the
  `DecodeError` mapping; `setStack` then reads from the cache. The browser run found two more failures that the
  loader reports as success, so an image with fewer samples than rows times columns is also refused (a failed
  JPEG 2000 decode returns an empty buffer; a short uncompressed pixel buffer): both showed a black viewport with no
  message before. Recorded in SOUP-038, SOUP-039, SOUP-047, TC-020.3.
- **Found by the smoke run, not in QA's list (three defects).** (1) The viewer chunk threw "Class extends value
  undefined" at load because Vite empties the Node builtin `events` that `xmlbuilder2` (inside `@kitware/vtk.js`)
  extends: the route showed "This page could not be loaded". Fixed with an `events` stub plugin in `vite.config.ts`.
  (2) A truncated JPEG Lossless SV1 object was displayed as a half image with no error (RISK-003 "partial
  display"): `firstFrameComplete.ts` refuses a JPEG, JPEG-LS or JPEG 2000 first frame that lacks the end-of-image
  marker before the loader sees it ("The image could not be decoded"); a stream damaged in the middle but complete
  cannot be detected (stated in SOUP-045, SOUP-047, TS-020). (3) Each study change left WebGL contexts behind (seven
  per engine; Chrome began dropping contexts): Cornerstone is initialised with `webGlContextCount: 1`; 24 study
  changes then gave no warning.
- **QA-R1-3 (HIGH), override.** `"overrides": { "dcmjs": "0.52.2" }` in `frontend/package.json`; `npm install` on Node
  24.22.2 changed only the `dcmjs` entry of `frontend/package-lock.json` (0.52.0 to 0.52.2; its dependencies are the
  same); `npm ls dcmjs` shows 0.52.2 under `@cornerstonejs/metadata` and `@cornerstonejs/utils`; no other lock
  change. SOUP-040 updated (advisory fixed, override in the environment section, change log with the impact
  analysis).
- **QA-R1-4 (MEDIUM), smoke.** Run on a scratch Compose project built from the branch (db, redis, object store,
  backend, workers, frontend image, TLS reverse proxy), in Chromium; results and the generated fixtures in TS-020
  "Verification results" and `docs/design-outputs/tasks/TASK-102-smoke-screenshots/` (13 screenshots). CT, MR, DX,
  .4.70, .4.80 and .4.90 render; JPEG Baseline is refused; damaged and truncated objects show the decode message;
  a quick switch shows the last study only. Fixtures were made with `pydicom`, `cjpeg -lossless`, the project's own CharLS
  encoder and `opj_compress`; nothing was downloaded. The scratch project was removed afterwards.
- **QA-R1-5.** RISK-003 `relates_to` SOUP-041 added; SOUP-041 explains the reason. **QA-R1-6.** ADR-0025 decisions 4
  and 10 and this record's SOUP table use `@cornerstonejs/jpeg-lossless-decoder-js`; the ADR carries a dated
  editorial note, no decision changed. **QA-R1-7.** The WebGL 2 probe runs once, its result is kept and its context
  released with `WEBGL_lose_context`. **QA-R1-8.** The entry page needs the patient id, which the module route and the
  attachment-action context (`{ entryId }`) do not carry, so the link cannot be built from `entryId` alone: the
  refusal's "Back to the entry" goes back in the in-app history, and with none (a bookmark, a new tab) it offers an
  in-app link to the profile, never a step out of the application; tested both ways. A patient-aware link needs the
  registry contract extended (`patientId` in the context) or an entry lookup: not done here, for the Software
  Architect. **QA-R1-9.** TS-010 TC-010.10's test count updated (TS-010 1.13).
- **Round 2 results.** Node 24.22.2: `npm ci`, `npm run lint` 0, `npm run typecheck` 0, `npm test -- --run` 52 files, 588
  tests passed, `npm run build` 0, budget: initial JavaScript **162.38 kB gzip** (510.64 kB raw; budget 165 kB,
  unchanged from round 1), viewer chunk `ViewerPage-*.js` 3,267 kB raw, **912.44 kB gzip**; the worker (211 kB) and
  five `.wasm` files are in `dist/assets/`. Node 20.19.0: 587 passed, 1 skipped (the real-loader case).
  Prettier clean on `src/modules`, `vite.config.ts`, `vitest.config.ts` and `scripts/check-bundle-budget.mjs`
  (`src/api/client.ts` is still not Prettier-clean outside this task's hunks).
- Also changed in round 2: `frontend/vitest.config.ts` inlines `dicom-parser` and the loader (needed to run the real loader
  under Vitest), the Vite build now prints one `events` warning less. `npm audit --omit=dev` still lists 16 packages
  (`dcmjs` stays flagged through `adm-zip`, unreachable, SOUP-040).
- **Still open for others.** The patient-aware back link; TASK-246 reference cases for #757 (.4.70), #1925 (a fractional
  Rescale Slope), a damaged-but-complete stream and the three lossless syntaxes; the Content-Security-Policy (TASK-247);
  RISK-003's text does not yet mention the new residual (damaged but complete streams) or the three defects found.

## Open points for the human

1. **Pin and the 14-day rule.** 5.18.0 and 5.18.1 (2026-11-13) were also published at least 14 days before today, so
   5.17.2 is no longer the newest qualifying 5.x (SOUP-038). The pin stays at 5.17.2 as decided.
2. **PRB candidates, not fixed or created here:** cornerstone3D #757 (JPEG Lossless SV1 .4.70 object shown too
   bright, wrong min/max values; open since 2023; allow-listed syntax; SOUP-039, SOUP-045) and #1925 (Rescale Slope
   below 1 reported to give a black image; awaiting reproduction; SOUP-039). Both are RISK-003 inputs; TASK-246 should
   add a .4.70 object and a fractional-slope object to its reference cases.
3. **`dcmjs` 0.52.0 advisory GHSA-xwvm-687g-rm36** (high, memory allocation from an element length; fixed in 0.52.2)
   applies to the pinned version; Cornerstone 5.x (even 5.20.3) pins `dcmjs` 0.52.0 exactly. It was not reproduced on
   the loader's `AsyncDicomReader` path (SOUP-040), and no `overrides` entry was added.
4. `npm audit --omit=dev` lists 16 packages; 14 are new and all are unreachable in the browser or build-time (SOUP-038
   to SOUP-040); `react-router` and `react-router-dom` are old and reviewed in SOUP-027.

## Human decisions on the open points (2026-11-27)

(a) Keep the 5.17.2 pin. (b) cornerstone3D #757 and #1925 become TASK-246 reference cases, with a PRB only if one
reproduces; they stay known anomalies in SOUP-039 and SOUP-045. (c) Override `dcmjs` to 0.52.2 with npm
`overrides` if QA confirms GHSA-xwvm-687g-rm36: QA confirmed it (QA-R1-3 below).

## QA review — round 1 (2026-11-27): CHANGES REQUESTED

The gates pass (Node 24.22.2: `npm ci`, lint 0, typecheck 0, 564 tests, build 0 with the budget at 162.38 kB gzip
of 165 and no Cornerstone code in the initial chunk; Node 20.19.0: 564 tests; Docker build of the frontend image
from a clean copy, `linux/amd64`, exit 0, with the worker and the five `.wasm` files in the image and
`application/wasm` in its `mime.types`; traceability 0 errors). Seven mutants of the claimed controls were killed
(no `key`, no data-set purge, no metadata clear, no superseded check, no cleanup purge, unanchored module-key
regex, prefix allow-list match). Two defects are in the Cornerstone adapter itself, where the mocks hide them.

- **QA-R1-1 CRITICAL: after a purge the next study can be shown with the previous study's data set (SR-017 AC 12,
  RISK-001, RISK-003).** `frontend/src/modules/dicom-viewer/cornerstone.ts:51,72-73`. `wadouri.fileManager.purge()`
  resets the loader's file list (`files = []`), so every study gets the same image id `dicomfile:0`.
  `dataSetCacheManager.purge()` empties the maps, but a load that was in flight at the purge still finishes and
  writes `loadedDataSets["0"]` into the new map (it is a live module binding; `dataSetCacheManager.js` `load`).
  The next study's `load("0")` then returns that cached data set: the previous study's pixels and metadata
  (identity values included, which TASK-242 will display). The window is a purge during the `FileReader` read or
  parse of a large study (the viewport is black while it decodes and the user goes back and opens another one);
  the next study's fetch is slower than that, so the late write lands first. It also leaves the previous object
  in memory after the viewer has unmounted (ADR-0025 decision 8). Reproduced against the real
  `@cornerstonejs/dicom-image-loader` 5.17.2 under Vitest: ids `dicomfile:0` and `dicomfile:0`, study B (Implicit
  VR LE) returned A's transfer syntax `1.2.840.10008.1.2.1`; with unique ids (`fileManager.remove(0)` instead of
  `purge()`) B got its own data set. The unit tests cannot see it because the `fileAdd` mock returns a constant
  and the data-set cache is a stub. → Never reuse an image id: drop `wadouri.fileManager.purge()` and remove only
  the file this adapter added (`fileManager.remove(index)` of the current id), so each study gets a new
  `dicomfile:<n>`; when a superseded `showStudy` settles (`mine !== generation`), unload what its late load
  wrote (`wadouri.dataSetCacheManager.unload(url)` while `isLoaded(url)`, and `cache.removeImageLoadObject` for
  its id if present). Add tests that fail on today's code: mocks that model the real behaviour (an index that
  `purge` resets, a data-set map that a late load writes into) and assert that two consecutive studies get
  different ids and that a superseded load leaves nothing cached. Record the index reset and the late write in
  SOUP-039 (relied-on behaviour) and update TC-020.6.
- **QA-R1-2 HIGH: a parse or decode failure shows a black viewport, not "The image could not be decoded"
  (SR-017 AC 5, RISK-003 "refusal instead of partial display").** `cornerstone.ts:52-59`. In
  `@cornerstonejs/core` 5.17.2 `StackViewport.setStack` (GPU path) calls `loadImages`, which wraps every load in
  `Promise.allSettled`, reports a failure only through `errorCallback` (an `IMAGE_LOAD_ERROR` event) and
  resolves (`node_modules/@cornerstonejs/core/dist/esm/RenderingEngine/StackViewport.js:1565-1584`, `:1598`).
  So `setStack` does not reject, the `DecodeError` branch never runs, `render()` draws the background and no
  message is shown. TC-020.3 passes only because the mock makes `setStack` reject. → Load the image before
  `setStack`: `await imageLoader.loadAndCacheImage(imageId)` (it rejects with the loader's error) inside the
  `try` that maps to `DecodeError`, then `setStack` from the cache; or reject on an `IMAGE_LOAD_ERROR` for this
  id. Test with a mock where `setStack` resolves and the load rejects: `DecodeError`, `render` not called. Record
  the `setStack` behaviour in SOUP-038 and correct TC-020.3. This matters for (b) as well: #1925 reports a black
  image, so TASK-246 must be able to tell a black render from a failed load.
- **QA-R1-3 HIGH (human decision (c)): override `dcmjs` to 0.52.2.** GHSA-xwvm-687g-rm36 is confirmed: a
  published repository advisory of `dcmjs-org/dcmjs` (`gh api
  /repos/dcmjs-org/dcmjs/security-advisories/GHSA-xwvm-687g-rm36`: state published, severity high, CVSS 3.1 7.5
  `AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H`, published 2026-10-15, no CVE, npm `dcmjs` `>= 0.43.1, < 0.52.2`,
  patched 0.52.2; unbounded allocation from a declared element length in `SplitDataView.slice`). It is not in
  the global GitHub Advisory Database (`gh api /advisories/GHSA-xwvm-687g-rm36` answers 404), which is why OSV
  and `npm audit` do not list it. The locked 0.52.0 is inside the range; `@cornerstonejs/metadata` and
  `@cornerstonejs/utils` 5.17.2 pin `dcmjs` 0.52.0 exactly. 0.52.2 was published 2026-10-15 (more than 14 days
  ago), declares the same dependencies except `gl-matrix` 3.4.4 (already the version nested under `dcmjs` in
  the lock). → `"overrides": { "dcmjs": "0.52.2" }` in `frontend/package.json`, `npm install` on Node 24.22.2,
  confirm the lock resolves `dcmjs` 0.52.2 everywhere, re-run the gates, and update SOUP-040 (the advisory as
  fixed by the override, the override in the environment section, a change-log entry 0.52.0 → 0.52.2 with its
  impact analysis).
- **QA-R1-4 MEDIUM: the task text requires the started-stack smoke here.** The Verification section asks for the
  manual smoke on a started stack with screenshots in this record, and the first acceptance criterion ("opens and
  renders from the entry page") cannot be ticked without it. It was not run. → Run it after QA-R1-1 and QA-R1-2
  (add a corrupt object, which must show the decode message, and a quick switch from one study to another), or
  have the Software Architect move it to TASK-246 in this record with the human's agreement.
- **QA-R1-5 LOW: SOUP-041 has no inbound link from a RISK** (`soup_without_risk`, class B; a warning now, an
  error at release). RISK-003 links the other seven new records only, as this task's text says. → Software
  Architect: link SOUP-041 from RISK-003 (or record why no risk depends on it) before release.
- **QA-R1-6 LOW: ADR-0025 decisions 4 and 10 and this record's SOUP table name `jpeg-lossless-decoder-js`
  unscoped;** the package is `@cornerstonejs/jpeg-lossless-decoder-js` (SOUP-045 is correct). → Correct the ADR
  at its next revision.
- **QA-R1-7 LOW: `hasWebGl` creates a WebGL 2 context on every `showStudy` and never releases it**
  (`cornerstone.ts:19-24`); browsers limit live contexts and drop the oldest with a warning. → Release it
  (`gl?.getExtension("WEBGL_lose_context")?.loseContext()`) or test once and keep the result.
- **QA-R1-8 LOW: the refusal's "Back to the entry" is `navigate(-1)`** (`ViewerPage.tsx:46`): opened from a
  bookmark or a new tab it leaves the application. → Link to the entry page built from `entryId`.
- **QA-R1-9 LOW: TS-010 TC-010.10 still reports "444 tests"** (now 564). → Update with the next TS-010 change.

Not blocking (pre-existing): `frontend/src/api/client.ts` is not Prettier-clean outside this task's hunks (the hunks
are clean). CI runs no Prettier step.

## QA review — round 2 (2026-11-27): APPROVED

QA-R1-1 to QA-R1-9 are verified fixed, and so are the three defects the smoke run found. Gates:
- Node 24.22.2: `npm ci` 0, lint 0, typecheck 0, 52 files and 588 tests passed, build 0. Initial chunk 162.38 kB gzip of
  165 kB, with no Cornerstone code in it. Viewer chunk 912.44 kB gzip. Worker and five `.wasm` files emitted.
- Node 20.19.0: 587 passed, 1 skipped (the real-loader case).
- Docker build of the frontend image from a clean copy, `linux/amd64`: exit 0.
- Traceability: 0 errors.
- Lock: `dcmjs` 0.52.2, integrity equal to the registry's, `npm ls` shows it overridden under both parents.

13 mutants of the controls, 12 killed:
- The old `fileManager.purge()` without discard; `cornerstone.realLoader.test.ts` kills it with A's transfer syntax.
- No discard of a superseded load; no data-set unload; no file removal.
- No `loadAndCacheImage` before `setStack`; no `assertComplete`; a sample check weakened to `>= 0`.
- No end-of-image check; no padding-byte handling.
- No `webGlContextCount`; no `loseContext`; back link always `navigate(-1)`.

QA-R1-8 (the patient-aware back link) is acceptable for this task as done. In-app history, else the profile, never
leaves the application, and it is tested both ways. A link to the entry page needs `patientId` in the
attachment-action context or an entry lookup. That is an ADR-0026 contract change, carried to the Software Architect.

Carried, not blocking:
- **QA-R2-1 MEDIUM: the `events` stub covers `vite build` only, and no test guards it.** `frontend/vite.config.ts`.
  The dev server's esbuild pre-bundle of `@cornerstonejs/core` still maps `events` to Vite's browser-external proxy,
  so in `npm run dev` the viewer chunk still throws "Class extends value undefined". Checked in a scratch dev server:
  `deps/@cornerstonejs_core.js` has `browser-external:events` before `XMLBuilderCBImpl extends
  events_1.EventEmitter`. `vitest.config.ts` does not load `vite.config.ts`, so removing the stub fails no test, and
  the CI Docker build does not evaluate the chunk. The stub masks nothing else: in the application only `xmlbuilder2`
  imports `events` (the others are build and test tooling), and before the stub the import was already an empty module.
  → Serve the stub through `resolve.alias` (`events` → a stub file; the alias applies to the build and the dependency
  pre-bundle), and add a check that fails without it, for example a Vitest case that resolves `events` with the Vite
  config, or a build-output check.
- **QA-R2-2 MEDIUM, Software Architect and human: RISK-003 must state the new residual now,** in its current draft
  revision, before TASK-246 plans its reference cases and before RISK-003 goes for approval. The residual is that a
  lossless JPEG, JPEG-LS or JPEG 2000 stream damaged in the middle but complete is displayed without a message.
  TS-020, SOUP-045 and SOUP-047 already say RISK-003's residual covers it, but RISK-003's text does not. The same
  revision should name the client-side controls this task added: the end-of-image check, the sample-count check,
  loading before `setStack`, and no image-id reuse.
- **QA-R2-3 LOW: the end marker's second byte is untested.** The mutant that accepts any stream whose next-to-last byte
  is 0xFF survived. → Add a refused case ending `0xff, 0xd0` (a restart marker) in `firstFrameComplete.test.ts`.
- **QA-R2-4 LOW: stale relied-on statements in SOUP records still in review.** SOUP-038 line 37 still lists
  "`setStack` rejects when the loader cannot parse or decode", which its own round-2 paragraph contradicts. SOUP-039
  lines 28-30 still list `wadouri.fileManager.purge()` as used. → Correct both before the human approves them.
- **QA-R2-5 LOW: "Cornerstone is never imported under jsdom" is no longer true.**
  `cornerstone.realLoader.test.ts` imports the real core and loader. The sentence still stands in ADR-0025 decision 9,
  in TS-020 line 38 and in `cornerstone.ts:1-2`. → Add an editorial note to the ADR (Software Architect), and correct
  TS-020 (in TASK-246, which revises it) and the comment.
- **QA-R2-6 LOW: stray `frontend/graphify-out/`.** It is untracked, written by a graphify run from `frontend/`, and
  holds absolute local paths. → Delete it, and do not stage it with this task.
- Screenshots 08 to 10 predate the end-of-image check. TS-020 says so. The cut JPEG 2000 of 10 is now refused by
  that check before the loader, with the same message.

## Version history

- 1.0 (2026-07-07) — Draft (phase 8 plan).
- 1.1 (2026-11-27) — Rewritten for today's code at the #29 Plan stage (Software Architect role): whole
  object through `ApiClient` and `fileManager`, StackViewport only, client allow-list, cache purge, one
  Cornerstone adapter (ADR-0025); module route and attachment action (ADR-0026); SOUP-038 to SOUP-042 named;
  slice ordering moved to TASK-243 and identity overlay to TASK-242; `mitigates` RISK-003, RISK-001,
  RISK-010 and `implements` SR-016 added; per-task branch replaced. Stays `draft`.
- 1.2 (2026-11-27) — Plan-stage decisions applied: H-2 (b), the allow-list adds .4.57, .4.70, .4.80 and
  .4.90 and SOUP-045 to SOUP-047 (codecs) become definite records of this task; H-6, exact 5.17.2 pin
  re-checked at task start; H-7, Node 24.22.2 locally with a Node 20 compatibility run; the started-stack
  smoke covers the lossless compressed syntaxes; TASK-247 (SPA CSP) follows this task. Stays `draft`.
- 1.3 (2026-11-27) — Plan gate follow-up (Software Architect role): ADR-0025 and ADR-0026 accepted; the
  pin is stated as confirmed by the human: the `@cornerstonejs/*` 5.x framework packages exactly 5.17.2,
  the codec packages exactly at the lock-resolved version (`codec-charls` 1.2.7, `codec-openjpeg` 1.3.6,
  `jpeg-lossless-decoder-js` 2.2.1); a different resolved relied-on codec version goes back to the human.
  Stays `draft`.
- 1.4 (2026-11-27) — Implemented (Software Developer role): SOUP-038 to SOUP-042 and SOUP-045 to SOUP-047 created `in_review`; TS-020 TC-020.1 to TC-020.6 and TS-010 TC-010.12 written; QA-3 and QA-4 of TASK-100 folded in. `in_review` for QA; the manual smoke and the open points above are not closed.
- 1.5 (2026-11-27) — QA review round 1 (QA Engineer role): CHANGES REQUESTED, status back to `draft`. QA-R1-1
  (CRITICAL, image id reused after a purge), QA-R1-2 (HIGH, a failed load never reaches the decode message),
  QA-R1-3 (HIGH, `dcmjs` 0.52.2 override per human decision (c), advisory confirmed) and QA-R1-4 to QA-R1-9 recorded
  above; the human decisions on the open points recorded. TS-020, TS-010 1.12 and SOUP-038 to SOUP-042 and
  SOUP-045 to SOUP-047 stay `in_review`.
- 1.6 (2026-11-27) — Round 2 (Software Developer role): QA-R1-1 to QA-R1-9 answered, the started-stack smoke run (13 screenshots) and three defects it found (the `events` build failure, the truncated lossless JPEG shown as a partial image, WebGL context exhaustion) fixed; `dcmjs` overridden to 0.52.2. TS-020 1.1, TS-010 1.13, SOUP-038 to SOUP-041, SOUP-045 to SOUP-047, ADR-0025 (editorial) and RISK-003 (links) updated. `in_review` for QA round 2.
- 1.6 (2026-11-27) — QA review round 2: `approved` (status, acceptance-criteria checkboxes and the QA review section; implementation unchanged). TS-020 1.1 and TS-010 1.13 approved; SOUP-038 to SOUP-042 and SOUP-045 to SOUP-047 stay `in_review` for the human. QA-R2-1 to QA-R2-6 carried.
