---
id: SOUP-045
type: soup
title: JPEG Lossless decoder (@cornerstonejs/jpeg-lossless-decoder-js)
status: approved
version: "1.0"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-11-29"
manufacturer: Cornerstone.js (cornerstonejs/JPEGLosslessDecoderJS)
soup_version: 2.2.1
anomaly_review: "2026-11-27"
anomaly_source: OSV.dev; GitHub Advisory Database; https://github.com/cornerstonejs/JPEGLosslessDecoderJS/security-advisories; https://github.com/cornerstonejs/JPEGLosslessDecoderJS/issues; https://github.com/cornerstonejs/cornerstone3D/issues/757
approved_by: Carlos Santiago Liceras
approved_on: "2026-11-29"
approved_digest: 728650a4e9b94823d118859859e6bc623c60e75c11c8735d34152ba6dc35c6e3
approval_note: self-approved
links:
  - target: ADD-022
    relation: relates_to
tags:
  - soup
  - layer:frontend
  - class:B
---

# SOUP-045 — JPEG Lossless decoder (@cornerstonejs/jpeg-lossless-decoder-js) 2.2.1

## Functional and performance requirements

Relied-on codec (decision H-2 (b)): decodes JPEG Lossless, Non-Hierarchical, Process 14 (1.2.840.10008.1.2.4.57)
and its First-Order Prediction form, SV1 (1.2.840.10008.1.2.4.70), in the decode worker of
`@cornerstonejs/dicom-image-loader` (SOUP-039; ADR-0025 decision 4). Relied on: **lossless**, the decoded
samples equal the encoded samples, with signed and unsigned handling as the loader applies it. No MedHub code calls it.

**Package name.** ADR-0025 decision 10 and TASK-102 name this codec `jpeg-lossless-decoder-js`. The package the
lock resolves and the loader imports is the scoped `@cornerstonejs/jpeg-lossless-decoder-js` 2.2.1; the unscoped
npm package of the same name is not installed. The version (2.2.1) is the one the plan gate confirmed.

## Required hardware and software environment

A browser with WebGL 2, ES module workers and WebAssembly (the viewer refuses with "This browser cannot
display images" when WebGL is missing, SR-019). React 18 (SOUP-025) hosts the viewer; Vite 5 bundles it as the
lazy chunk of `frontend/src/modules/dicom-viewer/ViewerPage.tsx` (build tooling, not SOUP). Development and CI
run Node 24.22.2 (decision H-7); the Vitest suite runs on Node 20.19.0 as well because the Cornerstone
packages are mocked there (ADR-0025 decision 9). Licence: MIT.

Plain JavaScript, no WebAssembly and no runtime dependency; it runs in the loader's module worker. Dependency of `@cornerstonejs/dicom-image-loader` 5.17.2, so the
exact version is held by `frontend/package-lock.json` (2.2.1, published 2026-09-11T14:05Z) and `npm ci`; not
a direct dependency of `frontend/package.json`, and its version line is not the 5.17.2 line (ADR-0025 decision 10).

## Anomaly list review

**Reviewed 2026-11-27** for JPEG Lossless decoder (@cornerstonejs/jpeg-lossless-decoder-js) 2.2.1 (TASK-102, viewer phase #29; Software Developer role, for the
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

**One hazard-relevant open anomaly, shared with SOUP-039: cornerstone3D #757** (an object in
1.2.840.10008.1.2.4.70 shown too bright; the loader's minimum and maximum pixel values differ from the file's
Smallest and Largest Image Pixel Value; a maintainer pointed at this codec on 2023-10-14; open; a fix was proposed
in a comment on 2026-08-13 but is not published). Details, the unreproduced status and the handling are in
SOUP-039; it is an input to RISK-003 and a PRB candidate for the human. Control: the TASK-246 reference image in
.4.70 and .4.57 with known sample values (lossless, so equal to the source within the +/-1 grey-level tolerance of
the task).

- OSV, the GitHub Advisory Database and the repository security advisories: nothing for 2.2.1.
- `cornerstonejs/JPEGLosslessDecoderJS` open issues: none (search 2026-11-27).
- 2.2.1 is 77 days old at the review; not deprecated.

A defect that returns wrong samples without an error would show a wrong image (RISK-003); the reference-image
control is therefore required before release, and this record stays the first place to look for a later
correction.

### Round 2 (browser smoke run, 2026-11-27)

A JPEG Lossless SV1 (.4.70) object whose stream was cut in half (a 256 x 256 16-bit image) was displayed by
Cornerstone with the top half decoded and the rest black, **with no error**: the decoder returns a full-size
buffer for a truncated stream. This is the partial display RISK-003 names. Control added in this task:
`firstFrameComplete.ts` refuses, as "The image could not be decoded", an encapsulated .4.57, .4.70, .4.80 or .4.90
object whose first frame does not end with the end-of-image marker 0xFFD9 (one 0x00 padding byte allowed); the
same object is now refused in the browser. **Not detectable this way:** a stream that is corrupted in the middle
but complete (a corrupted .4.70 object was displayed); lossless JPEG has no integrity check, so this stays with
the stored object's integrity and the reference-image control of TASK-246.

## Monitoring

Per [PLAN-002](../plans/PLAN-002-maintenance-plan.md): reviewed at every dependency change, before every
release and at most 365 days apart (`soup_anomaly_max_age_days`), by the Software Architect role with the
human accountable. The decoder's releases and cornerstone3D #757 are re-read at each review and before each release. Hazard-relevant anomalies go to `risk-management` (RISK-003); defects affecting
MedHub become PRBs.

## Change log

- 2026-11-27 — Record created at 2.2.1 by TASK-102 (viewer phase #29), as the lock resolves it (plan gate
  2026-11-27, ADR-0025 decision 10): relied-on codec of the allow-listed JPEG Lossless syntaxes. First
  anomaly-list review. Impact analysis: RISK-003 1.8.
- 2026-11-27 — Round 2 of TASK-102 (smoke run): truncated-stream behaviour recorded with the completeness check
  that controls it (RISK-003).
- 2026-11-29 — TASK-246 (TS-020 TC-020.11, Chromium, Firefox, WebKit): the decoder's output for JPEG Lossless SV1 (.4.70) and Process 14 (.4.57) objects equals the
  source samples exactly (CT signed 16 bit with a negative stored value, MR, DX, CR, a full-range and a narrow-range object); cornerstone3D #757 not reproduced
  (see SOUP-039). A stream altered in the middle with its end-of-image marker intact is decoded without error into an image with local errors (48 of 256 grid
  points differ from the undamaged image): no integrity check in this codec, as stated in RISK-003's residual. Impact: RISK-003.
