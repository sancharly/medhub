---
id: RISK-003
type: risk
title: DICOM image rendered incorrectly or the wrong study displayed
status: draft
version: "1.8"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-11-27"
hazard: An imaging study displayed with wrong pixel data, wrong window/level, wrong orientation or laterality, or belonging to another study.
cause: A defect in DICOM parsing, frame selection, transfer-syntax handling or viewport state (or a browser-specific rendering quirk), an object in a transfer syntax the backend cannot decode faithfully being decoded anyway, or decoded pixel data served under a media type that presents it as a DICOM object → the viewer shows an image that does not faithfully represent the acquired data → the clinician interprets it as the patient's image.
harm: Missed or wrong diagnosis leading to wrong or delayed treatment.
severity_initial: 4
probability_initial: 3
severity_residual: 4
probability_residual: 2
acceptability: alarp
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

## Hazardous situation

A clinician interprets an image that is not, or does not faithfully represent, the patient's study.

## Harm

Missed or wrong diagnosis leading to wrong or delayed treatment.

## Software items involved

SI-MOD-DICOM-BE (pydicom parsing, frame endpoint; ADD-015), SI-MOD-DICOM-FE (viewport, controls; ADD-022), SOUP: pydicom 3.0.2 (SOUP-015), NumPy 2.5.5 (SOUP-037, decoded frame arrays, from CR-008) and the browser rendering stack. From the viewer phase (#29; records created by TASK-102 and TASK-103, then linked here): Cornerstone3D `@cornerstonejs/core`, `dicom-image-loader`, `metadata`, `utils`, `tools` and `dicom-parser` (SOUP-038 to SOUP-043), the three codecs that decode the allow-listed compressed syntaxes, `jpeg-lossless-decoder-js`, `@cornerstonejs/codec-charls` and `@cornerstonejs/codec-openjpeg` (SOUP-045 to SOUP-047, TASK-102; decision H-2 (b)), SOUP-044 reserved for vtk.js, SI-FE-MODREG (ADD-021) for the entry point.

## Initial risk

Severity 4 — Serious (misinterpretation of imaging) — × probability 3 (Occasional) → **alarp** per `risk_matrix` in
`docs/medtrace.yml` ([PLAN-005](../plans/PLAN-005-risk-management-plan.md)). Following the plan's software
convention, P1 — the probability of the software fault itself — is taken as 1 (the fault is assumed to
occur); the score is severity × P2, the probability that the hazardous situation leads to the harm.

## Risk control measures

| Measure | Type | Implemented by | Verified by |
|---|---|---|---|
| Render only from the authoritative DICOM object served by the backend, no client-side re-encoding | Design | SR-017 | none yet: not verifiable on 2026-11-15, the DICOM module is not installed in the started stack (`dicom_viewer` absent, no `medhub.modules` entry point; PRB-048) and NumPy is missing (PRB-046), so no real render can be made; the viewer phase is unfinished. CR-008 makes the backend half verifiable: the whole-object path returns the stored object byte-for-byte (SR-017 AC 8; TASK-235). **Backend half verified 2026-11-26 (TASK-239):** TS-019 TC-019.10 passed in the module suite, and on a started stack `GET /studies/{id}` returned 200 `application/dicom` with a SHA-256 equal to the uploaded object (TC-019.5 backend part); the browser half stays with the viewer phase (#29). **Viewer phase plan (2026-11-27, ADR-0025 decision 1):** the viewer fetches only the whole object through `ApiClient` and hands the unchanged bytes to the loader (`fileManager`); planned verification TS-020 TC-020.1 and TC-020.2 (TASK-102: only the module endpoint requested; bytes passed equal the response) and TC-020.11 (TASK-246, reference images in a browser) |
| Explicit, tested viewer controls for window/level, zoom, pan and series navigation | Design | SR-018; TASK-103 | none yet: the viewer controls are not implemented (SR-018 belongs to the unfinished viewer phase). **Viewer phase plan (2026-11-27):** stack tools only, no rotate, flip or invert; current window, zoom and "slice i of n" shown from the rendered image; Reset; planned verification TS-021 TC-021.1 to TC-021.5 (TASK-103, unit) and TC-021.6, TC-021.7 (TASK-246, rendered pixels per browser) |
| Verification against reference images per supported browser each release | Protective | SR-019, TASK-111; TASK-246 | TS-012. **Viewer phase plan (2026-11-27):** TS-012 holds no reference-image case (the viewer did not exist); first executed by TASK-246 on a started stack: generated CT, MR and X-ray fixtures with known values in Explicit VR LE and the allow-listed lossless compressed syntaxes, compared at marked pixels within ±1 grey level; Chromium, Firefox and WebKit through Playwright (dev tooling, not SOUP) and a manual pass on Safari and Edge (decision H-5); TS-020 TC-020.11. TASK-111 keeps the per-release pass |
| Metadata (patient, study, series) displayed alongside the image so a mismatch is visible | Information for safety | SR-017 AC 12; TASK-242 | none yet: not verifiable on 2026-11-15, the DICOM module is not installed in the started stack (`dicom_viewer` absent, no `medhub.modules` entry point; PRB-048) and NumPy is missing (PRB-046), so no real render can be made; the viewer phase is unfinished. **Viewer phase plan (2026-11-27):** exactly the SR-017 AC 12 values shown beside the image from the displayed object, each labelled: Patient's Name (0010,0010), Patient ID (0010,0020), Patient's Birth Date (0010,0030), Study Date (0008,0020), Study Description (0008,1030), Series Number (0020,0011), Series Description (0008,103E), laterality (Image Laterality (0020,0062), else Laterality (0020,0060)) and orientation markers from Image Orientation (Patient) (0020,0037), else Patient Orientation (0020,0020); "not in file" when absent or empty; the MedHub patient whose entry holds the attachment, from server data only, labelled distinctly next to them, so a mismatch is visible (no automatic match check: the side-by-side display is the control); nothing carried over from a previous study; planned verification TS-020 TC-020.7 (TASK-242) |
| Stored-size and declared-decoded-size bounds checked before any pixel data is decoded (150 MiB stored, 1 GiB decoded, CR-006 D-2); a decode that fails part-way returns an RFC 7807 error and no image, so a malformed or truncated object fails loudly and is never shown partly (CR-006, PRB-006). Corrected in 1.2: the 1.1 row named SR-031, TASK-135, TS-008 and TS-011, but no bound was implemented | Protective | SR-017 AC 6; TASK-218 | TS-019 TC-019.1 to TC-019.4 (`backend/modules/dicom_viewer/tests/test_size_bounds.py`; decode stubbed, PRB-048): over-bound stored size and declared decoded size are refused before the read or decode, a truncated pixel stream gives an error and no image, an object exactly at both bounds is not refused. A real render of a 150 MiB reference study is not yet shown |
| Transfer-syntax allow-list checked before any decode: `?frame=N` is served only for Implicit VR Little Endian, Explicit VR Little Endian, Deflated Explicit VR Little Endian, Explicit VR Big Endian and RLE Lossless (all lossless, decoded by pydicom and NumPy without a plugin, CR-008 D-3 (a)); any other UID, or none, is refused from the file meta information alone with an RFC 7807 400, rule `dicom_transfer_syntax_unsupported`, naming the UID, no pixel bytes, `pixel_array` never called; order stored size, then transfer syntax, then declared decoded size, then decode (CR-008, PRB-046) | Design | SR-017 AC 10, AC 6; TASK-234 | TS-019 TC-019.6 (JPEG Baseline, JPEG 2000, unknown and missing UID refused) and TC-019.8 (check order), passed 2026-11-26 (TASK-239); negative control run that day: allow-list removed and the TC-019.6 tests fail, restored and they pass; on a started stack a JPEG Baseline object with `?frame=0` answered 400 `dicom_transfer_syntax_unsupported` |
| Frame response correctly labelled and exact: a decoded frame is `application/octet-stream` with a documented layout (C order, native byte order, dtype from BitsAllocated and PixelRepresentation, ADD-015), never `application/dicom`; its bytes equal the known sample values of frame N for single- and multi-frame objects in every supported syntax (CR-008 D-4) | Design | SR-017 AC 9; TASK-235 | TS-019 TC-019.9 (real decodes on generated fixtures, compared with the known values), TC-019.11 (frame out of range) and TC-019.13 (trailing bytes: under one frame ignored, a whole extra frame refused), passed 2026-11-26 (TASK-239); system level TC-019.5 backend frame part executed 2026-11-26 on a started stack: a 4-frame 16-bit object, `?frame=0` and `?frame=3` answered 200 `application/octet-stream` with bytes equal to the known values (78 ms and 16 ms), `?frame=4` answered 400 |
| No user-interface control presents a download as opening the viewer: the "Open in viewer" link is removed, Download stays, until the viewer phase (#29) adds an entry point that obtains the study only through the module endpoint (CR-008 D-5) | Information for safety | SR-017 AC 11; TASK-237 | TS-019 TC-019.12 (`AttachmentItem` and `ClinicalEntriesPage` tests), passed 2026-11-26 (TASK-239; frontend suite 412 passed on Node 20.19.0) |
| The operator documentation names the transfer syntaxes the frame path decodes and states that others are refused there but still downloadable whole (CR-008 P-2) | Information for safety | SR-017 AC 10; TASK-238 | Review of `infra/DEPLOY.md` (TASK-238 QA, 2026-11-25; its LOW findings are closed in TASK-239); information for safety, no automated test |
| Client transfer-syntax allow-list checked from the file meta information before the object reaches the decoder: the five CR-008 D-3 syntaxes plus JPEG Lossless Process 14 (1.2.840.10008.1.2.4.57) and SV1 (.4.70), JPEG-LS Lossless (.4.80) and JPEG 2000 Lossless Only (.4.90) (decision H-2 (b), 2026-11-27); any other UID, or none, refused with the UID named, no image, Download kept; lossy syntaxes refused (ADR-0025 decision 4); the three codecs that decode the four compressed syntaxes are SOUP with their own anomaly reviews (SOUP-045 to SOUP-047) | Design | SR-017 AC 4, AC 11; TASK-102 | Planned (viewer phase, 2026-11-27): TS-020 TC-020.3 (each of the nine UIDs passes; JPEG Baseline, JPEG Extended, JPEG-LS near-lossless, JPEG 2000 lossy, HTJ2K, unknown and missing refused before the loader is called); TC-020.11 (reference images decoded from .4.70, .4.80 and .4.90 fixtures equal the known values, TASK-246) |
| Series ordered by position along the slice normal; missing or inconsistent geometry or duplicate positions fall back to Instance Number with a visible notice; one Series Instance UID per stack (ADR-0025 decision 5) | Design | SR-017 AC 3; TASK-243 | Planned (viewer phase, 2026-11-27): TS-020 TC-020.8, TC-020.9, TC-020.10 (unit); TC-020.11 shuffled series in a browser (TASK-246) |
| No state of another study shown: rendering engine destroyed and Cornerstone cache and `fileManager` purged on unmount and on every study change; slice index and identity bound to the rendered image id; a new study starts at its own initial viewport state (ADR-0025 decision 8) | Design | SR-017 AC 12; TASK-102, TASK-242, TASK-103 | Planned (viewer phase, 2026-11-27): TS-020 TC-020.6 (purge called), TC-020.7 (A then B shows only B), TC-020.13 (heap check in a browser, TASK-246); TS-021 TC-021.2 |

## Residual risk

Severity 4 (unchanged — controls reduce probability, not severity) × probability 2
(Remote) → **alarp**, derived from `risk_matrix`. **The DICOM viewer is not implemented yet** (SR-017/SR-018 belong to the unfinished frontend module phase), so this risk is currently theoretical but its controls are unverified. It must be re-scored, and its verification completed, before any release that ships the viewer.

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

**Decided by:** pending — the owner's acceptance is the approval of this record.

## ALARP justification

Severity is fixed by the clinical use of imaging. Probability is reduced to Remote by rendering only the authoritative object, showing patient/study identity next to the image, and verifying against reference images per browser; MedHub is a viewer for consultation, not a diagnostic workstation, so the clinician confirms findings on the acquiring system when it matters. Further reduction would require diagnostic-grade display certification, out of the intended use. **The viewer is not implemented yet**: this justification must be re-assessed, with the controls verified, before the release that ships it.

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
(RISK-010, RISK-001); the SPA document has no Content-Security-Policy today: PRB-097 (major), fixed in
this phase by TASK-247 under CR-009 (decision H-4), before the viewer is verified in TASK-246. A CSP that
is too strict could stop the decode worker or the WebAssembly codecs; the viewer then refuses with no
image (availability, RISK-007), never shows a partial image, and TASK-247 and TASK-246 run the viewer
under the policy that ships.

## Version history

- 1.1 (2026-10-21) — Approved (self-approved).
- 1.2 (2026-11-13) — CR-006 Risk stage, §7.4 change analysis (Software Architect role). The size and decompression row is corrected and re-based on SR-017 AC 6 (it named SR-031, TASK-135, TS-008 and TS-011, but no bound existed, PRB-006); planned verification named; expected residual stated; "Risks introduced by controls" extended. Scores unchanged (4 × 2 → alarp). Content change, so the approval record is cleared and the record returns to review.
- 1.3 (2026-11-13) — CR-006 Plan gate (D-22): the size-bounds row names its task, TASK-218. Scores unchanged. Content change, so the approval record is cleared and the record returns to review.
- 1.4 (2026-11-14) — TASK-225 (Document Writer): the Verify column of the size-bounds row names TS-019 TC-019.1 to TC-019.4 (TASK-218) instead of "none yet (planned …)". The tests stub `pixel_array` because NumPy is not installed (PRB-048), so they show the bounds, their order and the error path, not a real render; the 150 MiB reference study is not rendered. Scores unchanged. Content change on an approved record, so the 1.3 approval record is cleared and the record returns to review.
- 1.5 (2026-11-15) — TASK-226 (CR-006 verification): the three "none yet" rows say why no evidence exists (viewer not installed, PRB-048; NumPy missing, PRB-046; controls unimplemented); the TS-019 run dated; re-scored, 4 × 2 → alarp, unchanged. Content change, so the record stays `in_review` for the owner's acceptance.
- 1.6 (2026-11-25) — CR-008 Risk stage, §7.4 change analysis (Software Architect role). `cause` and Sequence of events: the unsupported or mis-identified transfer syntax decoded anyway, and the mislabelled frame. Four control rows added (allow-list before decode, SR-017 AC 10, TASK-234; exact and correctly labelled frame, AC 9, TASK-235; no false viewer control, AC 11, TASK-237; supported syntaxes in DEPLOY.md, TASK-238), each with planned verification; the authoritative-object row notes the backend half (AC 8, TASK-235). Link `relates_to` SOUP-037 (NumPy). Expected residual stated; "Risks introduced by controls" extended. Scores unchanged (4 × 3 → 4 × 2, alarp). Content change, so the approval record is cleared and the record returns to review.
- 1.7 (2026-11-26) — TASK-239 (CR-008 verification, Software Architect role): the "planned" verification of the CR-008 rows replaced by the executed tests, negative controls and started-stack results of 2026-11-26; TC-019.13 added to the frame row; re-scored from the evidence, 4 × 2 → alarp, unchanged. Content change, so the record stays `in_review` for the owner's acceptance.
- 1.8 (2026-11-27) — Viewer phase (#29) Risk stage, §7.4 change analysis (Software Architect role): browser-side causes added to Sequence of events; software items name the viewer SOUP (SOUP-038 to SOUP-043 and the codecs SOUP-045 to SOUP-047, linked when TASK-102 and TASK-103 create them); rows 1 to 4 carry the viewer plan and planned verification; three design rows added (client allow-list, TASK-102; ordering rule, TASK-243; no state of another study, TASK-102, TASK-242, TASK-103); the human's Plan-stage decisions applied: H-1 (identity and no-carry-over rows implemented by SR-017 AC 12, field list exactly AC 12's), H-2 (b) (nine-syntax allow-list, codec SOUP), H-4 (PRB-097, TASK-247), H-5 (browser method); "Risks introduced by controls" extended. Scores unchanged (4 × 3 → 4 × 2, alarp). Content change, so the approval record is cleared; `draft` until the Plan gate. Same version (uncommitted draft), at the Plan stage: the human's decisions H-1 to H-5 applied as described above; identity row aligned with SR-017 AC 12 field by field. Same version, after the Plan gate (2026-11-27): Patient's Birth Date (0010,0030) added to the identity row, as SR-017 AC 12 gains it (TASK-242 1.2). Scores unchanged; still `draft`.
