---
id: "TASK-259"
type: task
title: "Release record and gate for the MVP"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-028"
    relation: implements
  - target: "RISK-007"
    relation: mitigates
  - target: "RISK-008"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-258"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "release", "control:information"]
---

# TASK-259 — Release record and gate for the MVP

- **Software item / unit:** whole system
- **Implements:** SR-028; §5.8
- **Mitigates:** RISK-007, RISK-008 (information for safety)
- **Depends on:** TASK-258
- **Size:** S (REL-001)
- **Needs:** the human: closing PRBs and CRs in MedTrace, approvals, merge and tag

## Objective

REL-001 exists and the release gate holds.

## Implementation detail

- Verification summary, SOUP versions, residual anomalies. That list is **every PRB not `closed` or `rejected`**, including the many that are `resolved`.
- **Gate blocker:** only `closed` and `rejected` count as non-open, so the critical PRB-043, PRB-071 and PRB-099, now `resolved`, block the release until the human closes them.
- State prominently: **not for real patient data until a legal review of clinical-record retention** (D-2), and the accepted residual (appointment, consent and audit rows pointing at the renamed account; names typed in free text).
- Accepted anomalies (D-4): PRB-051, 053, 073, 075, 079, 081, 082, 086, 088, 101, 102.
- The tag is created by the human after the merge; `git_tag` is set only then.

## Files likely touched

- `docs/releases/REL-001-*.md`

## Acceptance criteria

- [ ] REL-001 stays `draft` until every gate condition of the overlay holds, each with its evidence.
- [ ] Every non-closed PRB has an evaluation.
- [ ] The D-2 statement is at the top.

## Verification

`traceability-check` in release scope.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
