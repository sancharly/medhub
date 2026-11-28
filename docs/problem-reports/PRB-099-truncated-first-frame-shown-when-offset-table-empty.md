---
id: "PRB-099"
type: problem-report
title: "A truncated first frame of a multi-frame lossless object is shown partly black when the offset table is empty"
status: resolved
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-28"
criticality: critical
links:
  - target: "TASK-103"
    relation: relates_to
  - target: "RISK-003"
    relation: relates_to
  - target: "TS-020"
    relation: relates_to
  - target: "TS-021"
    relation: relates_to
tags: ["safety", "frontend", "dicom-viewer", "found-in:7d8ffb4", "found-by:TASK-103-qa-r1-1", "cr:CR-010", "github:sancharly/medhub#29"]
---

# PRB-099 — A truncated first frame of a multi-frame lossless object is shown partly black when the offset table is empty

## Observed

Found by QA in the TASK-103 review, round 1 (QA-R1-1, 2026-11-27), in code that was QA-approved and
committed with TASK-102 (commit 7d8ffb4). Not released (no `release` record) and not merged to `main`.

QA probe: a 2-frame JPEG Lossless SV1 (1.2.840.10008.1.2.4.70) object with an empty basic offset table.

| Frame 1 | Frame 2 | `firstFrameIsComplete` | Viewer |
|---|---|---|---|
| complete | truncated | `false` | refused ("The image could not be decoded") |
| truncated | complete | `true` | frame 1 drawn, the missing rows black, no message |

So the check judged the wrong frame: it refused an object whose displayed frame was intact, and let
through one whose displayed frame was cut short. SR-017 AC 5 requires a refusal instead of a partial
image; RISK-003 names the partial image as a cause of its hazardous situation and claims the end-of-image
check as its control.

## Investigation

- `frontend/src/modules/dicom-viewer/firstFrameComplete.ts:30-35` (unchanged since 7d8ffb4): for
  `NumberOfFrames > 1` it takes frame 0 with `dicomParser.readEncapsulatedPixelData(dataSet, pixelData, 0)`
  and tests the last two bytes (after one optional padding byte) for `0xFFD9`.
- `readEncapsulatedPixelData` (deprecated; `dicom-parser` 1.8.21, SOUP-042,
  `node_modules/dicom-parser/dist/dicomParser.js:2764` onward) uses the basic offset table only when it is
  non-empty (line 2810). With an empty table it treats the pixel data as one frame and joins every
  fragment, so the bytes tested are the end of the **last** frame. DICOM PS3.5 A.4 allows an empty basic
  offset table, and multi-frame objects often have one.
- The loader does not read frames that way. `@cornerstonejs/dicom-image-loader` 5.17.2 (SOUP-039),
  `dist/esm/imageLoader/wadouri/getEncapsulatedImageFrame.js:7-31`: a non-empty table →
  `readEncapsulatedImageFrame(i)`; fragment count ≠ frame count → `createJPEGBasicOffsetTable`, then
  `readEncapsulatedImageFrame(i, table)`; otherwise fragment `i`. The check and the decoder therefore looked
  at different bytes.
- `frontend/src/modules/dicom-viewer/ViewerPage.tsx:81` (7d8ffb4) is the only caller; a `true` result lets
  the object reach the loader. The lossless JPEG decoder (SOUP-045) returns a full-size frame with the
  missing rows black and no error for a truncated stream (TASK-102 smoke run), and the sample-count check
  (`cornerstone.ts`) counts samples only, so nothing downstream refuses it.
- Root cause: the check was written and tested for single-frame objects and a multi-frame object with a
  table; the empty-table multi-frame case was assumed to behave like the table case. TS-020 TC-020.3 and
  `firstFrameComplete.test.ts` have no multi-frame empty-table case, so QA round 2 of TASK-102 could not
  see it.
- Scope at 7d8ffb4: TASK-102 draws one slice per object, so the defect is frame 1 with an empty table.
  With a table, frame 1 is judged correctly. TASK-103 (uncommitted) makes every frame a slice, which widens
  the same gap to every frame after the first, with or without a table (QA-R1-1, TASK-103's own finding,
  not part of this PRB).
- Affected syntaxes: the four codestream syntaxes the check covers, .4.57, .4.70, .4.80 and .4.90. The
  uncompressed and RLE syntaxes are not judged by it (RLE Lossless has its own segment structure) and are
  outside this report.

## Safety evaluation

- **Safety-relevant: yes.** It defeats a risk control of RISK-003 (severity 4, misdiagnosis): a truncated
  frame is shown as a full-size image with black rows and no message, which SR-017 AC 5 exists to prevent.
  A clinician could read missing anatomy as absent findings. The black band is usually visible, which
  lowers the probability of harm but does not remove it, and the control was claimed as verified in
  RISK-003 1.8.
- **Data integrity:** the stored object is unchanged; the defect is in what the viewer lets through to
  display.
- **Criticality `critical`:** a safety-related function (refusal of a partial image) fails silently for a
  DICOM-allowed and common object shape, against a severity-4 hazard. `critical` also keeps the release
  gate closed while it is open, which is the intended effect. The human may revise it.
- **Released versions:** none. No `release` record exists and 7d8ffb4 is on
  `feature/phase-8-dicom-viewer` only, so no version in use is affected and no notification is needed.
- **Class:** no new hazard (the cause leads to RISK-003's existing hazardous situation) and no change to
  class B. Change analysis recorded in RISK-003 (§7.4).

## Resolution

Fixed in the working tree on `feature/phase-8-dicom-viewer` by CR-010 (which carries the `resolves` link),
implemented in TASK-103 round 2 (commit b30057b). Verified by QA round 2 of TASK-103 (APPROVED, 2026-11-28).
Not released and not merged to `main`, so the status is `resolved`; `closed` is set by the human in MedTrace
after the fix ships.

**Root cause.** The end-of-image check read frame 1 with `dicomParser.readEncapsulatedPixelData`, which with
an empty basic offset table joins every fragment, so it tested the end of the last frame; the loader cuts
frames differently (`getEncapsulatedImageFrame.js`). The check and the decoder looked at different bytes,
and the tests had no multi-frame empty-table case (see Investigation).

**Fix.** `frontend/src/modules/dicom-viewer/everyFrameComplete.ts` (`everyFrameIsComplete`, replacing
`firstFrameComplete.ts`) judges every frame `0..NumberOfFrames-1` of the four codestream syntaxes (.4.57,
.4.70, .4.80, .4.90). Each frame is cut as the loader cuts it: a non-empty basic offset table gives
`readEncapsulatedImageFrame(i)`; a fragment count different from the frame count gives
`createJPEGBasicOffsetTable`, then `readEncapsulatedImageFrame(i, table)`; otherwise fragment `i`. A frame
passes if its last two bytes, after one optional padding byte, are `0xFF 0xD9`. A frame that fails, a frame
that cannot be cut, or a parse error refuses the whole object. `readEncapsulatedPixelData` is no longer
used. The only caller, `ViewerPage.tsx` (`refusal` memo, line 81), shows "The image could not be decoded"
with no image and Download kept. Chosen over patching frame 0 because TASK-103 makes every frame a slice, so
one change covers both PRB-099 and the later-frame gap (QA-R1-1), and the loader's own boundaries remove any
difference between check and decoder.

**Verification** (QA round 2, 2026-11-28; no reproduction step outside the listed evidence is claimed):

- Unit: `frontend/src/modules/dicom-viewer/everyFrameComplete.test.ts`, 23 cases: frame 1, frame 2 and a
  middle frame truncated, each with an empty offset table and with one; frames split over several fragments
  (JPEG Lossless .4.70, JPEG-LS .4.80); the padding byte; complete objects accepted.
- Gates on Node 24.22.2: 56 files, 662 tests passed, lint, typecheck and build 0. Node 20.19.0: 654 passed,
  8 skipped.
- QA's independent probe, a 2-frame .4.70 object with an empty table (a fixture independent of the test
  helper): both frames complete gives `true`; frame 2 truncated `false`; frame 1 truncated `false` (it was
  `true` in round 1, the PRB-099 defect); with a table and frame 1 truncated `false`; 3 frames declared and 2
  present `false`.
- Mutants on a scratch copy: 18 run, 17 killed, including the deprecated whole-pixel read, frame 0 only, no
  fragmented-frame rule, table path ignored and the page skipping the check. One survived (QA-R2-1 below).
- Test specifications: TS-020 1.2 TC-020.3 and TS-021 1.1 TC-021.2 (both `approved`).
- Started stack, Chromium: screenshots 17 to 20 in `docs/design-outputs/tasks/TASK-103-smoke-screenshots/`.
  The 2-frame .4.70 empty-table object with frame 1 cut and with frame 2 cut shows the decode message
  (`sv1-2frames-empty-table-frame1-cut-refused.jpg`, `...-frame2-cut-refused.jpg`); the complete object
  renders both slices (`...-complete-slice-1.jpg`, `...-complete-slice-2.jpg`).
- Traceability on PRB-099, CR-010, TASK-103, TS-020, TS-021 and RISK-003: 0 errors (QA round 2; fallback parser
  re-run 2026-11-28: 0 errors, 4 W5 warnings against `draft` or `in_review` targets, none on PRB-099 or CR-010).

**Regression assessment.** The change is confined to the pre-loader check and its single caller. The
single-frame and table paths are exercised by the same suite and by the TASK-102 cases carried into it
(TC-020.3 `hands a complete JPEG-family codestream to the loader`). Added risk: a valid object whose
fragment layout the check cuts differently from the loader would be refused (availability, RISK-007); this is
removed by using the loader's own boundaries, and two input shapes still return `true` (1 frame declared with
frame 2 truncated, a non-numeric NumberOfFrames), but in both the loader and the adapter also treat the
object as one frame, so a truncated frame is never shown. No new hazard, no class change (B).

**Residual (carried, not blocking): QA-R2-1, LOW.** The first byte of the end marker is untested: removing
`frame[end - 2] === 0xff` from `everyFrameComplete.ts:59` fails no test (the surviving mutant, the same
one as in TASK-102 round 2). A truncated stream whose last byte happens to be `0xD9` (preceded by anything
other than `0xFF`) would pass the check and be displayed partly black. The production code is correct; the
gap is test strength. Fix: add `[...body, 0x12, 0xd9]` to the truncated cases. It goes to the next viewer
task. A stream damaged in the middle but complete is out of scope (RISK-003 residual, TASK-246).

## Version history

- 1.0 (2026-11-27) — Created from TASK-103 QA-R1-1 (Software Architect role). `open`, `critical`.
- 1.1 (2026-11-28) — Resolution written after TASK-103 QA round 2 APPROVED (CR-010). `resolved`; not `closed` (the human closes it in MedTrace after it ships). Links to TASK-103, RISK-003, TS-020, TS-021 added (`relates_to`).
