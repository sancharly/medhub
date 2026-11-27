---
id: "TASK-101"
type: task
title: "Module gate and attachment actions driven by GET /me/modules"
status: draft
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-11-27"
links:
  - target: "SR-015"
    relation: implements
  - target: "SR-016"
    relation: implements
  - target: "SR-017"
    relation: implements
  - target: "RISK-004"
    relation: mitigates
  - target: "RISK-001"
    relation: mitigates
  - target: "TASK-100"
    relation: relates_to
  - target: "ADD-021"
    relation: relates_to
  - target: "TS-005"
    relation: relates_to
  - target: "TS-019"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "frontend", "control:protective"]
---

# TASK-101 — Module gate and attachment actions driven by GET /me/modules

- **Software items / units:** SI-FE-MODREG `U-FEM-NavGate` (deferred unit of ADD-021) and
  `U-FEM-MyModules` (`useMyModules`, unchanged, gets its first consumers); SI-FE-CORE `AttachmentItem`.
- **Implements:** SR-015 AC 3 and AC 4 (client gate; the server `ModuleAccessGuard` stays the control),
  AC 5 (the attachment action appears and disappears within 60 s / next navigation); SR-016 AC 2 (enabled
  module presented in the UI); SR-017 AC 11 (the only viewer control opens the in-app viewer).
  ADR-0026 decisions 3 and 4.
- **Mitigates:** RISK-004 (an enabled module is not hidden by a transient failure: last known list kept;
  fail closed only before the first successful load); RISK-001 (defence in depth: a disabled module's
  route does not mount and so issues no study request).
- **Depends on:** TASK-100. Can run in parallel with TASK-102 once TASK-100 is merged; uses a test module
  until the viewer descriptor exists.
- **Size:** M (`ModuleGate.tsx`, `AttachmentItem.tsx`, `ClinicalEntryList.tsx`, nav entries, tests).

## Objective

Fill TASK-100's placeholder `ModuleGate`, render enabled modules' attachment actions next to Download,
and enabled modules' optional `navItem`s in `AppNavigation`, all from `useMyModules()`.

## Behaviour

- `ModuleGate moduleKey`: list never loaded (pending, or first load failed) → render nothing but a
  progress indicator / the error toast (fail closed); loaded and key present → render children; loaded
  and key absent → "This module is not available to you" page with a link back (no lazy import
  triggered). A refetch failure keeps the last list (TanStack Query keeps `data`; RISK-004).
- `AttachmentItem` receives the clinical entry id (from `ClinicalEntryList`) and renders, for each enabled
  module's `attachmentActions` whose `appliesTo(attachment)` is true, a router `Link` to `to(attachment,
  { entryId })`. Download stays first and unchanged (new tab, `noopener`; SR-017 AC 11). With no action
  applicable it makes no `/me/modules` request only if no registered module declares attachment actions;
  otherwise `useMyModules()` is the one reader (ADD-021).
- Admin group/module mutations already invalidate the module list (TASK-221); nothing new there.

## Files

- Modify `frontend/src/modules/ModuleRoutes.tsx` / create `frontend/src/modules/ModuleGate.tsx`.
- Modify `frontend/src/core/clinical/AttachmentItem.tsx`, `ClinicalEntryList.tsx` (pass `entryId`).
- Modify `frontend/src/core/nav/AppNavigation.tsx` only to append enabled modules' `navItem`s (none today).
- Tests: `frontend/src/modules/ModuleGate.test.tsx`; update `AttachmentItem.test.tsx` and the two
  `ClinicalEntriesPage.test.tsx` cases of TC-019.12.

## Tests (write first, MSW for `/me/modules`, a registered test module with an attachment action)

- Gate: enabled → child renders; disabled → not-available page and the lazy import never called;
  pending / first load 500 → nothing of the module (SR-015 AC 3, fail closed); enabled then refetch 500
  → stays rendered (RISK-004); enabled → disabled after refetch → not-available page (SR-015 AC 4, AC 5,
  fake timers 50 s).
- Attachment: DICOM attachment + module enabled → "Open in viewer" link to the in-app route, Download
  still present; module disabled → only Download; non-DICOM → only Download; the link `href` is never an
  `/api/` URL (SR-017 AC 11).

## Verification records

- **TS-005** (approved → `in_review`, version bump, approval record removed): new **TC-005.7** (SR-015
  AC 3, AC 4, client gate, fail closed, last list kept) and **TC-005.8** (SR-015 AC 5: the action
  appears/disappears after a refetch). TC-005.6 stays retired (IDs are not reused).
- **TS-010**: **TC-010.11** (SR-016 AC 2: an enabled module is presented in the UI through its action).
- **TS-019**: **TC-019.12** revised (SR-017 AC 11 now with an entry point: the viewer control opens only the
  in-app route; Download kept; the "offers no viewer" cases are replaced by "offers the in-app viewer
  only when enabled"). Version bump, `in_review`.

## Verification

- Locally on Node 24.22.2, as CI (decision H-7; `nvm use 24.22.2` or `npx -y node@24.22.2`):
  `cd frontend && npm ci && npm run lint && npm run typecheck && npm test -- --run && npm run build`; then
  a Node 20.19.0 compatibility run of `npm test -- --run`.
- Negative controls recorded: remove the gate's key check → TC-005.7 fails; render the action without
  `useMyModules` filtering → TC-005.8 fails.
- `traceability-check` on TASK-101, TS-005, TS-010, TS-019: 0 errors. `graphify update .`.

## Acceptance criteria

- [ ] Module routes, actions and nav items render only for modules in the user's list; fail closed before
      the first load; last list kept on a failed refetch (SR-015 AC 3, AC 4; RISK-004).
- [ ] An enablement change shows or hides the attachment action within 60 s or on the next navigation (SR-015 AC 5).
- [ ] Every attachment keeps Download; the only viewer control opens the in-app route (SR-017 AC 11).
- [ ] TC-005.7, TC-005.8, TC-010.11 written; TC-019.12 revised.

## Version history

- 1.0 (2026-07-07) — Draft (phase 8 plan).
- 1.1 (2026-11-27) — Rewritten for today's code at the #29 Plan stage (Software Architect role): gating
  uses the existing `useMyModules()` (CR-006), adds the attachment action of ADR-0026 instead of a nav
  item, revises TC-019.12 (CR-008 D-5); `implements` SR-017 (AC 11), `mitigates` RISK-004 and RISK-001
  added; TASK-067 link replaced by ADD-021 and the TS links. Stays `draft`.
- 1.2 (2026-11-27) — Decision H-7: develop and test on Node 24.22.2 locally, as CI, with a Node 20.19.0
  compatibility run. Scope unchanged. Stays `draft`.
