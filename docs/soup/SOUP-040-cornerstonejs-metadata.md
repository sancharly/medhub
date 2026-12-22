---
id: SOUP-040
type: soup
title: Cornerstone3D metadata (@cornerstonejs/metadata)
status: in_review
version: "1.1"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-12-21"
manufacturer: Cornerstone.js (cornerstonejs organisation)
soup_version: 5.17.2
anomaly_review: "2026-12-21"
anomaly_source: OSV.dev; GitHub Advisory Database; https://github.com/dcmjs-org/dcmjs/security-advisories; https://github.com/cornerstonejs/cornerstone3D/issues; npm audit --omit=dev (2026-12-21); https://api.osv.dev/v1/querybatch
links:
  - target: ADD-022
    relation: relates_to
tags:
  - soup
  - layer:frontend
  - class:B
---

# SOUP-040 — Cornerstone3D metadata (@cornerstonejs/metadata) 5.17.2

## Functional and performance requirements

Registered by the loader (`registerDefaultProviders`) and used by `cornerstone.ts` for
`utilities.clearCacheData()` on every purge. Relied on:

- naturalizing the Part 10 object (the loader calls `addDicomPart10Instance`, which reads the whole object
  with dcmjs `AsyncDicomReader`) into the modules the pipeline reads: modality LUT, VOI LUT, image pixel and
  image plane, as numbers, with Window Center and Width as the object states them;
- `clearCacheData()` emptying the metadata cache, which holds the object's patient name and ID (RISK-001,
  SR-017 AC 12).

Not relied on: display-set rules, PET and cine modules, the DICOMweb metadata paths.

## Required hardware and software environment

A browser with WebGL 2, ES module workers and WebAssembly (the viewer refuses with "This browser cannot
display images" when WebGL is missing, SR-019). React 18 (SOUP-025) hosts the viewer; Vite 5 bundles it as the
lazy chunk of `frontend/src/modules/dicom-viewer/ViewerPage.tsx` (build tooling, not SOUP). Development and CI
run Node 24.22.2 (decision H-7); the Vitest suite runs on Node 20.19.0 as well because the Cornerstone
packages are mocked there (ADR-0025 decision 9). Licence: MIT.

Peers and dependencies: `@cornerstonejs/utils` 5.17.2 (SOUP-041), `dcmjs` 0.52.0 (MIT; declares
`engines.node >= 22.13`), `@cornerstonejs/calculate-suv` 1.0.3 (PT only, not used), and through `dcmjs`:
`adm-zip` 0.5.17, `gl-matrix` 3.4.4, `lodash.clonedeep`, `loglevel`, `ndarray` and `pako` 2.1.0. Pinned exactly at 5.17.2 (`npm install --save-exact`, decision H-6) in `frontend/package.json` and held by `frontend/package-lock.json` and `npm ci`. Published 2026-11-13T00:47Z.
Even `@cornerstonejs/metadata` 5.20.3 (the newest on the review date) pinned `dcmjs` 0.52.0 exactly, so a newer
Cornerstone release did not change the `dcmjs` version then. Update of 2026-12-21: Cornerstone 5.27 and later (5.29.8 on 2026-12-21) no longer depend on `dcmjs`, and `dcmjs` 0.53.0 drops `adm-zip`; the upgrade is taken in a separate task (CR-012 D-25). Until then `adm-zip` is not reachable: no source map or built asset references it.

**Override (round 2, 2026-11-27, human decision (c), QA-R1-3).** `frontend/package.json` declares
`"overrides": { "dcmjs": "0.52.2" }`, so `npm ci` resolves `dcmjs` **0.52.2** (published 2026-10-15) for both
`@cornerstonejs/metadata` and `@cornerstonejs/utils`, which pin 0.52.0 exactly. 0.52.2 declares the same
dependencies as 0.52.0 except `gl-matrix` 3.4.4 (already the version the lock held under `dcmjs`) and the same
`engines.node >= 22.13`. The install changed only the `dcmjs` entry of `frontend/package-lock.json`. The override
stays until a Cornerstone release depends on `dcmjs` >= 0.52.2; remove it then. Each `soup_version` of this record
is the Cornerstone version; the `dcmjs` version in use is the override's.

## Anomaly list review

**Reviewed 2026-11-27** for Cornerstone3D metadata (@cornerstonejs/metadata) 5.17.2 (TASK-102, viewer phase #29; Software Developer role, for the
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

**No anomaly of `@cornerstonejs/metadata` 5.17.2 itself.** Two advisories of its dependency `dcmjs` 0.52.0 were
evaluated, and one transitive package flagged by `npm audit`:

- **GHSA-xwvm-687g-rm36 (dcmjs repository advisory, high, CVSS 7.5, published 2026-10-15; `dcmjs` >= 0.43.1 and
  < 0.52.2, fixed in 0.52.2): unbounded memory allocation from an attacker-controlled element length in
  `SplitDataView.slice`, reached through `DicomMessage.readFile()`. Fixed here by the override to 0.52.2.** It
  applied to 0.52.0 as a version; OSV, the GitHub Advisory Database and `npm audit` do not list it (a repository
  advisory only), and OSV lists nothing for 0.52.2. Before the override, reachability was judged as follows: the
  installed Cornerstone 5.17.2 code does not call `DicomMessage.readFile`; the loader parses with
  `AsyncDicomReader.readFile` (`metadata/.../naturalizedHandlers.js`, `dicom-image-loader/.../loadImage.js`). A bounded
  probe with the 0.52.0 build in a scratch Node 24.22.2 process (one Pixel Data element declaring 256 MiB with 4
  bytes present, VR OB, OW, OF, OD and UN) was rejected with "Stream has insufficient data" and allocated nothing;
  the probe was not exhaustive (sequences and encapsulated fragments were not probed). With 0.52.2 the question
  is closed for the advisory's code path.
  The round 2 browser smoke run ran on 0.52.2.
- GHSA-px68-xx5g-48q5 (low, DS/IS value validation bypass): affects `dcmjs` < 0.52.0; 0.52.0 is the fixed
  version.
- **`adm-zip` 0.5.17 (declared dependency of `dcmjs`; `npm audit` high, 8 advisories: ZIP handling and
  extraction, e.g. GHSA-xcpc-8h2w-3j85 4 GB allocation, GHSA-vwc7-r8mq-g2x9 symlink extraction). Not reachable in
  the browser.** `dcmjs`' published builds (`build/dcmjs.js`, `dcmjs.es.js`, `dcmjs.min.js`) contain no reference to
  `adm-zip` (searched), and the built viewer chunk and worker contain no `adm-zip` marker (`AdmZip`,
  `extractAllTo`, `getEntries`). The package is a Node-side dependency of dcmjs scripts.
- Open issues read: cornerstone3D #2332 (cine module metadata differs between wadoRS and wadoURI; not
  used). `dcmjs-org/dcmjs` open bugs (4: #513 CI, #113 STOW-RS, #86 palette colour `readFile`, #4): none about
  modality LUT, VOI, window or rescale parsing.
- Engine warnings: `dcmjs` needs Node >= 22.13, so a Node 20 install prints an engine warning. The Vitest suite
  on Node 20.19.0 does not import it (Cornerstone is mocked); development and CI use Node 24.22.2.

No hazard-relevant anomaly is handed to `risk-management` for this package.

### Re-review of 2026-12-21 (TASK-275, PRB-132, CR-012 D-23)

**`adm-zip` 0.5.17 (declared by `dcmjs` 0.52.2, which `frontend/package.json` overrides; `npm audit` high; a fix exists within Cornerstone major 5, see below): eight advisories, the same as on
2026-11-27** (GHSA-vwc7-r8mq-g2x9 symlink extraction, GHSA-7q85-xj36-vmfc, GHSA-rcw4-f5rp-g42v, GHSA-j5f4-cc29-5x44, GHSA-p634-w6r4-rjp2, GHSA-c6fg-446q-cg94,
GHSA-8238-w5pm-2374, GHSA-xcpc-8h2w-3j85; all within `<= 0.6.0`, no fixed version of `adm-zip` itself is published). **Fix path:** Cornerstone 5.27 and later (5.29.8 on 2026-12-21) no longer depend on `dcmjs`, and `dcmjs` 0.53.0 drops `adm-zip`; the upgrade is taken in a separate task (CR-012 D-25). Until then `adm-zip` is not reachable: no source map or built asset references it. **Not reachable (re-checked):** the published `dcmjs` builds
(`build/dcmjs.js`, `dcmjs.es.js`, `dcmjs.min.js`) contain no reference to `adm-zip`, and the package is absent from the source-map package list of the built
bundle and from `dist/assets`; every one of these advisories concerns ZIP reading or extraction, which MedHub does not do in the browser. `dcmjs` itself is in
the bundle (0.52.2) with no advisory in OSV. `npm audit` lists `@cornerstonejs/metadata` only through `dcmjs`. A reachable use would become a PRB; none was found.

Sources: OSV `POST https://api.osv.dev/v1/querybatch` with the 181 production packages of the new `frontend/package-lock.json`; `npm audit --omit=dev` (npm 10.8.2, 2026-12-21; 12 advisories after the refresh, 1 high); the GitHub Advisory Database entries cited. Reachability was judged from a `vite build --sourcemap` of the new lock: the list of `node_modules` packages in its source maps contains `dcmjs`, `fflate`, `@kitware/vtk.js` and `react-router`, and none of `adm-zip`, `uuid`, `shelljs`, `glob`, `js-yaml`, `brace-expansion`, `postcss`, `nanoid` or `source-map-js`. Version of this item unchanged (5.17.2).

## Monitoring

Per [PLAN-002](../plans/PLAN-002-maintenance-plan.md): reviewed at every dependency change, before every
release and at most 365 days apart (`soup_anomaly_max_age_days`), by the Software Architect role with the
human accountable. `dcmjs` releases above 0.52.2 and Cornerstone releases that take them are watched for GHSA-xwvm-687g-rm36; `@cornerstonejs/metadata` releases are read for the natural-metadata reader and the modality and VOI modules. Hazard-relevant anomalies go to `risk-management` (RISK-003); defects affecting
MedHub become PRBs.

## Change log

- 2026-11-27 — Record created at 5.17.2 by TASK-102 (viewer phase #29): new runtime dependency (peer of the
  loader), exact pin by the human (H-6). First anomaly-list review; GHSA-xwvm-687g-rm36 of `dcmjs` 0.52.0
  evaluated and reported (not reproduced on the loader's path).
- 2026-11-27 — Round 2 of TASK-102 (QA-R1-3, human decision (c)): `dcmjs` overridden from 0.52.0 to 0.52.2 in
  `frontend/package.json`; GHSA-xwvm-687g-rm36 fixed. Impact analysis: `dcmjs` parses every object (naturalized
  metadata: modality LUT, VOI, image pixel and plane modules) through `AsyncDicomReader`. 0.52.1 and 0.52.2 are patch
  releases and the advisory names the bounds fix as the change; the full source difference between 0.52.0 and
  0.52.2 was not read. The unit suite (the real-loader test included) and the browser smoke run (CT, MR and DX
  uncompressed, and .4.70, .4.80 and .4.90 objects, in Chromium) all ran on 0.52.2; there is no browser run on 0.52.0 to
  compare with. Risk controls that depend on the parse: the modality LUT and the default window are shown by the
  TASK-246 reference images, which will run on 0.52.2. Version of the record unchanged.
- 2026-12-21 — Anomaly review repeated for the lock refresh of TASK-275 (PRB-132): `adm-zip` 0.5.17 (8 advisories; removed by Cornerstone 5.27 or later, which the human takes in its own task, CR-012 D-25) re-judged not reachable; `dcmjs` 0.52.2 unchanged; item version unchanged (5.17.2). Record 1.0 → 1.1, approval record removed for re-approval.
