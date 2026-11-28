---
id: "TASK-248"
type: task
title: "Load the DICOM viewer module under the Vite dev server"
status: approved
version: "1.6"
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

- [x] The viewer route loads and renders `.1.2.1`, `.4.70`, `.4.80` and `.4.90` studies under
      `npm run dev`; the production build and bundle budget unchanged (SR-016 AC 4; PRB-100).
- [x] `devPrebundle.test.ts` fails when any CommonJS import of the excluded loader is not pre-bundled,
      with the negative controls recorded; TC-010.13 written.
- [x] PRB-100 Resolution filled and set to `resolved` (never `closed`); CR-011 to `in_progress` when work
      starts (never `closed`).

## Implementation record (Software Developer role, 2026-11-28)

- **Changed:** `frontend/vite.config.ts` (four `optimizeDeps.include` entries, comment); new
  `frontend/src/modules/dicom-viewer/devPrebundle.test.ts`. `exclude`, `build` and the dependencies are
  unchanged: no stop condition was reached.
- **Entries found by the test (loader 5.17.2):** CommonJS/UMD: `codec-libjpeg-turbo-8bit/decodewasmjs`,
  `codec-charls/decodewasmjs`, `codec-openjpeg/decodewasmjs`, `codec-openjph/wasmjs`. ESM (no entry needed):
  `codec-libjxl/decodewasmjs`, `pako`, `comlink`, `@cornerstonejs/core`, `@cornerstonejs/metadata`,
  `@cornerstonejs/jpeg-lossless-decoder-js`. `dicom-parser` is UMD and was already included. This matches the
  design above. The walk also follows `import()` and the worker `new URL('./decodeImageFrameWorker.js', ...)`.
- **Test first:** before the config change `devPrebundle.test.ts` failed, listing exactly the four entries.
- **Negative controls:** removing the libjpeg-turbo entry fails it naming
  `@cornerstonejs/codec-libjpeg-turbo-8bit/decodewasmjs`; removing the CharLS entry fails it naming
  `@cornerstonejs/codec-charls/decodewasmjs`; restored: 5 passed. The file also holds a case that plants the
  removal of the CharLS entry in a copy of the list and expects exactly that name.
- **Node 24.22.2:** lint, typecheck clean; `npm test -- --run` 57 files, 667 passed; `npm run build` ok,
  budget 162.44 kB gzip of 165.00. **Node 20.19.0:** `npm test -- --run` 55 files passed, 2 skipped (the
  real-loader and real-tools files, which need Node >= 22.13), 659 passed, 8 skipped.
- **Production build unchanged:** sha256 of every file under `dist` before and after the change is identical
  (37 files, byte for byte; hashes in file names included). Listing (hash suffixes elided):

    assets/ChangePasswordPage-<hash>.js assets/Divider-<hash>.js assets/ListItem-<hash>.js 
    assets/StatusPill-<hash>.js assets/ViewerPage-<hash>.js assets/charlswasm_decode-<hash>.wasm 
    assets/computeWorker-<hash>.js assets/decodeImageFrameWorker-<hash>.js assets/index-<hash>.css 
    assets/index-<hash>.js assets/index-<hash>.js assets/index-<hash>.js assets/index-<hash>.js 
    assets/index-<hash>.js assets/index-<hash>.js assets/inter-cyrillic-ext-wght-normal-<hash>.woff2 
    assets/inter-cyrillic-wght-normal-<hash>.woff2 assets/inter-greek-ext-wght-normal-<hash>.woff2 
    assets/inter-greek-wght-normal-<hash>.woff2 assets/inter-latin-ext-wght-normal-<hash>.woff2 
    assets/inter-latin-wght-normal-<hash>.woff2 assets/inter-vietnamese-wght-normal-<hash>.woff2 
    assets/jpeg-<hash>.js assets/jpegxlwasm_decode-<hash>.wasm 
    assets/libjpegturbowasm_decode-<hash>.wasm assets/listItemIconClasses-<hash>.js 
    assets/lossless-<hash>.js assets/manrope-cyrillic-wght-normal-<hash>.woff2 
    assets/manrope-greek-wght-normal-<hash>.woff2 assets/manrope-latin-ext-wght-normal-<hash>.woff2 
    assets/manrope-latin-wght-normal-<hash>.woff2 assets/manrope-vietnamese-wght-normal-<hash>.woff2 
    assets/openjpegwasm_decode-<hash>.wasm assets/openjphjs-<hash>.wasm assets/useConfirm-<hash>.js 
    index.html mockServiceWorker.js 

- **Manual dev-server run:** `vite` with a clean `node_modules/.vite`, on a scratch config that merges
  `vite.config.ts` and proxies `/api` to a throwaway Node stub serving `/me`, `/me/modules` and the study bytes
  (no backend stack started; both removed afterwards). Studies are pydicom 3.0.2's bundled test files, not
  patient data: `MR_small.dcm` (`.1.2.1`), `SC_rgb_jpeg_gdcm.dcm` (`.4.70`, 8-bit RGB),
  `MR_small_jpeg_ls_lossless.dcm` (`.4.80`), `MR_small_jp2klossless.dcm` (`.4.90`). All four render in the
  viewport with window/level controls; the console shows no module-load error. With the `include` entries
  stashed the same route shows "This page could not be loaded" (ChunkLoadError). Screenshots were viewed in
  the built-in browser but not saved as files.
- **Open:** no JPEG Lossless SV1 16-bit grey file was available, the `.4.70` file is 8-bit RGB; HTJ2K and JPEG
  XL are not on the client allow-list and were not exercised. `traceability-check` is for QA.

## QA review, round 1 (2026-11-28): CHANGES REQUESTED

Verified by QA: the fix itself is correct. The production `dist` is byte-identical, and the test runs in CI's
`frontend-tests` job (`npm test -- --run`, Node 24.22.2). A real dev server serves every UMD codec from the
pre-bundle, and headless Firefox links the viewer module (with the four entries dropped it reproduces
PRB-100's `doesn't provide an export named: 'default'`). The pydicom files contain no real patient data and
none were added to the repo. One required piece of verification evidence is missing.

- **QA-R1-1 HIGH: the manual dev-server check has no retained evidence.** TASK-248 Verification bullet 3
  ("Screenshots in the task record") and CR-011 "Verification approach" ("screenshots in TASK-248") both
  require screenshots. None were saved. AC 1 ("renders `.1.2.1`, `.4.70`, `.4.80` and `.4.90`") and
  TS-010 TC-010.13's "Executed 2026-11-28" rest on that run alone: QA's own browser probe checked module
  linking, not decoded pixels. TASK-102 and TASK-103 keep theirs as files under
  `docs/design-outputs/tasks/TASK-10x-smoke-screenshots/`.
  → Re-run the developer's stub-API dev load with a clean cache and save the four renders, plus the
  ChunkLoadError page with the entries stashed, under `docs/design-outputs/tasks/TASK-248-dev-screenshots/`.
  Use pydicom's bundled test files only. List the screenshots in the implementation record. If the human
  decides screenshots are not needed, the architect amends the TASK-248 and CR-011 verification text
  instead. QA does not waive it.
- **QA-R1-2 LOW: `isEsm` can wrongly class a UMD file as ESM.** `devPrebundle.test.ts:131-133` matches
  `/^\s*export\s/m` on the raw text. A QA mutant prefixed the CharLS UMD file with
  `/*\n export notes ...\n*/` and dropped its entry. The general case ("pre-bundles every CommonJS/UMD
  import") then passed; only the hard-coded CharLS controls failed. A new codec has no such control.
  → Strip block and line comments before matching, or class a file as CommonJS when it assigns
  `module.exports` and has no `export` statement after comment stripping. Add a case for a commented
  `export` line.
- **QA-R1-3 LOW: the bare imports of ESM targets are not walked.** The browser loads the ESM targets that
  are not pre-bundled as they are (pako, comlink, `jpeg-lossless-decoder-js`, `codec-libjxl`), and Vite
  skips dependency discovery for importers inside `node_modules`. So a CommonJS import inside one of them
  breaks the graph the same way, and the test cannot see it. Today it holds:
  - those four have no bare imports;
  - `@cornerstonejs/metadata`, which imports `dcmjs`, `gl-matrix` and others, is pre-bundled only because
    `cornerstone.ts:14` imports it directly (QA crawl of the dev server: no raw-served non-ESM file).
  → Follow the bare imports of each ESM target that is neither in `include` nor imported from `src`, and
  apply the same check. Or assert that those targets have no bare imports.
- **QA-R1-4 LOW: the `import()` and worker-URL patterns are untested.** Deleting either regex from
  `importsOf` (`devPrebundle.test.ts:88-104`) leaves all five cases passing. On loader 5.17.2 the decoders
  are also reached statically (`createImage.js`), so both mutants are equivalent today. A loader that
  reaches a CommonJS import only through `import()` or the worker would go unseen if a pattern regressed.
  → Add a case that feeds `importsOf` a short source string with each of the four forms and checks the
  bare and relative lists.
- **QA-R1-5 LOW: the comment contradicts the config.** `vite.config.ts:42-43` still says the loader "and its
  codecs stay out of dependency pre-bundling", then says the codec entries are pre-bundled.
  → Reword it, for example: "the loader stays out of dependency pre-bundling ... its CommonJS/UMD codec
  entries are pre-bundled here".
- **Observation (architect, not blocking):** ADR-0025 decision 6 still describes the configuration as "loader
  excluded and `dicom-parser` included". An editorial note naming the nested codec includes (PRB-100,
  CR-011), like the 2026-11-27 editorial correction, would keep the ADR accurate. The decision itself is
  unchanged.

Records: PRB-100 `resolved` is the transition problem-report-resolution allows before QA ("fixed and verified
in the working tree"), and CR-011 holds the `resolves` link, so it stays. CR-011 stays `in_progress`.
TS-010 1.14 stays `in_review`. Traceability on TASK-248, CR-011, PRB-100, TS-010 and SR-016: 0 errors, 7 W5
warnings (pre-existing approved-on-unapproved links of ADD-022, TASK-102 and TASK-103).

## Round 2 (Software Developer role, 2026-11-28)

- **QA-R1-1:** the dev-server run was repeated (scratch config and throwaway stub API outside the repo,
  removed afterwards; pydicom 3.0.2 bundled test files; clean `node_modules/.vite`). Screenshots in
  `docs/design-outputs/tasks/TASK-248-dev-screenshots/` (Browser pane captures, JPEG):
  `1-explicit-vr-le-1.2.1.jpg` (MR_small), `2-jpeg-lossless-4.70.jpg` (SC_rgb_jpeg_gdcm, 8-bit RGB),
  `3-jpeg-ls-lossless-4.80.jpg` (MR_small_jpeg_ls_lossless), `4-jpeg2000-lossless-4.90.jpg`
  (MR_small_jp2klossless), and `5-chunkloaderror-without-include-entries.jpg` (the same route with the
  `vite.config.ts` change stashed: "This page could not be loaded"). The change was restored afterwards;
  `node_modules/.vite` removed, no server left running.
- **QA-R1-2:** `isEsm` and `importsOf` strip block comments and whole-line `//` comments first; new case with
  a commented `export` in a UMD file (and a real `export` after a comment).
- **QA-R1-3:** new case: the ES-module targets the loader pulls in, other than Cornerstone core and metadata
  (the application's own pre-bundled graph), import nothing bare. Today pako, comlink,
  jpeg-lossless-decoder-js and codec-libjxl have none; a new bare import there fails the test.
- **QA-R1-4:** new case feeding `importsOf` the static, side-effect, `import()` and worker-URL forms plus
  commented ones.
- **QA-R1-5:** the comment in `vite.config.ts` now says the loader stays out of pre-bundling and its CommonJS
  codec entries are pre-bundled through `include`, and that `optimizeDeps` does not apply to the build.
- **Checks:** Node 24.22.2: Prettier clean, lint and typecheck clean, 57 files and 670 tests passed, build
  within budget (162.44 kB gzip of 165.00), `dist` sha256 identical to the pre-change build (37 files).
  Node 20.19.0: 55 files passed, 2 skipped; 662 passed, 8 skipped.

## QA review, round 2 (2026-11-28): CHANGES REQUESTED

QA-R1-1 to QA-R1-5 are fixed in the code and the screenshots:

- The five screenshots show the viewer route rendering (four studies), and the "This page could not be loaded"
  page without the entries. No patient identity is visible.
- QA reproduced the four renders independently. Headless Firefox driven over WebDriver BiDi loaded
  `/modules/dicom-viewer/entries/e1/studies/s1..s4` on a clean dev server with a stub API serving the four
  pydicom files. Each rendered with no console error.
- Files 3 and 4 are byte-identical, and QA's captures of `.1.2.1`, `.4.80` and `.4.90` are too. The three
  MR_small variants decode to the same pixels, so identical captures are expected.
- 23 of 26 mutants were killed. The other three are expected passes or equivalent alone (C6, L4, N7). The
  include-removal controls were re-run on the round 2 test and each fails naming its entry: libjpeg-turbo,
  CharLS, OpenJPEG, OpenJPH.
- Stripping comments loses no real import and changes no ESM classification across the 136 files involved.
- `dist` is still byte-identical to the HEAD build.

- **QA-R2-1 HIGH: TS-010 TC-010.13 no longer describes the test it cites.** The row still says
  `devPrebundle.test.ts` "(all five cases)", but the file now has eight. It does not record the round 2 checks:
  - comments stripped before `importsOf` and `isEsm`;
  - the four-form `importsOf` case;
  - the case asserting that the ES-module targets other than `@cornerstonejs/core` and `metadata` have no bare
    imports, and the assumption behind that exemption;
  - where the manual evidence is (`TASK-248-dev-screenshots/`).

  TS-010 is the class B verification record that QA approves with this task, so it must match what runs.
  → Update the TC-010.13 row: "all eight cases", one clause per new check, the screenshots folder, and the
  round 2 negative controls (the four include-removal controls re-run by QA on 2026-11-28, each failing naming
  its entry). Bump TS-010 to 1.15 with a version-history line; it stays `in_review`.
- **QA-R2-2 LOW: the screenshots cannot be told apart.** None shows the route or the study, and 1, 3 and 4 are
  the same MR_small pixels. The mapping file → transfer syntax rests on the file names alone.
  → In the round 2 record, state that 1, 3 and 4 show the same dataset and identical captures are expected,
  and name the route and stub id each one was taken from. Re-capturing is not required.
- **QA-R2-3 LOW: the core/metadata exemption is not checked.** The exemption in
  `devPrebundle.test.ts:233-234` is safe only because `src/modules/dicom-viewer/cornerstone.ts` imports both
  packages directly, which makes Vite pre-bundle them. Nothing asserts that: with the exemption widened to
  every package (mutant N7) the suite still passes.
  → In that case, assert that `cornerstone.ts` imports `@cornerstonejs/core` and `@cornerstonejs/metadata`,
  or drop a package from the exemption when it is no longer imported from `src`.

Records: TS-010 stays `in_review` (1.14), PRB-100 stays `resolved`, CR-011 stays `in_progress`. Traceability
on TASK-248, CR-011, PRB-100, TS-010 and SR-016: 0 errors, the same 7 pre-existing W5 warnings.

## Round 3 (Software Developer role, 2026-11-28)

- **QA-R2-1:** TS-010 TC-010.13 updated (v1.15, `in_review`): "all eight cases", one clause per round 2 check,
  the screenshots folder, and the include-removal controls QA re-ran on 2026-11-28.
- **QA-R2-2:** what each screenshot shows (stub id to pydicom file; route
  `/modules/dicom-viewer/entries/e1/studies/<id>`):
  1. `1-explicit-vr-le-1.2.1.jpg`: id `lle`, MR_small.dcm, `.1.2.1`.
  2. `2-jpeg-lossless-4.70.jpg`: id `ll`, SC_rgb_jpeg_gdcm.dcm, `.4.70`, the colour bars.
  3. `3-jpeg-ls-lossless-4.80.jpg`: id `ls`, MR_small_jpeg_ls_lossless.dcm, `.4.80`.
  4. `4-jpeg2000-lossless-4.90.jpg`: id `j2k`, MR_small_jp2klossless.dcm, `.4.90`.
  5. `5-chunkloaderror-without-include-entries.jpg`: id `lle`, with the `vite.config.ts` change stashed.
  Files 1, 3 and 4 show the same dataset: the three MR_small variants decode to the same pixels, so identical
  captures are expected (3 and 4 are byte-identical). The mapping rests on the route and id above, not on the
  image. Not re-captured.
- **QA-R2-3:** the nested-import case now asserts that `cornerstone.ts` imports `@cornerstonejs/core` and
  `@cornerstonejs/metadata`, the reason the exemption is safe.
- **Defect found while adding the QA-R2-3 assertion:** `withoutComments` removed block comments before line
  comments, so the line-1 comment of `cornerstone.ts` (which mentions `@cornerstonejs/*`) opened a block comment
  and hid every import. Line comments are now stripped first, and the four-form `importsOf` case plants a
  `// ... @scope/*` line before an import. This changes no classification in the loader walk.
- **Checks (Node 24.22.2):** Prettier clean, lint and typecheck clean, 57 files, 670 tests passed. **Node
  20.19.0:** 55 files passed, 2 skipped; 662 passed, 8 skipped. Only the test file and records changed, so
  `dist` is unaffected (`vite.config.ts` unchanged since round 2).

## QA review, round 3 (2026-11-28): APPROVED

QA-R2-1 to QA-R2-3 are fixed, and so is the `withoutComments` defect the developer found.

- TS-010 1.15 TC-010.13 matches the eight-case test, names the screenshots folder and records the
  include-removal controls.
- The Round 3 section maps each screenshot to its route and stub id, and states that files 1, 3 and 4 are
  expected to be identical.
- The test now asserts that `cornerstone.ts` imports core and metadata. Removing the metadata import from
  `cornerstone.ts` fails it (mutant N8).
- Stripping line comments first fixes the phantom block comment (mutant N10, a `// ... @scope/*` line before a
  CommonJS import, is killed). `//` inside strings and URLs is unaffected, because only whole-line comments
  are removed. Across the 136 files involved the result is unchanged from round 2: stripping loses only the
  comment-text false matches (`ar`, `in`) and changes no ESM classification.
- Mutants: 28 of 31 killed. C1 to C4 (include removal) fail naming their entries. The survivors are C6 and L4
  (expected passes), N7 (the exemption widened, equivalent while nothing is planted) and N9 (QA-R3-1).
- Gates on Node 24.22.2 pass:
  - `npm ci`, lint, typecheck, Prettier on the two changed files;
  - `npm test -- --run`: 57 files, 670 passed;
  - build: 162.44 kB gzip of 165.00.
- `dist` is byte-identical to the HEAD build (37 files).
- Node 20.19.0: 55 files passed and 2 skipped, 662 passed and 8 skipped.
- Traceability on TASK-248, CR-011, PRB-100, TS-010 and SR-016: 0 errors, the 7 pre-existing W5 warnings.

Carried, not blocking:

- **QA-R3-1 LOW: stripping line comments first opens the reverse hole.** `withoutComments`
  (`devPrebundle.test.ts:88-91`) now removes a whole-line `//` comment before block comments. When a block
  comment closes on a `//` line, the closer is lost and the block runs on to the next `*/`, hiding the code in
  between. Mutant N9 plants `/* note\n// end of note */\nimport r from 'react';\n/* x */` in the loader's
  `init.js` and the suite still passes.
  - Today this changes no result: pako has 49 such lines and the comparison above is unchanged.
  - → Strip both kinds in one left-to-right pass: `source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")`.
    QA checked it: it handles N9, N10 and a URL string, and gives the same imports and classes on all 136 files.
  - Add the N9 shape to the four-form case.
- QA-R1-3's residual is carried as well. The nested walk is one level deep and the exemption covers only core
  and metadata. That is enough for loader 5.17.2.

Status: TASK-248 `in_review → approved` (1.6), acceptance criteria ticked. TS-010 `in_review → approved`
(1.15, status only). PRB-100 stays `resolved` and CR-011 stays `in_progress`; the human closes both.

## Version history

- 1.0 (2026-11-28) — Created (Software Architect role) for the human's decision of 2026-11-28: fix PRB-100
  in phase 8 under CR-011, after TASK-103 and before TASK-242. `draft`.
- 1.1 (2026-11-28) — Implemented (Software Developer role); `in_review`. Acceptance criteria left unticked for QA.
- 1.2 (2026-11-28) — QA review round 1: CHANGES REQUESTED (QA-R1-1 HIGH, missing screenshots; four LOWs).
  `in_review → draft`.
- 1.3 (2026-11-28) — Round 2 (Software Developer role): QA-R1-1 to QA-R1-5 addressed; `in_review`.
- 1.4 (2026-11-28) — QA review round 2: CHANGES REQUESTED (QA-R2-1 HIGH, TS-010 TC-010.13 does not describe the
  round 2 test; two LOWs). `in_review → draft`.
- 1.5 (2026-11-28) — Round 3 (Software Developer role): QA-R2-1 to QA-R2-3 addressed; `in_review`.
- 1.6 (2026-11-28) — QA review round 3: APPROVED (QA-R3-1 LOW carried). `in_review → approved`; acceptance
  criteria ticked.
