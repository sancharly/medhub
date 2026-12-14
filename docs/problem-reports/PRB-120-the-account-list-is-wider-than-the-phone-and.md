---
id: "PRB-120"
type: problem-report
title: "The account list is wider than the phone and tablet widths and its row buttons are out of reach"
status: investigating
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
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

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). At 375 and 768 px the Actions column of the Account Management table lies outside the viewport (Deactivate and Delete at x 683 to 843); the layout clips the overflow, so there is no horizontal scroll either. In Firefox at 1280 px the table overflows too. Measured with a fixed list of 12 accounts served to the page (`responsive.pw.ts`: six typical accounts, one not yet activated account with the 30-letter surname "Wolfeschlegelsteinhausenberger", one deactivated and three erased accounts, whose address `erased-<id>@deleted.invalid` cannot be broken): the Firefox table is 1259 px wide next to the 264 px menu and the last button ends at 1507 px; Chromium and WebKit lay the same list out in 1008 px (last button at 1256 px) and fit. Repeated 12 times on each engine on the final code (10 times on each in an earlier measurement): Firefox overflowed 12 of 12, Chromium and WebKit fitted 12 of 12. Without such rows the Firefox table is within a few pixels of the edge and which rows the real list shows (it shows 20 in no defined order, PRB-112) decides, so a real stack gives no stable result at 1280 px; the width of the table in Firefox depends on every row.

## Impact

On a phone or tablet (and in Firefox at 1280 px with a long unbreakable surname and erased accounts in the list) an administrator cannot deactivate or delete an account (SR-020 AC 1 and AC 3).

## Investigation

`frontend/src/core/admin/accounts/AccountList.tsx` is a plain `Table` with five columns, inside `AppLayout`'s `main` with `overflowX: hidden`.

## Safety evaluation

Not safety-relevant: the account list is complete through the API and, in Chromium and WebKit, usable at 1280 px; at 375 and 768 px (and in Firefox at 1280 px for the list described above) the Deactivate and Delete buttons cannot be reached, a usability defect of SR-020. Criticality proposed `minor`; the human sets the final value.

## Resolution

The TASK-111 spec that states the correct behaviour (`responsive.pw.ts: the account list fits, at 375 and 768 px on every engine and at 1280 px in Firefox, judged on the fixed list`) carries `test.fail` naming this PRB; it is expected to fail until the fix, and the annotation is removed with it.

Planned resolution: Corrected by TASK-269 in CR-012 (plan row 10g, D-14).

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — TASK-111 QA round 2: the Firefox desktop observation is measured on a fixed list served to the page, with repeat counts; the claim about the desktop width is corrected.
- 1.3 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10g): `open` to `investigating`; Resolution names the planned correction (TASK-269). Criticality unchanged, for the human.
