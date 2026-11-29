---
id: "TASK-101"
type: task
title: "Module gate and attachment actions driven by GET /me/modules"
status: approved
version: "1.5"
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

- [x] Module routes, actions and nav items render only for modules in the user's list; fail closed before
      the first load; last list kept on a failed refetch (SR-015 AC 3, AC 4; RISK-004).
- [x] An enablement change shows or hides the attachment action within 60 s or on the next navigation (SR-015 AC 5).
- [x] Every attachment keeps Download; the only viewer control opens the in-app route (SR-017 AC 11).
- [x] TC-005.7, TC-005.8, TC-010.11 written; TC-019.12 revised.

## Implementation record (Software Developer, 2026-11-27)

Files: `modules/ModuleGate.tsx` (real gate), `core/clinical/AttachmentItem.tsx` and `ClinicalEntryList.tsx`
(`entryId`), `core/nav/AppNavigation.tsx` (module `navItem`s); tests `modules/ModuleGate.test.tsx` (new),
`core/clinical/AttachmentItem.test.tsx`, `ClinicalEntriesPage.test.tsx` (TC-019.12 cases),
`core/nav/AppNavigation.test.tsx`, `modules/ModuleRoutes.test.tsx` (placeholder cases removed, now in the gate
test), `app/App.test.tsx`, `core/nav/routeRoles.test.ts`. Records: TS-005 1.7 (TC-005.7, TC-005.8), TS-010 1.11
(TC-010.11; TC-010.10 follows the real gate), TS-019 1.10 (TC-019.12 revised), all `in_review`.

- The gate shows a progress indicator while the list is pending and an inline `Alert` ("Your modules could not
  be loaded.") when the first load failed, instead of the error toast: the toast needs `ErrorToastProvider`,
  and an inline alert keeps the gate usable without it. Nothing of the module renders in either state.
- `AttachmentItem` and `AppNavigation` call `useMyModules()` only from a child rendered when a registered
  module declares an attachment action or a `navItem` (hooks cannot be conditional), so with none registered
  they make no `/me/modules` request and their existing tests need no `QueryClientProvider`.
- Tests register a test module with `vi.spyOn(moduleRegistry, "list")` (restored after each test), so the
  singleton is never written. This also fixes QA-2 of TASK-100 (`App.test.tsx` no longer registers `app-test`
  on the singleton; `afterEach` restores mocks).
- QA-1 of TASK-100: the scanner now compares `relative(SRC, file)` exactly with `modules/ModuleRoutes.tsx` and
  requires `ModuleGate` to be a named import from `"./ModuleGate"` with no other declaration of the name;
  fixtures: `src/core/modules/`, `src/app/submodules/`, `src/modules/sub/` paths, no import, renamed import,
  other source, default import, local `const`/`function` declarations (all flagged).
- Negative controls: gate key check replaced by `if (false)` → 3 tests fail (2 in `ModuleGate.test.tsx`, 1 in
  `App.test.tsx`); the attachment action rendered without filtering by the list → 3 `AttachmentItem` tests and
  the disabled case of `ClinicalEntriesPage.test.tsx` fail.
- Node 24.22.2: `npm test -- --run` 45 files / 457 tests passed, `npm run lint` 0, `npm run typecheck` 0,
  `npm run build` 0 (initial JavaScript 161.91 kB gzip, budget 165 kB; 160.82 kB after TASK-100).
  Node 20.19.0: `npm test -- --run` 457 passed. `prettier --check` is clean on the new and fully
  reformatted files; four existing files already failed it at HEAD in hunks this task does not touch
  (`ClinicalEntriesPage.test.tsx`, `ClinicalEntryList.tsx`, `AppNavigation.test.tsx`, `AppNavigation.tsx`), and
  those hunks were left as they were.

## QA review — round 1 (2026-11-27): CHANGES REQUESTED

Reviewed on head d73ee0c plus the working tree. Re-run by QA in `frontend/`: Node 24.22.2 `npm test -- --run`
45 files / 457 tests passed, `npm run lint` 0, `npm run typecheck` 0, `npm run build` 0 (initial JavaScript
161.91 kB gzip, budget 165 kB); Node 20.19.0 `npm test -- --run` 457 passed. `npx --no-install prettier --check`:
0 on `ModuleGate.tsx`, `ModuleGate.test.tsx`, `AttachmentItem.tsx`, `AttachmentItem.test.tsx`, `App.test.tsx`,
`routeRoles.test.ts`, `ModuleRoutes.test.tsx`; 1 on `ClinicalEntriesPage.test.tsx`, `ClinicalEntryList.tsx`,
`AppNavigation.test.tsx`, `AppNavigation.tsx`. All four also fail at HEAD, and every line Prettier wants
changed is outside the task's hunks (pre-existing). `traceability-check` on TASK-101, TS-005, TS-010, TS-019:
0 errors, 7 warnings (W5 on approved records linking to the `in_review` TASK-101/TS-010 and the draft RISK-001;
W6 CR-008 → obsolete ADD-004), all expected.

Carried findings: QA-1 of TASK-100 is fixed (exact relative path plus named-import check; mutants with the old
suffix match and with the import check off are killed). QA-2 of TASK-100 is fixed (no test writes the
`moduleRegistry` singleton; every file that spies on `list` restores its mocks in `afterEach`).

Negative controls re-run by QA in a scratch copy: the gate failing open while pending → 3 tests fail; failing
open on a first-load error → 1 fails; nav items not filtered by the list → 1 fails; actions shown before the
first load → 1 fails; `appliesTo` ignored → 1 fails; `ModuleActions` always mounted → the no-request test fails.
RISK-001 (a disabled or never-loaded module's route does not mount, so no chunk and no study request) is
implemented and tested. The RISK-004 test does not detect its mutant (QA-R1-1).

- **QA-R1-1 [HIGH] The RISK-004 gate test does not detect a gate that hides the page on a failed refetch.**
  `frontend/src/modules/ModuleGate.test.tsx:115-130` (`keeps the module page when a refetch fails`) checks the
  DOM right after `await client.refetchQueries(...)`. TanStack Query sends the error state to its observers
  through its batched notifier (a `setTimeout(0)`), so at the assertion the component has not yet re-rendered
  with `isError: true`. Mutant `if (!modules || isError) {` in `ModuleGate.tsx:20` (an enabled module hidden by
  a transient failure, the RISK-004 hazard) passes this test and the whole suite (457 passed). With
  `await act(() => new Promise((r) => setTimeout(r, 50)));` added after the `status` assertion, the real code
  passes and the mutant fails. The task claims this control (`mitigates` RISK-004, AC 1, TC-005.7). → Add that
  settle (or wait for an observable that follows the error notification) before the DOM assertions, and add
  this mutant to TC-005.7's negative-control column.
- **QA-R1-2 [MEDIUM] Attachment actions and nav items have no "last list kept" test.** AC 1 asks for the last
  list to be kept on a failed refetch for "module routes, actions and nav items"; only the gate has a test
  (QA-R1-1). `ModuleActions` (`AttachmentItem.tsx:19-20`) and `useModuleNavItems` (`AppNavigation.tsx:22-27`)
  would pass every test if they dropped the list on `isError`. → Add one `AttachmentItem.test.tsx` case:
  enabled → link shown → `state.fail = true` → refetch → settle → link still shown; list it in TC-005.8.
- **QA-R1-3 [LOW] The "first load fails" attachment case asserts before the load has failed.**
  `frontend/src/core/clinical/AttachmentItem.test.tsx:131-140` waits for `calls === 1`, but `useMyModules`
  retries once (`retry: 1`), so the query is still pending when the case asserts. It covers the pending half
  only. → Wait for `calls === 2` (or the query state `error`) and settle before the last assertion.

Judgements asked for:

- **Inline alert instead of the error toast (decision 1): accepted.** The task text ("a progress indicator / the
  error toast") is about failing closed, and that holds: nothing of the module renders. In this codebase the
  toast is used for mutation failures (`RevokeAction`), and failed page loads use an inline
  `Alert severity="error"` (`ProfilePage`, `ClinicalEntriesPage`, `ConsentPage` and others), so the alert follows
  convention. The stated reason (the toast needs `ErrorToastProvider`) is weak, because `App.tsx` provides it;
  the convention is the better reason.
- **Spying on `moduleRegistry.list` (decision 2): accepted.** It never writes the singleton, it is restored in
  `afterEach` in all four files, and it needs no test-only API on the production class. `moduleRoutes(registry)`
  already accepts an injected registry, and the gate test uses that.
- **`useMyModules` in a conditionally rendered child: sound under react-patterns.** No hook is called
  conditionally: `ModuleActions` and `ModuleNavEntries` always call it. Only whether those components mount is
  conditional, which is ordinary conditional rendering. The condition reads the registry, which
  `registerModules` fills before the first render and which does not change afterwards, so the child does not
  flip between mounted and unmounted. The query is the only reader (ADD-021), and the "no request when no module
  declares an action" behaviour is tested and survives its mutant.

Not blocking: the attachment-action `to` is not checked at runtime to be an in-app path (a descriptor could
return an `/api/` or absolute URL, which React Router's `Link` renders as given). Descriptors are first-party
code, and TASK-102 should test the real descriptor's `to`. The project has no axe checks (`vitest-axe` is not a
dependency), so none were expected here.

### Round 2 (2026-11-27)

QA-R1-1: `ModuleGate.test.tsx` waits 50 ms after the error status before asserting; the mutant
`if (!modules || isError)` now fails it (reverted). QA-R1-2: new cases `keeps the viewer action when a refetch
fails` (`AttachmentItem.test.tsx`) and `keeps the entry of an enabled module when a refetch fails`
(`AppNavigation.test.tsx`). QA-R1-3: the first-load-fails attachment case waits for the retried request
(`calls === 2`) and a tick. TS-005 1.7 updated (TC-005.7, TC-005.8). Node 24.22.2: 45 files, 459 tests passed,
lint 0, typecheck 0, build 0 (161.91 kB gzip); Node 20.19.0: 459 passed; prettier clean on the changed test
files except the pre-existing `AppNavigation.test.tsx` hunk left as it was.

## QA review — round 2 (2026-11-27): APPROVED

Re-run by QA in `frontend/`: Node 24.22.2 `npm test -- --run` 45 files / 459 tests passed, `npm run lint` 0,
`npm run typecheck` 0, `npm run build` 0 (initial JavaScript 161.91 kB gzip, budget 165 kB); Node 20.19.0
`npm test -- --run` 459 passed. `prettier --check` 0 on `ModuleGate.test.tsx` and `AttachmentItem.test.tsx`;
`AppNavigation.test.tsx` still fails only on its pre-existing hunk (lines 46-48), outside the task hunks. Source
unchanged since round 1. RISK-004 mutants (scratch copy): the gate with `if (!modules || isError)`, `ModuleActions`
and `useModuleNavItems` dropping the list on `isError` are each killed by their new refetch-failure test; actions
shown on a first-load error are killed by the revised fail-closed case. `traceability-check` on TASK-101, TS-005,
TS-010, TS-019: 0 errors, the same 7 expected W5/W6 warnings.

- QA-R1-1 fixed: 50 ms settle after the refetch; the mutant is recorded in TC-005.7.
- QA-R1-2 fixed: `keeps the viewer action when a refetch fails` (TC-005.8) and `keeps the entry of an enabled
  module when a refetch fails` (TC-005.7).
- QA-R1-3 fixed: the case waits for the retried request (`calls === 2`) and a settle.

## Version history

- 1.0 (2026-07-07) — Draft (phase 8 plan).
- 1.1 (2026-11-27) — Rewritten for today's code at the #29 Plan stage (Software Architect role): gating
  uses the existing `useMyModules()` (CR-006), adds the attachment action of ADR-0026 instead of a nav
  item, revises TC-019.12 (CR-008 D-5); `implements` SR-017 (AC 11), `mitigates` RISK-004 and RISK-001
  added; TASK-067 link replaced by ADD-021 and the TS links. Stays `draft`.
- 1.2 (2026-11-27) — Decision H-7: develop and test on Node 24.22.2 locally, as CI, with a Node 20.19.0
  compatibility run. Scope unchanged. Stays `draft`.
- 1.3 (2026-11-27) — Implemented (Software Developer role); `in_review`. Carries QA-1 and QA-2 of the TASK-100
  review. Records: TS-005 1.7, TS-010 1.11, TS-019 1.10.
- 1.4 (2026-11-27) — QA review round 1: CHANGES REQUESTED (QA-R1-1 HIGH, QA-R1-2 MEDIUM, QA-R1-3 LOW);
  `in_review → draft`. TS-005, TS-010 and TS-019 stay `in_review`.
- 1.5 (2026-11-27) — Round 2 of QA-R1-1 to QA-R1-3 (Software Developer role); `draft → in_review`.
- 1.5 (2026-11-27) — QA review round 2: `approved` (status only; content unchanged). TS-005 1.7, TS-010 1.11 and
  TS-019 1.10 approved.
