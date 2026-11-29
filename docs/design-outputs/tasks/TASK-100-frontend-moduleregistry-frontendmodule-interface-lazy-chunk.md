---
id: "TASK-100"
type: task
title: "Frontend module registry, FrontendModule contract and lazy module routes"
status: approved
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-11-27"
links:
  - target: "SR-016"
    relation: implements
  - target: "SR-026"
    relation: implements
  - target: "ADD-021"
    relation: relates_to
  - target: "PRB-091"
    relation: relates_to
  - target: "TS-010"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "frontend"]
---

# TASK-100 — Frontend module registry, FrontendModule contract and lazy module routes

- **Software item / unit:** SI-FE-MODREG `U-FEM-Registry` (deferred unit of ADD-021 1.5, PRB-091).
- **Implements:** SR-016 AC 1 (add a module without modifying existing modules), AC 4 (frontend half:
  the viewer is delivered through the mechanism, completed by TASK-102); SR-026 AC 7 (module code stays
  out of the initial payload). Governing decisions: ADR-0005, ADR-0026 (Proposed), ADR-0003.
- **Depends on:** none in this phase (`ApiClient`, `lazyRoute`, `AppLayout` and `useMyModules` exist on
  `main`). First task; TASK-101 and TASK-102 build on its contract.
- **Branch:** `feature/phase-8-dicom-viewer` (all tasks of #29; the per-task branches of the 2026-07
  draft no longer apply).
- **Size:** M (registry 3 files, `App.tsx`, budget script, tests).

## Objective

Build the registry of ADR-0026 and mount module routes from it, lazily, without any module yet having
to exist. A test-only module proves the mechanism; the DICOM viewer descriptor is added by TASK-102 as
one line in `registerModules.ts`. Gating by `GET /me/modules` is TASK-101: in this task the mounted
routes are wrapped in a `ModuleGate` placeholder that TASK-101 fills, so no route is reachable ungated
when this task merges — the placeholder renders nothing (fail closed).

## Interfaces

Exactly the contract of ADR-0026 decision 1 (`FrontendModule`, `ModuleRoute`, `AttachmentAction`,
`NavItem`, `ModuleRegistry`). `register` throws on a duplicate `moduleKey` and on a route path that is
absolute or contains `..`. `list()` returns registrations in registration order, frozen.

## Files

- Create `frontend/src/modules/registry/types.ts`, `ModuleRegistry.ts` (class + the app singleton),
  `index.ts`.
- Create `frontend/src/modules/registerModules.ts` — the single composition point (empty list in this
  task; TASK-102 adds the viewer line). Called once from `frontend/src/main.tsx` before render.
- Create `frontend/src/modules/ModuleRoutes.tsx` — renders `<Route path="/modules/<key>/<path>">` for every
  registered route, element `ModuleGate` (placeholder, TASK-101) around `lazyRoute(route.lazyComponent)`.
- Modify `frontend/src/app/App.tsx` — mount `ModuleRoutes` inside `AuthenticatedApp`'s `<Routes>`, before
  the catch-all. No other core file.
- Modify `frontend/src/modules/index.ts` — export the registry API next to `useMyModules`.
- Modify `frontend/scripts/check-bundle-budget.mjs` only if needed to name module chunks generically;
  the viewer's `LAZY_GROUPS` entry is added by TASK-102 when its chunk exists (ADD-021 1.5, CR-007 D-3).
- Tests: `frontend/src/modules/registry/ModuleRegistry.test.ts`,
  `frontend/src/modules/ModuleRoutes.test.tsx`, adjust `frontend/src/app/App.test.tsx` (route inventory:
  `/modules/*` is registry-owned, ADR-0026 decision 6).

## Tests (write first)

- Registry: register/list round trip; duplicate key throws; bad route path throws; `lazyComponent` is not
  called at registration (SR-016 AC 1, ADR-0026).
- Routes: a test module registered in the test renders under `/modules/test/x` through `lazyRoute`; a
  rejected import shows the `RouteChunkBoundary` retry and the shell stays (SR-027 AC 3); with the
  placeholder gate nothing of the module renders.
- Composition: a module is added by one `register` call; no file under `frontend/src/core` imports a
  module folder (static import scan in the test; ADR-0026 decision 4).
- `npm run build` then `check:budget`: initial payload ≤ 165 kB gzip (SR-026 AC 7).

## Verification records

- **TS-010** (approved → `in_review`, version bump, approval record removed): add **TC-010.10**
  (SR-016 AC 1, frontend): the registry and composition tests above; negative control: import a module
  folder from `core` and the scan test fails.
- **TS-018** TC-018.10 re-run (budget) with the result recorded in this task.

## Verification

- Locally on Node 24.22.2, as CI (decision H-7; `nvm use 24.22.2` or `npx -y node@24.22.2`):
  `cd frontend && npm ci && npm run lint && npm run typecheck && npm test -- --run && npm run build`; then
  a Node 20.19.0 compatibility run of `npm test -- --run`.
- `traceability-check` on TASK-100 and TS-010: 0 errors. `graphify update .`.

## Acceptance criteria

- [x] The ADR-0026 contract exists verbatim; a module is added by one `register` line (SR-016 AC 1).
- [x] Module routes are lazy chunks through `lazyRoute`; a chunk failure shows the retry surface (SR-027 AC 3).
- [x] No module route renders until TASK-101's gate allows it (placeholder fails closed).
- [x] Initial payload ≤ 165 kB gzip (SR-026 AC 7); TC-010.10 written.

## QA review — round 1 (2026-11-27): APPROVED

Reviewed on head 646f909 plus the working tree. Re-run by QA in `frontend/`: Node 24.22.2 `npm ci` 0,
`npm test -- --run` 44 files / 444 tests passed, `npm run lint` 0, `npm run typecheck` 0, `npm run build` 0
(initial JavaScript 160.82 kB gzip, budget 165 kB); Node 20.19.0 `npm test -- --run` 444 passed;
`npx --no-install prettier --check` on the 13 changed and new files 0. CI's frontend jobs run lint, typecheck
and tests on 24.22.2; the Docker Build job runs `npm run build` (budget) inside the image; nothing else is
enforced. `traceability-check` on TASK-100 and TS-010: 0 errors, 4 W5 warnings (TASK-145 and TASK-230 approved
linking to TASK-100/TASK-101/TASK-112 not yet approved). The contract matches ADR-0026 decision 1; module routes
use `lazyRoute` and sit inside `AppLayout`'s `RouteChunkBoundary`/`Suspense`; the placeholder `ModuleGate`
renders nothing and the chunk is never requested.

- **QA-1 [MEDIUM] Route-role scanner relaxation is matched by suffix and by tag name.**
  `frontend/src/core/nav/routeRoles.test.ts:74` tests `file.endsWith("modules/ModuleRoutes.tsx")`, which also
  matches `src/core/modules/ModuleRoutes.tsx`, `src/app/submodules/ModuleRoutes.tsx` or any directory ending in
  `modules`; and line 77 accepts any element whose root tag text is `ModuleGate`, including a local
  `const ModuleGate = ({ children }) => children` or `import { X as ModuleGate }`. Either lets a `<Route>` with a
  computed path skip the `routeRoles`/`guarded` check outside the one registry file. Test-only control (the
  server guard stays the control), so not blocking. → Compare the path exactly:
  `relative(SRC, file).split(sep).join("/") === "modules/ModuleRoutes.tsx"`, and in that file require
  `ModuleGate` to be imported from `"./ModuleGate"` (scan the import declarations); add fixtures for
  `src/core/modules/ModuleRoutes.tsx` and a renamed import. Carried to TASK-101 (it replaces the gate).
- **QA-2 [LOW] App.test registers on the app singleton without cleanup.** `frontend/src/app/App.test.tsx:133`
  registers `app-test` on `moduleRegistry`; every later test in the file renders with that route, and a re-run
  in watch mode in the same worker throws "already registered". → Register in a `beforeAll` of a nested
  `describe`, or give `ModuleRegistry` a test-only reset, or inject a registry into `App`.
- **QA-3 [LOW] `moduleKey` is not validated.** `frontend/src/modules/registry/ModuleRegistry.ts:15` checks the
  route path but not the key, which is interpolated into `/modules/<key>/...`
  (`ModuleRoutes.tsx:28`); a key with `/` or `..` would mount outside its prefix. Code-controlled input. →
  Assert the backend manifest key pattern (lowercase, digits, hyphen) in `register`, with a test.
- **QA-4 [LOW] Composition scan is vacuous today and covers `core` only.** `composition.test.ts:56` finds no
  module folder yet (`moduleFolders` returns `[]`), so it passes trivially until TASK-102 adds one; and ADR-0026
  decision 4 says only `registerModules.ts` imports a module folder, which also excludes `app/`. → In TASK-102,
  assert the scan sees `dicom-viewer`, and widen it to every non-test file under `src` except
  `modules/registerModules.ts` and the module folders themselves.

## Version history

- 1.0 (2026-07-07) — Draft (phase 8 plan).
- 1.1 (2026-11-27) — Rewritten for today's code at the #29 Plan stage (Software Architect role): the
  contract follows ADR-0026 (routes and attachment actions; `navItem` optional); the gate is TASK-101; the
  per-task branch is replaced by `feature/phase-8-dicom-viewer`; links to TASK-080..082 (built) replaced by
  ADD-021, PRB-091, TS-010; `implements` SR-026 added (AC 7). Stays `draft`.
- 1.2 (2026-11-27) — Decision H-7: develop and test on Node 24.22.2 locally, as CI, with a Node 20.19.0
  compatibility run. Scope unchanged. Stays `draft`.
- 1.3 (2026-11-27) — Implemented (Software Developer role); `in_review`. Added beyond the file list:
  `modules/ModuleGate.tsx` (the placeholder in its own file: `react-refresh/only-export-components`
  forbids a component and a function in `ModuleRoutes.tsx`), `modules/composition.test.ts`, and a
  `routeRoles.test.ts` change: its scanner (TASK-142) rejected the computed path of the module
  `<Route>`, so it now accepts a computed path only in `modules/ModuleRoutes.tsx` behind `ModuleGate`
  (ADR-0026 decision 6; fixtures added). `moduleRoutes()` is a function returning `<Route>` elements,
  not a component, because React Router reads the children of `<Routes>`. `modules/index.ts` was empty:
  it now exports the registry API and `useMyModules`. TC-010.10 written in TS-010 1.10. Budget
  (TS-018 TC-018.10 re-run, `npm run build`): initial JavaScript 160.44 kB gzip before, 160.82 kB
  after, budget 165 kB. Node 24.22.2 and 20.19.0: 44 files, 444 tests passed.
- 1.3 (2026-11-27, QA) — QA review round 1: APPROVED with MEDIUM QA-1 (carried to TASK-101) and LOW QA-2 to QA-4; acceptance criteria ticked. `approved`.
