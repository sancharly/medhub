---
id: "PRB-121"
type: problem-report
title: "In the phone and tablet layouts the header covers the first entry of the open navigation"
status: resolved
version: "1.4"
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

The TASK-111 spec that states the correct behaviour (`responsive.pw.ts: the open menu offers every entry, at 375 and 768 px`) carried `test.fail` naming this PRB until the fix; the annotation is removed with it (TASK-267).

Corrected by TASK-267 (CR-012 plan row 10e): the temporary drawer starts with a `Toolbar` spacer, the height of the app bar, as the permanent drawer starts at `top: 64px`; the header keeps its z-order and the fixed menu button lies over the spacer, not over the list. The `test.fail` of `responsive.pw.ts` is removed and the spec now presses every entry of the open menu at 375 and 768 px and checks that it opens its page. Failing first: the spec failed at both widths on Chromium on the previous code ("covered by another element: Profile"), and `AppNavigation.test.tsx` failed on the missing spacer. Verified by QA (TASK-267, 2026-12-14): the spec passed at 375 and 768 px on Chromium, Firefox and WebKit on two freshly reset stacks (five specs: 142 expected, 3 skipped, 0 unexpected in round 2). The old build failed the spec 6 of 6. A layout probe of the built app in the three engines at 375x812, 667x375, 812x375 and 768x1024 found the header 57 or 65 px tall, the spacer 56 or 64 px, and the first entry at 64 or 72 px; the top of the first entry is not covered at any of these sizes. Desktop (1024 and 1280 px) is unchanged.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10e): `open` to `investigating`; Resolution names the planned correction (TASK-267). Criticality unchanged, for the human.
- 1.3 (2026-12-14) — TASK-267: Resolution filled (the fix and its tests). Status stays `investigating` until QA approves the task.
- 1.4 (2026-12-14) — QA approved TASK-267 (round 2): verification evidence recorded in the Resolution. Status: `investigating` to `resolved` (CR-012 `resolves` it). Criticality unchanged, for the human; closing is the human's, in MedTrace.
