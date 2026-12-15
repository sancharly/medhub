---
id: "TASK-269"
type: task
title: "Focus Cancel in the Delete Account dialog and fit the account list to narrow screens"
status: approved
version: "1.5"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-15"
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

- [x] AC 1 — Reproduction first: a web test opens Delete and asserts Cancel has the focus and Enter closes the dialog without a request (fails before the fix). In `profile.pw.ts` the `test.fail` of "opens the deletion confirmation with the focus on Cancel (PRB-116)" is removed and the spec passes on three engines.
- [x] AC 2 — In `responsive.pw.ts` the `test.fail` of "the account list fits" (375, 768 px, and Firefox at 1280 px with the never-activated row and its 30-letter surname) is removed; every row action lies inside the viewport and is pressed, on three engines; the page has no horizontal scroll.
- [x] AC 3 — The account list at desktop width keeps its table, columns and actions (existing web tests and the desktop responsive case pass); Delete still sends the confirmation body (TASK-262 tests pass).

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

## QA review — round 1 (2026-12-15): APPROVED

Verified on the working tree (HEAD 8fbf9ac). Node 20.19.0: lint 0, typecheck 0, `src/core/admin/accounts` 22 passed, full vitest 922 passed / 24 skipped. Prettier `--check` reports three of the changed files, but every reported hunk is in untouched lines and is reported identically on the HEAD copies: the changed hunks are clean. `git diff --check` clean. Records check over TASK-269, PRB-116, PRB-120, CR-012, TS-003, TS-012, RISK-008, SR-020, SR-027, SR-034 (and dangling links over all 559 records): 0 errors. The developer's e2e evidence (one stack, five specs, three engines: 144 passed, 3 skipped, twice; `prb113` 1 passed) was checked in the logs: the PRB-116 focus test and "the account list fits" at 375, 768 and 1280 px pass on Chromium, Firefox and WebKit in both passes.

Mutants (scratch copy, vitest), all killed: no `autoFocus`; `autoFocus` moved to "Delete permanently"; name cell or e-mail cell not breakable; `overflowWrap: "normal"`; `LifecycleActions` without `flexWrap`. Layout probe (the built `dist/` served with a stubbed API, 375, 768 and 1280 px, three engines): no horizontal scroll, all 10 row buttons inside the viewport and 64 by 44 px or larger (SR-020 AC 3 asks 24); Delete opens with the focus on Cancel and Enter closes the dialog with no DELETE on every engine and width. CSS mutants through the same probe: without `overflow-wrap` Firefox at 1280 px puts five buttons at x 1259 to 1346 (PRB-120 reproduced); without the stacked rows WebKit at 375 px puts the actions at x 391 to 478. The `TablePagination` wrap, outside the plan, is needed: without it the next-page button ends at x 379 at 375 px (`TablePagination` came with TASK-266, after this plan). Focus on Cancel is right for an irreversible dialog (SR-027 AC 5, WAI-ARIA APG alert dialog). Chromium's accessibility tree keeps the table in the stacked layout: 1 table, 8 rows, 5 column headers, 35 cells. Firefox's and WebKit's accessibility trees could not be read with the tools here.

Carried findings (not blocking):
- M-1 (MEDIUM) `frontend/src/core/admin/accounts/AccountList.tsx` `stackedBelowMd["& thead"]`: in MUI `sx`, `width: 1` and `height: 1` mean 100 %, not 1 px. Measured below `md`: the hidden header is the size of the viewport (375 by 812), and with `top: 0, left: 0` its five header cells are laid out at the top left of the document (0,0 to 343,56), under the app bar and the menu button. It is clipped, so nothing is painted and a pointer still reaches the menu button. A screen reader on a phone can still put its focus on those cells and scroll the page to the top. Fix: `width: "1px", height: "1px"`, drop `top` and `left` (or use `visuallyHidden` from `@mui/utils`).
- L-1 `frontend/tests/e2e/responsive.pw.ts` ("the account list fits"): the comment says Cancel closes the dialog "without a request", but nothing records requests. Collect DELETE requests as `profile.pw.ts` does and expect none.
- L-2 AC 2 says every row action "is pressed". The spec presses one (Delete on the long-surname row). It checks every other action for position and cover through `elementFromPoint`. Accepted as evidence; say so in TS-012 at its next content change.
- L-3 The `TablePagination` wrap (`AccountsPage.tsx`) is not recorded in this task's history or in the PRB-120 Resolution. Name it in the next record change.

## QA check of the follow-up (2026-12-15): APPROVED

The follow-up was checked on top of 5995c69. All findings are closed:
- **M-1:** the hidden header is `1px` by `1px`, with margin -1 px, no padding or border, and `nowrap`. The probe ran on the rebuilt `dist/` at 375 and 768 px on all three engines and found the thead at (-1,-1), 1 by 1, clipped, and the menu button still reachable. Chromium's accessibility tree keeps 1 table, 8 rows and 35 cells, and 5 column headers named Name, Email, Role, Status and Actions. The new web test fails for three mutants: `width: 1` with `height: 1` (the old style), `height: 1` alone, and `width: "100%"`.
- **L-1:** the responsive spec records DELETE requests and expects none after Cancel.
- **L-2:** TS-012 1.12 states how "is pressed" is met.
- **L-3:** the pagination wrap is recorded in 1.4 and in the PRB-120 Resolution.

Checks, all on Node 20:
- lint 0, typecheck 0, full vitest 923 passed and 24 skipped.
- Prettier: the changed hunks are clean. Its remaining reports are in untouched lines, as before.
- `git diff --check` is clean, and the records check reports 0 errors.
- The e2e logs of 13:50 to 13:59 (rebuilt `dist/`): 144 passed and 3 skipped in each of two passes; `prb113` 1 passed.
- Layout probe: no horizontal scroll, row buttons 64 by 44 px or larger, the focus on Cancel and Enter sending no DELETE, at 375, 768 and 1280 px on all three engines.

Not blocking:
- `top: 0; left: 0` were kept, so the hidden header still sits at the top of the document (1 px only).
- Pre-existing: TC-012.7 in TS-012 still says "SR-020 1.2 is `in_review`", but SR-020 1.2 is approved. Correct this at the next TS-012 content change.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-116 and PRB-120, CR-012 plan row 10g, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16). SR-020 AC 3 size decided (D-16). `draft`.
- 1.2 (2026-12-15) — Implemented (Software Developer role): `autoFocus` on Cancel; below `md` the account list stacks each account with its actions wrapped under it, from `md` the table stays with breakable name and e-mail cells; web tests, the two `test.fail` removed, TS-012, TS-003, RISK-008, PRB-116 and PRB-120 updated. `in_review` for QA.
- 1.3 (2026-12-15) — QA review round 1: APPROVED (M-1, L-1 to L-3 carried). `approved`.
- 1.4 (2026-12-15) — Follow-up to QA round 1 (M-1, L-1 to L-3): the hidden header of the stacked list is 1 px by 1 px (`width: "1px"`, `height: "1px"`, not 100 %) with a web test that fails on the old style; the responsive spec records DELETE requests and expects none after Cancel; TS-012 says how AC 2's "is pressed" is met; the `TablePagination` toolbar wrap in `AccountsPage.tsx` (outside the plan, needed because the pagination of TASK-266 was 399 px wide at 375 px and put "Go to next page" outside the viewport) is recorded here and in the PRB-120 Resolution. `in_review` for QA.
- 1.5 (2026-12-15) — QA check of the follow-up: APPROVED. `approved`.
