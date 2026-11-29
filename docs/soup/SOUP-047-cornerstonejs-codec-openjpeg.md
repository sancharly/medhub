---
id: SOUP-047
type: soup
title: OpenJPEG WebAssembly codec (@cornerstonejs/codec-openjpeg)
status: approved
version: "1.0"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-11-29"
manufacturer: Cornerstone.js (cornerstonejs/codecs; a WebAssembly build of OpenJPEG by the Universite catholique de Louvain)
soup_version: 1.3.6
anomaly_review: "2026-11-27"
anomaly_source: OSV.dev; GitHub Advisory Database; NVD (CPE uclouvain:openjpeg); https://github.com/cornerstonejs/codecs/security-advisories; https://github.com/cornerstonejs/codecs/issues
approved_by: Carlos Santiago Liceras
approved_on: "2026-11-29"
approved_digest: b410d7090123ac6a8236e21d1596b4f1108243d7bc341001e34441f0e7ccf559
approval_note: self-approved
links:
  - target: ADD-022
    relation: relates_to
tags:
  - soup
  - layer:frontend
  - class:B
---

# SOUP-047 — OpenJPEG WebAssembly codec (@cornerstonejs/codec-openjpeg) 1.3.6

## Functional and performance requirements

Relied-on codec (decision H-2 (b)): decodes JPEG 2000 Lossless Only (1.2.840.10008.1.2.4.90) in the decode worker
of `@cornerstonejs/dicom-image-loader` (SOUP-039; ADR-0025 decision 4). Relied on: lossless, the decoded samples
equal the encoded samples. No MedHub code calls it. JPEG 2000 (lossy-capable, .4.91) is refused before decode.

## Required hardware and software environment

A browser with WebGL 2, ES module workers and WebAssembly (the viewer refuses with "This browser cannot
display images" when WebGL is missing, SR-019). React 18 (SOUP-025) hosts the viewer; Vite 5 bundles it as the
lazy chunk of `frontend/src/modules/dicom-viewer/ViewerPage.tsx` (build tooling, not SOUP). Development and CI
run Node 24.22.2 (decision H-7); the Vitest suite runs on Node 20.19.0 as well because the Cornerstone
packages are mocked there (ADR-0025 decision 9). Licence: MIT.

WebAssembly built with Emscripten. The asset `dist/assets/openjpegwasm_decode-*.wasm` (260 kB) is a same-origin
hashed file served as `application/wasm` (the frontend image `nginx:1.31.8-alpine` does so from its default
`mime.types`; no `frontend/nginx.conf` change, see SOUP-046). The decoder accepts a bare J2K codestream and,
when the object carries one, a JP2 file (`J2KDecoder.hpp` creates a J2K or JP2 codec). The package declares
`engines.node >= 0.14`. Dependency of `@cornerstonejs/dicom-image-loader` 5.17.2, held at 1.3.6 (published
2026-09-09T15:03Z) by `frontend/package-lock.json` and `npm ci`; not a direct dependency of `frontend/package.json`.

## Anomaly list review

**Reviewed 2026-11-27** for OpenJPEG WebAssembly codec (@cornerstonejs/codec-openjpeg) 1.3.6 (TASK-102, viewer phase #29; Software Developer role, for the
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

**Upstream OpenJPEG CVE list, reviewed for the bundled version.** The npm package does not state the OpenJPEG
version, and the WebAssembly binary carries no version string; the `cornerstonejs/openjpeg` fork (the build's
submodule, `packages/openjpeg/extern/openjpeg`) declares version **2.5.0** in its `CMakeLists.txt`
(`OPENJPEG_VERSION_MAJOR 2`, `MINOR 5`, `BUILD 0`, read 2026-11-27); the commit that this exact npm version was
built from is not stated, so 2.5.0 is the version line, not a proven build. NVD (CPE `uclouvain:openjpeg`, 82
CVEs in all, 2026-11-27) lists, for the 2.5.0 line:

- CVE-2023-39327 (4.3, large loop printing warnings on a crafted file), CVE-2023-39328 (5.5, bypass of the
  CVE-2019-6988 protection, crash), CVE-2023-39329 (6.5, resource exhaustion in `opj_t1_decode_cblks`) and
  CVE-2025-50952 (6.5, NULL dereference in `dwt.c`): all denial of service (a loop, a crash, a trap). In the
  browser a trap or a long loop in the decode worker ends in no image or a stalled tab, never a wrong image.
- CVE-2025-54874 (9.8): out-of-bounds heap write in `opj_jp2_read_header` for 2.5.1 through 2.5.3 when the stream
  is too short. NVD does not list 2.5.0 as affected; if the build is in fact a later line, the JP2 box path
  would be the exposed one. A write inside the WebAssembly linear memory does not leave the browser sandbox;
  its worst effect on MedHub is a wrong or missing image, which is the reason the reference control below is
  required.
- Older CVEs (2.4.0 and earlier) are fixed before 2.5.0.

- OSV, the GitHub Advisory Database and the repository security advisories: nothing for
  `@cornerstonejs/codec-openjpeg` 1.3.6.
- `cornerstonejs/codecs` issue **#69** (open, 2026-06-14): `J2KDecoder::decode()` throws a WebAssembly
  "memory access out of bounds" for a J2K codestream with component subsampling (XRsiz/YRsiz > 1), reported for
  v1.3.0 on digital mammography; **fail-closed**: it traps, the loader rejects, MedHub shows "The image could not
  be decoded" and no image. Subsampled components are not produced by CT, MR or X-ray (CR, DX) acquisition in
  the SR-017 scope. Related fixes in 1.3.4 and 1.3.5 (correctness and decoded image dimensions) are included
  in 1.3.6.
- 1.3.6 itself is "version bump only" (changelog 2026-09-09).

No hazard-relevant anomaly is open for the functions relied on. The residual risk is a silent change of samples
or dimensions in the WebAssembly decode, which only a decode with known values shows: the control is TASK-246
(a generated object in .4.90 with known sample values, compared at marked pixels), part of RISK-003's
reference-image row.

### Round 2 (browser smoke run, 2026-11-27)

A real JPEG 2000 Lossless object (made with `opj_compress`) decoded to the same image as the uncompressed
reference. **A JPEG 2000 codestream with a damaged main header made the codec log "required QCD marker not found" and
"failed to read the header" to the console and return an empty buffer, with no exception**: the loader
(`decodeJPEG2000`, SOUP-039) does not check the result, so the viewer showed a black image. Control added:
`assertComplete` refuses an image with fewer samples than rows times columns, and the same object now shows "The
image could not be decoded"; a stream cut in half is refused by the end-of-image check. A damaged stream that still
decodes to the right size shows wrong samples without an error: the reference-image control of TASK-246
(a .4.90 object with known values) is the control, and the residual is stated in RISK-003.

## Monitoring

Per [PLAN-002](../plans/PLAN-002-maintenance-plan.md): reviewed at every dependency change, before every
release and at most 365 days apart (`soup_anomaly_max_age_days`), by the Software Architect role with the
human accountable. Releases of `@cornerstonejs/codec-openjpeg`, the OpenJPEG version they bundle and upstream OpenJPEG CVEs are read at each review. Hazard-relevant anomalies go to `risk-management` (RISK-003); defects affecting
MedHub become PRBs.

## Change log

- 2026-11-27 — Record created at 1.3.6 by TASK-102 (viewer phase #29), as the lock resolves it (plan gate
  2026-11-27): relied-on codec of JPEG 2000 Lossless Only. First anomaly-list review, including the upstream
  OpenJPEG CVE list. Impact analysis: RISK-003 1.8.
- 2026-11-27 — Round 2 of TASK-102 (smoke run): the silent decode failure recorded with its control.
