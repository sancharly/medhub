---
id: "TASK-103"
type: task
title: "DICOM viewer controls: window/level, zoom, pan and slice navigation"
status: approved
version: "1.6"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-11-28"
links:
  - target: "SR-018"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "RISK-010"
    relation: mitigates
  - target: "TASK-102"
    relation: relates_to
  - target: "TASK-243"
    relation: relates_to
  - target: "ADD-022"
    relation: relates_to
  - target: "CR-010"
    relation: relates_to
  - target: "PRB-099"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "frontend", "control:design", "soup"]
---

# TASK-103 — DICOM viewer controls: window/level, zoom, pan and slice navigation

- **Software item / unit:** SI-MOD-DICOM-FE `U-DICOMFE-Controls` (ADD-022).
- **Implements:** SR-018 AC 1 (window level/contrast), AC 2 (zoom), AC 3 (pan), AC 4 (slice navigation;
  the index shown equals the slice rendered), AC 5 (same behaviour in the supported browsers; evidence in
  TASK-246); SR-017 AC 12 (viewport-state part: window/level, zoom and pan of a previous study never shown;
  a study change starts from the new study's initial state). ADR-0008, ADR-0025 decisions 2 and 9.
- **Mitigates:** RISK-003 (controls that cannot misrepresent the image: slice index bound to the
  rendered image id, current window values and a reset always visible), RISK-010 (SOUP-043 reviewed).
- **Depends on:** TASK-102 (viewport and adapter). Slice navigation over multi-file series needs TASK-243;
  over the frames of one multi-frame object it works after TASK-102 alone, so TASK-103 and TASK-243 can be
  built in parallel and the slice tests use a multi-frame fixture.
- **Size:** M.

## Objective

Add a Cornerstone3D tool group bound to the TASK-102 viewport and an on-screen control bar, so every
control can be used with mouse, keyboard and touch, and the display states what it shows.

## Behaviour

- Tools (`@cornerstonejs/tools`): `WindowLevelTool` (primary drag), `PanTool` (middle drag / toolbar
  mode), `ZoomTool` (right drag, wheel with Ctrl, buttons ±), `StackScrollTool` (wheel, arrow keys,
  slider, previous/next buttons). No rotate, flip, invert or measurement tools (not required; a flip could
  invert laterality, RISK-003).
- Display, always on: current window width / center, zoom factor, "slice i of n" taken from the image the
  viewport has drawn (`getCornerstoneImage().imageId` looked up in the stack after the render event; QA's ruling, because
  `getCurrentImageIdIndex()` is set before the image loads), not from the
  slider value; a "Reset" button restoring the object's default VOI, zoom and pan.
- Slice controls are hidden for a one-image stack; bounded at first and last slice (no wrap).
- Controls fetch nothing (no request after the study is loaded).

## SOUP (same commit as the dependency)

Install `@cornerstonejs/tools` at the TASK-102 version (exact 5.17.2, decision H-6), `--save-exact`; like
the other `@cornerstonejs/*` 5.x framework packages it is pinned exactly at 5.17.2. The codec packages
stay pinned exactly at the version `frontend/package-lock.json` resolved in TASK-102
(`@cornerstonejs/codec-charls` 1.2.7, `@cornerstonejs/codec-openjpeg` 1.3.6, `jpeg-lossless-decoder-js`
2.2.1; ADR-0025 decision 10): this install must not change any codec entry in the lock (check the lock
diff; a changed codec version goes back to the human). Create **SOUP-043**
(`@cornerstonejs/tools` 5.17.2, `in_review`, `relates_to` → ADD-022); body covers the peers that enter the
lock (`d3-array` 3.2.4, `d3-interpolate` 3.0.1, `@types/d3-*` (types only), `clipper2-ts` 2.0.1,
`lodash.get` 4.4.2). **SOUP-044** is reserved for `@kitware/vtk.js` 36.4.1 if TASK-102's review decides it
needs its own record; otherwise unused. Add `relates_to` → SOUP-043 on RISK-003.

## Files

- `frontend/package.json`, `package-lock.json`.
- `frontend/src/modules/dicom-viewer/cornerstone.ts` (tool group creation and binding, still the only
  Cornerstone import), `tools.ts` (configuration table), `ViewerControls.tsx` (MUI), `ViewerStatus.tsx`
  (window, zoom, slice display), `Viewport.tsx` (attach the group, render controls).

## Tests (write first; adapter mocked)

`frontend/src/modules/dicom-viewer/ViewerControls.test.tsx`, `ViewerStatus.test.tsx`:
- Each control calls the adapter with the expected tool and direction (SR-018 AC 1 to AC 3).
- Slice next/previous/slider/keys change the requested index, bounded at 0 and n-1; the displayed
  "slice i of n" follows the adapter's rendered-index event, not the request (SR-018 AC 4; a mock that
  renders a different index than requested shows the rendered one).
- One-image stack: no slice controls. Reset restores the default VOI, zoom and pan.
- Change window, zoom and pan on study A, open study B: B starts at its own default VOI, zoom and pan and
  slice 1, and the status shows B's values (SR-017 AC 12).
- No network request from any control (MSW records none after load).

## Verification records

- **TS-021** (new, `verifies` SR-018; `level:unit`, `level:system`): TC-021.1 to TC-021.5 for the cases
  above. The browser cases (AC 5 and slice-index correctness on rendered pixels) are added by TASK-246.

## Verification

- Locally on Node 24.22.2, as CI (H-7): `cd frontend && npm ci && npm run lint && npm run typecheck &&
  npm test -- --run && npm run build`; budget unchanged for the initial payload. Node 20.19.0
  compatibility run of `npm test -- --run`.
- Manual on a started stack: each control on a CT multi-frame and an X-ray object, recorded in the task.
- `traceability-check` on TASK-103, TS-021, SOUP-043, RISK-003: 0 errors. `graphify update .`.

## Acceptance criteria

- [x] Window/level, zoom, pan and slice navigation work and update the image (SR-018 AC 1 to AC 4).
- [x] The slice display shows the rendered index; current window and zoom are visible; Reset works (RISK-003).
- [x] No rotate/flip/invert; no request from controls.
- [x] SOUP-043 `in_review` with a dated anomaly review; TS-021 written.

## Implementation notes (Software Developer role, 2026-11-27)

**Installed.** `@cornerstonejs/tools` exactly 5.17.2 (`npm install --save-exact`, Node 24.22.2). The lock diff holds the
`@cornerstonejs/tools` entry, its dependencies (`clipper2-ts` 2.0.1, `lodash.get` 4.4.2 deprecated, `@types/offscreencanvas`
2019.7.3), the peer types (`@types/d3-array` 3.2.1, `@types/d3-interpolate` 3.0.4, `@types/d3-color` 3.1.3) and **two
version changes that were not asked for**: `d3-array` 3.2.5 to 3.2.4 and `d3-interpolate` 3.0.2 to 3.0.1 (the exact peers of
the tools package, deduplicated under `@kitware/vtk.js`'s `d3-scale`; reported to the human). No codec entry changed
(`codec-charls` 1.2.7, `codec-openjpeg` 1.3.6, `jpeg-lossless-decoder-js` 2.2.1) and the `dcmjs` 0.52.2 override is in place.

**Built.** `tools.ts` (plain-data table: the four tools, their bindings, the zoom, window and pan steps; no Cornerstone
import), `cornerstone.ts` (still the only importer: tool group created per study and rebuilt when the primary tool changes,
`subscribe` / `ViewState` read from the viewport after each render, `setPrimaryTool`, `zoomBy`, `panBy`, `adjustWindow`,
`scrollBy`, `scrollTo`, `resetView`; every frame of a multi-frame object is a slice and is decoded and checked before
anything is drawn), `ViewerControls.tsx`, `ViewerStatus.tsx`, `Viewport.tsx` (renders status and controls once the viewport
has reported a state; arrow, page, Home and End keys on the image), `src/shims/events.ts` and `src/shims/xmlbuilder2.ts`
with the aliases in `vite.config.ts`, `vitest.config.ts` (the tools package is inlined so the real-package test can see
the mocked core), `testFixtures.ts` (`multiFrameDicomBytes`), `testViewState.ts`.

**Decisions and deviations, for the Architect and the human.**

1. *The slice shown is the image the viewport holds*, not `getCurrentImageIdIndex()` after the render event as the task
   text says: in 5.17.2 `StackViewport._setImageIdIndex` sets `currentImageIdIndex` before the image is loaded (and keeps it
   when the load fails), so it can name a slice that is not on screen. The adapter reads `getCornerstoneImage().imageId`
   and looks it up in the stack. Same intent (RISK-003), different source.
2. *The window is shown as DICOM defines it* (400 / 40 for the object's 40 / 400), through the library's `toWindowLevel` and
   `toLowHighRange`; the limits the viewport holds are 399 / 39.5 apart from it (found in the browser run).
3. *All frames are decoded before the first is shown.* The viewport's `setStack` does not reject a failed load (SOUP-038),
   so a frame that failed later, when scrolled to, would leave the previous slice on screen under a new index. The cost is
   time to first image for long multi-frame objects (TASK-246 measures SR-026 AC 3). **Open gap (closed in round 2):** the end-of-image check of
   `firstFrameComplete.ts` judged frame 1 only, so a truncated JPEG Lossless frame 2 or later is not caught (that
   decoder returns a half-black image without an error; the sample-count check does not see it). Needs a decision (extend
   the check to every frame).
4. *Window and pan have buttons too* (width and center, four arrows), so every control works from the keyboard; the
   primary-button tool is selected with three toggle buttons.
5. *`xmlbuilder2` is aliased to a throwing stub* (QA-R2-1 asked for the `events` alias, which is in place and tested): a Docker
   build of the same sources produced a viewer chunk that threw at load ("Object.defineProperty called on non-object", the
   circular CommonJS modules of `xmlbuilder2`). With the stub the `events` alias is no longer exercised by the build (nothing
   else imports `events`); it stays as requested.
6. SOUP-044 (`@kitware/vtk.js`) was **not** created: MedHub imports it nowhere and it is a peer of core and tools, covered in
   SOUP-038 and SOUP-043. SOUP-038's text still says it gets its own record in TASK-103.

**Records.** SOUP-043 (`in_review`, dated anomaly review, `relates_to` ADD-022); RISK-003 `relates_to` SOUP-043 (the only
RISK-003 edit); SOUP-038 and SOUP-039 stale text corrected (QA-R2-4) and SOUP-038's build note and change log updated for the
alias and stub; TS-021 (`in_review`, TC-021.1 to TC-021.5 and the browser run). QA-R2-3: the `0xff 0xd0` case is in
`firstFrameComplete.test.ts`.

**Results (Node 24.22.2 unless stated).** `npm ci` (lock unchanged by it), `npm test -- --run` 56 files, 646 tests passed;
Node 20.19.0: 638 passed, 8 skipped (the real-package cases); `npm run lint`, `npm run typecheck`, `npm run build` pass; Prettier
check clean on the changed files. Initial JavaScript 162.44 kB gzip (budget 165 kB; 162.38 kB before); viewer chunk 4,068 kB raw
/ 1,145 kB gzip (was 3,266 kB / 912 kB; the `@cornerstonejs/tools` modules are in this chunk only); a 2.6 MB
`computeWorker-*.js` asset is emitted and is created on demand only. Browser run: TS-021 "Verification results" and
`TASK-103-smoke-screenshots/`.

**Not done / open.** The cross-browser pass (AC 5) is TASK-246. `npm run dev` still fails to load the viewer module because a
codec package has no default export when served unbundled (seen while verifying QA-R2-1; not caused by this task). The
tools' touch bindings are asserted, not performed.

## QA review — round 1 (2026-11-27): CHANGES REQUESTED

Gates pass. Node 24.22.2: `npm ci` 0 (the lock is the same after it), 56 files and 646 tests passed, lint 0, typecheck 0,
build 0. The initial chunk is 162.44 kB gzip against a 165 kB budget. The viewer chunk is 1,144.63 kB gzip. The tools'
code is only in `ViewerPage-*.js` and its own `computeWorker-*.js`, and no `xmlbuilder2`, `@oozcitak` or `js-yaml` code
is in any asset. Node 20.19.0: 638 tests passed, 8 skipped. Prettier `--check` on the 20 changed frontend files: exit 0.
Docker build of the frontend image from a clean copy: exit 0 for both the native `arm64` and the `linux/amd64` builds. Both images contain a `ViewerPage-P10IWKkZ.js` with the same content-hash name as the local
build, and it loads in headless Firefox (static import evaluated, default export a function). Traceability on TASK-103,
TS-021, SOUP-043, SOUP-038, SOUP-039 and RISK-003: 0 errors, 6 warnings (all W5, from RISK-003 `draft` and SR-017
`in_review`). No stray `graphify-out/` under `frontend/`.

QA ran 21 mutants of the claimed controls in a scratch copy, and 18 were killed:
- slice read from `getCurrentImageIdIndex`;
- `latest` kept at purge;
- scroll with `loop: true`;
- unclamped `scrollTo` and zoom;
- Previous never disabled;
- zero-based status;
- window read from the raw limits;
- tool group not rebuilt;
- later frames not checked;
- Reset keeping the VOI;
- width below 1;
- no unsubscribe;
- slider off by one;
- End scrolling by one;
- no superseded check in the frame loop;
- status shown before a render;
- page `key` removed.

Three survived: QA-R1-2, QA-R1-3, and not adding frame ids to `addedImageIds`. The last one is equivalent because
`purgeCache` and `clearCacheData` still empty those entries.

- **QA-R1-1 HIGH: a truncated frame other than the one checked is shown as a partial image with no message (RISK-003,
  SR-017 AC 5).**
  - Locations: `frontend/src/modules/dicom-viewer/firstFrameComplete.ts:23-40`, `ViewerPage.tsx:81` and
    `cornerstone.ts:254-264`.
  - Since this task, every frame of a multi-frame object is a slice. The end-of-image check still judges a single
    codestream, and `assertComplete` only counts samples. The lossless JPEG decoder returns a full-size, partly black
    frame for a truncated stream.
  - The check also does not judge frame 1 when the basic offset table is empty, which DICOM allows and which is common
    for multi-frame objects. In that case `readEncapsulatedPixelData` (deprecated) joins every fragment, so the check
    reads the end of the last frame.
  - QA probe with a 2-frame `.4.70` object and an empty table:
    - frame 1 complete, frame 2 truncated: `false` (refused);
    - frame 1 truncated, frame 2 complete: `true` (shown).
  - So the first slice drawn can be partial, and with a table, any slice after the first can be.
  - Fix:
    1. Check every frame `0..NumberOfFrames-1` with the boundaries the loader itself uses
       (`dicom-image-loader` `getEncapsulatedImageFrame.js`): a non-empty table → `readEncapsulatedImageFrame(i)`;
       fragment count ≠ frame count → `createJPEGBasicOffsetTable`, then `readEncapsulatedImageFrame(i, table)`;
       otherwise fragment `i`. Refuse the object when any frame lacks its end marker.
    2. Add tests for frame 1 truncated with an empty table, frame 2 truncated with an empty table and with a table,
       and fragmented frames.
    3. Update TS-021 (fault handling) and TS-020.
  - The RISK-003 control row ("first-frame end-of-image check") must be reworded by the Architect.
  - The empty-table frame-1 case is a defect of the approved TASK-102 code (commit 7d8ffb4), so it also needs a PRB
    (`problem-report-resolution`) that this fix resolves.
- **QA-R1-2 MEDIUM: the selected tool that the adapter publishes is untested.** `cornerstone.ts:136` (`primaryTool =
  primary`). Removing that line passes every test, and the toggle then shows "Window/level" while the pan tool is bound.
  TC-021.1 claims the display follows the viewport, but the component test feeds a mocked state. Fix: in
  `cornerstone.test.ts`, show a study, subscribe, call `setPrimaryTool("pan")` and assert that the listener receives
  `primaryTool: "pan"`, then that a purge resets it to `windowLevel`.
- **QA-R1-3 LOW: `setState(null)` in `Viewport.tsx:43` has no test of its own.** Removing it passes every test. The
  developer's negative control showed the same thing for the `key` and `setState(null)` together. Also, the test
  `ignores other keys, and unsubscribes and purges on unmount` (`ViewerPage.test.tsx`) never asserts `purge`. Fix: add
  a `Viewport` test that renders with bytes A, reports a state, re-renders with bytes B before any report, and asserts
  that "Image state" is absent. Add `expect(purge).toHaveBeenCalled()` to the unmount test.
- **QA-R1-4 LOW: stale SOUP-044 sentence (QA-R2-4 of TASK-102 not fully closed).** `docs/soup/SOUP-038-cornerstonejs-core.md:63`
  still says vtk.js "gets its own record, SOUP-044, in TASK-103". Fix: state that vtk.js stays covered in SOUP-038 and
  SOUP-043, and that SOUP-044 was not created.
- **QA-R1-5 LOW: TS-021 TC-021.5 cites SR-016 AC 3 without a link.** `docs/design-outputs/tests-specifications/TS-021-*.md`.
  Fix: either add `verifies` SR-016 and name it in Scope, or drop SR-016 from the Verifies cell, since TS-020 already
  verifies it. The `verifies` SR-017 link is correct (TC-021.4).

**Judgement of the deviations and open items.**
- Accepted:
  - Slice read from the drawn image: `StackViewport._setImageIdIndex` sets `currentImageIdIndex` before
    `_loadAndDisplayImage` (5.17.2, `StackViewport.js:1738-1745`). The Behaviour bullet of this task should say so
    when it is next edited.
  - Window shown in DICOM terms: core `toWindowLevel` is `(high-low)+1`, `(low+high+1)/2`.
  - All frames decoded before the first draw: the decode cost goes to TASK-246 (SR-026 AC 3).
  - `xmlbuilder2` stub: the bundle only imports `create`, and the Docker-built chunk loads. The `events` alias is kept
    and tested.
  - No SOUP-044.
  - The `d3-array` and `d3-interpolate` patch downgrades: exact peers, recorded in SOUP-043 and SOUP-038, no advisory,
    and no codec entry changed. The human has them.
  - Chunk growth and the 2.6 MB `computeWorker`: both are lazy, and the initial budget is unchanged.
- Open item 1 blocks this task (QA-R1-1).
- Open item 2 (`npm run dev` and `codec-libjpeg-turbo-8bit`) is pre-existing and does not block. The codec's lock entry,
  `optimizeDeps.exclude` and Vite are identical at 7d8ffb4. There, the `events` failure came first and hid it. This was
  inferred from the unchanged inputs; the dev server was not run on 7d8ffb4. It affects dev only and is a PRB candidate
  for the Architect.
- Open item 3 is QA-R1-4 and QA-R1-5.

TS-021 stays `in_review`, and SOUP-043, SOUP-038 and SOUP-039 stay `in_review` for the human.

## Round 2 (Software Developer role, 2026-11-27)

QA round 1 (CHANGES REQUESTED) answered; CR-010 and PRB-099 linked.

- **QA-R1-1 (HIGH, CR-010):** `firstFrameComplete.ts` is now `everyFrameComplete.ts` (`everyFrameIsComplete`). It checks every
  frame `0..NumberOfFrames-1` of the four codestream syntaxes with the loader's own boundaries (non-empty table:
  `readEncapsulatedImageFrame(i)`; fragment count not equal to the frame count: `createJPEGBasicOffsetTable` then
  `readEncapsulatedImageFrame(i, table)`; else fragment `i`, cut from the byte array); the deprecated
  `readEncapsulatedPixelData` is gone; any frame without its end marker, or that cannot be cut, refuses the object. New
  fixture `encapsulatedFramesBytes`; 23 cases: frame 1, frame 2 and a middle frame truncated, each with an empty table and
  with one; frames in several fragments (complete, last fragment truncated); odd-length frames with the padding byte.
  Negative controls: back to `readEncapsulatedPixelData` on frame 0 fails 5 cases (empty-table frame 1, later frames);
  checking frame 1 only fails 6; ignoring the fragmented-frame rule fails the fragmented case.
- **QA-R1-2:** `cornerstone.test.ts` case publishes `pan` and `zoom` and shows `windowLevel` after a purge and a new study;
  removing `primaryTool = primary` fails it. (Removing the reset in `purge` alone does not fail it: `showStudy` sets the
  default again; both stay.)
- **QA-R1-3:** `ViewerPage.test.tsx` renders `Viewport` with bytes A, reports a state, rerenders with bytes B and asserts
  no "Image state" and no toolbar (fails without `setState(null)`); the unmount case asserts `purge`.
- **QA-R1-4, QA-R1-5, Behaviour bullet:** SOUP-038 sentence corrected; TC-021.5 cites SR-017 AC 11 only; the slice bullet
  says the slice is read from the drawn image. TS-020 is 1.2 `in_review` and TS-021 is 1.1.
- **Gates (Node 24.22.2):** tests 56 files, 662 passed; lint and typecheck clean; build passes, initial JavaScript 162.44 kB
  gzip (budget 165 kB), viewer chunk 4,069 kB raw / 1,145 kB gzip; Prettier clean on the changed files. Node 20.19.0: 654
  passed, 8 skipped (real-package cases).
- **Browser (scratch stack, torn down):** a 2-frame `.4.70` object with an empty offset table: frame 1 cut and frame 2 cut each
  show "The image could not be decoded" (screenshots 17, 18); the complete object shows slice 1 of 2 and 2 of 2 (19, 20).

## QA review — round 2 (2026-11-28): APPROVED

QA-R1-1 to QA-R1-5 are verified fixed, and CR-010 is implemented within its scope.

**Gates**
- Node 24.22.2: `npm ci` 0 with the lock unchanged (md5 equal), 56 files and 662 tests passed, lint 0, typecheck 0,
  build 0. The initial chunk is 162.44 kB gzip against a 165 kB budget, and no `xmlbuilder2` or `@oozcitak` code is in
  any asset.
- Node 20.19.0: 654 tests passed, 8 skipped.
- Prettier `--check` on the 22 changed frontend files: exit 0.
- Docker build of the frontend image (`linux/amd64`) from a clean copy: exit 0. The image's `ViewerPage-DCpbnnM0.js` has the same content-hash name as the local build and loads in headless
  Firefox (the module evaluates and its default export is a function).
- Traceability on TASK-103, TS-020, TS-021, SOUP-043, SOUP-038, RISK-003, PRB-099 and CR-010: 0 errors, 6 warnings.
  All six are W5 against RISK-003 `draft` and SR-017 `in_review`, as in round 1. After this approval there are
  8: two more W5, TASK-103 → RISK-003 `draft` and TASK-243 `draft`, the same pattern as TASK-102.
- No stray `graphify-out/` under `frontend/`.

**QA-R1-1 / CR-010**
- `everyFrameComplete.ts` cuts frames as `getEncapsulatedImageFrame.js` does:
  - with a table: `readEncapsulatedImageFrame(i)`;
  - when the fragment count differs from the frame count: `createJPEGBasicOffsetTable`;
  - otherwise: fragment `i`, at `dataOffset + 8 + offset + 8`, the same offset as the loader's empty-table path.
- `readEncapsulatedPixelData` is no longer used.
- QA's own fixture (independent of `encapsulatedFramesBytes`), 2-frame `.4.70` with an empty table:
  - both frames complete: `true`;
  - frame 2 truncated: `false`;
  - frame 1 truncated: `false` (it was `true` in round 1);
  - with a table, frame 1 truncated: `false`;
  - declares 3 frames but holds 2: `false`.
- Two inputs give `true`: declaring 1 frame with frame 2 truncated, and a non-numeric NumberOfFrames. In both, the
  loader and the adapter also treat the object as one frame, so the truncated frame is never shown.
- Screenshots 17 to 20 match the CR's browser verification.

**QA-R1-2 to QA-R1-5**
- QA-R1-2: the `primaryTool` mutant is now killed.
- QA-R1-3: the `setState(null)` mutant is now killed, and the unmount test asserts `purge`.
- QA-R1-4: the SOUP-038 sentence is corrected.
- QA-R1-5: TC-021.5 no longer cites SR-016.

**Mutants (scratch copy): 18 run, 17 killed**
- Killed in the check:
  - the deprecated whole-pixel read;
  - frame 0 only;
  - no padding allowance;
  - fragment offset −8;
  - no fragmented-frame rule;
  - `catch` returning true;
  - frame count taken from the fragments;
  - table path ignored;
  - page skipping the check.
- Killed among the round 1 mutants re-run: `setState(null)`, `primaryTool`, slice from `getCurrentImageIdIndex`,
  `latest` kept, later frames unchecked, no unsubscribe, no purge on unmount, page `key`.
- Survived: checking only the last byte (`0xd9`) and not the `0xff` before it. That is QA-R2-1 below.

**Carried (not blocking)**
- **QA-R2-1 LOW: the end-marker first byte is untested.** In `everyFrameComplete.test.ts`, `frame[end - 2] === 0xff` can
  be removed without failing any test. This is the same survivor as in TASK-102 round 2. A truncated stream whose last
  byte happens to be `0xd9` would pass. Fix: add `[...body, 0x12, 0xd9]` to the truncated cases.
- PRB-099 can move to `resolved` once its Resolution section is written (by the Architect or Developer, per
  `problem-report-resolution`). The fix is in the working tree and verified here. CR-010 carries the `resolves` link.
  The human closes CR-010 in MedTrace after the merge.
- PRB-100 (dev server) is open separately and does not block.

## Version history

- 1.0 (2026-07-07) — Draft (phase 8 plan).
- 1.1 (2026-11-27) — Rewritten for today's code at the #29 Plan stage (Software Architect role): stack-only
  tools via the adapter (ADR-0025), rendered-index slice display, visible window/zoom and Reset, no flip or
  rotate; SOUP-043 named; TS-021 named; cross-browser evidence moved to TASK-246 (TASK-111 still covers
  the per-release pass); `mitigates` RISK-003, RISK-010 added; per-task branch replaced. Stays `draft`.
- 1.2 (2026-11-27) — Plan-stage decisions: SR-017 AC 12 viewport-state part and its A-then-B test added
  (H-1); exact 5.17.2 pin (H-6); Node 24.22.2 locally with a Node 20 compatibility run (H-7). Stays
  `draft`.
- 1.3 (2026-11-27) — Plan gate follow-up (Software Architect role): ADR-0025 accepted; the pin is stated
  as confirmed: `@cornerstonejs/tools` and the other 5.x framework packages exactly 5.17.2, the codec
  packages exactly at TASK-102's lock-resolved versions, unchanged by this install. Stays `draft`.
- 1.4 (2026-11-27) — Implemented (Software Developer role): controls, status and tool group built, SOUP-043 and TS-021
  written, QA-R2-1, QA-R2-3 and QA-R2-4 of TASK-102 folded in; the implementation notes record the deviations. `in_review`;
  QA approves.
- 1.5 (2026-11-27) — QA review round 1 (QA Engineer role): CHANGES REQUESTED, status back to `draft`. QA-R1-1 (HIGH,
  truncated frames other than the one checked shown as a partial image; empty-offset-table frame 1 too, PRB needed),
  QA-R1-2 (MEDIUM), QA-R1-3 to QA-R1-5 (LOW).
- 1.6 (2026-11-27) — Round 2 (Software Developer role): QA-R1-1 to QA-R1-5 fixed, CR-010 and PRB-099 linked; `in_review`;
  QA approves.
- 1.6 (2026-11-28) — QA review round 2 (QA Engineer role): `approved` (status, acceptance-criteria checkboxes and the QA
  review section; implementation unchanged). TS-020 1.2 and TS-021 1.1 approved; SOUP-043, SOUP-038 and SOUP-039 stay
  `in_review` for the human. QA-R2-1 (LOW) carried.
