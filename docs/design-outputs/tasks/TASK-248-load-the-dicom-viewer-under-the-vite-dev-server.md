---
id: "TASK-248"
type: task
title: "Load the DICOM viewer module under the Vite dev server"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-11-28"
updated: "2026-11-28"
links:
  - target: "SR-016"
    relation: implements
  - target: "CR-011"
    relation: relates_to
  - target: "PRB-100"
    relation: relates_to
  - target: "TASK-102"
    relation: relates_to
  - target: "TASK-103"
    relation: relates_to
  - target: "TS-010"
    relation: relates_to
  - target: "ADD-022"
    relation: relates_to
  - target: "SOUP-039"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "frontend", "build", "dev-only", "cr:CR-011"]
---

# TASK-248 — Load the DICOM viewer module under the Vite dev server

- **Software item / unit:** SI-MOD-DICOM-FE (ADD-022), build configuration only:
  `frontend/vite.config.ts` (`optimizeDeps`). No application code change.
- **Implements:** SR-016 AC 4 ("The DICOM viewer is delivered as a module using this mechanism"), for the
  development environment: the lazy viewer module must load through the module mechanism under
  `npm run dev` as it does in the build.
  - **Why SR-016 AC 4 and not SR-017 AC 7.** SR-017 AC 7 names "the development environment", but what it
    requires there is backend: the module package installed, the `medhub.modules` entry point discovered
    and the router mounted (TC-010.8, TC-010.9). PRB-100 is the frontend module failing to load in the
    browser, which is SR-016 AC 4's subject (the viewer delivered as a module; frontend half, TASK-100,
    TC-010.12). Linking SR-017 AC 7 would claim a backend AC for a frontend config fix.
  - **Honest limit.** SR-016 AC 4 does not name the dev server; this task keeps the existing delivery
    working in the development workflow rather than satisfying a new requirement. No SR change is
    proposed.
- **Resolves:** PRB-100, through CR-011 (the `resolves` link is on CR-011).
- **Mitigates:** none. PRB-100 is not safety-relevant (no image at all, development only; PRB-100 Safety
  evaluation), and the production build is unchanged.
- **Depends on:** TASK-103 (its `events` alias is what exposed this failure; it changes `vite.config.ts`
  and is under QA review). Phase order: TASK-103 → TASK-248 → TASK-242. Before TASK-245 and TASK-246.
  Parallel with TASK-243 and TASK-247.
- **Size:** S (one config file, one test file, TS-010).

## Objective

Under `npm run dev`, the viewer route loads its lazy module and renders a study, for every codec the
excluded `@cornerstonejs/dicom-image-loader` 5.17.2 (SOUP-039) statically imports, not only the one PRB-100
names. The production build, its output and the bundle budget stay as they are.

## Design (decided)

- **Root cause to fix.** `optimizeDeps.exclude: ["@cornerstonejs/dicom-image-loader"]` (ADR-0025 decision 6)
  makes the dev server serve the loader's ESM as is; its CommonJS/UMD codec imports are then not
  pre-bundled and have no default export in the browser.
- **Fix.** Keep the exclude (ADR-0025 decision 6 unchanged) and add each CommonJS entry the loader imports
  to `optimizeDeps.include` with Vite's nested form,
  `"@cornerstonejs/dicom-image-loader > <specifier>"`. Found on 2026-11-28 in the installed loader's
  `dist/esm` (to be confirmed by the developer with the test below, which is the source of truth):
  - `@cornerstonejs/codec-libjpeg-turbo-8bit/decodewasmjs` (UMD, the PRB-100 failure),
  - `@cornerstonejs/codec-charls/decodewasmjs` (UMD; JPEG-LS, `.4.80`),
  - `@cornerstonejs/codec-openjpeg/decodewasmjs` (UMD; JPEG 2000, `.4.90`),
  - `@cornerstonejs/codec-openjph/wasmjs` (UMD; HTJ2K),
  - `@cornerstonejs/codec-libjxl/decodewasmjs` is ESM (has `export default`) and needs no entry;
  - the other bare imports (`@cornerstonejs/core`, `@cornerstonejs/metadata`, `dicom-parser`, `pako`,
    `comlink`, and any found in files the browser never loads) are classified by the same test.
  The `.wasm` files stay served from the packages as today.
- **Stop conditions (return to the architect, do not work around).** The fix needs removing the loader's
  `exclude`, a plugin that rewrites the loader, a change under `build`, or a new dependency: each changes
  ADR-0025 decision 6 or adds SOUP.

## Check that fails when the dev pre-bundle breaks (write first)

`frontend/src/modules/dicom-viewer/devPrebundle.test.ts` (`// @vitest-environment node`), run by the
existing `npm test -- --run` in the `frontend-tests` CI job, so no new CI job:

1. Load the Vite config (`frontend/vite.config.ts`, via `loadConfigFromFile` or a direct import).
2. Collect every bare `import ... from '<specifier>'` in the files of the installed
   `@cornerstonejs/dicom-image-loader/dist/esm` that the viewer's loader entry reaches (walk relative
   imports from the package's ESM entry; do not include unreachable files such as tests).
3. Resolve each specifier through the package's `exports` from the loader's directory; classify the target
   as ESM (has an `export` statement) or CommonJS/UMD.
4. Fail, naming the specifier, when a CommonJS/UMD target is not covered by `optimizeDeps.include`
   (nested form, or the plain specifier); fail when `optimizeDeps.exclude` no longer contains the loader
   (ADR-0025 decision 6) unless this test is updated with it.
- **Negative controls (record them):** remove the `codec-libjpeg-turbo-8bit` entry → the test fails naming
  it; remove the `codec-charls` entry → fails naming it; restore → passes.
- Why not a scripted browser load in CI: the failure is in the browser's native ESM loader, so a Node-side
  `vite` `createServer` + `transformRequest` does not reproduce it, and a browser in CI belongs to TASK-246
  and TASK-111 (Playwright). This test checks the cause deterministically on every dependency update;
  the browser load is the manual check below.

## Verification records

- **TS-010** (approved → `in_review`, version bumped, approval record removed): add **TC-010.13**
  (`verifies` SR-016 AC 4, development environment): `devPrebundle.test.ts` and the manual dev-server
  load below. TC-010.12 unchanged.

## Verification

- Node 24.22.2 (as CI): `cd frontend && npm ci && npm run lint && npm run typecheck && npm test -- --run
  && npm run build` (the build includes the bundle budget check, unchanged result); then
  `npm test -- --run` on Node 20.19.0 as a compatibility run.
- Production build unchanged: `dist/` file list and the budget script's chunk sizes before and after the
  change are identical apart from hashes (attach the two listings to the task record).
- Manual, `npm run dev` with a clean `node_modules/.vite`: sign in, open an Explicit VR Little Endian, a
  JPEG Lossless SV1 (`.4.70`), a JPEG-LS Lossless (`.4.80`) and a JPEG 2000 Lossless (`.4.90`) study; each
  renders and the console has no module-load error. Screenshots in the task record.
- `traceability-check` on TASK-248, CR-011, PRB-100, TS-010, SR-016: 0 errors.

## Acceptance criteria

- [ ] The viewer route loads and renders `.1.2.1`, `.4.70`, `.4.80` and `.4.90` studies under
      `npm run dev`; the production build and bundle budget unchanged (SR-016 AC 4; PRB-100).
- [ ] `devPrebundle.test.ts` fails when any CommonJS import of the excluded loader is not pre-bundled,
      with the negative controls recorded; TC-010.13 written.
- [ ] PRB-100 Resolution filled and set to `resolved` (never `closed`); CR-011 to `in_progress` when work
      starts (never `closed`).

## Version history

- 1.0 (2026-11-28) — Created (Software Architect role) for the human's decision of 2026-11-28: fix PRB-100
  in phase 8 under CR-011, after TASK-103 and before TASK-242. `draft`.
