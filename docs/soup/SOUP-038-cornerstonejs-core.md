---
id: SOUP-038
type: soup
title: Cornerstone3D core (@cornerstonejs/core)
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

# SOUP-038 — Cornerstone3D core (@cornerstonejs/core) 5.17.2

## Functional and performance requirements

Used only by `frontend/src/modules/dicom-viewer/cornerstone.ts` (SI-MOD-DICOM-FE `U-DICOMFE-Viewport`, ADD-022): `init`, one
`RenderingEngine` with one `StackViewport` (`Enums.ViewportType.STACK`), `enableElement`, `setStack([imageId], 0)`,
`render`, `destroy` and `cache.purgeCache`. Relied on:

- the stack viewport shows the image the loader hands it with the image's own modality LUT scaling (Rescale
  Slope and Intercept) and VOI: with no VOI set by MedHub, the default window comes from Window Center and
  Width of the object, or from the computed pixel range when the object has none (SR-017 AC 4, ADR-0025
  decision 3). MedHub adds no scaling or windowing code;
- `RenderingEngine.destroy()` and `cache.purgeCache()` release the viewport and every cached image, so no
  decoded pixels of one study remain for the next (RISK-001, SR-017 AC 12);
- a failed load draws nothing (SR-017 AC 5). `setStack` itself does not reject on a failed load (see the behaviour
  found in the browser below); MedHub awaits `imageLoader.loadAndCacheImage` first and refuses on its failure.

Not relied on: volume viewports, MPR, 3-D, tools (TASK-103), the CPU rendering fallback (the viewer refuses
without WebGL), `SharedArrayBuffer`, the streaming volume loaders. Performance: the first image of a study is
measured on a started stack by TASK-246 (SR-026 AC 3), not by this review.

**Behaviour found in the browser (round 2, 2026-11-27).** In 5.17.2 `StackViewport.setStack` resolves even when
its image fails to load: it loads through `Promise.allSettled` and reports a failure only as an
`IMAGE_LOAD_ERROR` event (`StackViewport.js`, `loadImages`). MedHub therefore awaits
`imageLoader.loadAndCacheImage(imageId)` first, inside the code that maps a failure to "The image could not be
decoded", and refuses an image that holds fewer samples than rows times columns; `setStack` is called only for an
image already in the cache. Cornerstone is also initialised with `rendering.webGlContextCount: 1`: the default of
seven contexts per engine, with one engine per study, made the browser drop contexts ("Too many active WebGL
contexts") after a few study changes; 24 study changes in a row then produced no warning.

## Required hardware and software environment

A browser with WebGL 2, ES module workers and WebAssembly (the viewer refuses with "This browser cannot
display images" when WebGL is missing, SR-019). React 18 (SOUP-025) hosts the viewer; Vite 5 bundles it as the
lazy chunk of `frontend/src/modules/dicom-viewer/ViewerPage.tsx` (build tooling, not SOUP). Development and CI
run Node 24.22.2 (decision H-7); the Vitest suite runs on Node 20.19.0 as well because the Cornerstone
packages are mocked there (ADR-0025 decision 9). Licence: MIT.

Peers: `@cornerstonejs/metadata` and `@cornerstonejs/utils`, both 5.17.2 (SOUP-040, SOUP-041). Transitive
dependencies covered here: `@kitware/vtk.js` 36.4.1 (BSD-3-Clause; the WebGL rendering of the stack viewport; it
stays covered in this record and in SOUP-043, which needs it as a peer; SOUP-044 was not created in TASK-103: MedHub imports vtk.js nowhere), `gl-matrix` 3.4.3, `comlink` 4.4.2
and `loglevel` 1.9.2. Pinned exactly at 5.17.2 (`npm install --save-exact`, decision H-6) in `frontend/package.json` and held by `frontend/package-lock.json` and `npm ci`. 5.17.2 was published 2026-11-13T00:48Z.

**Build note.** `@kitware/vtk.js` imports `xmlbuilder2` in its XML reader and writer, which the viewer never calls.
`xmlbuilder2` extends Node's `EventEmitter` when its module is evaluated, and Vite and esbuild replace the Node
builtin `events` with an empty module for the browser, so evaluating the viewer chunk threw "Class extends value
undefined" and the route could not load (found only in the browser smoke run; the unit tests mock the adapter). In
TASK-103 `frontend/vite.config.ts` maps `events` to a small stub class (`src/shims/events.ts`) with `resolve.alias`,
which the production build and the dev server's dependency pre-bundle both apply (the first fix, a Rollup plugin,
applied to the build only: QA-R2-1 of TASK-102, reproduced in `npm run dev` and fixed). The TASK-103 smoke run found
a second, build-dependent failure: the CommonJS `@oozcitak/*` modules under `xmlbuilder2` call each other in a cycle,
and in one Docker build of the same sources the bundler ordered them so that the chunk threw "Object.defineProperty
called on non-object" at load (another build of the same sources loaded). `xmlbuilder2` is therefore aliased to a stub
that exports a `create` which throws (`src/shims/xmlbuilder2.ts`); neither package enters the bundle any more, and
no `events` package is added. The viewer never builds or reads XML.

## Anomaly list review

**Reviewed 2026-11-27** for Cornerstone3D core (@cornerstonejs/core) 5.17.2 (TASK-102, viewer phase #29; Software Developer role, for the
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

**No known anomaly in `@cornerstonejs/core` 5.17.2 applies to the functions MedHub relies on.** No
hazard-relevant anomaly of this package is handed to `risk-management`.

- OSV and the GitHub Advisory Database: none for `@cornerstonejs/core` 5.17.2, `@kitware/vtk.js` 36.4.1,
  `gl-matrix` 3.4.3, `comlink` 4.4.2 and `loglevel` 1.9.2.
- **`fflate` 0.7.3 (via `@kitware/vtk.js`, `npm audit` moderate, GHSA-px8p-9vwx-vf98: `unzipSync` can loop
  forever on a malformed ZIP64 archive). Not reachable.** The viewer chunk contains fflate's inflate code (the
  vtk.js data-access helpers call `decompressSync`) but none of its ZIP code: the ZIP record signatures
  101010256, 117853008, 33639248 and 67324752 (0x06054b50, 0x07064b50, 0x02014b50, 0x04034b50) do not occur in
  the built chunk, so `unzipSync` is not in the bundle. MedHub never passes a ZIP to the viewer.
- **`js-yaml` 4.2.0 (via `xmlbuilder2`, in vtk.js `IO/XML`; GHSA-52cp-r559-cp3m, GHSA-5p4m-2wfm-xmqj,
  GHSA-2883-xcg3-v3hh: quadratic CPU time in YAML merge keys and `!!omap`, 4.0.0 to 4.3.1).** Bundled in the
  viewer chunk when this review was made, not called: nothing in the viewer or in the Cornerstone code MedHub calls passes YAML or XML
  to it, and the only input of the viewer is the DICOM object. Since TASK-103 `xmlbuilder2` and with it `js-yaml` and the
  `@oozcitak/*` packages are no longer in the bundle (stub; see the build note). Impact if it were reached: CPU time in one
  tab, no wrong image. Not reachable with attacker-controlled data.
- `autoprefixer`, `postcss`, `nanoid`, `source-map-js`, `shelljs`, `glob`, `minimatch` and `brace-expansion`
  (declared by vtk.js for its CSS and CLI tooling; flagged by `npm audit`): none of them occurs in the built
  chunk or the worker (no marker string found). Not shipped to the browser.
- Open issues read: cornerstone3D #3099 (CPU rendering ignores First Value Mapped of a Modality LUT
  Sequence, 2026-11-19): the CPU path is not used (no WebGL means refusal). #3011 (high memory for a CT of more
  than 150 slices on an 8 GB laptop, 2026-10-27, awaiting reproduction): availability, relates to SR-026 and to the series
  handling of TASK-243. #2909 (offscreen buffer not shrunk after `removeViewport`): MedHub destroys the whole
  engine on every study change.
- **14-day rule (ADR-0025 decision 10).** On the review date (2026-11-27, 10:15Z) the 14-day cut-off is
  2026-11-13, 10:15Z. 5.17.2 (2026-11-13T00:48Z), 5.18.0 (01:17Z) and 5.18.1 (01:57Z) were published before it, so
  5.17.2 is no longer the newest 5.x release at least 14 days old (read by calendar date alone, 5.18.2 and 5.18.3
  of the same day qualify too). The pin stays at 5.17.2, as the human decided (decision H-6, restated in the
  TASK-102 instructions); the version choice is returned to the human in the task's hand-off, not changed.

Evidence that the pipeline renders correctly is not an anomaly review: the reference-image cases of
TASK-246 (generated CT, MR and X-ray objects with known values per browser) are the control (RISK-003).

### Re-review of 2026-12-21 (TASK-275, PRB-132, CR-012 D-23)

**Transitive packages refreshed in the lock (all under `@kitware/vtk.js` 36.4.1, shared with SOUP-043), no direct dependency changed.**
`postcss` 8.5.15 → 8.5.35 (through `autoprefixer`), `nanoid` 3.3.13 → 3.3.20 and `source-map-js` 1.2.1 → 1.3.0 (through `postcss`), `js-yaml`
4.2.0 → 4.3.3 (through `xmlbuilder2`), `brace-expansion` 1.1.15 → 1.1.22 (through `minimatch` and `glob` 7.2.3 under `shelljs`). Each had an advisory
with a fix inside its major version (`npm audit fix` without `--force`); `npm audit` no longer lists any of them. None of the five is in the built
bundle (as the review of 2026-11-27 found), so the refresh changes no shipped code; the unit suite, the build with its 165 kB budget and the end-to-end
specs ran on the new lock.

**Advisories left, no fix available inside the pinned versions (`npm audit`: `No fix available`):**

- `fflate` 0.7.3 (GHSA-px8p-9vwx-vf98, moderate; fixed in 0.7.5 and later): vtk.js 36.4.1 declares it with an exact version. **Not reachable** (unchanged
  finding): the bundle imports only `decompressSync` from `fflate` (`@kitware/vtk.js/IO/XML/XMLReader.js`), not `unzipSync`, and MedHub never passes a ZIP
  or a vtk XML file to the viewer.
- `shelljs` 0.8.5 → `glob` 7.2.3 (GHSA-c6wh-w8c3-cv3g, moderate, published 2026-12-04: an absolute `ignore` pattern is bypassed when `root` or `cwd`
  contains braces; fixed in 14.0.6, a major version). vtk.js declares `shelljs` exactly. **Not reachable:** command-line tooling of vtk.js, absent from
  the bundle (source-map package list above), never run in the browser; MedHub passes no glob pattern anywhere.
- `@kitware/vtk.js`, `@cornerstonejs/core` and `@cornerstonejs/tools` are listed by `npm audit` only because they depend on the two packages above; OSV
  lists no advisory of their own for 5.17.2 or 36.4.1.

Sources: OSV `POST https://api.osv.dev/v1/querybatch` with the 181 production packages of the new `frontend/package-lock.json`; `npm audit --omit=dev` (npm 10.8.2, 2026-12-21; 12 advisories after the refresh, 1 high); the GitHub Advisory Database entries cited. Reachability was judged from a `vite build --sourcemap` of the new lock: the list of `node_modules` packages in its source maps contains `dcmjs`, `fflate`, `@kitware/vtk.js` and `react-router`, and none of `adm-zip`, `uuid`, `shelljs`, `glob`, `js-yaml`, `brace-expansion`, `postcss`, `nanoid` or `source-map-js`. Version of this item unchanged (5.17.2).

## Monitoring

Per [PLAN-002](../plans/PLAN-002-maintenance-plan.md): reviewed at every dependency change, before every
release and at most 365 days apart (`soup_anomaly_max_age_days`), by the Software Architect role with the
human accountable. New 5.x releases are read for changes to `StackViewport`, the modality LUT and VOI pipeline and the cache; the whole 5.x set is bumped together (peers require equal versions). Hazard-relevant anomalies go to `risk-management` (RISK-003); defects affecting
MedHub become PRBs.

## Change log

- 2026-11-27 — Record created at 5.17.2 by TASK-102 (viewer phase #29): new runtime dependency of the DICOM
  viewer module, exact pin decided by the human (H-6). First anomaly-list review. Impact analysis:
  RISK-003 1.8 (change analysis of the viewer phase) and RISK-010. ADD-022 is approved; its link to this
  record follows in TASK-245.
- 2026-11-27 — Round 2 of TASK-102 (QA-R1-2, QA-R1-7, smoke run): behaviour of `setStack` recorded, the image is
  loaded before `setStack` and refused when incomplete, one WebGL context, `events` stub in the build. Version unchanged
  (5.17.2); impact: RISK-003 (refusal instead of partial display) and RISK-001.
- 2026-11-27 — TASK-103: the viewer chunk no longer contains `xmlbuilder2`, `js-yaml` and `@oozcitak/*` (stubbed in
  `vite.config.ts`, see the build note); `d3-array` and `d3-interpolate`, which `@kitware/vtk.js` uses through
  `d3-scale`, went from 3.2.5 and 3.0.2 to 3.2.4 and 3.0.1 when `@cornerstonejs/tools` (SOUP-043) was installed (OSV
  lists nothing for either). Version of this item unchanged (5.17.2).
- 2026-12-21 — Transitive refresh under `@kitware/vtk.js` (TASK-275, PRB-132, CR-012 D-23): `postcss`, `nanoid`, `source-map-js`, `js-yaml`, `brace-expansion` to fixed patch/minor versions (see the re-review); item version unchanged (5.17.2). Impact analysis: none of the five is in the viewer bundle, so no viewer behaviour or risk control (RISK-003, RISK-001) depends on them; unit suite, build budget and end-to-end specs ran on the new lock. Record 1.0 → 1.1, approval record removed for re-approval.
