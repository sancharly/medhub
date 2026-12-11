---
id: "TASK-112"
type: task
title: "Performance validation against the budgets under normal load"
status: draft
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-11"
links:
  - target: "SR-026"
    relation: implements
  - target: "RISK-007"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "TASK-250"
    relation: relates_to
  - target: "NFR-008"
    relation: relates_to
  - target: "TS-018"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "tests", "performance", "control:protective"]
---

# TASK-112 — Performance validation against the budgets under normal load

- **Software item / unit:** whole system
- **Implements:** SR-026 AC 1 to AC 4, AC 9; NFR-008
- **Mitigates:** RISK-007
- **Depends on:** TASK-250, TASK-253, TASK-111
- **Size:** S (small script option and a run)

## Objective

Measure SR-026 AC 1 to AC 3 under AC 9's normal load.

## Implementation detail

- `load_test.py run --clients 50 --think-ms 4900` gives about 10 requests/s. Add one seed option: a patient with 500 entries. Page loads (AC 1) are timed with Playwright while the load runs.
- AC 3: open a 150 to 300 slice CT or MRI series, as in `series.pw.ts`, at least 10 times under load. **Every** opening must be within 10 s.
- Run on Docker limited to 4 CPU and 8 GB, one API worker. Record the host; the browser shares the machine, which makes the result pessimistic.
- A missed budget is a PRB, not a change of the numbers.

## Files likely touched

- `backend/scripts/load_test.py`; `docs/design/10-quality-requirements.md` (the assumption now is SR-026 AC 9); TS-018

## Acceptance criteria

- [ ] A run of at least 10 minutes holds 10 requests/s with 50 clients, without 5xx.
- [ ] p95 within 3 s for each operation and page of AC 1 and AC 2, including the 500-entry list.
- [ ] Every series opening within 10 s.
- [ ] Commands, host and percentiles are recorded here for the test report.

## Verification

The recorded run on a started stack.

## Version history


- 1.1 (2026-12-11) — Aligned with SR-026 1.8 AC 9. No load tool is added: `backend/scripts/load_test.py` and Playwright suffice. Dependencies and stale text corrected.
