---
id: "TASK-256"
type: task
title: "Safari manual pass over all user workflows"
status: draft
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-21"
links:
  - target: "SR-019"
    relation: implements
  - target: "SR-027"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "TS-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "tests", "manual", "control:protective"]
---

# TASK-256 — Safari manual pass over all user workflows

- **Software item / unit:** SI-FE (manual verification)
- **Implements:** SR-019 AC 1 (Safari); SR-027 AC 4
- **Mitigates:** RISK-003
- **Depends on:** TASK-112 and TASK-113, so the pass runs on the final code; also TASK-274 (login page), TASK-275 (router upgrade) and TASK-277 (Cornerstone 5.29.x viewer), so the pass runs on the upgraded login page, router and viewer (CR-012 D-23, D-25)
- **Size:** S (one protocol)
- **Needs:** the human, in real Safari

## Objective

A human runs every SR-019 AC 1 workflow in Safari.

## Implementation detail

Extend the format of `frontend/tests/dicom-reference/manual-safari-edge-protocol.md`: numbered steps, expected result, pass or fail. Include the usability check of SR-027 AC 4 per user type. The agent prepares the stack and protocol; only the human fills in results. Include the two narrow-window reference cases of TS-020 TC-020.11 (`s757-narrow-declared-sv1`, `s757-narrow-nowindow-sv1`) in Safari on macOS and on iOS, comparing the grey levels with `cases.json` as the reference protocol does (PRB-124: they differ by up to 3 grey levels in WebKit on Linux and the cause may reach Safari).

## Files likely touched

- `frontend/tests/e2e/manual-safari-protocol.md` (new); TS-012

## Acceptance criteria

- [ ] The protocol covers each SR-019 AC 1 workflow and the SR-027 AC 4 tasks.
- [ ] The human has recorded the result, date, Safari and macOS version and commit.
- [ ] Each failure has a PRB.

## Verification

The completed protocol.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
- 1.1 (2026-12-18) — The two narrow-window reference cases are added to the protocol (PRB-124). `draft`.
- 1.2 (2026-12-21) — Order note (Software Architect role, CR-012 D-25): the pass also waits for TASK-274, TASK-275 and TASK-277. No other change. `draft`.
