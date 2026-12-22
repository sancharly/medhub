---
id: SOUP-043
type: soup
title: Cornerstone3D tools (@cornerstonejs/tools)
status: in_review
version: "1.1"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-12-21"
manufacturer: Cornerstone.js (cornerstonejs organisation)
soup_version: 5.17.2
anomaly_review: "2026-12-21"
anomaly_source: OSV.dev; GitHub Advisory Database; https://github.com/cornerstonejs/cornerstone3D/security/advisories; https://github.com/cornerstonejs/cornerstone3D/releases/tag/v5.17.2; https://github.com/cornerstonejs/cornerstone3D/issues; npm audit --omit=dev (2026-12-21); https://api.osv.dev/v1/querybatch
links:
  - target: ADD-022
    relation: relates_to
tags:
  - soup
  - layer:frontend
  - class:B
---

# SOUP-043 — Cornerstone3D tools (@cornerstonejs/tools) 5.17.2

## Functional and performance requirements

Used only by `frontend/src/modules/dicom-viewer/cornerstone.ts` (SI-MOD-DICOM-FE `U-DICOMFE-Controls`, ADD-022;
TASK-103): `init`, `addTool` for exactly four tools, one `ToolGroupManager` tool group bound to the viewport of
SOUP-038 (`createToolGroup`, `addTool`, `addViewport`, `setToolActive`, `setToolPassive`, `destroyToolGroup`) and the
`MouseBindings` and `KeyboardBindings` enums. Relied on:

- **`WindowLevelTool`** changes the window of the displayed image while the primary mouse button or one finger
  drags (SR-018 AC 1); **`ZoomTool`** zooms with the secondary button, Ctrl and the wheel, or a two-finger pinch
  (SR-018 AC 2); **`PanTool`** moves the image with the middle button (SR-018 AC 3); **`StackScrollTool`** moves
  through the images of the stack with the wheel, never wrapping (`loop: false`; SR-018 AC 4). The primary
  button and one finger belong to the one of the first three tools that the user selects. What the user sees is
  not taken from these tools: after every render the adapter reads the window, the zoom and the drawn image from
  the viewport (SOUP-038), so a tool that did something other than it was asked to do shows in the display
  (RISK-003).
- The tool group's own bookkeeping: a tool is active with the bindings given, passive with none, and a bound
  viewport receives the events. Cornerstone adds new bindings to those a tool already has, so MedHub destroys and
  recreates the group when the user selects another primary tool (`cornerstone.realTools.test.ts` fails when it
  does not).
- `ZoomTool` configuration `minZoomScale` 0.1 and `maxZoomScale` 20.

Not relied on, and never added to a tool group: every other tool of the package (rotate, flip, invert, annotation,
measurement, segmentation, contour, crosshair, MIP and similar), the annotation and segmentation state, the
`SynchronizerManager`, the volume tools. A flip or a rotation could invert laterality (RISK-003), so none is
registered; `cornerstone.realTools.test.ts` asserts that the tool group holds exactly the four. The package's code
for them is in the viewer chunk (it is one ES module index and the bundler keeps the 533 modules it reaches), but
nothing in MedHub reaches it. Performance: tool callbacks run on the main thread on each pointer or wheel event;
measured with the viewer in a browser by TASK-246 (SR-026), not by this review.

## Required hardware and software environment

Peer dependencies, all pinned exactly by the package and held by the lock: `@cornerstonejs/core` 5.17.2 (SOUP-038),
`@kitware/vtk.js` 36.4.1 (covered in SOUP-038), `gl-matrix` 3.4.3, `d3-array` 3.2.4, `d3-interpolate` 3.0.1,
`@types/d3-array` 3.2.1 and `@types/d3-interpolate` 3.0.4 (types only, not shipped). Dependencies: `clipper2-ts`
2.0.1, `lodash.get` 4.4.2, `comlink` 4.4.2 (already in the lock for core), `@types/offscreencanvas` 2019.7.3 (types
only). A browser with WebGL 2 and ES module workers (the viewer refuses without WebGL, SR-019); React 18
(SOUP-025) hosts the controls; Vite 5 bundles the package into the lazy chunk of
`frontend/src/modules/dicom-viewer/ViewerPage.tsx` (build tooling, not SOUP). Development and CI run Node 24.22.2
(decision H-7); on Node 20.19.0 the Vitest cases that load the real package skip themselves (it needs Node >= 22.13
through `dcmjs`). Licence: MIT (`clipper2-ts`: BSL-1.0, `lodash.get`: MIT, `d3-*`: ISC). Pinned exactly at 5.17.2
(`npm install --save-exact`, decisions H-6 and ADR-0025 decision 10) in `frontend/package.json` and held by
`frontend/package-lock.json` and `npm ci`. 5.17.2 was published 2026-11-13T00:48Z.

## Anomaly list review

**Reviewed 2026-11-27** for Cornerstone3D tools (@cornerstonejs/tools) 5.17.2 and the packages its install added
to the lock (TASK-103, viewer phase #29; Software Developer role, for the Software Architect's and the human's
approval).

### Sources checked

Published information and local reads only: nothing was fetched from a component's repository to be built or run.

- OSV.dev, npm ecosystem, `POST https://api.osv.dev/v1/querybatch` with `@cornerstonejs/tools` 5.17.2,
  `clipper2-ts` 2.0.1, `lodash.get` 4.4.2, `d3-array` 3.2.4, `d3-interpolate` 3.0.1, `@types/d3-array` 3.2.1,
  `@types/d3-interpolate` 3.0.4, `@types/d3-color` 3.1.3, `@types/offscreencanvas` 2019.7.3, `comlink` 4.4.2,
  `gl-matrix` 3.4.3, `@kitware/vtk.js` 36.4.1 and `internmap` 2.0.3: no vulnerability for any of them.
- GitHub Advisory Database, `GET https://api.github.com/advisories?ecosystem=npm&affects=<package>@<version>`:
  none for `@cornerstonejs/tools`, `clipper2-ts`, `lodash.get`, `d3-array`, `d3-interpolate`,
  `@types/offscreencanvas`, `@types/d3-array` and `@types/d3-interpolate` at those versions.
- Repository security advisories of `cornerstonejs/cornerstone3D`: none published.
- npm registry metadata (`npm view <package>@<version>`): `@cornerstonejs/tools` 5.17.2 is not deprecated and the
  `integrity` of `frontend/package-lock.json` equals the registry's (first 24 characters compared). **`lodash.get`
  4.4.2 is deprecated** by its maintainers ("Use the optional chaining (?.) operator instead"); no advisory is
  attached to it.
- `npm audit --omit=dev` (Node 24.22.2, 2026-11-27): 17 findings (4 moderate, 13 high), none for `clipper2-ts`,
  `lodash.get`, `d3-array` or `d3-interpolate`; `@cornerstonejs/tools` is listed (moderate) only through
  `@cornerstonejs/core` and `@kitware/vtk.js`, whose `fflate` finding is evaluated in SOUP-038. The other findings
  were already in the audit before this install (SOUP-038 to SOUP-040).
- Open issues of `cornerstonejs/cornerstone3D` (GitHub issue search, 2026-11-27) for `WindowLevelTool`,
  `StackScrollTool`, `ZoomTool`, `PanTool` and for window or VOI problems, read for rendering, windowing and
  scrolling defects.
- Release notes of `cornerstone3D` v5.17.2 (2026-11-13): the only change is "correct CPU image coordinates on
  high-DPI displays and stop the labelmap render loop at mount" (planar viewport and labelmap code MedHub does not
  use).
- The built bundle (`npm run build`, `dist/.vite/chunk-modules.json`, and the installed sources of the package),
  for the reachability of each finding and each dependency below.

### Findings

**No known vulnerability or advisory applies to `@cornerstonejs/tools` 5.17.2 or to any package this install
added. Four open issues concern the tools MedHub uses; none makes the displayed image wrong, and none is handed to
`risk-management` as hazard-relevant.** The reachability of each is judged from the built bundle.

- **Open issue #2623 (WindowLevelTool, stack viewports; 2026-02-19): "`_getMultiplierFromDynamicRange` misses the
  BitsStored capping for stack viewports"; window width and center can grow to very large numbers when a high
  dynamic range image (CR, DX) is dragged.** Reachable: `WindowLevelTool` is bound to the primary button and one
  finger. Effect: the drag moves the window faster than for a volume viewport, up to an unusable range; the image
  shown is the one the window numbers describe, and the window width and center are always on screen (SR-018 AC 1,
  `ViewerStatus`), as is the Reset button. The window buttons of the controls do not use this code (they change the
  window by a tenth of its width). Not exercised on a DX object in the TASK-103 smoke run (the X-ray object was
  driven by the buttons); the reference-image cases of TASK-246 are the control. Usability, not a wrong image.
- **Open issue #1963 (ZoomTool, stack viewports; 2025-06-19): `minZoomScale` and `maxZoomScale` are not exactly
  respected.** Reachable (the tool is bound). Effect: a drag or the wheel can stop at a zoom factor other than the
  configured limit; the factor on screen is the viewport's own. The buttons clamp to the same limits themselves
  (`cornerstone.test.ts`). Not a misrepresentation.
- **Open issue #878 (StackScrollTool; 2024-01-10): the VOI of the viewport is reset after the stack image
  changed.** Reachable. Effect: after scrolling the window may return to the default of the image; the displayed
  window numbers are read after the render, so they show what is applied. The smoke run with an 8-frame object
  kept 400 / 40 across slices (the frames have the same default window).
- **Open issue #2958 (2026-10-02): "`computeWorker.js` imports the module that registers it; Turbopack (Next 16.2)
  hangs".** Not applicable: MedHub bundles with Vite, which built it (the worker is emitted as
  `dist/assets/computeWorker-*.js`, 2.6 MB). The worker serves the tools MedHub does not register (contour and
  polygon boolean operations) and its factory is called only when a tool asks the worker manager for it (read in the installed sources), which
  none of the four does; it is not part of the initial payload (`scripts/check-bundle-budget.mjs`).
- **`clipper2-ts` 2.0.1 (new; BSL-1.0; no advisory).** In the viewer chunk (8 modules);
  imported by `utilities/contourSegmentation/clipperBooleanOps.js` only. **Not reachable:** no tool of the four
  uses contour segmentation, and nothing in MedHub passes a polygon to it.
- **`lodash.get` 4.4.2 (new; MIT; deprecated, no advisory).** In the viewer chunk (1 module); imported by
  `store/ToolGroupManager/ToolGroup.js` to read a path from a tool's configuration. **Reachable, with no
  attacker-controlled input:** the path and the configuration are MedHub's own (`minZoomScale`, `maxZoomScale`);
  the package is a read-only lookup and the prototype-pollution advisories of the lodash family concern `set`,
  `merge` and `zipObjectDeep`, not `get`. The deprecation is a maintenance notice (monitoring below).
- **`d3-array` 3.2.4 and `d3-interpolate` 3.0.1 (peers, ISC; no advisory).** In the viewer chunk (9 and 13 modules);
  imported by `utilities/planarFreehandROITool/interpolation/algorithms/bspline.js` only. **Not reachable by
  MedHub code** (the freehand ROI tool is not registered). **Lock change:** both packages were already in the lock
  for `@kitware/vtk.js` through `d3-scale` at 3.2.5 and 3.0.2; the exact peers of `@cornerstonejs/tools` made npm
  resolve 3.2.4 and 3.0.1 for the whole tree. OSV lists nothing for either, and `vtk.js` reaches them as before, through its `d3-scale`; only the patch
  versions differ (SOUP-038 covers `vtk.js`).
- **`@types/d3-array`, `@types/d3-interpolate`, `@types/d3-color` and `@types/offscreencanvas`** are type
  declarations only (`"peer": true` or types-only dependencies in the lock); nothing of them is shipped.
- `comlink` 4.4.2 and `gl-matrix` 3.4.3 were already in the lock (SOUP-038) at the same versions.
- **Codecs and `dcmjs`.** The install changed no codec entry (`@cornerstonejs/codec-charls` 1.2.7,
  `@cornerstonejs/codec-openjpeg` 1.3.6, `@cornerstonejs/jpeg-lossless-decoder-js` 2.2.1, `codec-openjph`,
  `codec-libjpeg-turbo-8bit`, `codec-libjxl`) and left the `dcmjs` 0.52.2 override in place (checked with a diff of
  `frontend/package-lock.json`: only the `@cornerstonejs/tools` entry, its dependencies and the two `d3-*` versions
  above changed).
- Evidence that the tools do the right thing is not an anomaly review: the controls are verified in a browser
  (TASK-246, TS-021) and the display of the window, zoom and slice comes from the viewport, not from the tools.

### Re-review of 2026-12-21 (TASK-275, PRB-132, CR-012 D-23)

Shares the `@kitware/vtk.js` 36.4.1 tree with SOUP-038: its `postcss`, `nanoid`, `source-map-js`, `js-yaml` and `brace-expansion` entries were refreshed in the lock
(TASK-275; versions and the bundle check are in SOUP-038), and the remaining `fflate` and `shelljs`/`glob` advisories are evaluated there (not reachable).
`@cornerstonejs/tools` 5.17.2 itself has no advisory in OSV; `npm audit` lists it only through `@cornerstonejs/core` and `@kitware/vtk.js`.
Its direct code is unchanged and none of the changed packages is in the bundle. Version of this item unchanged (5.17.2).

## Monitoring

Per [PLAN-002](../plans/PLAN-002-maintenance-plan.md): reviewed at every dependency change, before every
release and at most 365 days apart (`soup_anomaly_max_age_days`), by the Software Architect role with the
human accountable. New 5.x releases are read for changes to the four tools and to the tool group; the whole 5.x
set is bumped together (peers require equal versions). The upstream issues above (#2623, #1963, #878) are
re-read at every review. `lodash.get` is deprecated: a release of `@cornerstonejs/tools` that drops it is a reason to
re-read this record, not a reason to act (the call is a configuration lookup). Hazard-relevant anomalies go to
`risk-management` (RISK-003); defects affecting MedHub become PRBs.

## Change log

- 2026-11-27 — Record created at 5.17.2 by TASK-103 (viewer phase #29): new runtime dependency of the DICOM
  viewer controls, exact pin decided by the human (H-6). First anomaly-list review, including the packages added to
  the lock. Impact analysis: RISK-003 (controls that could misrepresent the image: no rotate, flip or invert tool,
  display read from the viewport) and RISK-010; the `d3-array` and `d3-interpolate` versions under `@kitware/vtk.js`
  went from 3.2.5 and 3.0.2 to 3.2.4 and 3.0.1. ADD-022 is approved; the link to this record is on this side
  (`relates_to` ADD-022), and RISK-003 links here.
- 2026-12-21 — Transitive refresh under the shared `@kitware/vtk.js` tree (TASK-275, PRB-132): see SOUP-038; item version unchanged (5.17.2). Impact analysis as in SOUP-038 (no changed package is in the bundle). Record 1.0 → 1.1, approval record removed for re-approval.
