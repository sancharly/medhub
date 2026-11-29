---
id: ADD-021
type: architecture-doc
title: Frontend Module Registry (SI-FE-MODREG)
status: approved
version: "1.6"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-11-29"
approved_by: Carlos Santiago Liceras
approved_on: "2026-11-29"
approved_digest: be3b57a5bc5fbb89b35e6c9598a2e4bb47b9519d97df29c636f5a1342ea826a9
approval_note: self-approved
links:
  - target: SOUP-028
    relation: relates_to
  - target: SR-015
    relation: implements
  - target: SR-016
    relation: implements
  - target: RISK-004
    relation: relates_to
  - target: SOUP-025
    relation: relates_to
  - target: SOUP-027
    relation: relates_to
tags:
  - software-item:SI-FE-MODREG
  - class:B
  - layer:frontend
---

# ADD-021 — Frontend Module Registry (SI-FE-MODREG)

## Responsibility

The signed-in user's module list, the registry of frontend modules, the client module gate and the lazy
module routes. A module contributes routes and attachment actions, and optionally a nav item; the registry
is the only integration point between core and a module (ADR-0026). The consumer is the DICOM viewer
(ADD-022).

## Software units (IEC 62304 §5.4.1)

- `U-FEM-MyModules` — `useMyModules` (`frontend/src/modules/useMyModules.ts`), the one reader of
  `GET /me/modules`; consumers `ModuleGate`, `AttachmentItem` and `AppNavigation`. **CR-006 (D-4;
  TASK-221):** one hook serves every module-dependent view: stale after 30 s, refetched every 50 s (the interval restarts when a response arrives, so the 60 s bound of SR-015 AC 5 keeps 10 s for the round trip and one retry), on window focus and on mount, keeping the last known list when a refetch fails; admin group and module mutations invalidate it. A change reaches every affected user within 60 s or the next navigation (SR-015 AC 5); the server guard stays the authority (SR-015 AC 3; RISK-004). Verified by TS-005 TC-005.5.
- `U-FEM-Registry` — `ModuleRegistry` (`frontend/src/modules/registry/ModuleRegistry.ts`, `types.ts`), `registerModules.ts` (the one file that imports module descriptors) and `moduleRoutes()` (`frontend/src/modules/ModuleRoutes.tsx`, used in `frontend/src/app/App.tsx`): registration with validation of the key and of route paths, and one lazy route per module route (SR-016 AC 1, AC 2).
- `U-FEM-NavGate` — `ModuleGate` (`frontend/src/modules/ModuleGate.tsx`), plus the filtering of attachment actions in `AttachmentItem` and of nav items in `AppNavigation` by the module list: a module's route, action or nav item appears only when its key is listed, and a route shows nothing of the module before the list has loaded (SR-015 AC 3, AC 5).

Contract, behaviour and the rules around them are in the arc42 sections below; this record does not repeat them.
Verification: the unit and component tests next to each file (`ModuleRegistry`, `ModuleRoutes`, `ModuleGate`, `composition.test.ts`) and TS-005 (TC-005.5 module list, TC-005.7 module gate, TC-005.8 attachment action).

Class B requires decomposition down to software units, not per-unit detailed design
(§5.4.2–5.4.4 are class C). Each unit above is independently unit-testable and is the granularity
at which unit verification records (TS) are written.

## Requirements implemented

Software requirements: SR-015 (AC 3 client gate, AC 5); SR-016 (AC 1, AC 2: a module is added without editing core, and an enabled module is presented in the application's UI).
Non-functional requirements constraining this item: —.

## Interfaces

Provided and consumed interfaces are specified in
[12-interfaces.md](../../design/12-interfaces.md); the runtime interactions this item takes part in
are in [06-runtime-views.md](../../design/06-runtime-views.md) and the sequence diagrams under
[`../../specifications/`](../../specifications/).

## Architecture narrative

This record is a summary and traceability anchor, not the narrative. The design itself is in the
arc42 sections — [05 building blocks](../../design/05-building-blocks.md) for the units, [06 runtime views](../../design/06-runtime-views.md) §6.4 for the runtime, [12 interfaces](../../design/12-interfaces.md) §12.2 for the contract,
[04 solution strategy](../../design/04-solution-strategy.md),
[08 cross-cutting concepts](../../design/08-cross-cutting-concepts.md) and, for deployment,
[07 deployment view](../../design/07-deployment-view.md). Governing decisions: [ADR-0001](../../design/adr/), [ADR-0005](../../design/adr/), [ADR-0026](../../design/adr/0026-frontend-module-contract-routes-and-attachment-actions.md).

## Risk relevance

Participates in RISK-004 (see `docs/risks/`); the control measures are carried by the SRs and TASKs listed there.

## Version history

- 1.1 (2026-11-13) — CR-006 Plan stage (Software Architect role): module-list refresh for every affected user (SR-015 AC 5) marked "CR-006 (planned)"; `relates_to` SOUP-028 (TanStack Query, refetch behaviour) added. Content change, so the 1.0 approval record is cleared and the record returns to review.
- 1.2 (2026-11-14) — TASK-221 implemented: "planned" removed, hook location and the member add and remove invalidation recorded. Content change, so the approval record is removed. `in_review`.
- 1.2 (2026-11-14) — TASK-221 round 2: refetch interval 50 s (was 60 s); the polling request is served without extending the session (ADD-006, SR-030 AC 1, AC 2). Still `in_review`.
- 1.3 (2026-11-16) — CR-007 TASK-230 (PRB-091, D-1): the design is corrected to the unit that exists, `U-FEM-MyModules` (`useMyModules`); `U-FEM-Registry` and `U-FEM-NavGate` recorded as deferred to PRB-048 (TASK-100, TASK-101). Content change, so the 1.2 approval record is removed. `in_review`.
- 1.4 (2026-11-25) — CR-008 TASK-238 (Document Writer): `useMyModules` has no consumer in code after D-5 (TASK-237 removed the viewer link); TC-005.6 retired. Content change on an approved record, so the 1.3 approval record is removed. `in_review`.
- 1.5 (2026-11-26) — CR-008 TASK-239 (TASK-238 QA-4): "never shows the viewer link" dropped from the refetch-failure clause (the link no longer exists, CR-008 D-5). Wording only. Still `in_review`.
- 1.6 (2026-11-29) — TASK-245 (Document Writer): `U-FEM-Registry` and `U-FEM-NavGate` described as built (TASK-100, TASK-101; ADR-0026); `useMyModules` consumers named; the "not built" and "no consumer" statements and the SR-016 AC 2 deferral removed; narrative pointers to arc42 05, 06, 12. Content change on an approved record, so the 1.5 approval record is removed. `in_review`.
