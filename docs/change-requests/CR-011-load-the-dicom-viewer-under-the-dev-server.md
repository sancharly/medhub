---
id: "CR-011"
type: change-request
title: "Pre-bundle the DICOM loader's CommonJS codecs for the Vite dev server"
status: in_progress
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-11-28"
updated: "2026-11-28"
branch: "feature/phase-8-dicom-viewer"
risk_impact: none
links:
  - target: "PRB-100"
    relation: resolves
  - target: "SR-016"
    relation: relates_to
  - target: "TASK-248"
    relation: relates_to
  - target: "TS-010"
    relation: relates_to
  - target: "SOUP-039"
    relation: relates_to
tags: ["frontend", "dicom-viewer", "build", "dev-only", "github:sancharly/medhub#29"]
---

## Reason

PRB-100 (minor): under `npm run dev` the viewer route cannot load its lazy module, because the excluded
`@cornerstonejs/dicom-image-loader` (ADR-0025 decision 6) imports CommonJS/UMD codec entries that the dev
server does not pre-bundle, and the browser finds no default export
(`@cornerstonejs/codec-libjpeg-turbo-8bit/decodewasmjs` first). Developers cannot run the viewer locally,
and the TASK-103 browser run could not execute TS-021 under the dev server. The human decided on
2026-11-28 to fix it in phase 8 as a separate task after TASK-103 (TASK-248).

## Scope

In scope (TASK-248):

- `frontend/vite.config.ts`: add every CommonJS/UMD entry the excluded loader imports to
  `optimizeDeps.include` in nested form (`@cornerstonejs/dicom-image-loader > <specifier>`): the
  libjpeg-turbo, CharLS, OpenJPEG and OpenJPH codec entries, and any other the check finds. The loader's
  `exclude` stays (ADR-0025 decision 6 unchanged).
- `frontend/src/modules/dicom-viewer/devPrebundle.test.ts`: fails when a CommonJS import of the excluded
  loader is not pre-bundled, so a SOUP-039 or codec update that adds one is caught in CI.
- TS-010 TC-010.13 (SR-016 AC 4, development environment).

Out of scope: the production build configuration (`build`, Rollup options, the bundle budget), the loader
or codec versions (SOUP records unchanged), Playwright or any browser in CI (TASK-246, TASK-111).

Ordering: after TASK-103 (same config file, under QA review), before TASK-242, TASK-245 and TASK-246.

## Risk analysis (§7.4)

Adds no hazard and does not change the class (B). `optimizeDeps` applies to the dev server only; the build,
the frontend image and every verification run (TASK-246) are unaffected, so no RISK-003 or RISK-007 control
changes. Introduced risk: none to the shipped software; a wrong pre-bundle would at worst fail the dev
server again, which the new test detects.

## Verification approach

- `devPrebundle.test.ts` in `npm test -- --run` (CI `frontend-tests`), with negative controls (an include
  entry removed → fails naming it).
- `npm run build` on Node 24.22.2: output file list and budget sizes unchanged apart from hashes.
- Manual `npm run dev`: Explicit VR LE, `.4.70`, `.4.80` and `.4.90` studies render with no module-load
  error; screenshots in TASK-248.
- `traceability-check` on CR-011, PRB-100, TASK-248, TS-010, SR-016: 0 errors.

## Version history

- 1.0 (2026-11-28) — Created (Software Architect role) for the human's decision of 2026-11-28. `open`.
  The human closes it in MedTrace after the merge.
- 1.1 (2026-11-28) — `in_progress`: TASK-248 implemented and handed to QA. The human closes it in MedTrace after the merge.
