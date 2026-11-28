---
id: "CR-010"
type: change-request
title: "Check the end of every frame of an encapsulated lossless object with the loader's frame boundaries"
status: open
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-27"
branch: "feature/phase-8-dicom-viewer"
risk_impact: affects_controls
links:
  - target: "PRB-099"
    relation: resolves
  - target: "SR-017"
    relation: relates_to
  - target: "RISK-003"
    relation: relates_to
  - target: "TASK-103"
    relation: relates_to
  - target: "TASK-102"
    relation: relates_to
  - target: "TS-020"
    relation: relates_to
  - target: "TS-021"
    relation: relates_to
  - target: "SOUP-039"
    relation: relates_to
  - target: "SOUP-042"
    relation: relates_to
tags: ["safety", "frontend", "dicom-viewer", "github:sancharly/medhub#29"]
---

## Reason

PRB-099 (critical): the end-of-image check approved with TASK-102 (7d8ffb4) reads frame 1 of a
multi-frame JPEG Lossless (.4.57, .4.70), JPEG-LS Lossless (.4.80) or JPEG 2000 Lossless (.4.90) object
with `dicomParser.readEncapsulatedPixelData`. With an empty basic offset table, which DICOM allows, that
joins every fragment, so the check tests the end of the last frame and a truncated frame 1 is displayed
partly black with no message (SR-017 AC 5, RISK-003). TASK-103 makes every frame a slice, so the check
has to cover every frame anyway (TASK-103 QA-R1-1). One change fixes both, so it is done in TASK-103
round 2 instead of a separate task. No existing CR fits: CR-008 is closed, and CR-009 is the SPA's
security headers.

## Scope

In scope (TASK-103 round 2, QA-R1-1):

- `frontend/src/modules/dicom-viewer/firstFrameComplete.ts` (renamed if the developer chooses): check
  every frame `0..NumberOfFrames-1` of the four codestream syntaxes, each frame cut exactly as the loader
  cuts it (`@cornerstonejs/dicom-image-loader` 5.17.2,
  `dist/esm/imageLoader/wadouri/getEncapsulatedImageFrame.js`): a non-empty basic offset table →
  `readEncapsulatedImageFrame(i)`; fragment count ≠ frame count → `createJPEGBasicOffsetTable`, then
  `readEncapsulatedImageFrame(i, table)`; otherwise fragment `i`. The deprecated
  `readEncapsulatedPixelData` is no longer used. The object is refused as a whole ("The image could not
  be decoded", no image, Download kept) when any frame lacks its end marker or cannot be cut.
- Its caller in `ViewerPage.tsx` and the multi-frame path in `cornerstone.ts`, as far as the check needs.
- Tests: frame 1 truncated with an empty table; frame 2 truncated with an empty table and with a table;
  frames split over several fragments (complete and truncated); the padding byte still accepted.
- TS-020 TC-020.3 and the TS-021 fault-handling case updated (the developer owns both).

Out of scope: a stream damaged in the middle but complete (RISK-003 residual; TASK-246 reference cases);
RLE Lossless and the uncompressed syntaxes, which the check does not judge; the dev-server failure
(PRB-100).

## Risk analysis (§7.4)

No new hazard and no class change (B). It restores a RISK-003 control that PRB-099 showed was not
effective for an empty offset table and widens it to every frame. Introduced risk: a valid object with an
unusual fragment layout that the loader itself can decode but the check cuts differently would be refused
(availability, RISK-007); using the loader's own frame boundaries removes that difference, and Download
stays available. Recorded in RISK-003 1.8 (change analysis, PRB-099).

## Verification approach

- Unit (Vitest): the cases in Scope, each with a negative control: the check reverted to
  `readEncapsulatedPixelData`, or to frame 0 only, makes the empty-table and later-frame cases fail. QA's
  2-frame `.4.70` empty-table probe gives "refused" for both "frame 1 truncated" and "frame 2 truncated".
- Gates: `npm run lint`, `typecheck`, tests on Node 24.22.2 and Node 20, build, bundle budget.
- Started stack, Chromium: a multi-frame `.4.70` object with an empty table and frame 1 cut short shows
  the decode message; the complete object renders every slice.
- `traceability-check` on CR-010, PRB-099, TASK-103, TS-020, TS-021, RISK-003: 0 errors.
- Then PRB-099 → `resolved` with its Resolution section written. The human closes this CR in MedTrace after
  the merge.

## Version history

- 1.0 (2026-11-27) — Created from TASK-103 QA-R1-1 (Software Architect role). `open`.
