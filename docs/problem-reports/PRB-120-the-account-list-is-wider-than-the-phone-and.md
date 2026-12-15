---
id: "PRB-120"
type: problem-report
title: "The account list is wider than the phone and tablet widths and its row buttons are out of reach"
status: resolved
version: "1.6"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-15"
criticality: minor
links:
  - target: "SR-020"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["layout", "frontend", "responsive", "found-in:TASK-111"]
---

# PRB-120 — The account list is wider than the phone and tablet widths and its row buttons are out of reach

## Observed

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). At 375 and 768 px the Actions column of the Account Management table lies outside the viewport (Deactivate and Delete at x 683 to 843); the layout clips the overflow, so there is no horizontal scroll either. In Firefox at 1280 px the table overflows too, because of the unbreakable erased address (`erased-<id>@deleted.invalid`). Measured with a fixed list of 12 accounts served to the page (`responsive.pw.ts`: six typical accounts, one not yet activated account with the 30-letter surname "Wolfeschlegelsteinhausenberger", one deactivated and three erased accounts, whose address `erased-<id>@deleted.invalid` cannot be broken): the Firefox table is 1259 px wide next to the 264 px menu and the last button ends at 1507 px; Chromium and WebKit lay the same list out in 1008 px (last button at 1256 px) and fit. Repeated 12 times on each engine on the final code (10 times on each in an earlier measurement): Firefox overflowed 12 of 12, Chromium and WebKit fitted 12 of 12. Without such rows the Firefox table is within a few pixels of the edge and which rows the real list shows (it shows 20 in no defined order, PRB-112) decides, so a real stack gives no stable result at 1280 px; the width of the table in Firefox depends on every row.

## Impact

On a phone or tablet (and in Firefox at 1280 px with an erased account, whose unbreakable address `erased-<id>@deleted.invalid` widens the table, in the list) an administrator cannot deactivate or delete an account (SR-020 AC 1 and AC 3).

## Investigation

`frontend/src/core/admin/accounts/AccountList.tsx` is a plain `Table` with five columns, inside `AppLayout`'s `main` with `overflowX: hidden`.

## Safety evaluation

Not safety-relevant: the account list is complete through the API and, in Chromium and WebKit, usable at 1280 px; at 375 and 768 px (and in Firefox at 1280 px for the list described above) the Deactivate and Delete buttons cannot be reached, a usability defect of SR-020. Criticality proposed `minor`; the human sets the final value.

## Resolution

Corrected by TASK-269 in CR-012 (plan row 10g, D-14). Below the `md` breakpoint (900 px) `AccountList.tsx` stacks each account as one row with its details first and its actions wrapped under them (`LifecycleActions` wraps), and the header row is hidden visually; from `md` the table stays. The name and e-mail cells break inside an unbroken word (`overflow-wrap: anywhere`), so a 30-letter surname or an erased address cannot widen the table. `AccountsPage.test.tsx` asserts the breakable cells and the wrapping actions (it failed before the change). The `test.fail` of the TASK-111 spec `responsive.pw.ts: the account list fits` is removed, so it must pass at 375, 768 and 1280 px on Chromium, Firefox and WebKit, judged on the fixed list, with every row action inside the viewport and the Delete button of the long-surname row pressed. The `TablePagination` toolbar of the page (TASK-266) wraps (`AccountsPage.tsx`), which the plan did not list: at 375 px the pagination was 399 px wide and put "Go to next page" outside the viewport. The header row hidden visually below `md` is 1 px by 1 px, so a screen reader does not land on a viewport-sized box. As TASK-111 QA R3-L1 asked, the cause in Firefox at 1280 px is named as the erased address (the surname alone fits).

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — TASK-111 QA round 2: the Firefox desktop observation is measured on a fixed list served to the page, with repeat counts; the claim about the desktop width is corrected.
- 1.3 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10g): `open` to `investigating`; Resolution names the planned correction (TASK-269). Criticality unchanged, for the human.
- 1.4 (2026-12-15) — TASK-269 (CR-012 plan row 10g): Resolution filled with the correction and its verification; Observed and Impact name the unbreakable erased address as the cause in Firefox at 1280 px (TASK-111 QA R3-L1). Status and criticality unchanged.
- 1.5 (2026-12-15) — QA approved TASK-269: `investigating` to `resolved`. Criticality unchanged; closing is the human's, in MedTrace.
- 1.6 (2026-12-15) — TASK-269 follow-up (QA L-3): Resolution names the `TablePagination` wrap and the 1 px hidden header. Status (`resolved`) and criticality unchanged.
