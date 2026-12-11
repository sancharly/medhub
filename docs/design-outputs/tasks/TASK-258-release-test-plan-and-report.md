---
id: "TASK-258"
type: task
title: "Release test plan, test report and risk re-scoring"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-028"
    relation: implements
  - target: "RISK-002"
    relation: mitigates
  - target: "RISK-006"
    relation: mitigates
  - target: "RISK-007"
    relation: mitigates
  - target: "RISK-008"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-256"
    relation: relates_to
  - target: "SR-022"
    relation: relates_to
  - target: "PRB-088"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "release", "tests", "control:protective"]
---

# TASK-258 — Release test plan, test report and risk re-scoring

- **Software item / unit:** whole system
- **Implements:** SR-028 AC 4 (verification); §5.7, §7.3
- **Mitigates:** the RISKs it re-scores
- **Depends on:** TASK-110 to TASK-113, TASK-255 to TASK-257
- **Size:** M (TP-002, TR-003, RISK records)
- **Needs:** the human's approval of the records

## Objective

TP-002 and TR-003 verify **every** SR at the release candidate, SR-001 to SR-043.

## Implementation detail

- TR-002 left SR-017, SR-018, SR-019 and SR-026 unverified, and SR-040 to SR-043 are in no report.
- Run the full suites, the smoke test, the log check and CI on one commit. Cite TASK-112, TASK-113, TASK-256.
- SR-022 AC 8: repeat the key-rotation rehearsal of `infra/DEPLOY.md`, now with an erased patient's dataset, and record it here.
- A criterion that is not met is reported as such.
- Re-score RISK-002, RISK-005 to RISK-008 and RISK-003 from this evidence, and replace their "none yet" cells.

## Files likely touched

- `docs/test-plans-reports/plans/TP-002-*.md`, `docs/test-plans-reports/reports/TR-003-*.md`, `docs/risks/`

## Acceptance criteria

- [ ] TR-003 has a `verifies` link and a verdict for each non-obsolete SR.
- [ ] The rotation rehearsal result is in TR-003.
- [ ] No RISK control cites a planned or missing verification.
- [ ] `traceability-check` reports no error.

## Verification

`traceability-check` over the whole project.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
