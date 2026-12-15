---
id: ADD-018
type: architecture-doc
title: Frontend App Shell (SI-FE-SHELL)
status: approved
version: "1.6"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-15"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-15"
approved_digest: 76968e0fe894474ec70cd4d28c80d52a3982bfbadfaf5622bda9f0159d1e4c38
approval_note: self-approved
links:
  - target: SR-026
    relation: implements
  - target: RISK-007
    relation: relates_to
  - target: SR-001
    relation: implements
  - target: SR-019
    relation: implements
  - target: SR-020
    relation: implements
  - target: SR-027
    relation: implements
  - target: RISK-002
    relation: relates_to
  - target: SOUP-024
    relation: relates_to
  - target: SOUP-025
    relation: relates_to
  - target: SOUP-026
    relation: relates_to
  - target: SOUP-027
    relation: relates_to
  - target: SOUP-029
    relation: relates_to
  - target: SOUP-030
    relation: relates_to
  - target: SOUP-031
    relation: relates_to
  - target: SOUP-032
    relation: relates_to
  - target: SOUP-034
    relation: relates_to
  - target: SOUP-035
    relation: relates_to
  - target: SR-005
    relation: implements
  - target: SR-009
    relation: implements
  - target: RISK-001
    relation: relates_to
tags:
  - software-item:SI-FE-SHELL
  - class:B
  - layer:frontend
---

# ADD-018 — Frontend App Shell (SI-FE-SHELL)

## Responsibility

Layout, routing, responsive frame, navigation, module mounting, error/confirmation UX

## Software units (IEC 62304 §5.4.1)

- `U-FE-Layout` — responsive layout/breakpoints (SR-020).
- `U-FE-Nav` — consistent navigation/terminology (SR-027.1). `navConfig.ts` is a static table of paths
  per role. The patient's "My records" entry opens `/my-records` (PATIENT only in `routeRoles.ts`), which
  renders the existing clinical entries view for the signed-in account's id from the session query
  (`MyRecordsPage`, read-only); no per-user path is in the table and the server still decides access to
  the entries (SR-007 AC 2, SR-027 AC 4; PRB-119, TASK-267). In the phone and tablet layouts the temporary
  drawer starts with a `Toolbar` spacer, the height of the app bar, so the header and the fixed menu
  button lie over no entry (SR-020 AC 3; PRB-121, TASK-267).
- `U-FE-Confirm` — confirmation dialogs for destructive actions (SR-027.2).
- `U-FE-Error` — clear, actionable error surfaces (SR-027.3).
- `U-FE-RouteGuard` — `RequireRole` route wrapper: a route whose role list does not contain the
  signed-in user's role is not mounted and redirects to `/profile`. The role table is
  `frontend/src/core/nav/routeRoles.ts`; `navConfig.ts` derives its role lists from it, so the two
  cannot diverge. Every `<Route>` in `App.tsx` has an entry. Defence in depth only: the server stays the control
  (SR-005, SR-009, SR-031 AC 5; PRB-014).
- **CR-006 (TASK-145):** `U-FE-Routing` — routed pages other than sign-in, activation and the landing
  route (`/profile`) are lazy chunks made by `lazyRoute` (`core/error/lazyRoute.tsx`) in `app/App.tsx`; the
  admin pages share one chunk (`core/admin/index.ts`). `AppLayout` puts its content under one `Suspense`
  (accessible "Loading page" indicator) inside `RouteChunkBoundary`. The gates (`RequireAuth`,
  `ForcedPasswordGate`, `RequireRole`, `SessionActivityProvider`) stay eager and wrap the layout, so no
  page chunk is requested before sign-in. `scripts/check-bundle-budget.mjs` (run by `npm run build`) keeps
  the initial payload (entry chunk and its static imports, gzip, from the Vite manifest) within the
  SR-026 AC 7 budget of 165 kB and requires each lazy group to be a chunk of its own (a page made eager is merged into the entry chunk); it then removes `dist/.vite` (manifest) so it is not served. `U-FE-Error` gains `RouteChunkBoundary`: a chunk that fails to load
  shows "This page could not be loaded." with a Retry that imports it again, never a blank route; it
  resets when the path changes and rethrows any other error to `AppErrorBoundary` (SR-027 AC 3;
  RISK-007 cause 11).

Class B requires decomposition down to software units, not per-unit detailed design
(§5.4.2–5.4.4 are class C). Each unit above is independently unit-testable and is the granularity
at which unit verification records (TS) are written.

## Requirements implemented

Software requirements: SR-001, SR-019, SR-020, SR-027; CR-004 adds SR-005, SR-009 (defence in depth, route guard); CR-006 adds SR-026 (AC 7).
Non-functional requirements constraining this item: —.

## Interfaces

Provided and consumed interfaces are specified in
[12-interfaces.md](../../design/12-interfaces.md); the runtime interactions this item takes part in
are in [06-runtime-views.md](../../design/06-runtime-views.md) and the sequence diagrams under
[`../../specifications/`](../../specifications/).

## Architecture narrative

This record is a summary and traceability anchor, not the narrative. The design itself is in the
arc42 sections — [05 building blocks](../../design/05-building-blocks.md) for the decomposition,
[04 solution strategy](../../design/04-solution-strategy.md),
[08 cross-cutting concepts](../../design/08-cross-cutting-concepts.md) and, for deployment,
[07 deployment view](../../design/07-deployment-view.md). Governing decisions: [ADR-0003](../../design/adr/), [ADR-0010](../../design/adr/), [ADR-0011](../../design/adr/).

## Risk relevance

Participates in RISK-002 (see `docs/risks/`); the control measures are carried by the SRs and TASKs listed there.

## Version history

- 1.1 (2026-10-31) — CR-004 Plan stage (Software Architect role): unit changes for the planned design added (marked "CR-004"), links added. Content change, so the approval record is cleared and the record returns to review. The implementing tasks confirm the unit text when they land.
- 1.2 (2026-11-08) — TASK-201 (CR-004), from the TASK-142 QA review: `U-FE-RouteGuard` names `routeRoles.ts` as the role table and `navConfig.ts` as its consumer (it named `navConfig.ts` as the table). Content change, so the 1.1 approval record is cleared and the record returns to review.
- 1.3 (2026-11-13) — CR-006 Plan stage (Software Architect role): lazy routes, the initial-payload check and the route-chunk boundary marked "CR-006 (planned)"; `implements` SR-026 and `relates_to` RISK-007 added. Content change, so the 1.2 approval record is cleared and the record returns to review.
- 1.4 (2026-11-14) — TASK-145: the CR-006 routing and route-chunk boundary text states what was built (it said "planned"). Content change, so the 1.3 approval record is cleared and the record returns to review.
- 1.5 (2026-11-14) — TASK-145 QA round 1 fixes: the lazy-group check, manifest removal and the reload step after a failed retry are stated. Content change, so the record stays in review.
- 1.6 (2026-12-14) — TASK-267 (CR-012 plan row 10e, PRB-119, PRB-121). `U-FE-Nav`: the patient's "My records" entry and `/my-records` route, and the drawer offset below the header. Content change on an approved record: approval cleared, `in_review`.
