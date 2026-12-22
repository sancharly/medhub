---
id: RISK-003
type: risk
title: DICOM image rendered incorrectly or the wrong study displayed
status: approved
version: "1.11"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-22"
hazard: An imaging study displayed with wrong pixel data, wrong window/level, wrong orientation or laterality, or belonging to another study.
cause: A defect in DICOM parsing, frame selection, transfer-syntax handling or viewport state (or a browser-specific rendering quirk), an object in a transfer syntax the backend cannot decode faithfully being decoded anyway, or decoded pixel data served under a media type that presents it as a DICOM object → the viewer shows an image that does not faithfully represent the acquired data → the clinician interprets it as the patient's image.
harm: Missed or wrong diagnosis leading to wrong or delayed treatment.
severity_initial: 4
probability_initial: 3
severity_residual: 4
probability_residual: 2
acceptability: alarp
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-22"
approved_digest: 4c31216e5729214bd38ad8c25f985a71edf1942f7f9f7c577261a9b4a53f3517
approval_note: self-approved
links:
  - target: SOUP-015
    relation: relates_to
  - target: SOUP-037
    relation: relates_to
  - target: SOUP-038
    relation: relates_to
  - target: SOUP-039
    relation: relates_to
  - target: SOUP-040
    relation: relates_to
  - target: SOUP-041
    relation: relates_to
  - target: SOUP-042
    relation: relates_to
  - target: SOUP-043
    relation: relates_to
  - target: SOUP-045
    relation: relates_to
  - target: SOUP-046
    relation: relates_to
  - target: SOUP-047
    relation: relates_to
tags:
  - hazard:misinterpretation
  - class:B
---

# RISK-003 — DICOM image rendered incorrectly or the wrong study displayed

## Hazard

An imaging study displayed with wrong pixel data, wrong window/level, wrong orientation or laterality, or belonging to another study.

## Sequence of events

A defect in DICOM parsing, frame selection, transfer-syntax handling or viewport state (or a browser-specific rendering quirk) → the viewer shows an image that does not faithfully represent the acquired data → the clinician interprets it as the patient's image.

Two transfer-syntax causes are explicit since CR-008 (2026-11-25), when the backend frame path becomes
reachable and decodes for real for the first time (PRB-048, PRB-046):

- An object whose transfer syntax the module cannot decode faithfully — a compressed syntax with no
  decoder installed, a lossy syntax, an unknown UID, or no declared syntax that pydicom would guess — is
  decoded anyway, or partly, and the result is returned as frame N.
- The decoded samples of a frame (raw array bytes with no header) are labelled `application/dicom`, as
  the endpoint did before CR-008, so a consumer could read them as a DICOM object and misinterpret them.

Causes on the browser side, explicit since the viewer phase (#29, 2026-11-27), when the frontend decodes
and renders for the first time (ADR-0025):

- A client-side decoder (the `dicom-image-loader` worker and its codecs, SOUP) or the modality/VOI pipeline
  produces wrong values, or a lossy-compressed object is shown as if it were the acquired image.
- The slices of a series are mis-ordered (one object per slice in MedHub attachments, or a multi-frame
  object), or two series are interleaved in one stack.
- Viewport or cache state of a previously opened study (Cornerstone image cache, `fileManager` index)
  is shown for the next study, or the slice index or identity shown does not belong to the rendered image.
- A control changes the image in a way the display does not state (window, zoom, a flip).

Shown by the TASK-102 implementation and its started-stack run (2026-11-27):

- The loader reports success for a load that failed (`StackViewport.setStack` settles every load and
  resolves; a failed JPEG 2000 decode returns an empty buffer; a short uncompressed pixel buffer), and a
  black viewport is shown with no message; or a truncated lossless JPEG stream is displayed as a partial
  image with no message.
- An image id is reused after a purge and a load still in flight writes the previous study's data set
  under it, so the next study is shown with the previous study's pixels and metadata.
- The browser drops WebGL contexts after repeated study changes, so the viewport stops showing what was
  loaded.
- **A lossless JPEG, JPEG-LS or JPEG 2000 pixel stream damaged in the middle but complete** (the stored
  object itself is damaged, for example before upload) is decoded without error and displayed with local
  errors and no message: these formats carry no integrity check, so the viewer cannot tell it from a good
  stream.

## Hazardous situation

A clinician interprets an image that is not, or does not faithfully represent, the patient's study.

## Harm

Missed or wrong diagnosis leading to wrong or delayed treatment.

## Software items involved

SI-MOD-DICOM-BE (pydicom parsing, frame endpoint; ADD-015), SI-MOD-DICOM-FE (viewport, controls; ADD-022), SOUP: pydicom 3.0.2 (SOUP-015), NumPy 2.5.5 (SOUP-037, decoded frame arrays, from CR-008) and the browser rendering stack. From the viewer phase (#29; records created by TASK-102 and TASK-103, then linked here): Cornerstone3D `@cornerstonejs/core`, `dicom-image-loader`, `metadata`, `utils`, `tools` and `dicom-parser` (SOUP-038 to SOUP-043), the three codecs that decode the allow-listed compressed syntaxes, `@cornerstonejs/jpeg-lossless-decoder-js`, `@cornerstonejs/codec-charls` and `@cornerstonejs/codec-openjpeg` (SOUP-045 to SOUP-047, TASK-102; decision H-2 (b)), SOUP-044 reserved for vtk.js, SI-FE-MODREG (ADD-021) for the entry point.

## Initial risk

Severity 4 — Serious (misinterpretation of imaging) — × probability 3 (Occasional) → **alarp** per `risk_matrix` in
`docs/medtrace.yml` ([PLAN-005](../plans/PLAN-005-risk-management-plan.md)). Following the plan's software
convention, P1 — the probability of the software fault itself — is taken as 1 (the fault is assumed to
occur); the score is severity × P2, the probability that the hazardous situation leads to the harm.

## Risk control measures

| Measure | Type | Implemented by | Verified by |
|---|---|---|---|
| Render only from the authoritative DICOM object served by the backend, no client-side re-encoding | Design | SR-017 | Earlier state (2026-11-15, superseded by the evidence below): not verifiable, the DICOM module was not installed in the started stack (PRB-048) and NumPy was missing (PRB-046). CR-008 makes the backend half verifiable: the whole-object path returns the stored object byte-for-byte (SR-017 AC 8; TASK-235). **Backend half verified 2026-11-26 (TASK-239):** TS-019 TC-019.10 passed in the module suite, and on a started stack `GET /studies/{id}` returned 200 `application/dicom` with a SHA-256 equal to the uploaded object (TC-019.5 backend part); the browser half stays with the viewer phase (#29). **Viewer phase plan (2026-11-27, ADR-0025 decision 1):** the viewer fetches only the whole object through `ApiClient` and hands the unchanged bytes to the loader (`fileManager`); planned verification TS-020 TC-020.1 and TC-020.2 (TASK-102: only the module endpoint requested; bytes passed equal the response) and TC-020.11 (TASK-246, reference images in a browser). **Browser half, unit level, executed 2026-11-27 (TASK-102 round 2):** TS-020 TC-020.4 (the case planned here as TC-020.1 and TC-020.2 is numbered TC-020.4 in TS-020 1.1): exactly one request, to the module endpoint without `frame`, and the bytes given to `fileManager.add` equal the response; negative control (first byte dropped) fails it. **Rendered-image half executed 2026-11-29 (TASK-246):** TS-020 TC-020.11 on a started stack through the reverse proxy and the shipped CSP, in Chromium 159, Firefox 159 and WebKit 27.2: the 26 compared reference objects (CT, MR, DX, CR; uncompressed and the four lossless syntaxes) render with every modality-LUT value exact and every grey level within +-1 (worst error 0.61), from the unchanged bytes the module endpoint returned |
| Explicit, tested viewer controls for window/level, zoom, pan and series navigation | Design | SR-018; TASK-103 | Earlier state: not implemented. **Viewer phase plan (2026-11-27):** stack tools only, no rotate, flip or invert; current window, zoom and "slice i of n" shown from the rendered image; Reset; verified by TS-021 TC-021.1 to TC-021.5 (TASK-103, unit, executed 2026-11-27 and 2026-11-28, and a started-stack Chromium run) and, **executed 2026-11-29 (TASK-246)**, TC-021.6 (the slice index, an eight-cell marker and the Laterality read on the rendered pixels for every slice of a 20-slice and of a shuffled 150-slice series: 170 of 170 correct in each of Chromium, Firefox and WebKit) and TC-021.7 (the same window, zoom and slice readings and the same picture changes in the three engines; **Safari passed 2026-11-29** by manual protocol, checks 6 and 7; **Edge pending**) |
| Verification against reference images per supported browser each release | Protective | SR-019, TASK-111; TASK-246 | TS-012. **Viewer phase plan (2026-11-27):** TS-012 holds no reference-image case (the viewer did not exist); first executed by TASK-246 on a started stack: generated CT, MR and X-ray fixtures with known values in Explicit VR LE and the allow-listed lossless compressed syntaxes, compared at marked pixels within ±1 grey level; Chromium, Firefox and WebKit through Playwright (dev tooling, not SOUP) and a manual pass on Safari and Edge (decision H-5); TS-020 TC-020.11. TASK-111 keeps the per-release pass. **Reference cases added 2026-11-27 (TASK-102 QA-R2-2, human decision (b)):** cornerstone3D #757 (a JPEG Lossless SV1 .4.70 object shown too bright, wrong min/max), #1925 (a fractional Rescale Slope reported to give a black image) and a stream damaged in the middle but complete; each case records whether the load succeeded or was refused (decode message) separately from the rendered grey levels, so a black render is never taken for a refusal or the reverse; a PRB only if #757 or #1925 reproduces (TASK-246 step 1). **Executed 2026-11-29 (TASK-246), TS-020 TC-020.11 and the reference set `frontend/tests/dicom-reference/` (30 synthetic objects, `cases.json`), on a started stack in Chromium 159, Firefox 159 and WebKit 27.2 (Playwright 1.65.1):** 26 compared cases `rendered`, modality-LUT values exact, grey levels within +-1 in all three; JPEG Baseline `refused`; **#757 not reproduced** (SV1, full-range and narrow-range objects, with and without a declared window); **#1925 not reproduced** (slope 0.5 and 0.25, uncompressed and SV1); no black render. The damaged-but-complete outcomes are the stated residual, not a pass of this control (Residual risk). **Safari, manual pass 2026-11-29** (Safari 26.6.2 on macOS 26.6.2 (25G83); protocol `frontend/tests/dicom-reference/manual-safari-edge-protocol.md`, checks 1 to 8 passed on the objects it names; tester's observation, no grey-level readings or screenshots). **Not executed: Edge**, the per-release repetition (TASK-111) and real, non-synthetic studies |
| Metadata (patient, study, series) displayed alongside the image so a mismatch is visible | Information for safety | SR-017 AC 12; TASK-242 | Earlier state (2026-11-15): not verifiable, no viewer. **Viewer phase plan (2026-11-27):** exactly the SR-017 AC 12 values shown beside the image from the displayed object, each labelled: Patient's Name (0010,0010), Patient ID (0010,0020), Patient's Birth Date (0010,0030), Study Date (0008,0020), Study Description (0008,1030), Series Number (0020,0011), Series Description (0008,103E), laterality (Image Laterality (0020,0062), else Laterality (0020,0060), else the Frame Laterality (0020,9072) of the displayed frame, from the shared functional groups, else from the per-frame functional group of that frame) and orientation markers from Image Orientation (Patient) (0020,0037) wherever the object holds it (top level, else the shared functional groups, else the per-frame functional group of the displayed frame), else Patient Orientation (0020,0020); "not in file" when absent or empty; the MedHub patient whose entry holds the attachment, from server data only, labelled distinctly next to them, so a mismatch is visible (no automatic match check: the side-by-side display is the control); nothing carried over from a previous study. **Aligned with the human's decisions of 2026-11-28 (SR-017 AC 12; implemented by TASK-242):** the laterality and orientation sources above; the study is refused, no image and the reason stated, when the entry's attachment list answers 403 or 404 or when the identity values cannot be read from the object (as distinct from an absent or empty value, "not in file"), Download kept (a refusal is availability, RISK-007); on a temporary failure of the attachment-list check (network error, timeout, 5xx) the image is shown with "MedHub patient: unknown (could not be checked)". Verified by TS-020 TC-020.7 (TASK-242, executed 2026-11-28: unit, real metadata provider, started-stack and dev-server browser runs; QA round 2 approved). **TASK-246 (2026-11-29):** the panel beside the image (patient, study, series, Laterality, the MedHub patient) was present in every one of the 30 reference screenshots, and in the 20- and 150-slice runs the Laterality in the panel followed the slice drawn for every slice in Chromium, Firefox and WebKit (TS-021 TC-021.6) |
| Stored-size and declared-decoded-size bounds checked before any pixel data is decoded (150 MiB stored, 1 GiB decoded, CR-006 D-2); a decode that fails part-way returns an RFC 7807 error and no image, so a malformed or truncated object fails loudly and is never shown partly (CR-006, PRB-006). Corrected in 1.2: the 1.1 row named SR-031, TASK-135, TS-008 and TS-011, but no bound was implemented | Protective | SR-017 AC 6; TASK-218 | TS-019 TC-019.1 to TC-019.4 (`backend/modules/dicom_viewer/tests/test_size_bounds.py`; decode stubbed, PRB-048): over-bound stored size and declared decoded size are refused before the read or decode, a truncated pixel stream gives an error and no image, an object exactly at both bounds is not refused. A real render of a 150 MiB reference study is not yet shown |
| Transfer-syntax allow-list checked before any decode: `?frame=N` is served only for Implicit VR Little Endian, Explicit VR Little Endian, Deflated Explicit VR Little Endian, Explicit VR Big Endian and RLE Lossless (all lossless, decoded by pydicom and NumPy without a plugin, CR-008 D-3 (a)); any other UID, or none, is refused from the file meta information alone with an RFC 7807 400, rule `dicom_transfer_syntax_unsupported`, naming the UID, no pixel bytes, `pixel_array` never called; order stored size, then transfer syntax, then declared decoded size, then decode (CR-008, PRB-046) | Design | SR-017 AC 10, AC 6; TASK-234 | TS-019 TC-019.6 (JPEG Baseline, JPEG 2000, unknown and missing UID refused) and TC-019.8 (check order), passed 2026-11-26 (TASK-239); negative control run that day: allow-list removed and the TC-019.6 tests fail, restored and they pass; on a started stack a JPEG Baseline object with `?frame=0` answered 400 `dicom_transfer_syntax_unsupported` |
| Frame response correctly labelled and exact: a decoded frame is `application/octet-stream` with a documented layout (C order, native byte order, dtype from BitsAllocated and PixelRepresentation, ADD-015), never `application/dicom`; its bytes equal the known sample values of frame N for single- and multi-frame objects in every supported syntax (CR-008 D-4) | Design | SR-017 AC 9; TASK-235 | TS-019 TC-019.9 (real decodes on generated fixtures, compared with the known values), TC-019.11 (frame out of range) and TC-019.13 (trailing bytes: under one frame ignored, a whole extra frame refused), passed 2026-11-26 (TASK-239); system level TC-019.5 backend frame part executed 2026-11-26 on a started stack: a 4-frame 16-bit object, `?frame=0` and `?frame=3` answered 200 `application/octet-stream` with bytes equal to the known values (78 ms and 16 ms), `?frame=4` answered 400 |
| No user-interface control presents a download as opening the viewer: the "Open in viewer" link is removed, Download stays, until the viewer phase (#29) adds an entry point that obtains the study only through the module endpoint (CR-008 D-5) | Information for safety | SR-017 AC 11; TASK-237 | TS-019 TC-019.12 (`AttachmentItem` and `ClinicalEntriesPage` tests), passed 2026-11-26 (TASK-239; frontend suite 412 passed on Node 20.19.0) |
| The operator documentation names the transfer syntaxes the frame path decodes and states that others are refused there but still downloadable whole (CR-008 P-2) | Information for safety | SR-017 AC 10; TASK-238 | Review of `infra/DEPLOY.md` (TASK-238 QA, 2026-11-25; its LOW findings are closed in TASK-239); information for safety, no automated test |
| Client transfer-syntax allow-list checked from the file meta information before the object reaches the decoder: the five CR-008 D-3 syntaxes plus JPEG Lossless Process 14 (1.2.840.10008.1.2.4.57) and SV1 (.4.70), JPEG-LS Lossless (.4.80) and JPEG 2000 Lossless Only (.4.90) (decision H-2 (b), 2026-11-27); any other UID, or none, refused with the UID named, no image, Download kept; lossy syntaxes refused (ADR-0025 decision 4); the three codecs that decode the four compressed syntaxes are SOUP with their own anomaly reviews (SOUP-045 to SOUP-047) | Design | SR-017 AC 4, AC 11; TASK-102 | Planned (viewer phase, 2026-11-27): TS-020 TC-020.3 (each of the nine UIDs passes; JPEG Baseline, JPEG Extended, JPEG-LS near-lossless, JPEG 2000 lossy, HTJ2K, unknown and missing refused before the loader is called); TC-020.11 (reference images decoded from .4.57, .4.70, .4.80 and .4.90 fixtures equal the known values, TASK-246). **Unit level executed 2026-11-27 (TASK-102 round 2):** the allow-list case is numbered TC-020.5 in TS-020 1.1 (not TC-020.3): the nine UIDs pass, the refused UIDs, a prefix of an allowed UID, no (0002,0010) and no preamble are refused before `showStudy`; negative controls (.4.90 swapped for .4.91, refusal skipped) fail it. Started stack, Chromium: .4.70, .4.80 and .4.90 render, JPEG Baseline refused with its UID named (TS-020 system results, screenshots 04 to 07). **TC-020.11 executed 2026-11-29 (TASK-246):** the .4.57, .4.70, .4.80 and .4.90 objects of CT, MR, DX and CR decode to the known values in Chromium, Firefox and WebKit, and JPEG Baseline is refused with the UID named and no image |
| Series ordered by position along the slice normal; missing or inconsistent geometry or duplicate positions fall back to Instance Number with a visible notice; one Series Instance UID per stack (ADR-0025 decision 5) | Design | SR-017 AC 3; TASK-243 | **Executed 2026-11-28 (TASK-243, QA round 1 APPROVED; the working tree, not yet committed): TS-020 TC-020.8, TC-020.9 and TC-020.10.** *The rule as implemented:* slices are ordered by position along the normal of Image Orientation (Patient) (row x column), ascending; when the geometry is ambiguous (a slice without position or orientation, orientations differing by more than 1e-3, two slices within 1e-3 mm along the normal) the order is the Instance Number and a visible notice lists the reasons; when the Instance Numbers cannot order the series either (missing or shared) the series is refused and no image is shown; a multi-frame object keeps its frame order, with a notice when its frame positions disagree; only the series of the opened object is stacked (an object of another series is dropped before it is checked or decoded, and an object that names no series fetches no sibling); an unassignable or failed sibling (transfer syntax outside the allow-list, truncated, decode failure, unreadable data set, fetch 403 or 500) refuses the whole series, the opened slice included, so the study is never shown with a hole (Download kept, RISK-007); attachments of another `patientId` are not fetched (RISK-002). *Unit evidence:* `series.test.ts` (29 cases), `objectCheck.test.ts`, the five real-metadata-provider cases of `cornerstone.realIdentity.test.ts` (describe `series geometry read from the real metadata provider`: numeric DS and IS values and the per-frame sequences reach `series.ts` as it reads them; Node >= 24), `cornerstone.test.ts` (`showSlices: progressive stack`, `loadObject: one more slice of the series`) and `ViewerPage.series.test.tsx` (shuffled order whatever the arrival order or Instance Numbers, notice shown or absent, refusals, series isolation, the opened slice first and at most four requests in flight, the identity and markers following the slice drawn). Negative controls by the developer (reversed sort, tolerance 1e-1, dropped multi-frame check, not comparing the series, dropped data-set check, five in flight, stack set at index 0, window not restored, fixed image id) each fail a case. *Independent QA check:* 62 mutants on a scratch copy, **58 killed**; the survivors are F6 (`useSeries` ignoring a rejected `showSlices`), I2 (identity given the stack index, not the frame index, with no multi-frame object that is not the first of the series), S8 (no generation check after `setStack`), all test gaps carried as QA-R1-4, and G8, equivalent (with no verified patient the filter matches nothing). *Browser evidence (dev server, stub API, synthetic pydicom phantoms; the developer's run and QA's headless Firefox run):* shuffled 5-slice series, one file per slice, uploaded out of order with delayed arrival; shuffled 6-slice series with reversed Instance Numbers in one entry beside two slices of another series, a PNG and another patient's object ("Slice 4 of 6" kept while loading, Home to End 1 to 6, the other series opened alone as "1 of 2"); a shuffled 40-slice oblique series (the slice at 85 mm shown as "18 of 40"); a missing position (notice, Instance Number order); a truncated slice (series refused, no image); an odd-length, NUL-padded Series Instance UID (grouped). *Executed 2026-11-29 (TASK-246), in place of the planned TC-020.11 run named next:* on a started stack, production build, proxy and CSP, a shuffled 20-slice series and a shuffled 150-slice 512 x 512 CT (one object per slice, random upload order, Instance Numbers not in position order) were walked slice by slice in Chromium, Firefox and WebKit: for every slice the index "Slice i of n", the marker read from the rendered canvas and the Laterality in the panel agreed, no notice, 150 of 150 slices loaded (TS-021 TC-021.6; QA-R1-7 of TASK-243 closed). *The wording planned before that run:* TC-020.11 on a started stack (shuffled 20-slice series, and a shuffled 150-slice CT with its order checked, TASK-246 step 3), which also shows the rule with the production build, the reverse proxy and the CSP. *Open findings (TASK-243 QA round 1, none a wrong image):* QA-R1-1 (see the change analysis below, fixed before the commit), QA-R1-2 (the window of the opened slice forced on the series; the status shows the window drawn), QA-R1-3 (siblings may start up to 41 ms before the opened image's first render is reported), QA-R1-5 (a refusal names the wrong study part), QA-R1-6 (phone layout, the notice pushes the bottom orientation marker out of view; the panel states the orientation in text) |
| No state of another study shown: rendering engine destroyed and Cornerstone cache and `fileManager` purged on unmount and on every study change; slice index and identity bound to the rendered image id; a new study starts at its own initial viewport state (ADR-0025 decision 8). **As implemented by TASK-102 (round 2, QA-R1-1):** no image id is ever reused (every study gets a new `dicomfile:<n>`; `purge` removes only this adapter's files and never resets the loader's file index), and a load that settles after its study was superseded is discarded with what it wrote (data set, cached image, metadata, file) | Design | SR-017 AC 12; TASK-102, TASK-242, TASK-103 | TS-020 TC-020.6 (purge called), TC-020.7 (A then B shows only B), TS-021 TC-021.2, and **TC-020.13 executed 2026-11-29 (TASK-246): after study A and then study B and after the session ended by inactivity, the Cornerstone image cache, file list and engine hold nothing of A (and nothing at all after the timeout) in Chromium, Firefox and WebKit; Chromium heap snapshots find A's identity strings nowhere once B is open (positive controls present)**. **TC-020.6 executed 2026-11-27 (TASK-102 round 2):** two consecutive studies get different ids; a late load after a purge leaves nothing cached; `cornerstone.realLoader.test.ts` runs the adapter against the real 5.17.2 file manager and data set cache (Node >= 22.13) and fails on the old behaviour with study A's transfer syntax; started stack, Chromium: quick switches of 7 and 4 study changes show the last study only (screenshots 12, 13). TC-020.7 executed 2026-11-28 (TASK-242) |
| Refusal instead of a silent or partial image, client side (TASK-102 round 2, QA-R1-2 and the started-stack run): the image is loaded and awaited (`imageLoader.loadAndCacheImage`) before `setStack`, so a loader failure reaches "The image could not be decoded" instead of a black viewport; an image with fewer samples than rows × columns is refused (a failed JPEG 2000 decode returns an empty buffer; a short uncompressed buffer); every frame of an encapsulated lossless object (JPEG Lossless .4.57 and .4.70, JPEG-LS Lossless .4.80, JPEG 2000 Lossless .4.90) is checked for its end-of-image marker before the loader, each frame cut with the loader's own frame boundaries (the basic offset table; when it is empty and the fragment count differs from the frame count, a table built from the JPEG markers; otherwise one fragment per frame), and the object is refused as a whole when any frame lacks the marker or cannot be cut (TASK-103 round 2, CR-010). History: TASK-102 checked frame 1 only, and with an empty basic offset table it tested the end of the last frame instead, so a truncated frame 1 was shown partly black with no message (PRB-099, critical, found by TASK-103 QA-R1-1; not released); Cornerstone runs with one WebGL context (`webGlContextCount: 1`) and the WebGL probe runs once and releases its context, so repeated study changes do not exhaust the browser's contexts | Protective | SR-017 AC 5; TASK-102, TASK-103 (CR-010) | TS-020 TC-020.3, executed 2026-11-27 (unit: load rejects while `setStack` resolves, 0 and 15 samples for 16 pixels, truncated codestream, each with `render` not called; QA round 2 killed the mutants without `loadAndCacheImage`, without the sample check or with it weakened, without the end-of-image check, without `webGlContextCount` and without `loseContext`). Started stack, Chromium: a damaged JPEG 2000 main header, a short Explicit LE pixel buffer and a JPEG Lossless SV1 cut in half show the decode message (screenshots 08, 09, 11; 08 to 10 predate the end-of-image check); 24 study changes give no WebGL context warning. The TC-020.3 evidence covers TASK-102's first-frame check, and it missed the empty-table case (PRB-099). **Every-frame check executed 2026-11-28 (TASK-103 round 2, CR-010, commit b30057b; QA round 2 APPROVED):** `frontend/src/modules/dicom-viewer/everyFrameComplete.test.ts` (frame 1, frame 2 and a middle frame truncated, each with an empty offset table and with one; frames split over several fragments, .4.70 and .4.80; the padding byte; complete objects accepted), recorded as TS-020 TC-020.3 and TS-021 TC-021.2; QA's independent probe (a 2-frame .4.70 object with an empty table, built without the test helper: frame 1 truncated, frame 2 truncated, frame 1 truncated with a table and 3 frames declared with 2 present each refused, both frames complete accepted); negative controls run as mutants on a scratch copy, 17 of 18 killed (among them the old `readEncapsulatedPixelData` whole-pixel read, frame 0 only, no fragmented-frame rule, table path ignored, the page skipping the check); started stack, Chromium: the 2-frame .4.70 empty-table object with frame 1 cut and with frame 2 cut shows the decode message, the complete object renders both slices (`docs/design-outputs/tasks/TASK-103-smoke-screenshots/` 17 to 20). **Not covered:** a stream damaged in the middle but complete (Residual risk). The end-marker first byte (TASK-103 QA-R2-1, the one surviving mutant): a truncated stream whose last byte is `0xD9` not preceded by `0xFF` passed every test with the `0xFF` test removed; the production check is correct. Closed by TASK-242, which adds a `[...body, 0x12, 0xd9]` truncated case to `everyFrameComplete.test.ts` (TASK-242 QA round 1 confirmed it kills the mutant), pending TASK-242's approval |
| Stored object verified against the SHA-256 recorded at upload on every download or open, a DICOM study included; a mismatch is not served (502, FAILURE audit row) | Protective | SR-013 AC 5 (CR-002, RISK-012) | TS-007 TC-007.6 to TC-007.8 and TC-007.13. Covers damage to the stored object after upload; damage present in the file before upload is outside it (Residual risk) |

## Residual risk

Severity 4 (unchanged — controls reduce probability, not severity) × probability 2
(Remote) → **alarp**, derived from `risk_matrix`. **Status at 1.9 (2026-11-29):** the viewer is built (TASK-102, TASK-103, TASK-242, TASK-243) and its controls were verified on a started stack by TASK-246 (see "Change analysis (TASK-246)" below), and the manual Safari pass was run by the owner on 2026-11-29 (all 8 checks passed); the manual Edge pass is pending. The paragraphs below are the history of the earlier states.

**Change analysis (CR-006, Risk stage, 2026-11-13).** CR-006 realises the size and decode
control (PRB-006, SR-017 AC 6): today `dicom.py` decodes the whole object with no bound, and a
truncated pixel stream is not refused explicitly. The bound adds one cause of its own: a legitimate
study above 150 MiB is refused, which delays interpretation (RISK-007) but never shows a wrong
image. **Expected residual: 4 × 2 → alarp, unchanged**: the viewer is still not deployed
(PRB-048) and the reference-image controls are unverified. Re-scored from the evidence at the
CR-006 verification checkpoint (TASK-226, 2026-11-15): TS-019 TC-019.1 to TC-019.4 passed on the branch head (the DICOM module suite, 31 passed) and the started stack confirmed that the module is not installed and NumPy is absent, so the reference-image controls are still unverified and the viewer is still not deployed; **4 × 2 → alarp, unchanged**.

**Change analysis (CR-008, Risk stage, 2026-11-25; §7.4).** CR-008 installs the DICOM module in every
environment (PRB-048) and makes its frame path decode for real with NumPy (PRB-046). It adds no hazard
and does not change the class (B): it adds two causes to the existing hazard, an unsupported or
mis-identified transfer syntax decoded anyway and a decoded frame mislabelled as a DICOM object, and
gives each a design control (the allow-list refusal before decoding, SR-017 AC 10; the
`application/octet-stream` label and exact-value tests, AC 9). The D-3 (a) list is lossless only, so a
supported frame equals the acquired samples, and every syntax that needs a decoder plugin is refused, so
no decoder plugin — and none of its defects — is SOUP (SOUP-015, SOUP-037: no relevant anomaly on
2026-11-25). The PRB-006 bounds are kept and get one real decode at a small size (TASK-235). The control
"render only from the authoritative object" becomes verifiable on the backend side (whole-object path,
AC 8). The frontend viewer is still not built (#29), and the reference-image and metadata controls are
still unverified, so the residual is not lowered. **Expected residual: 4 × 2 → alarp, unchanged**
(`risk_matrix` row 4, column 2). Initial risk unchanged (4 × 3 → alarp): the new causes sit inside the
existing transfer-syntax cause. Accepted by the human on 2026-11-25 with its ALARP argument (CR-008 D-B;
recorded, the MedTrace approval of this record confirms it). Re-scored from the evidence at the CR-008 verification task (TASK-239, 2026-11-26, branch head 5bd10e7 plus the task's working-tree changes): the module suite (84 tests), `tests/modules` (119), the full backend suite (1775 passed, 10 skipped, coverage 95.24 %) and the frontend suite (412) pass; the allow-list, the frame label and values, the whole-object path and the removed viewer link are shown by tests, by negative controls and, for the backend frame path, on a started stack (TS-019 TC-019.5 backend part). That shows the backend half of the controls, not a rendered image: the frontend viewer is still not built (#29), and the reference-image and metadata rows above stay unverified. **Re-scored: 4 × 2 → alarp, unchanged** (`risk_matrix` row 4, column 2); initial 4 × 3 unchanged. The residual does not change, so the owner's acceptance of 2026-11-25 stands as given; the record stays `in_review` for the MedTrace approval.

**Change analysis (viewer phase, GitHub #29, Risk stage, 2026-11-27; §7.4).** The phase builds the frontend
module registry and gate (TASK-100, TASK-101) and the DICOM viewer (TASK-102, TASK-103, TASK-242,
TASK-243), adding Cornerstone3D and about 63 npm packages as SOUP. It adds no new hazard: every new cause
(client decoding, series ordering, state carried between studies, controls the display does not state;
Sequence of events) leads to the existing hazardous situation. It does not raise the class: the viewer is
for consultation, the clinician confirms findings on the acquiring system when it matters (ALARP
justification), so the worst credible harm stays non-serious injury (class B, `docs/medtrace.yml`). It
affects existing controls: rows 1 to 4 get their browser half (planned verification named in each row),
and three design controls are added (client allow-list, ordering rule, no state of another study). The
identity row and the no-carry-over row are implemented by SR-017 AC 12 (SR-017 1.8, decision H-1). The
client allow-list admits four lossless compressed syntaxes (H-2 (b)), so three codecs become relied-on
SOUP (SOUP-045 to SOUP-047), each reviewed before use; their failure is a client-decoder cause above,
controlled by the reference-image row. Both series shapes are in scope (H-3, TASK-243). **Initial
risk unchanged (4 x 3 → alarp)**; **expected residual 4 x 2 → alarp, unchanged** (`risk_matrix` row 4,
column 2) until TASK-246 re-scores from the executed evidence. Whether verified browser-level controls
justify probability 1 is the owner's decision at that point, not assumed here.

**Change analysis (TASK-102 implementation, 2026-11-27; §7.4, QA-R2-2).** The Cornerstone viewport is built
and was run on a started stack (Chromium). Its review and the run found defects that each led to the
existing hazardous situation or to a refusal, all fixed in TASK-102 round 2 before QA approval:

- QA-R1-1: after a purge the next study reused the image id `dicomfile:0`, and a load in flight at the purge
  wrote the previous study's data set under it, so study B could be shown with study A's pixels and
  metadata (reproduced against the real loader). Control: unique ids and discard of late writes (row "No
  state of another study").
- QA-R1-2 and the run: a failed load, a failed JPEG 2000 decode (empty buffer) and a short uncompressed pixel
  buffer each showed a black viewport with no message. Control: load awaited before `setStack`, sample-count
  refusal (row "Refusal instead of a silent or partial image").
- Smoke run (1): the viewer chunk threw "Class extends value undefined" at load (Vite emptied the Node
  builtin `events` that `xmlbuilder2` in `@kitware/vtk.js` extends), so the route showed "This page could not
  be loaded": no image, an availability failure (RISK-007), not a wrong image. Fixed by an `events` stub in
  the build; QA-R2-1 (the dev server and no test guarding the stub) is carried, not a RISK-003 cause in the
  shipped build.
- Smoke run (2): a JPEG Lossless SV1 object cut in half was displayed as a half image with no message
  ("partial display"). Control: the end-of-image check, on frame 1 in TASK-102 and on every frame from
  TASK-103 round 2 (CR-010), after PRB-099 showed the frame 1 check tested the wrong frame when the offset
  table is empty.
- Smoke run (3): each study change left WebGL contexts behind (seven per engine) and Chrome began dropping
  them. Control: one WebGL context, the probe's context released.

**New residual (stated 2026-11-27).** A lossless JPEG, JPEG-LS or JPEG 2000 stream damaged in the middle but
complete is displayed with no message: these formats carry no integrity check, so the viewer cannot tell it
from a good stream (shown on the run with a JPEG Lossless SV1 object; TS-020, SOUP-045, SOUP-047). Its
controls are the reference images of TASK-246, which show that the codecs decode intact allow-listed streams
exactly, and include a damaged-but-complete case so the behaviour is recorded rather than assumed; and the
stored-object integrity (SR-013 AC 5), which refuses an object altered after upload. Neither detects a file
that was already damaged when it was uploaded: that part rests on the intended use (consultation; the
clinician confirms findings on the acquiring system, ALARP justification), and the local errors are
usually visible as artefacts. No new hazard and no class change: the cause leads to the existing hazardous
situation. **Scores unchanged** (initial 4 x 3, expected residual 4 x 2 → alarp, `risk_matrix` row 4,
column 2): the controls added are verified at unit level and by one browser run, the reference-image control
is still unexecuted, so the evidence does not yet support a lower probability; TASK-246 re-scores.

**Change analysis (PRB-099, CR-010, 2026-11-27; §7.4).** TASK-103 QA round 1 (QA-R1-1) found that the
end-of-image check approved with TASK-102 (7d8ffb4) read frame 1 of a multi-frame object with
`dicomParser.readEncapsulatedPixelData`, which joins every fragment when the basic offset table is empty
(allowed by DICOM, common for multi-frame objects), so it tested the end of the last frame: a truncated
frame 1 of a .4.57, .4.70, .4.80 or .4.90 object was displayed partly black with no message (QA probe:
2-frame .4.70 object). That is the "partial display" cause of Sequence of events, and the control claimed
for it was not effective in that case. PRB-099 (critical, safety-relevant; not released, so no
notification). TASK-103 also makes every frame a slice, which needs the check on every frame. CR-010 fixes
both in TASK-103 round 2: every frame checked, cut with the loader's own boundaries; row "Refusal instead
of a silent or partial image" reworded. No new hazard and no class change: the cause leads to the
existing hazardous situation. Introduced risk: a valid object refused for a fragment layout the check cuts
differently from the loader (availability, RISK-007); removed by using the loader's boundaries, Download
kept. **Scores unchanged** (initial 4 x 3, expected residual 4 x 2 → alarp): the residual already assumed
the browser-level controls unverified beyond unit level and one run; TASK-246 re-scores. **Implemented and
QA-verified 2026-11-28:** CR-010 in TASK-103 round 2 (commit b30057b), QA round 2 APPROVED; evidence in the row
"Refusal instead of a silent or partial image" (unit tests, QA's independent probe, 17 of 18 mutants killed,
started stack screenshots 17 to 20); PRB-099 is `resolved` (CR-010 carries the `resolves` link; `closed` is
the human's, in MedTrace, after the fix ships). The surviving mutant (end-marker first byte, TASK-103 QA-R2-1)
is a test gap, closed by TASK-242 pending its approval. The executed evidence is still unit level and one
browser run, so the scores do not change. PRB-100 (the dev server cannot load the viewer module, dev only) is not a
RISK-003 cause: it shows no image, and no shipped or verified build uses the dev server.

**Change analysis (TASK-243 implementation and QA round 1, 2026-11-28; §7.4, series of one-object-per-slice attachments).** TASK-243 builds the ordering control (row "Series ordered by position along the slice normal") and stacks the other attachments of the opened object's series. It adds no new hazard: a wrong slice order, or a slice of another series or patient in the stack, leads to the existing hazardous situation (a series shown that does not represent the acquired data, or belongs to another study). It does not raise the class. The controls claimed are implemented and tested as the row states, and every failure path refuses or shows a notice, never a guessed order. QA round 1 (APPROVED, no CRITICAL or HIGH finding) found one defect that touches this record: **QA-R1-1 (MEDIUM)**, `stackChange` in `cornerstone.ts` is module-level and `purge()` does not reset it, so once one `showSlices` rejects (the image on screen is not in the new stack, or `setStack` throws) every later `showSlices`, in any later study of the same page session, rejects with that old error and the series is refused as "The image could not be decoded" (QA probe: a rejected call, `purge`, a new `showStudy`, then a valid `showSlices` rejects; a control without the first call resolves). It is an **availability effect under RISK-007**: the study is refused with no image and Download stays, never a wrong or partial image, so no RISK-003 hazardous situation. The unit tests missed it because `adapter()` resets the modules per test. The fix (keep the queue alive, reset it in `purge()`, add the probe as a test) is **to be made before the task is committed**, or recorded as a PRB; this record cites it as a change-analysis item, not as evidence for a control, and it is re-checked at TASK-243's QA round 2 or the PRB. Introduced risk: a valid series refused because one sibling fails, or because its geometry and Instance Numbers both fail to order it (availability, RISK-007; Download kept, the reason named). **Scores unchanged** (initial 4 x 3, expected residual 4 x 2 → alarp): the ordering control now has unit and dev-server browser evidence, but not a started-stack, production-build run (TASK-246), and the reference-image control is still unexecuted; TASK-246 re-scores.

**Change analysis and re-assessment (TASK-246, 2026-11-29; §7.4, §7.3).** TASK-246 ran the viewer on a started stack (the branch's backend, workers,
PostgreSQL, Redis, object store, frontend image and TLS reverse proxy with the shipped SPA Content-Security-Policy) in Chromium 159.0.8154.6, Firefox 159.0 and
WebKit 27.2 through Playwright 1.65.1 (dev tooling, not SOUP), with synthetic phantoms and no patient data. No new hazard and no class change. Evidence:

- *Reference images* (TS-020 TC-020.11): 26 compared objects, uncompressed and in JPEG Lossless Process 14 and SV1, JPEG-LS Lossless and JPEG 2000 Lossless, as CT (signed
  16 bit, intercept -1024), MR, DX (MONOCHROME1) and CR: `rendered` in all three engines, every modality-LUT value exact, every grey level within +-1 (worst 0.61), compressed equal
  to uncompressed. JPEG Baseline `refused` with its UID, no image. No black render in any case.
- *Known anomalies:* cornerstone3D #757 (SV1, full-range and narrow-range objects, with and without a declared window) and #1925 (slope 0.5 and 0.25 with an intercept) **not
  reproduced** in 5.17.2; no PRB; SOUP-039 and SOUP-045 stay known anomalies, re-read at each release.
- *Damaged but complete* (24 bytes in the middle altered, end marker intact): JPEG Lossless SV1 and JPEG 2000 **are displayed with local errors and no message** (48 and 244 of
  256 grid points differ from the undamaged image); JPEG-LS is refused ("The image could not be decoded"; the refusal also raises an uncaught page error, PRB-102, `minor`, open, no wrong image). This is the stated residual, confirmed for two of three codecs:
  the viewer cannot tell such a stream from a good one. Not a control row; it stays in this section.
- *Order and slice index* (TS-021 TC-021.6): a shuffled 150-slice CT uploaded through the API and a shuffled 20-slice series, 170 of 170 slices with the right index, marker and
  Laterality on the rendered pixels in three engines, no notice. *Controls* (TC-021.7): equal readings and picture changes in three engines.
- *Purge* (TS-020 TC-020.13, RISK-001): nothing of study A in the caches or the heap (heap: Chromium) once B is open, nothing of either after the session timeout.
- *Time to the first image* (TC-020.12, SR-026 AC 3): p95 at most 0.62 s for the 150-slice series and 1.88 s for a 150-frame object, against 10 s.
- *CSP:* no violation in three engines; `img-src` without `data:`.
- *Carried defect fixed:* a 401 answered to a sibling slice showed "Your session has ended" but did not sign the user out (TASK-243 QA-R2-1); fixed, with a test.

**Not shown, stated:** real Edge (an SR-019 browser; pending the human); in Safari the 150-slice series, purge, timing and grey-level readings; real clinical studies, other vendors' encoders and large lossless-compressed series (the
objects are synthetic, 128 x 128 for the reference set and uncompressed for the 150-slice one); a damaged-but-complete stream (above); the per-release repetition (TASK-111).

**Proposed residual, for the owner's decision (the agent proposes, the human accepts): severity 4 (unchanged) x probability 2 → alarp, unchanged** (`risk_matrix` row 4, column 2). The
frontmatter carries this proposal; `acceptability: alarp` is derived from it, not decided. Reasoning: the evidence shows the verification control and the design controls working in
the three engines tested, which supports probability 2 (Remote), the value assumed since 1.0. Probability 1 (which `risk_matrix` would derive as `acceptable`) is **not** proposed:
two of the three lossless codecs display a damaged-but-complete stream without a message, which no control in the viewer can detect; Edge is unverified and Safari is checked only by eye on part of the reference set; and the evidence
is synthetic. Severity is not lowered (a control reduces probability, not severity). Initial risk unchanged (4 x 3). RISK-001's residual is not changed by this evidence either.

**Change analysis (Safari manual pass, 2026-11-29, version 1.10).** The new evidence (checks 1 to 8 passed in Safari,
`damaged-sv1` and `damaged-j2k` accepted as in the automated engines, `damaged-jls` refused) shows no new hazard or
failure mode and confirms the stated residual. Scores unchanged: severity 4 x probability 2 → alarp. Probability 1 is
still not proposed (damaged-but-complete streams, Edge unverified, synthetic data).

**Decided by:** the owner accepted version 1.9 on 2026-11-29; version 1.10 is pending the owner's approval.

**Change analysis (CR-012 D-25, 2026-12-21, TASK-277).** The viewer libraries move from Cornerstone 5.17.2 to 5.29.x within major 5 (SOUP-038, 039, 040, 041, 043), which replaces `dcmjs` 0.52.2 by `@dcmjs-org/core` and `@dcmjs-org/legacy` (new SOUP records) and removes `adm-zip` (PRB-132). Every rendering control of this record depends on these libraries: decoding and the modality and VOI transforms, the series order, the identity values read from the object (SR-017 AC 12, now parsed by the new `@dcmjs-org` code) and the purge of the cache. No new hazard is introduced, but each control's evidence was obtained on 5.17.2, so it is re-obtained on 5.29.x: TS-020 TC-020.1 to TC-020.13 and TS-021 TC-021.1 to TC-021.7 on Chromium, Firefox and WebKit, locally and in hosted CI, with the reference tolerance (1 grey level) and the PRB-124 skip unchanged. A difference from a reference, a wrong order or a changed identity value is a PRB, never a tolerance change. The known anomalies recorded for 5.17.2 (SOUP-039, SOUP-045) are re-read for 5.29.x in the SOUP reviews. **Expected residual: 4 × 2 → alarp, unchanged**, once the rerun passes. Planned verification: TASK-277 AC 2 to AC 5.

## ALARP justification

Severity is fixed by the clinical use of imaging. Probability is reduced to Remote by rendering only the authoritative object (verified: the bytes the module endpoint returns reach the loader unchanged), refusing every encoding that is not lossless and every object that cannot be shown completely, ordering a series by its geometry with a visible notice when it cannot, showing patient and study identity next to the image, purging the previous study, and verifying against reference images per browser: on 2026-11-29 the reference images matched within one grey level in Chromium, Firefox and WebKit, in every allow-listed lossless syntax, and the series order and slice index were correct on the rendered pixels of a shuffled 150-slice series. MedHub is a viewer for consultation, not a diagnostic workstation, so the clinician confirms findings on the acquiring system when it matters. A stream damaged in the middle but complete, in a lossless format that carries no integrity check, is displayed with visible local errors and no message (JPEG Lossless and JPEG 2000 in the TASK-246 run); the stored-object checksum covers damage after upload, not before, and the clinician's confirmation on the acquiring system is the remaining protection. Further reduction would require diagnostic-grade display certification, out of the intended use. Safari passed the manual check on 2026-11-29; Edge is not yet verified; the owner accepts the record knowing that.

## Risks introduced by controls

Strict validation may refuse to display an unusual but valid study, delaying interpretation — RISK-007.

CR-006 (2026-11-13): the stored and decoded bounds refuse a study above 150 MiB stored or 1 GiB
decoded with an error naming the limit (RISK-007); the design record puts a typical study at 50 to
150 MB, so the bound is above it.

CR-008 (2026-11-25): the allow-list refuses `?frame=N` for every compressed syntax other than RLE
Lossless (JPEG family, JPEG-LS, JPEG 2000, HTJ2K, video) and for an object with no declared syntax. A
clinician cannot get a server-decoded frame of such a study; the whole object stays available
(AC 8) and the planned viewer decodes it in the browser (ADR-0008). This delays nothing today: no
frontend consumer of the frame path exists (CR-008 A-5). Removing the "Open in viewer" link (AC 11)
leaves Download as the only route to a study until the viewer phase; the link never rendered before
(PRB-048), so no user loses a function.

Viewer phase (2026-11-27): the client allow-list refuses lossy and other syntaxes in-app, and the
ordering fallback shows a notice instead of an order; both delay viewing (RISK-007) and leave Download
available. The Cornerstone cache purge discards decoded slices when the user changes study, so going back
re-fetches (time, not correctness; SR-026 AC 3). The new SOUP adds supply-chain exposure in the browser
(RISK-010, RISK-001); the SPA document had no Content-Security-Policy: PRB-097 (major), fixed in
this phase by TASK-247 under CR-009 (decision H-4), before the viewer was verified in TASK-246, which ran under it (no violation in three engines). A CSP that
is too strict could stop the decode worker or the WebAssembly codecs; the viewer then refuses with no
image (availability, RISK-007), never shows a partial image, and TASK-247 and TASK-246 run the viewer
under the policy that ships.

TASK-102 (2026-11-27): the end-of-image check and the sample-count check can refuse a valid object whose
frames end in padding the check does not expect (from TASK-103, any frame, CR-010), or whose pixel data the loader reports short; the
viewer then shows the decode message and no image (availability, RISK-007), and Download stays. The
end-of-image check handles the padding byte (TS-020 TC-020.3). One WebGL context serves the viewer only;
nothing else in the SPA uses WebGL.

CR-012 D-25 (2026-12-21): the newer libraries add new third-party code to the parse path of every study shown (supply chain, RISK-010, RISK-001); the upgrade removes one high advisory and is reviewed per soup-management. Keeping 5.17.2 would leave the advisory; upgrading puts verified behaviour at stake, which the full rerun addresses.

## Version history

- 1.1 (2026-10-21) — Approved (self-approved).
- 1.2 (2026-11-13) — CR-006 Risk stage, §7.4 change analysis (Software Architect role). The size and decompression row is corrected and re-based on SR-017 AC 6 (it named SR-031, TASK-135, TS-008 and TS-011, but no bound existed, PRB-006); planned verification named; expected residual stated; "Risks introduced by controls" extended. Scores unchanged (4 × 2 → alarp). Content change, so the approval record is cleared and the record returns to review.
- 1.3 (2026-11-13) — CR-006 Plan gate (D-22): the size-bounds row names its task, TASK-218. Scores unchanged. Content change, so the approval record is cleared and the record returns to review.
- 1.4 (2026-11-14) — TASK-225 (Document Writer): the Verify column of the size-bounds row names TS-019 TC-019.1 to TC-019.4 (TASK-218) instead of "none yet (planned …)". The tests stub `pixel_array` because NumPy is not installed (PRB-048), so they show the bounds, their order and the error path, not a real render; the 150 MiB reference study is not rendered. Scores unchanged. Content change on an approved record, so the 1.3 approval record is cleared and the record returns to review.
- 1.5 (2026-11-15) — TASK-226 (CR-006 verification): the three "none yet" rows say why no evidence exists (viewer not installed, PRB-048; NumPy missing, PRB-046; controls unimplemented); the TS-019 run dated; re-scored, 4 × 2 → alarp, unchanged. Content change, so the record stays `in_review` for the owner's acceptance.
- 1.6 (2026-11-25) — CR-008 Risk stage, §7.4 change analysis (Software Architect role). `cause` and Sequence of events: the unsupported or mis-identified transfer syntax decoded anyway, and the mislabelled frame. Four control rows added (allow-list before decode, SR-017 AC 10, TASK-234; exact and correctly labelled frame, AC 9, TASK-235; no false viewer control, AC 11, TASK-237; supported syntaxes in DEPLOY.md, TASK-238), each with planned verification; the authoritative-object row notes the backend half (AC 8, TASK-235). Link `relates_to` SOUP-037 (NumPy). Expected residual stated; "Risks introduced by controls" extended. Scores unchanged (4 × 3 → 4 × 2, alarp). Content change, so the approval record is cleared and the record returns to review.
- 1.7 (2026-11-26) — TASK-239 (CR-008 verification, Software Architect role): the "planned" verification of the CR-008 rows replaced by the executed tests, negative controls and started-stack results of 2026-11-26; TC-019.13 added to the frame row; re-scored from the evidence, 4 × 2 → alarp, unchanged. Content change, so the record stays `in_review` for the owner's acceptance.
- 1.8 (2026-11-27) — Viewer phase (#29) Risk stage, §7.4 change analysis (Software Architect role): browser-side causes added to Sequence of events; software items name the viewer SOUP (SOUP-038 to SOUP-043 and the codecs SOUP-045 to SOUP-047, linked when TASK-102 and TASK-103 create them); rows 1 to 4 carry the viewer plan and planned verification; three design rows added (client allow-list, TASK-102; ordering rule, TASK-243; no state of another study, TASK-102, TASK-242, TASK-103); the human's Plan-stage decisions applied: H-1 (identity and no-carry-over rows implemented by SR-017 AC 12, field list exactly AC 12's), H-2 (b) (nine-syntax allow-list, codec SOUP), H-4 (PRB-097, TASK-247), H-5 (browser method); "Risks introduced by controls" extended. Scores unchanged (4 × 3 → 4 × 2, alarp). Content change, so the approval record is cleared; `draft` until the Plan gate. Same version (uncommitted draft), at the Plan stage: the human's decisions H-1 to H-5 applied as described above; identity row aligned with SR-017 AC 12 field by field. Same version, after the Plan gate (2026-11-27): Patient's Birth Date (0010,0030) added to the identity row, as SR-017 AC 12 gains it (TASK-242 1.2). Scores unchanged; still `draft`. Same version, after TASK-102 QA round 2 (2026-11-27, Software Architect role, QA-R2-2): Sequence of events names the causes the implementation showed and the damaged-but-complete stream; the new residual stated with its controls (TASK-246 reference images, SR-013 AC 5); two rows added (client refusal instead of a silent or partial image; stored-object checksum, SR-013 AC 5); the no-state row names unique image ids and late-write discard; the executed TS-020 unit and started-stack evidence entered in the TASK-102 rows (TC-020.4, TC-020.5 and TC-020.6, the numbers TS-020 1.1 uses); TASK-246's new reference cases (#757, #1925, damaged but complete) in the reference-image row; change analysis of TASK-102's defects; scoped codec name (QA-R1-6). Scores unchanged; still `draft`, unapproved. Same version, after TASK-103 QA round 1 (2026-11-27, Software Architect role, QA-R1-1): the end-of-image part of the row "Refusal instead of a silent or partial image" reworded to every frame of an encapsulated lossless object, cut with the loader's frame boundaries (TASK-103, CR-010), with PRB-099 as its history and its planned verification; change analysis of PRB-099 and CR-010 added (PRB-100 noted as not a cause); "Risks introduced by controls" names every frame. Scores unchanged; still `draft`, unapproved. Same version, 2026-11-28 (Software Architect role, wording fixes approved by the human that day, scores and status unchanged): the every-frame check in the row "Refusal instead of a silent or partial image" moved from planned to executed (TASK-103 round 2, CR-010, b30057b; `everyFrameComplete.test.ts`, TS-020 TC-020.3, TS-021 TC-021.2, QA's independent probe, the mutants run as negative controls, TASK-103 screenshots 17 to 20); its "Not covered" names the end-marker first-byte test gap (TASK-103 QA-R2-1), closed by TASK-242's `[...body, 0x12, 0xd9]` case pending TASK-242's approval; the PRB-099/CR-010 change analysis records the fix as implemented and QA-verified, PRB-099 `resolved`; the identity row aligned with the human's decisions of 2026-11-28 in SR-017 AC 12 (Frame Laterality (0020,9072) of the displayed frame as third laterality source; Image Orientation (Patient) from the top level, else the shared, else the per-frame functional group of the displayed frame, else Patient Orientation; refusal on a 403 or 404 attachment list or unreadable identity values; "MedHub patient: unknown (could not be checked)" on a temporary failure), implemented by TASK-242. Scores unchanged (4 × 3 → 4 × 2, alarp); still `draft`, unapproved. Same version, after TASK-243 QA round 1 (2026-11-28, Software Architect role): the row "Series ordered by position along the slice normal" moved from planned to executed (TS-020 TC-020.8 to TC-020.10; `series.test.ts`, the real-provider series cases, `ViewerPage.series.test.tsx`; QA's 62 mutants, 58 killed; the developer's and QA's dev-server browser runs: shuffled 5-, 6- and 40-slice series, two series in one entry, a truncated slice, the Instance Number fallback with its notice), the rule as implemented recorded (position order; Instance Number fallback with a notice; refusal when Instance Numbers cannot order the series; refusal of the whole series if any sibling fails; another patient's attachments skipped), TC-020.11 on a started stack left to TASK-246; change analysis of TASK-243 added with QA-R1-1 (a failed stack change refusing every later series, an availability effect under RISK-007, to be fixed before the commit). Scores unchanged (4 × 3 → 4 × 2, alarp); still `draft`, unapproved.
- 1.9 (2026-11-29) — TASK-246 (Software Developer role; the scores are a proposal): the verification of every viewer control row replaced by the executed evidence; change analysis and re-assessment from the evidence (reference images, #757 and #1925 not reproduced, damaged-but-complete as the stated residual, order of a 150-slice series, purge, timing, CSP); "Residual risk" and the ALARP justification no longer say the viewer is not implemented. **Proposed residual 4 x 2 → alarp, unchanged**; acceptance is the owner's. `in_review`.
- 1.10 (2026-11-29) — Manual Safari pass recorded in the control rows, "Residual risk" and the ALARP justification; Edge
  stays pending. Scores unchanged (4 x 2 → alarp). Content change on an approved record, so the approval record is
  cleared and the record returns to `in_review`.
- 1.11 (2026-12-21) — CR-012 D-25, §7.4 change analysis (Software Architect role): Cornerstone 5.17.2 → 5.29.x and dcmjs → @dcmjs-org (TASK-277) assessed; full rerun of TS-020 and TS-021 planned; "Risks introduced by controls" extended. Scores unchanged (4 × 2 → alarp). Content change, so the approval record is cleared and the record returns to review.
