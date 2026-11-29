---
id: ADD-022
type: architecture-doc
title: DICOM Viewer Module (frontend) (SI-MOD-DICOM-FE)
status: approved
version: "1.2"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-11-29"
approved_by: Carlos Santiago Liceras
approved_on: "2026-11-29"
approved_digest: c0cca35eecf55a92f6fc38651a018cd7e678f711ae26f58b24e27bd8f90f44e9
approval_note: self-approved
links:
  - target: SR-017
    relation: implements
  - target: SR-018
    relation: implements
  - target: SR-026
    relation: implements
  - target: RISK-003
    relation: relates_to
  - target: RISK-001
    relation: relates_to
  - target: RISK-002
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
  - software-item:SI-MOD-DICOM-FE
  - class:B
  - layer:frontend
---

# ADD-022 — DICOM Viewer Module (frontend) (SI-MOD-DICOM-FE)

## Responsibility

The DICOM viewer in the browser: it opens a study from an attachment action, takes the whole object only from the
module endpoint, refuses what it cannot show faithfully, shows the object's own identity beside the image, loads
and orders a series, and offers window/level, zoom, pan and slice navigation, on a Cornerstone3D stack viewport
behind one adapter (ADR-0025). It is registered through ADD-021 (ADR-0026).

## Software units (IEC 62304 §5.4.1)

Folder `frontend/src/modules/dicom-viewer/`.

- `U-DICOMFE-Viewport` — `ViewerPage.tsx`, `Viewport.tsx`, `ViewerStatus.tsx`, `useStudy.ts`, `descriptor.ts`: the lazy page, the stack viewport, the refusal surfaces and the route and "Open in viewer" action (SR-017; TASK-100, TASK-102).
- `U-DICOMFE-Adapter` — `cornerstone.ts`: the only file that imports `@cornerstonejs/*`; loads, checks every frame, applies tools, `purge()` (ADR-0025 decisions 1, 3, 8, 9; TASK-102).
- `U-DICOMFE-ObjectCheck` — `transferSyntaxes.ts`, `readTransferSyntax.ts`, `objectCheck.ts`, `everyFrameComplete.ts`, `errors.ts`: the client allow-list (nine syntaxes) and the complete-frame check, before the loader (SR-017 AC 5, AC 11; RISK-003; TASK-102, TASK-103).
- `U-DICOMFE-Identity` — `identity.ts`, `orientation.ts`, `functionalGroups.ts`, `IdentityPanel.tsx`, `useMedHubPatient.ts`: identity and edge markers from the displayed object's own data set, and the server-derived MedHub patient (SR-017 AC 12; RISK-002; TASK-242).
- `U-DICOMFE-Series` — `series.ts`, `useSeries.ts`: other slices of the series from the entry's DICOM attachments, geometric order, notice or refusal (SR-017 AC 3; SR-026 AC 3; RISK-003; TASK-243).
- `U-DICOMFE-Controls` — `ViewerControls.tsx`, `tools.ts`: window/level, zoom, pan, slice navigation; no rotate, flip, invert or measurement (SR-018; TASK-103).

Build and dev configuration that belongs to this item: `frontend/vite.config.ts` (ES worker, same-origin `.wasm`,
dev-server pre-bundle, shims in `frontend/src/shims/`; TASK-248, PRB-100, CR-011) and the viewer group of
`frontend/scripts/check-bundle-budget.mjs` (SR-026 AC 7). The SPA Content-Security-Policy under which the viewer
runs is part of ADD-026 (TASK-247). The adapter boundary, the purge rule, the identity rule and the series
rules are decided in ADR-0025 and described in the arc42 sections below.

Class B requires decomposition down to software units, not per-unit detailed design
(§5.4.2–5.4.4 are class C). Each unit above is independently unit-testable and is the granularity
at which unit verification records (TS) are written.

## Requirements implemented

Software requirements: SR-017, SR-018, SR-026.
Non-functional requirements constraining this item: —.

## Interfaces

Provided and consumed interfaces are specified in
[12-interfaces.md](../../design/12-interfaces.md); the runtime interactions this item takes part in
are in [06-runtime-views.md](../../design/06-runtime-views.md) and the sequence diagrams under
[`../../specifications/`](../../specifications/).

## Architecture narrative

This record is a summary and traceability anchor, not the narrative. The design itself is in the
arc42 sections — [05 building blocks](../../design/05-building-blocks.md) for the units, [06 runtime views](../../design/06-runtime-views.md) §6.4 for the runtime, [12 interfaces](../../design/12-interfaces.md) §12.2 for the module contract,
[04 solution strategy](../../design/04-solution-strategy.md),
[08 cross-cutting concepts](../../design/08-cross-cutting-concepts.md) §8.16 (fail closed, purge, assets, CSP) and, for deployment,
[07 deployment view](../../design/07-deployment-view.md). Governing decisions: [ADR-0008](../../design/adr/), [ADR-0009](../../design/adr/), [ADR-0025](../../design/adr/0025-dicom-viewer-whole-object-client-decode.md), [ADR-0026](../../design/adr/0026-frontend-module-contract-routes-and-attachment-actions.md).

## Risk relevance

Participates in RISK-003 (rendering only from the authoritative object, fail closed), RISK-001 (no clinical data outlives the viewer) and RISK-002 (the patient named beside the image is the server-derived one) (see `docs/risks/`); the control measures are carried by the SRs and TASKs listed there.

## Version history

- 1.1 (2026-11-25) — CR-008 Plan stage (Software Architect role): records that the units are not built yet and that there is no viewer entry point until the viewer phase (D-5, SR-017 AC 11; TASK-237), and that the viewer obtains the study only through the module endpoint. Content change, so the 1.0 approval record is cleared and the record returns to review.
- 1.2 (2026-11-29) — TASK-245 (Document Writer): units built (TASK-100 to TASK-103, TASK-242, TASK-243, TASK-248) and described as built; the "not built" state note replaced by the unit descriptions; ADR-0025 and ADR-0026 added as governing decisions; `relates_to` SOUP-038 to SOUP-043 and SOUP-045 to SOUP-047, RISK-001 and RISK-002 added (SOUP-044 was not created). Content change on an approved record, so the 1.1 approval record is removed. `in_review`. Round 2 (QA of TASK-245): RISK-002 linked.
