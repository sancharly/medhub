---
id: SOUP-046
type: soup
title: CharLS WebAssembly codec (@cornerstonejs/codec-charls)
status: approved
version: "1.0"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-11-29"
manufacturer: Cornerstone.js (cornerstonejs/codecs; a WebAssembly build of CharLS by Team CharLS)
soup_version: 1.2.7
anomaly_review: "2026-11-27"
anomaly_source: OSV.dev; GitHub Advisory Database; NVD (keyword charls); https://github.com/cornerstonejs/codecs/security-advisories; https://github.com/cornerstonejs/codecs/issues
approved_by: Carlos Santiago Liceras
approved_on: "2026-11-29"
approved_digest: 68a7c26784eab5486c01b8226df56f8cd55f25ea5da4b6273b2e7f8c7e231541
approval_note: self-approved
links:
  - target: ADD-022
    relation: relates_to
tags:
  - soup
  - layer:frontend
  - class:B
---

# SOUP-046 — CharLS WebAssembly codec (@cornerstonejs/codec-charls) 1.2.7

## Functional and performance requirements

Relied-on codec (decision H-2 (b)): decodes JPEG-LS Lossless (1.2.840.10008.1.2.4.80) in the decode worker of
`@cornerstonejs/dicom-image-loader` (SOUP-039; ADR-0025 decision 4). Relied on: lossless, the decoded samples
equal the encoded samples. No MedHub code calls it. The JPEG-LS near-lossless syntax (.4.81) is refused before
decode, so the near-lossless path of the codec is never reached.

## Required hardware and software environment

A browser with WebGL 2, ES module workers and WebAssembly (the viewer refuses with "This browser cannot
display images" when WebGL is missing, SR-019). React 18 (SOUP-025) hosts the viewer; Vite 5 bundles it as the
lazy chunk of `frontend/src/modules/dicom-viewer/ViewerPage.tsx` (build tooling, not SOUP). Development and CI
run Node 24.22.2 (decision H-7); the Vitest suite runs on Node 20.19.0 as well because the Cornerstone
packages are mocked there (ADR-0025 decision 9). Licence: MIT.

WebAssembly built with Emscripten, loaded by the worker. The asset `dist/assets/charlswasm_decode-*.wasm` (145 kB)
is a same-origin hashed file that must be served as `application/wasm`: the frontend image
`nginx:1.31.8-alpine` serves `.wasm` as `application/wasm` from its default `mime.types` (line
`application/wasm wasm;`, read from the image on 2026-11-27), and `frontend/nginx.conf` defines no `types`
override, so no nginx change was made; the reverse proxy passes the SPA through unchanged. A `Content-Security-Policy`
for the SPA must allow `'wasm-unsafe-eval'` (ADR-0025 decision 6, TASK-247). The package declares
`engines.node >= 0.14`. Dependency of `@cornerstonejs/dicom-image-loader` 5.17.2, held at 1.2.7 (published
2026-09-08T19:39Z) by `frontend/package-lock.json` and `npm ci`; not a direct dependency of `frontend/package.json`.

## Anomaly list review

**Reviewed 2026-11-27** for CharLS WebAssembly codec (@cornerstonejs/codec-charls) 1.2.7 (TASK-102, viewer phase #29; Software Developer role, for the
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

**No known anomaly in `@cornerstonejs/codec-charls` 1.2.7.** OSV, the GitHub Advisory Database and the
repository security advisories list nothing. NVD keyword search "charls" (2026-11-27) returns no CVE. The
`cornerstonejs/codecs` open issues (4: #69 J2K subsampling crash, #80 SQ length, #98 HTJ2K encode, #99 licence
text) do not concern CharLS. The CharLS version inside the WebAssembly build is not stated by the npm package
(the fork `cornerstonejs/charls` tracks `team-charls/charls`); the review therefore rests on the package's own
records, which is why the reference-image control matters: a JPEG-LS Lossless object with known sample values
(TASK-246) is decoded and compared. A memory-safety defect in a WebAssembly build runs inside the browser's
sandbox and ends in a trap (no image); a silent change of samples would show a wrong image, which the reference
control is meant to catch (RISK-003). No hazard-relevant anomaly is handed to `risk-management`.

### Round 2 (browser smoke run, 2026-11-27)

A JPEG-LS object corrupted in the middle and one cut in half were each refused with "The image could not be decoded"
(CharLS reports an error and the loader rejects). A complete JPEG-LS stream with altered bytes that still decodes
would show altered samples; the reference control of TASK-246 and the end-of-image check of
`firstFrameComplete.ts` (truncation) are the controls.

## Monitoring

Per [PLAN-002](../plans/PLAN-002-maintenance-plan.md): reviewed at every dependency change, before every
release and at most 365 days apart (`soup_anomaly_max_age_days`), by the Software Architect role with the
human accountable. Releases of `@cornerstonejs/codec-charls` and the CharLS version they bundle are read at each review. Hazard-relevant anomalies go to `risk-management` (RISK-003); defects affecting
MedHub become PRBs.

## Change log

- 2026-11-27 — Record created at 1.2.7 by TASK-102 (viewer phase #29), as the lock resolves it (plan gate
  2026-11-27): relied-on codec of JPEG-LS Lossless. First anomaly-list review. Impact analysis: RISK-003 1.8.
- 2026-11-27 — Round 2 of TASK-102 (smoke run): a real JPEG-LS Lossless object (encoded with this package's own
  encoder) decoded to the same image as the uncompressed reference in Chromium; corrupt and truncated streams refused.
