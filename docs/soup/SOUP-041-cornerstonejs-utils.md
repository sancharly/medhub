---
id: SOUP-041
type: soup
title: Cornerstone3D utils (@cornerstonejs/utils)
status: approved
version: "1.0"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-11-29"
manufacturer: Cornerstone.js (cornerstonejs organisation)
soup_version: 5.17.2
anomaly_review: "2026-11-27"
anomaly_source: OSV.dev; GitHub Advisory Database; https://github.com/cornerstonejs/cornerstone3D/security/advisories; https://github.com/cornerstonejs/cornerstone3D/issues
approved_by: Carlos Santiago Liceras
approved_on: "2026-11-29"
approved_digest: 23a409cc6430488df4d173e1fec417c37491c70611d05df8fc52501680afb29b
approval_note: self-approved
links:
  - target: ADD-022
    relation: relates_to
tags:
  - soup
  - layer:frontend
  - class:B
---

# SOUP-041 — Cornerstone3D utils (@cornerstonejs/utils) 5.17.2

## Functional and performance requirements

Not imported by MedHub code. It is a peer of `@cornerstonejs/core` and `@cornerstonejs/metadata` (equal
versions required) and supplies shared helpers they call, among them the logging setup that wraps `dcmjs`'
logger. MedHub relies on nothing in it beyond being at the version its peers need. It is nonetheless part of the rendering stack that RISK-003 considers (the peer of `@cornerstonejs/core` and `@cornerstonejs/metadata` that supplies the shared helpers and logging they run on), so RISK-003 links to this record (QA-R1-5 of TASK-102).

## Required hardware and software environment

A browser with WebGL 2, ES module workers and WebAssembly (the viewer refuses with "This browser cannot
display images" when WebGL is missing, SR-019). React 18 (SOUP-025) hosts the viewer; Vite 5 bundles it as the
lazy chunk of `frontend/src/modules/dicom-viewer/ViewerPage.tsx` (build tooling, not SOUP). Development and CI
run Node 24.22.2 (decision H-7); the Vitest suite runs on Node 20.19.0 as well because the Cornerstone
packages are mocked there (ADR-0025 decision 9). Licence: MIT.

Dependency: `dcmjs` 0.52.0 (see SOUP-040). Pinned exactly at 5.17.2 (`npm install --save-exact`, decision H-6) in `frontend/package.json` and held by `frontend/package-lock.json` and `npm ci`. Published 2026-11-13T00:50Z.

## Anomaly list review

**Reviewed 2026-11-27** for Cornerstone3D utils (@cornerstonejs/utils) 5.17.2 (TASK-102, viewer phase #29; Software Developer role, for the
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

**No known anomaly in `@cornerstonejs/utils` 5.17.2.** OSV, the GitHub Advisory Database and the repository
advisories list nothing; no open issue of `cornerstonejs/cornerstone3D` found by the searches above concerns
it. The advisories of its dependency `dcmjs` are evaluated in SOUP-040. No hazard-relevant anomaly is handed to
`risk-management`.

## Monitoring

Per [PLAN-002](../plans/PLAN-002-maintenance-plan.md): reviewed at every dependency change, before every
release and at most 365 days apart (`soup_anomaly_max_age_days`), by the Software Architect role with the
human accountable. Hazard-relevant anomalies go to `risk-management` (RISK-003); defects affecting
MedHub become PRBs.

## Change log

- 2026-11-27 — Record created at 5.17.2 by TASK-102 (viewer phase #29): new runtime dependency (peer), exact
  pin by the human (H-6). First anomaly-list review.
- 2026-11-27 — Round 2 of TASK-102 (QA-R1-5): linked from RISK-003 `relates_to`; no behaviour of this package is relied on directly.
