---
id: "PRB-100"
type: problem-report
title: "The DICOM viewer module fails to load under the Vite dev server"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-28"
criticality: minor
links: []
tags: ["frontend", "dicom-viewer", "build", "dev-only", "found-in:7d8ffb4", "found-by:TASK-103-browser-run", "github:sancharly/medhub#29"]
---

# PRB-100 — The DICOM viewer module fails to load under the Vite dev server

## Observed

Found in the TASK-103 browser run (2026-11-27; TS-021 "Not detectable or not executed", TASK-103 open
item 2). Under `npm run dev` the viewer route cannot load its lazy module: the browser reports that
`@cornerstonejs/codec-libjpeg-turbo-8bit/dist/libjpegturbowasm_decode.js` has no default export. The route
shows "This page could not be loaded" and no image. Production builds (`npm run build`, the frontend
Docker image for `arm64` and `linux/amd64`) are not affected: QA loaded the built viewer chunk in TASK-103
round 1.

## Investigation

- `frontend/vite.config.ts:46-49` keeps `@cornerstonejs/dicom-image-loader` out of dependency
  pre-bundling (`optimizeDeps.exclude`), as Cornerstone documents for Vite (ADR-0025 decision 6). The dev
  server therefore serves the loader's ESM files to the browser as they are.
- `@cornerstonejs/dicom-image-loader` 5.17.2 (SOUP-039),
  `dist/esm/shared/decoders/decodeJPEGBaseline8Bit.js:1`, statically imports
  `libjpegTurboFactory from '@cornerstonejs/codec-libjpeg-turbo-8bit/decodewasmjs'`.
- That entry resolves to `dist/libjpegturbowasm_decode.js` of `codec-libjpeg-turbo-8bit` 1.2.7, an
  Emscripten UMD file: it ends with `module.exports = ...` and has no `export default`. The browser's
  native ESM loader finds no default export and fails the whole module graph, although the JPEG Baseline
  decoder is never called (JPEG Baseline is refused by the client allow-list, SR-017 AC 4).
- In a build, Rollup's CommonJS conversion gives the file a default export, so the build works.
- Present since TASK-102 (7d8ffb4): the codec's lock entry, `optimizeDeps.exclude` and Vite are identical
  there. At 7d8ffb4 the dev server failed earlier on the Node builtin `events` (fixed by TASK-103's alias),
  which hid this failure. This is inferred from the unchanged inputs; the dev server was not run on
  7d8ffb4.
- Not checked: whether the other codec entries the loader imports (`codec-charls`, `codec-openjpeg`,
  `codec-openjph`, `codec-libjxl`) fail the same way once this one is fixed.
- Root cause (inferred, not confirmed by a fix): a CommonJS dependency of an excluded ESM dependency is
  not pre-bundled by the dev server.

## Safety evaluation

- **Safety-relevant: no.** The failure is in the developer's dev server only; it shows no image at all,
  never a wrong or partial one (availability in development, not RISK-003 or RISK-007 in use). The shipped
  build, the started stack and the verification runs (TASK-246) use the production build.
- **Data integrity and clinical function:** not affected.
- **Criticality `minor`:** a development-workflow defect with no effect on any build that is deployed or
  verified.
- **Released versions:** none. No `release` record exists, and no released artefact is built with the
  dev server, so no notification is needed.

## Resolution

Not resolved. Scheduled on 2026-11-28 (decision of the human): resolved by CR-011 through TASK-248, after
TASK-103 and before TASK-242 in phase 8. TASK-248 pre-bundles every CommonJS/UMD entry the excluded loader
imports, not only libjpeg-turbo (on 2026-11-28 the CharLS, OpenJPEG and OpenJPH entries are UMD too; the
libjxl one is ESM), and adds a test that fails when one is missing. The planned fix is a dev-only pre-bundle of the codec entries the
excluded loader imports (for example `optimizeDeps.include` with
`@cornerstonejs/dicom-image-loader > @cornerstonejs/codec-libjpeg-turbo-8bit/decodewasmjs` and the other
codec entries), verified by loading a `.4.70`, `.4.80` and `.4.90` study under `npm run dev` and by an
unchanged production build and bundle budget. This section is replaced with what changed and how it was verified when TASK-248 is done.

## Version history

- 1.0 (2026-11-27) — Created from TASK-103 open item 2 (Software Architect role). `open`, `minor`, no CR.
- 1.1 (2026-11-28) — CR-011 opened and TASK-248 planned (Software Architect role); Resolution records the
  plan only. Still `open`.
