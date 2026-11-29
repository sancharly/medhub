---
id: SOUP-042
type: soup
title: dicom-parser
status: approved
version: "1.0"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-11-29"
manufacturer: Chris Hafey and the Cornerstone.js contributors (cornerstonejs/dicomParser)
soup_version: 1.8.21
anomaly_review: "2026-11-27"
anomaly_source: OSV.dev; GitHub Advisory Database; https://github.com/cornerstonejs/dicomParser/security-advisories; https://github.com/cornerstonejs/dicomParser/issues; npm registry
approved_by: Carlos Santiago Liceras
approved_on: "2026-11-29"
approved_digest: 53f323efd2c58a3835ef2568f5fac3a768ec660d7c534b732615848580086736
approval_note: self-approved
links:
  - target: ADD-022
    relation: relates_to
tags:
  - soup
  - layer:frontend
  - class:B
---

# SOUP-042 — dicom-parser 1.8.21

## Functional and performance requirements

Used directly by `frontend/src/modules/dicom-viewer/readTransferSyntax.ts`: `readPart10Header` reads only the
file meta information group (0002) of the object and returns Transfer Syntax UID (0002,0010), or the reader
throws when there is no `DICM` preamble. MedHub relies on:

- the DICM check and the file meta read being exact, so the allow-list sees the UID the object declares;
- reading nothing beyond group 0002 (no dataset element, no pixel data).

The loader also declares it as an exact peer (`dicom-parser` 1.8.21) and calls it itself, among others to
extract the encapsulated frames of the compressed syntaxes (`getEncapsulatedImageFrame`) and for its dataset
cache. `readPart10Header` is exported by the package but is missing from its type declarations; MedHub
declares it in `frontend/src/modules/dicom-viewer/dicom-parser.d.ts`.

## Required hardware and software environment

A browser with WebGL 2, ES module workers and WebAssembly (the viewer refuses with "This browser cannot
display images" when WebGL is missing, SR-019). React 18 (SOUP-025) hosts the viewer; Vite 5 bundles it as the
lazy chunk of `frontend/src/modules/dicom-viewer/ViewerPage.tsx` (build tooling, not SOUP). Development and CI
run Node 24.22.2 (decision H-7); the Vitest suite runs on Node 20.19.0 as well because the Cornerstone
packages are mocked there (ADR-0025 decision 9). Licence: MIT.

No runtime dependency. Pinned exactly at 1.8.21 (`--save-exact`; the loader's peer range is exactly this
version), published 2023-02-20; included in Vite's dependency pre-bundling (`optimizeDeps.include`,
ADR-0025 decision 6) because it ships as UMD.

## Anomaly list review

**Reviewed 2026-11-27** for dicom-parser 1.8.21 (TASK-102, viewer phase #29; Software Developer role, for the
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

**No known anomaly in `dicom-parser` 1.8.21 affects the function MedHub calls.** OSV, the GitHub Advisory
Database and the repository security advisories list nothing for 1.8.21. Open issues of
`cornerstonejs/dicomParser` read (34 open): #266 (buffer overrun when an encapsulated Pixel Data sequence
delimitation item has an undefined length, 2024-03-29), #281 and #284 (the explicit VR parser does not recognise
the VRs UV, OV and SV, 2026-04-07 and 2026-08-20), #264 (reading JPEG 2000 lossless data, 2024-01-08). None
touches group 0002, which `readPart10Header` reads with the VRs UL, UI, OB and the other file meta VRs. In the
loader's own use a parse that fails throws in JavaScript (typed arrays are bounds-checked) and ends in the
"The image could not be decoded" refusal, never in a partial image. No hazard-relevant anomaly is handed to
`risk-management`.

## Monitoring

Per [PLAN-002](../plans/PLAN-002-maintenance-plan.md): reviewed at every dependency change, before every
release and at most 365 days apart (`soup_anomaly_max_age_days`), by the Software Architect role with the
human accountable. Releases of `dicom-parser` are unlikely (last 2023); the open issues above are re-read at each review. Hazard-relevant anomalies go to `risk-management` (RISK-003); defects affecting
MedHub become PRBs.

## Change log

- 2026-11-27 — Record created at 1.8.21 by TASK-102 (viewer phase #29): new direct runtime dependency and
  exact peer of the loader. First anomaly-list review.
