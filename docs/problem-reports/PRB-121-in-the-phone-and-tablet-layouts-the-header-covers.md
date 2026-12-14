---
id: "PRB-121"
type: problem-report
title: "In the phone and tablet layouts the header covers the first entry of the open navigation"
status: investigating
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
criticality: minor
links:
  - target: "SR-020"
    relation: relates_to
  - target: "SR-027"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["layout", "frontend", "responsive", "found-in:TASK-111"]
---

# PRB-121 — In the phone and tablet layouts the header covers the first entry of the open navigation

## Observed

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). With the menu opened at 375 and 768 px, the Profile entry lies under the header: it is not clickable (Playwright waits for it and times out) and the menu button also overlaps it.

## Impact

The first navigation entry cannot be used from the menu on a phone or tablet (SR-020 AC 3).

## Investigation

`frontend/src/core/layout/AppLayout.tsx` gives the `AppBar` `zIndex: drawer + 1`, above the temporary drawer; `frontend/src/core/nav/AppNavigation.tsx` places the drawer from the top of the viewport (the permanent one has `top: 64px`).

## Safety evaluation

Not safety-relevant: the first menu entry (Profile) cannot be used from the menu, but the other entries and the landing page remain reachable, a usability defect of SR-020. Criticality proposed `minor`; the human sets the final value.

## Resolution

The TASK-111 spec that states the correct behaviour (`responsive.pw.ts: the open menu offers every entry, at 375 and 768 px`) carries `test.fail` naming this PRB; it is expected to fail until the fix, and the annotation is removed with it.

Planned resolution: Corrected by TASK-267 in CR-012 (plan row 10e, D-14).

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10e): `open` to `investigating`; Resolution names the planned correction (TASK-267). Criticality unchanged, for the human.
