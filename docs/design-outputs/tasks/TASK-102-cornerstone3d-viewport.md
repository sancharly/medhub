---
id: "TASK-102"
type: task
title: "DICOM viewer module: Cornerstone3D stack viewport rendering one study from the module endpoint"
status: draft
version: "1.3"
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
| SOUP-045 | `jpeg-lossless-decoder-js` | 2.2.1 (exact, as the lock resolves) | decodes JPEG Lossless Process 14 (1.2.840.10008.1.2.4.57) and SV1 (.4.70) in the decode worker; lossless output equal to the encoded samples relied on |
| SOUP-046 | `@cornerstonejs/codec-charls` | 1.2.7 (exact, as the lock resolves) | WebAssembly CharLS, decodes JPEG-LS Lossless (.4.80); `.wasm` asset served as `application/wasm` |
| SOUP-047 | `@cornerstonejs/codec-openjpeg` | 1.3.6 (exact, as the lock resolves) | WebAssembly OpenJPEG, decodes JPEG 2000 Lossless Only (.4.90); `.wasm` asset; the OpenJPEG upstream CVE list reviewed for the bundled version |

Decision H-2 = (b) (2026-11-27): the client allow-list is the five backend syntaxes plus
1.2.840.10008.1.2.4.57, .4.70, .4.80 and .4.90; lossy syntaxes are refused. The three codecs that decode
those four syntaxes are therefore relied on and get their own records (SOUP-045 to SOUP-047), not only a
mention in SOUP-039; SOUP-039's body names them by reference and keeps the codecs that are shipped but
never invoked (`codec-openjph`, `codec-libjpeg-turbo-8bit`, `codec-libjxl`). The codecs are transitive
dependencies of `dicom-image-loader` with their own version lines, so the 5.17.2 pin of decision H-6
does not apply to them: they are pinned exactly at the version `frontend/package-lock.json` resolves
(`@cornerstonejs/codec-charls` 1.2.7, `@cornerstonejs/codec-openjpeg` 1.3.6, `jpeg-lossless-decoder-js`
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

- [ ] A valid CT, MR and X-ray object opens and renders from the entry page (SR-017 AC 1, AC 2).
- [ ] Rendering uses Cornerstone's modality and VOI pipeline with the object's default window (SR-017 AC 4).
- [ ] Only the module endpoint is requested; bytes are passed unchanged (SR-017 AC 11, SR-016 AC 3; RISK-003).
- [ ] Unsupported syntaxes and every error are refused with no image (RISK-003; SR-017 AC 5).
- [ ] Cache purged on unmount and study change (RISK-001); initial payload ≤ 165 kB (SR-026 AC 7).
- [ ] SOUP-038 to SOUP-042 and SOUP-045 to SOUP-047 `in_review` with dated anomaly reviews; TS-020 and
      TC-010.12 written.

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
