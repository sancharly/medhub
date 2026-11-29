---
id: TS-021
type: test-specification
title: DICOM viewer controls and viewport state verification (frontend)
status: approved
version: "1.4"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-11-29"
approved_by: Carlos Santiago Liceras
approved_on: "2026-11-29"
approved_digest: d376f9cf179de557bb8d48f217ced3595e4161b387450e8fa35f27d38ec32287
approval_note: self-approved
links:
  - target: SR-018
    relation: verifies
  - target: SR-017
    relation: verifies
tags:
  - level:unit
  - level:system
  - class:B
  - issue:29
  - phase:8-frontend-module-system-dicom
---

# TS-021 — DICOM viewer controls and viewport state verification (frontend)

## Scope

Software requirements covered, as built by TASK-103: SR-018 AC 1 (window level and contrast), AC 2 (zoom), AC 3 (pan)
and AC 4 (slice navigation; the index shown is the slice rendered); and the viewport-state part of SR-017 AC 12 (no
window and level, zoom, pan or slice index of a previously opened study is shown; a study starts from its own initial
state). SR-018 AC 5 (the same behaviour in the supported browsers) is covered by TC-021.7 (TASK-246: Chromium, Firefox and
WebKit through Playwright; Safari by a manual protocol, passed 2026-11-29; Edge by the same protocol, pending), and the slice index on the rendered pixels
of AC 4 by TC-021.6 (TASK-246). Risks controlled: RISK-003 (the controls cannot misrepresent the image: the slice, the window and the zoom
on screen are read from the viewport after it rendered, a Reset is always visible, no rotate, flip or invert tool) and
RISK-010 (SOUP-043 reviewed). Software item under test: SI-MOD-DICOM-FE `U-DICOMFE-Controls` (ADD-022), in
`frontend/src/modules/dicom-viewer/` (`cornerstone.ts`, `tools.ts`, `ViewerControls.tsx`, `ViewerStatus.tsx`,
`Viewport.tsx`). Levels: unit (TC-021.1 to TC-021.5; the adapter is mocked in the component tests, and
`cornerstone.realTools.test.ts` runs the real `@cornerstonejs/tools`) and system (the started-stack browser run in
"Verification results"; TC-021.6 and TC-021.7 are the per-browser cases of TASK-246).

## Preconditions and environment

Frontend on Node 24.22.2 (CI, decision H-7) with the dependencies of `frontend/package-lock.json`: the
`@cornerstonejs/*` 5.x packages exactly 5.17.2 (SOUP-038 to SOUP-041 and SOUP-043 for `@cornerstonejs/tools`),
`dicom-parser` 1.8.21 (SOUP-042) and the codecs SOUP-045 to SOUP-047. Vitest with jsdom and MSW
(`npm test -- --run`). **`cornerstone.ts` is the only file that imports `@cornerstonejs/*`** (ADR-0025 decision 9,
`adapterBoundary.test.ts`): `ViewerControls.test.tsx`, `ViewerStatus.test.tsx` and `ViewerPage.test.tsx` replace
`./cornerstone` with mocks; `cornerstone.test.ts` replaces the Cornerstone packages and runs the real adapter
against them; **`cornerstone.realTools.test.ts` runs the real adapter against the real `@cornerstonejs/tools`,
`@cornerstonejs/metadata` and core conversion functions**, replacing only what needs WebGL or a Web Worker (the
viewport and the image decode), and skips itself on Node < 24 (the Node 20.19.0 compatibility run), as
`cornerstone.realLoader.test.ts` does. The unit tests therefore show the call sequence, the bindings, the state read
from the viewport and the display, **not rendered pixels**: that evidence comes from the browser run below and from
TASK-246. The system level is a scratch Compose project (backend, workers, PostgreSQL, Redis, object store, the
frontend image and the TLS reverse proxy, all built from the branch), accounts and a clinical entry created through the
API, and Chromium (the Browser pane) at `https://localhost:<port>`. Fixtures were generated for the run (synthetic, not
downloaded): `ct_multiframe.dcm`, an 8-frame 256 x 256, 16-bit CT in Explicit VR Little Endian (Rescale Intercept
-1024, window 40 / 400; frame `k` shows `k` lit blocks along the top edge and a disc that moves one step per frame, so
the slice is readable on the pixels), `dx_explicit_le.dcm` (X-ray, 12 bit), `mr_explicit_le.dcm` (window 600 / 1200)
and `ct_multiframe_short.dcm` (declares 8 frames, holds fewer). Test objects of the unit tests are built by
`frontend/src/modules/dicom-viewer/testFixtures.ts` (`multiFrameDicomBytes` is a complete Part 10 object, as the
loader's own reader requires).

## Test cases

| ID | Verifies | Automated test reference | Expected result | Pass criteria |
|---|---|---|---|---|
| TC-021.1 | SR-018 AC 1, AC 2, AC 3 | `ViewerControls.test.tsx`: `selects the tool of the primary mouse button and of one finger`, `shows the tool the viewport reports as selected, not the one last clicked`, `does not deselect the selected tool when it is clicked again`, `changes the window width and center in both directions`, `zooms in and out`, `pans in the four directions`, `works from the keyboard alone`; `cornerstone.test.ts` (`tool group`): `registers exactly window/level, pan, zoom and stack scroll: no rotate, flip, invert or measurement`, `binds window/level to the primary button and one finger, pan to the middle button, zoom to the right button, Ctrl+wheel and two fingers, scroll to the wheel`, `moves the primary button and one finger to the selected tool, rebuilding the group`, `destroys the tool group on purge`, `publishes the selected primary tool, and a purge resets it to window/level`; (`controls reach the viewport`): `zooms by one step in or out around the center, within the limits`, `moves the window width and center by a tenth of the width; the width stays at 1 or more`, `pans by a tenth of the viewport in the direction named`, `does nothing, and throws nothing, before a study is shown and after the purge`; `cornerstone.realTools.test.ts`: `holds exactly window/level, pan, zoom and stack scroll, with the zoom limits`, `activates the tools with the bindings of tools.ts`, `moves the primary button to the selected tool without keeping its old bindings`, `removes the tool group when the study is purged`, `converts between a window and the viewport's limits as DICOM does` | Each button calls the adapter with its tool and direction (window width and center +/-, zoom in and out, pan left, right, up and down, primary tool window/level, pan or zoom) and works from the keyboard. The real tool group holds exactly `WindowLevel`, `Pan`, `Zoom` and `StackScroll`; the primary button and one finger are bound to the selected one of the first three, the middle button to pan, the secondary button, Ctrl with the wheel and two fingers to zoom, the wheel to scroll; selecting another primary tool leaves no binding of the old one (Cornerstone adds bindings to old ones, so the group is rebuilt); the group is destroyed with the study; the window shown for a 400 / 40 window is 400 / 40 (the library's conversion), and the buttons set the window through it | Every listed test passes. Negative controls (2026-11-27): not rebuilding the tool group on a primary tool change fails the real-tools case (the old tool stays `Active`); the first build, which showed the viewport's limits as width and center, read 399 / 39.5 for a 400 / 40 window in the browser run (fixed; not a mutation run) |
| TC-021.2 | SR-018 AC 4; RISK-003 | `ViewerStatus.test.tsx` (all); `ViewerControls.test.tsx`: `moves to the next and the previous slice`, `stops at the first and the last slice: no previous at 1, no next at n`, `goes to the slice of the slider, with the keyboard, zero-based for the adapter`, `shows the slice the viewport reports on the slider, not the slice that was asked for`; `ViewerPage.test.tsx`: `moves between slices with the arrow, page, Home and End keys on the image`, `ignores other keys, and unsubscribes and purges on unmount`; `cornerstone.test.ts` (`view state`): `reports the window, zoom and slice of the image that was drawn after each render`, `reads the window as DICOM defines it`, `takes the slice from the drawn image, not from the slice that was requested`, `reports nothing before an image is drawn`, `gives a late subscriber the latest state at once`; (`controls reach the viewport`): `scrolls by one slice without wrapping, and goes to a slice limited to the stack`; (`multi-frame objects`): `builds the stack from the frames, all decoded before anything is drawn`, `refuses the whole object, drawing nothing, when a later frame is incomplete`, `stops decoding frames, and keeps nothing, when the study is purged meanwhile`, `removes the frames of a purged study from the cache and leaves a later study's alone`; `cornerstone.realTools.test.ts`: `makes each frame of a multi-frame object a slice, from the loader's own metadata`, `makes a one-frame object a stack of one`; `everyFrameComplete.test.ts` (`multi-frame objects`): complete frames accepted, and a truncated first, second or middle frame refused, each with an empty offset table and with one, and for frames in several fragments (JPEG Lossless .4.70, JPEG-LS .4.80) | Next, previous, the slider, the arrow, page, Home and End keys change the requested slice, limited to the first and the last (no wrap; Previous is disabled at 1 and Next at n). The "Slice i of n" display, the slider and the window and zoom values are taken from the viewport after it rendered, from the image it holds (not from `getCurrentImageIdIndex`, which names the requested slice before it is loaded): a viewport that has drawn slice 1 after slice 3 was requested shows 1. Each frame of a multi-frame object is a slice, counted from the loader's naturalized metadata; every frame is decoded and checked before anything is drawn, and an object with an incomplete frame is refused as a whole. Before the object reaches the loader, the end-of-image marker of every frame is checked, with the frame boundaries of the loader (offset table; else the boundaries found in the JPEG streams when fragments are not one per frame; else fragment i) | Every listed test passes. Negative controls (2026-11-27): reading the slice from the requested index fails `reports the window, zoom and slice ...` and `takes the slice from the drawn image`; counting the frames from the loader's data set cache instead of its metadata (what the first build did, and showed "1 of 1" for 8 frames in the browser run) fails the real-package case with a stack of one; checking frame 1 only fails the second-frame and middle-frame cases (6 failures); ignoring the loader's rule for fragmented frames fails the fragmented case |
| TC-021.3 | SR-018 AC 1 to AC 4; RISK-003 | `ViewerControls.test.tsx`: `has no slice controls for a one-image stack`, `resets with the Reset button`, `has no rotate, flip, invert or measurement control`; `cornerstone.test.ts`: `restores the default window, zoom and pan with Reset` | A one-image stack shows no previous, next or slider, and a Reset button, the window, the zoom and "Slice 1 of 1" stay; Reset calls the viewport's property reset (the default window of the displayed object) and camera reset (fitted zoom, centered pan); there is no rotate, flip, invert or measurement control or tool | Every listed test passes |
| TC-021.4 | SR-017 AC 12 (viewport state: window and level, zoom, pan, slice index) | `ViewerPage.test.tsx`: `shows no window, zoom, pan tool or slice of study A once study B is opened, then B's own`; `cornerstone.test.ts`: `forgets the state of a study at the purge, so the next study starts from its own`; `ViewerPage.test.tsx`: `shows no status of the previous bytes when the same viewport gets new bytes`, `ignores other keys, and unsubscribes and purges on unmount` | After study A is changed (window 123 / -45, zoom 3, slice 7 of 9, the pan tool selected) and study B is opened, no status and no control of A is shown while B has rendered nothing; B then shows its own 400 / 40, 1.00x, "1 of 1", the window/level tool selected; the adapter forgets the state at the purge, ignores the render events of the old element and gives a new subscriber nothing until the new viewport renders | Every listed test passes. Negative control (2026-11-27): not clearing the adapter's latest state at the purge fails the adapter case. The page case is covered twice over (the study component is keyed by the attachment and unmounts while the next study loads, and the viewport clears its state when its bytes change): removing both the `key` and the `setState(null)` leaves it passing and fails only the older `carries no error of the previous study` case of TS-020, so the page case does not by itself prove either layer; the new-bytes case (a viewport that is not remounted) fails without `setState(null)` |
| TC-021.5 | SR-017 AC 11 (no request after the study is loaded; SR-016 AC 3 is verified by TS-020) | `ViewerControls.test.tsx`: `sends no request from any control`; `ViewerPage.test.tsx`: `requests only GET .../modules/dicom-viewer/studies/<id>, without frame, and shows the viewport` | MSW records no request while every enabled control is clicked and the slider is moved; the only request of a viewer session is the one module endpoint | The recorded list is empty for the controls and equals the one request for the page |
| TC-021.6 | SR-018 AC 4 (the index shown is the slice drawn, read on the rendered pixels); SR-017 AC 3, AC 12 (per slice); RISK-003 | `frontend/tests/e2e/series.pw.ts`: `20-slice series: slice index, marker and identity on the rendered pixels (TC-021.6)` (verify build; Chromium, Firefox, WebKit) and `ct150 uploaded shuffled: order, per-slice markers and identity on all 150 slices (TC-021.6, QA-R1-7 of TASK-243)` (production build; the same three); objects from `frontend/tests/dicom-reference/generate.py series` (`series20` committed under `fixtures/`; the 150-slice 512 x 512 CT generated for the run) | One CT slice per object, uploaded through the API in a random order with Instance Numbers not in position order; slice `i` (position `5 (i - 1)` mm) carries `i` as eight bright or dark cells (bits, most significant first) and a Laterality that is L for odd `i`, R for even. With Home then Page Down, for every `i` from 1 to `n`: the image state reads "Slice i of n", the eight cells read from the viewer canvas decode to `i`, and the identity panel's Laterality follows the slice drawn. No notice for this set; `n` of `n` slices load | 20 of 20 and 150 of 150 slices correct in each of the three engines; the two readings of the 20-slice test (the hook's world-to-canvas mapping and the page's fit-and-centre mapping) agree on every slice; no notice, no CSP violation |
| TC-021.7 | SR-018 AC 5 (the same behaviour in the supported browsers), AC 1 to AC 4; RISK-003 | `frontend/tests/e2e/controls.pw.ts` (Chromium, Firefox, WebKit, production build); `frontend/tests/e2e/csp.pw.ts` (the controls and a mouse drag under the shipped Content-Security-Policy); `frontend/tests/dicom-reference/manual-safari-edge-protocol.md` (Safari and Edge, manual) | On the CT reference object: Width + gives window width 440 and Center + gives center 84, Zoom + twice gives 1.56x, each changing the canvas; Pan changes it; Reset gives 400 / 40 / 1.00x and the initial canvas. On the 20-slice series: Next, Previous, End and the Left arrow read 2, 1, 20, 19. The readings are equal in the three engines and equal to the Chromium readings recorded in "Verification results" (TASK-103). Safari and Edge: the protocol's checks 1 to 8 | The three automated engines: all readings equal; no CSP violation. Safari: **passed** 2026-11-29 (manual). Edge: **pending** (the human or QA owner records the protocol's table) |

## Acceptance criteria (class B unit level, §5.5.3)

- Interfaces: `cornerstone.ts` is the only importer of `@cornerstonejs/*` (`adapterBoundary.test.ts`);
  `tools.ts` is plain data (no import of the library); the controls call only the adapter's functions and read
  only the `ViewState` it publishes.
- Fault handling: a frame that decodes incompletely, or whose codestream lacks its end marker (every frame is checked, none is skipped), refuses the whole object before anything is drawn; a
  control used before a study is shown, or after its purge, does nothing and throws nothing; a failed slice load
  leaves the status on the slice that is drawn.
- Resource handling: the tool group is destroyed with the study; every frame's cached image, the metadata of the
  object and its file are discarded at the purge, and a superseded load discards only its own frames; the view
  state is forgotten at the purge.

## Verification results

**Unit level, executed 2026-11-27 (TASK-103, Software Developer role).** Node 24.22.2 (npm 11.19.1), `npm ci` then
`npm test -- --run`: 56 files, 662 tests passed (round 2; 646 in round 1); Node 20.19.0: 654 passed and 8 skipped (the real-package cases of
`cornerstone.realLoader.test.ts` and `cornerstone.realTools.test.ts`, which need Node >= 22.13). `npm run lint`,
`npm run typecheck` and `npm run build` pass on Node 24.22.2; the initial JavaScript is 162.44 kB gzip against the
165 kB budget (162.38 kB before this task), and the viewer chunk holds the tools (4,069 kB raw, 1,145 kB gzip; the
`@cornerstonejs/tools` modules are in no other chunk). The viewer's own files: `ViewerControls.test.tsx` 15,
`ViewerStatus.test.tsx` 3, `ViewerPage.test.tsx` 28, `cornerstone.test.ts` 37, `cornerstone.realTools.test.ts` 7,
`everyFrameComplete.test.ts` 23, `tests/viteConfig.test.ts` 4. The negative controls named in the table were run by
changing the source and restoring it.

**System level, executed 2026-11-27, started stack, Chromium (the Browser pane), 1280 x 900.** Screenshots are in
`docs/design-outputs/tasks/TASK-103-smoke-screenshots/`. The status line read from the page is quoted.

| Case | Result | Screenshot |
|---|---|---|
| CT multi-frame opened | "Window width 400, center 40, Zoom 1.00x, Slice 1 of 8" (the object's own 40 / 400), one marker block | 01 |
| Buttons: widen window, raise center, zoom in twice | 440 / 84, 1.56x; the image brighter in the body and magnified about its center | 02 |
| Buttons: pan left twice, pan down | the image moved left and down by a tenth of the viewport each; window and zoom unchanged | 03 |
| Reset | 400 / 40, 1.00x, image centered; the slice stays where it was | (status) |
| Window/level tool, primary drag right and up | 784 / -120 (wider, lower); the image visibly flatter | 04 |
| Zoom tool, primary drag up | 0.52x (drag up zooms out; drag down zooms in, as the library does it) | 05 |
| Pan tool, primary drag | the image followed the drag; window unchanged | 06 |
| Middle-button drag with the window/level tool selected (synthetic mouse events) | the image panned; the window unchanged | 11 |
| Right-button drag (synthetic mouse events) | 1.15x down, 1.09x up: zoom | (status) |
| Ctrl and wheel (synthetic wheel events) | 0.96x up, 1.04x down; the slice unchanged | (status) |
| Next, Next | "Slice 3 of 8" with three marker blocks and the disc two steps along | 07 |
| End, then Right arrow | "Slice 8 of 8", eight blocks, Next disabled; Right arrow at 8 stays at 8 | 08 |
| Home, Left arrow, Down arrow three times | 1 of 8 (Previous disabled, Left at 1 stays), then "Slice 4 of 8", four blocks | 09 |
| Wheel down, wheel up on the image | 5 of 8, then 4 of 8 | (status) |
| Slider clicked | "Slice 7 of 8", seven blocks | 10 |
| Study A changed (pan tool, window 440, zoom 1.56x, slice 5 of 8, panned), opened B (MR, 600 / 1200) in the page | no status for about 0.8 s, then "Window width 1200, center 600, Zoom 1.00x, Slice 1 of 1", the window/level tool selected, image centered, no slice controls; no value of A shown at any of ten samples 200 ms apart | 12, 13 |
| A opened again | "400 / 40, 1.00x, Slice 1 of 8", window/level tool selected | 14 |
| Object that declares 8 frames and holds fewer | "The image could not be decoded", no image | 15 |
| X-ray (12 bit) with the buttons: zoom in twice, widen, lower the center, pan right and up | "Window width 4505.6, center 1597.4, Zoom 1.56x, Slice 1 of 1", no slice controls | 16 |
| Round 2 (QA-R1-1, CR-010): 2-frame JPEG Lossless (.4.70) object, empty offset table, frame 1 cut short | "The image could not be decoded", no image | 17 |
| The same, frame 2 cut short | "The image could not be decoded", no image | 18 |
| The same, both frames complete | renders; "Slice 1 of 2", then "Slice 2 of 2" with Next | 19, 20 |
| Requests after the study loaded | none from any control: the only requests of the session were the module endpoint's, one per study opened | (Resource Timing list) |

**Found by the browser run, fixed in TASK-103 (the unit tests cannot see these).**
(1) A multi-frame object showed "1 of 1": the frame count was read from the loader's data set cache, which the 5.x
`dicomfile:` loader leaves empty (it parses into naturalized metadata); it is now read from the metadata, and a real-package
test covers it. (2) The window read 399 / 39.5 for an object with a 40 / 400 window: Cornerstone holds the DICOM window as
lower and upper limits shifted by half a unit; the display and the window buttons now use the library's own conversion
(`windowLevel.toWindowLevel` and `toLowHighRange`). (3) The viewer chunk failed to load in one Docker build of the same
sources ("Object.defineProperty called on non-object": the circular CommonJS modules of `xmlbuilder2`, ordered differently by
the bundler), while another build loaded; `xmlbuilder2` is now aliased to a stub (`vite.config.ts`), which also took
`js-yaml` and `@oozcitak/*` out of the bundle (SOUP-038). (4) QA-R2-1 of TASK-102 reproduced and fixed: with the `events`
Rollup plugin of TASK-102, `npm run dev` throws "Class extends value undefined" when the Cornerstone packages are loaded; with
the alias they evaluate (dev server, `.vite/deps` modules of core, tools and metadata imported in Chromium).

**Not detectable or not executed, stated.** The window drag on an X-ray object (the upstream issue cornerstone3D #2623 reports
runaway window values for high dynamic range stack images; recorded in SOUP-043), touch gestures (the two-finger and one-finger
bindings are asserted on the real tool group, not performed), and the right-button, middle-button and Ctrl-wheel events were
synthetic. `npm run dev` still cannot load the viewer module for a different reason found by the same run (the codec package
`libjpegturbowasm_decode.js` has no default export when served unbundled: not part of this task; reported). The
cross-browser pass (SR-018 AC 5), the reference-image cases and the execution under a Content-Security-Policy are TASK-246 and
TASK-247.

**System level, executed 2026-11-29 (TASK-246, Software Developer role), started stack, Chromium 159.0.8154.6, Firefox 159.0 and
WebKit 27.2 (Playwright 1.65.1, macOS 26.6 on arm64, headless).** A scratch Compose project (`t246`:
backend, workers, PostgreSQL, Redis, object store, the frontend image and the TLS reverse proxy with the SPA Content-Security-Policy,
all from the branch) beside the dev stack, torn down afterwards with its volumes and images. Accounts (a system administrator, a
doctor and a patient, generated passwords kept in a scratch file), the group, the module, the consent, the clinical entries and the
uploads were made through the API; the objects are synthetic phantoms generated by `frontend/tests/dicom-reference/generate.py`,
nothing downloaded and no patient data. The specs are `frontend/tests/e2e/*.pw.ts`; the production build ran the 150-slice and the
controls tests, a build made with `vite build --mode verify` (the read-only hook, absent from `dist/`, asserted by
`frontend/tests/dicom-reference/check-dist.mjs`) ran the 20-slice test. Screenshots are in
`docs/design-outputs/tasks/TASK-246-verification-screenshots/`.

| Case | Result (Chromium, Firefox, WebKit alike unless stated) |
|---|---|
| TC-021.6, 20-slice series, objects uploaded in a random order, Instance Numbers shuffled, opened at an arbitrary slice | Slice i of 20 for i = 1 to 20: the cell marker read from the canvas through the hook and through the page both decode to i, the Laterality follows (L odd, R even), no notice, no CSP violation. 3 of 3 pass |
| TC-021.6, 150-slice 512 x 512 CT, one object per slice, uploaded shuffled (see TS-020 TC-020.12 for the timing of the same upload), opened at slice 75 | "Slice 75 of 150" first; all 150 loaded; Home, then Page Down 149 times: for every i from 1 to 150 the state reads "Slice i of 150", the marker equals i, the Laterality matches; no notice; 150 of 150 slices correct in each engine (slowest step 127 ms) |
| TC-021.7, CT reference: Width +, Center +, Zoom + twice, Pan left and down, Reset | 400 / 40 / 1.00x, then 440 / 40, 440 / 84, 1.56x; every step changes the canvas, Reset restores the initial canvas hash; the readings are the same three times and equal Chromium's of TASK-103 |
| TC-021.7, 20-slice series: Home, Next, Previous, End, Left arrow | 1, 2, 1, 20, 19 |
| TC-021.7, controls and a mouse drag under the shipped policy (`csp.pw.ts`) | no `securitypolicyviolation` event; with `img-src 'self'` (no `blob:`) the same test fails in each engine with `img-src blob` (the tool cursor), so the test detects a violation |
| TC-021.7, Safari (manual) | **Passed** 2026-11-29, tester Carlos Santiago Liceras, Safari 26.6.2 on macOS 26.6.2 (25G83): protocol checks 6 (series order, cell marker, Laterality), 7 (controls and the three mouse tools on `ct-evle`) and 8 (no CSP violation), recorded in `frontend/tests/dicom-reference/manual-safari-edge-protocol.md`; the tester's observation, no readings or screenshots recorded |
| TC-021.7, Edge (manual) | **Pending (human).** Same protocol; not run |

**Not run:** touch gestures, the right-button, middle-button and wheel gestures in Firefox and WebKit (the controls test uses the buttons, the
keys and one drag), the 150-slice series in Safari, real Edge, and any non-synthetic study.

## Version history

- 1.0 (2026-11-27) — TASK-103 (issue #29): TC-021.1 to TC-021.5 written (controls to adapter and real tool group, slice
  navigation and the rendered-slice display, one-image stack and Reset, no viewport state carried between studies, no request
  from the controls). `in_review`; QA approves. The per-browser and reference-image cases are added by TASK-246.
- 1.1 (2026-11-27) — TASK-103 round 2 (QA-R1-1 to QA-R1-3, QA-R1-5; CR-010, PRB-099): TC-021.2 gains the every-frame
  end-of-image check (frame 1 with an empty offset table, later frames, fragmented frames, padding byte); TC-021.1 and
  TC-021.4 gain the published-tool and new-bytes cases; TC-021.5 no longer cites SR-016 AC 3 (TS-020). `in_review`.
- 1.1 (2026-11-28) — QA review of TASK-103 (round 2): `approved` (status only; content unchanged).
- 1.2 (2026-11-29) — TASK-246 (issue #29): TC-021.6 (slice index, marker and identity on the rendered pixels, 20 and 150 slices) and
  TC-021.7 (controls per browser; Safari and Edge by manual protocol, pending) written and executed in Chromium, Firefox and WebKit; Scope
  updated. Content change to an approved record, so `in_review`; QA approves.
- 1.3 (2026-11-29) — QA review of TASK-246 (round 2): `approved` (status only; content unchanged).
- 1.4 (2026-11-29) — Manual Safari pass of TC-021.7 recorded; Edge stays pending. Content change to an approved record,
  so `in_review`; QA or the owner approves.
