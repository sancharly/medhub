---
id: "TASK-269"
type: task
title: "Focus Cancel in the Delete Account dialog and fit the account list to narrow screens"
status: draft
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
links:
  - target: "SR-027"
    relation: implements
  - target: "SR-020"
    relation: implements
  - target: "SR-034"
    relation: implements
  - target: "RISK-008"
    relation: mitigates
  - target: "PRB-116"
    relation: relates_to
  - target: "PRB-120"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-116", "prb:PRB-120", "frontend", "control:protective"]
---

# TASK-269 — Focus Cancel in the Delete Account dialog and fit the account list to narrow screens

- **Software item / unit:** web app account list (SI-FE-CORE, ADD-020): `DeleteConfirmDialog`, `AccountList`
- **Implements:** SR-027 AC 5 (PRB-116); SR-020 AC 1, AC 3 and SR-034 AC 1, AC 5 on phone and tablet (PRB-120)
- **Mitigates:** RISK-008 (the safe default of the irreversible erasure dialog)
- **Resolves:** PRB-116 and PRB-120, through CR-012
- **Depends on:** TASK-266 (same files: `AccountList`, `AccountsPage.test.tsx`), TASK-111 approved
- **Size:** S
- **Grouping:** both defects are on the account list screen; one task avoids two edits of `AccountList` in a row.

## Objective

Opening Delete puts the keyboard focus on Cancel. Every row action of the account list can be reached and pressed at 375 and 768 px, and at 1280 px in every engine with an unbreakable name, without horizontal scrolling of the page.

## Defects

- **PRB-116:** `DeleteConfirmDialog.tsx` is its own dialog (not `ConfirmDialog`, fixed by PRB-031) and its Cancel has no `autoFocus`.
- **PRB-120:** `AccountList.tsx` is a plain five-column `Table` inside `AppLayout`'s `main` with `overflowX: hidden`; at 375/768 px the Actions column is outside the viewport, and in Firefox at 1280 px a 30-letter surname pushes Delete to x 1336.

## Implementation detail

- PRB-116: `autoFocus` on Cancel (MUI `Button`); keep the dialog's own content (address and type, TASK-262). Reusing `ConfirmDialog` is not required.
- PRB-120 (Architect's choice): below the `md` breakpoint the list renders one card (or stacked row) per account with its actions wrapped under the details; at `md` and above the table stays, with `overflowWrap: "anywhere"` on the name and e-mail cells so an unbroken word cannot widen it. Alternative: a horizontally scrolling `TableContainer`. Rejected: SR-020 AC 1 forbids horizontal scrolling of primary content, and the buttons would still start off screen.
- No SR change in this task. SR-020 AC 3 now states the minimum target size: 24 by 24 CSS px, or the spacing exception of WCAG 2.2 SC 2.5.8 (SR-020 1.2, CR-012 D-16, `in_review`), which matches the specs' 24 px; this task verifies against it once the human re-approves it.

## Files likely touched

- `frontend/src/core/admin/accounts/DeleteConfirmDialog.tsx`, `AccountList.tsx`, `AccountsPage.test.tsx`
- `frontend/tests/e2e/profile.pw.ts`, `frontend/tests/e2e/responsive.pw.ts` (remove the `test.fail` of PRB-116 and PRB-120)

## Acceptance criteria

- [ ] AC 1 — Reproduction first: a web test opens Delete and asserts Cancel has the focus and Enter closes the dialog without a request (fails before the fix). In `profile.pw.ts` the `test.fail` of "opens the deletion confirmation with the focus on Cancel (PRB-116)" is removed and the spec passes on three engines.
- [ ] AC 2 — In `responsive.pw.ts` the `test.fail` of "the account list fits" (375, 768 px, and Firefox at 1280 px with the never-activated row and its 30-letter surname) is removed; every row action lies inside the viewport and is pressed, on three engines; the page has no horizontal scroll.
- [ ] AC 3 — The account list at desktop width keeps its table, columns and actions (existing web tests and the desktop responsive case pass); Delete still sends the confirmation body (TASK-262 tests pass).

## Verification

```
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/admin/accounts
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts profile.pw.ts responsive.pw.ts   # Node 20, started stack
```

Then every CI test set on Node 20 (`frontend-quality`, `frontend-tests`, `backend-quality`, `backend-tests`, `openapi-lint` (no change expected), `image-pins`) and the five workflow specs on three engines. `traceability-check` on TASK-269, PRB-116, PRB-120, CR-012, TS-003, TS-012, RISK-008, SR-020, SR-027: 0 errors.

## Record updates in this task

- **TS-012:** TC-012.7 lists the two specs as passing. **TS-003:** the SR-034 AC 6 case names the focus check. QA re-approves.
- **RISK-008:** the row "Explicit confirmation showing the account's address and type before deletion" adds "focus on Cancel (SR-027 AC 5); TASK-269 (PRB-116)". The human re-approves.
- **PRB-116, PRB-120:** Resolution filled; `investigating → resolved` when QA approves.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-116 and PRB-120, CR-012 plan row 10g, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16). SR-020 AC 3 size decided (D-16). `draft`.
