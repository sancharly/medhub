---
id: "TASK-243"
type: task
title: "Load and order a multi-slice series in the DICOM viewer"
status: draft
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-27"
links:
  - target: "SR-017"
    relation: implements
  - target: "SR-026"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "TASK-102"
    relation: relates_to
  - target: "ADD-022"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "frontend", "control:design"]
---

# TASK-243 — Load and order a multi-slice series in the DICOM viewer

- **Software item / unit:** SI-MOD-DICOM-FE `U-DICOMFE-Viewport` (series assembly).
- **Implements:** SR-017 AC 3 (slices loaded and ordered correctly); SR-026 AC 3 (the selected slice
  renders first, the rest load in the background). ADR-0025 decision 5.
- **Mitigates:** RISK-003 (mis-ordered slices; two series mixed in one stack).
- **Why a separate task:** the 2026-07 TASK-102 covered ordering in one bullet. Two shapes of volumetric
  study exist and need different code: one multi-frame object (enhanced CT/MR) and one object per slice
  (most CT/MR archives), which in MedHub are several attachments of one clinical entry. Decision H-3
  (2026-11-27): both shapes are in scope.
- **Depends on:** TASK-102. Parallel with TASK-103 and TASK-242.
- **Size:** M.

## Objective

- **Multi-frame object:** frames in frame order, positions from the Per-frame Functional Groups
  (Plane Position (Patient)) when present; ordering checked with the same rule as below.
- **Object per slice (one attachment per slice, grouped by Series Instance UID):** the viewer lists the entry's attachments with the existing authorized
  `GET /api/v1/clinical-entries/{entry_id}/attachments` (metadata only), fetches the opened attachment
  first through the module endpoint and renders it, then fetches the other `application/dicom`
  attachments of the entry through the module endpoint (at most 4 in flight), keeps only those with the
  opened object's Series Instance UID, and inserts them in order. Objects of other series are not shown
  (and not kept in the cache).
- **Ordering rule (ADR-0025 decision 5):** sort by the dot product of Image Position (Patient) with the
  normal of Image Orientation (Patient). If any slice lacks position or orientation, orientations differ
  beyond 1e-3, or two slices share a position within 1e-3 mm: sort by Instance Number and show the notice
  "Slice order taken from instance numbers"; duplicates are listed in the notice. Never guess silently.
- The stack is fixed once all fetches finish; while loading, the slice display shows "loading k of n" and
  slice navigation is limited to loaded slices (no index jump when a slice arrives: the displayed image
  stays the same image id).

## Files

`frontend/src/modules/dicom-viewer/series.ts` (grouping and ordering, pure functions),
`useSeries.ts` (fetch orchestration), `Viewport.tsx` (progressive `setStack` keeping the current image id),
`frontend/src/api/client.ts` (reuse the existing entry-attachments call), tests with generated metadata
fixtures (no pixel decode needed).

## Tests (write first)

- Shuffled axial, sagittal and oblique slice sets sort by position; reversed Instance Numbers do not
  change a geometric order.
- Missing position, mixed orientation, duplicate position → Instance Number order and the notice.
- Two series in one entry → only the opened one in the stack.
- Multi-frame object with per-frame positions → frame order checked; a mismatch shows the notice.
- The opened slice is rendered before any other fetch completes; inserting slices keeps the displayed
  image id (SR-026 AC 3, RISK-003).
- Requests: only the entry-attachments list and module-endpoint study GETs.

## Verification records

- **TS-020**: TC-020.8 (ordering rule and fallback), TC-020.9 (series isolation), TC-020.10 (progressive
  load keeps the displayed image).

## Verification

- Locally on Node 24.22.2, as CI (H-7): `cd frontend && npm ci && npm run lint && npm run typecheck &&
  npm test -- --run && npm run build`; Node 20.19.0 compatibility run of `npm test -- --run`.
- Manual on a started stack: a 100+ slice CT uploaded as one entry in shuffled order displays in anatomical
  order (scroll from head to feet is monotonic); recorded in the task.
- `traceability-check` on TASK-243 and TS-020: 0 errors.

## Acceptance criteria

- [ ] Multi-frame and per-file series display in geometric order (SR-017 AC 3).
- [ ] Ambiguous geometry falls back to Instance Number with a visible notice; series never mix (RISK-003).
- [ ] The opened slice renders first; arriving slices do not change the displayed image (SR-026 AC 3).
- [ ] TC-020.8 to TC-020.10 written.

## Version history

- 1.0 (2026-11-27) — Draft (viewer phase Plan stage, Software Architect role).
- 1.1 (2026-11-27) — Decision H-3 recorded (both series shapes); H-7 verification commands. Scope
  unchanged. Stays `draft`.
