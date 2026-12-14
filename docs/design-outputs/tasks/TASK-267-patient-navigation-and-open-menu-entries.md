---
id: "TASK-267"
type: task
title: "Give the patient a menu entry for their records and uncover the first menu entry"
status: draft
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
links:
  - target: "SR-007"
    relation: implements
  - target: "SR-027"
    relation: implements
  - target: "SR-020"
    relation: implements
  - target: "RISK-007"
    relation: mitigates
  - target: "PRB-119"
    relation: relates_to
  - target: "PRB-121"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-119", "prb:PRB-121", "frontend", "control:design"]
---

# TASK-267 — Give the patient a menu entry for their records and uncover the first menu entry

- **Software item / unit:** web app shell (SI-FE-SHELL, ADD-018): `navConfig`, `routeRoles`, `AppNavigation`, `AppLayout`; clinical entries route (SI-FE-CORE, ADD-020)
- **Implements:** SR-007 AC 2 (PRB-119); SR-027 AC 1, AC 4 (PRB-119); SR-020 AC 3 (PRB-121)
- **Mitigates:** RISK-007 (the patient cannot reach their own entries and files)
- **Resolves:** PRB-119 and PRB-121, through CR-012
- **Depends on:** TASK-111 approved
- **Size:** S
- **Grouping:** both defects are in the navigation (`navConfig.ts`, `AppNavigation.tsx`), so one task and one review.

## Objective

A signed-in patient opens their own clinical entries and files from the menu. On a phone and a tablet every entry of the open menu, the first included, can be pressed.

## Defects

- **PRB-119:** `navConfig.ts` has no entry for the patient's clinical entries; `/patients/{id}/clinical-entries` allows PATIENT but nothing links to it.
- **PRB-121:** the `AppBar` is above the temporary drawer (`zIndex: drawer + 1`, `AppLayout.tsx`) and the temporary drawer starts at the top of the viewport (`AppNavigation.tsx`; the permanent one has `top: 64px`), so the header and the menu button cover the first entry at 375 and 768 px.

## Implementation detail

- PRB-119 (Architect's choice): a static PATIENT-only route, `/my-records`, that renders the existing clinical entries view for the signed-in account's id (from the session query), and a nav entry "My records" for it. The nav stays a static table of paths (no per-user path in `navConfig`), and the client route guard (`routeRoles`) covers the new path. Alternative: a path function in `NavEntry`; rejected as a wider change to the shell contract.
- PRB-121: the temporary drawer's paper gets the same offset as the permanent one (a `Toolbar` spacer at its top, or `top` equal to the app bar's height per breakpoint), and the fixed menu button does not overlap the list. The header keeps its z-order.
- No SR change in this task. SR-020 AC 3 now states the minimum target size (24 by 24 CSS px, or the spacing exception of WCAG 2.2 SC 2.5.8) and "not clipped or covered" per breakpoint (SR-020 1.2, CR-012 D-16, `in_review`); this task verifies against that wording once the human re-approves it.

## Files likely touched

- `frontend/src/core/nav/navConfig.ts`, `routeRoles.ts`, the router file, `AppNavigation.tsx` (and `AppLayout.tsx` if needed)
- `frontend/src/core/nav/*.test.tsx`, the clinical entries view test
- `frontend/tests/e2e/clinical.pw.ts`, `frontend/tests/e2e/responsive.pw.ts` (remove the two `test.fail`)

## Acceptance criteria

- [ ] AC 1 — Reproduction first: a web test renders the navigation for a PATIENT session and asserts an entry that opens their own clinical entries (fails before the fix: no such entry); the e2e spec "a patient reaches the clinical entries from the navigation (PRB-119)" in `clinical.pw.ts` loses its `test.fail` and passes on three engines, including opening an attached file.
- [ ] AC 2 — `/my-records` is reachable by PATIENT only (client guard test for DOCTOR, ADMIN, SYSADMIN); the server still decides access (no API change).
- [ ] AC 3 — In `responsive.pw.ts` the `test.fail` of "the open menu offers every entry (PRB-121)" is removed; at 375 and 768 px every entry of the open menu, the first included, is pressed and navigates, on three engines; the desktop layout is unchanged (existing responsive cases pass).

## Verification

```
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/nav src/core/clinical
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts clinical.pw.ts responsive.pw.ts   # Node 20, started stack
```

Then every CI test set on Node 20 (`frontend-quality`, `frontend-tests`, `backend-quality`, `backend-tests`, `openapi-lint` (no change expected), `image-pins`) and the five workflow specs on three engines. `traceability-check` on TASK-267, PRB-119, PRB-121, CR-012, TS-002, TS-012, RISK-007, SR-007, SR-020, SR-027: 0 errors.

## Record updates in this task

- **TS-012:** TC-012.7 lists the two specs as passing, not as `test.fail`. **TS-002:** the SR-007 AC 2 case names the navigation path. QA re-approves.
- **RISK-007:** control row "The patient reaches their own entries and files from the menu (CR-012, PRB-119)" — Design — SR-007 AC 2; TASK-267 — TS-002, TS-012 TC-012.7. The human re-approves.
- **ADD-018:** the nav entry and the drawer offset.
- **PRB-119, PRB-121:** Resolution filled; `investigating → resolved` when QA approves.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-119 and PRB-121, CR-012 plan row 10e, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16), with the architect's choice: a patient "My records" route. SR-020 AC 3 size decided (D-16). `draft`.
