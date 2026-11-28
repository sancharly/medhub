---
id: "PRB-099"
type: problem-report
title: "A truncated first frame of a multi-frame lossless object is shown partly black when the offset table is empty"
status: open
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-27"
criticality: critical
links: []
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

Not resolved yet. Planned in CR-010, implemented by TASK-103 round 2 (QA-R1-1 fix): check every frame
`0..NumberOfFrames-1` with the loader's own frame boundaries (the three cases of
`getEncapsulatedImageFrame.js` above) and refuse the object when any frame lacks its end marker; tests for
frame 1 truncated with an empty table, frame 2 truncated with an empty table and with a table, and frames
split over several fragments; TS-020 TC-020.3 and TS-021 updated. This section is completed, and the
status moved, only after QA approves TASK-103 round 2.

## Version history

- 1.0 (2026-11-27) — Created from TASK-103 QA-R1-1 (Software Architect role). `open`, `critical`.
