---
id: "TASK-113"
type: task
title: "Retrospective security review of the authentication and session code"
status: draft
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-11"
links:
  - target: "SR-031"
    relation: implements
  - target: "SR-023"
    relation: implements
  - target: "RISK-001"
    relation: mitigates
  - target: "RISK-004"
    relation: mitigates
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-006"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "NFR-007"
    relation: relates_to
  - target: "PRB-103"
    relation: relates_to
  - target: "TASK-028"
    relation: relates_to
  - target: "TASK-060"
    relation: relates_to
  - target: "TASK-069"
    relation: relates_to
  - target: "SR-025"
    relation: relates_to
  - target: "SR-029"
    relation: relates_to
  - target: "SR-030"
    relation: relates_to
  - target: "TS-011"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "security", "control:protective"]
---

# TASK-113 — Retrospective security review of the authentication and session code

- **Software item / unit:** SI-AUTH, SI-AUTHZ, SI-IDENTITY, SI-AUDIT
- **Implements:** SR-031 AC 6, SR-023 (verification); NFR-007
- **Mitigates:** RISK-001, RISK-004, RISK-005, RISK-006
- **Resolves:** PRB-103, through CR-012
- **Depends on:** TASK-110 and TASK-112, so the reviewed code is final
- **Size:** S (review)
- **Needs:** the human's signature

## Objective

Review the authentication, session, authorization and erasure code on the release candidate, against SR-031 and SR-023, and have the human sign it.

## Implementation detail

- Write `docs/security/security-review-mvp.md`: commit, checklist with code and test reference per criterion of SR-001, SR-002, SR-022, SR-023, SR-025, SR-029 to SR-031, SR-040 to SR-043, findings, and an empty signature line.
- Include the code new in CR-012, and `pip-audit` and `npm audit` results.
- Compare SR-033 AC 9 and SR-034 AC 8 (audit "with account email") with SR-023 AC 9's closed audit fields; the code stores the account id. Record the gap for the human.
- Every finding becomes a PRB. A later change to this code needs the review repeated.

## Files likely touched

- `docs/security/security-review-mvp.md` (new)

## Acceptance criteria

- [ ] Every listed criterion has a reference and a verdict.
- [ ] Every finding has a PRB; no critical one is unresolved.
- [ ] The human has signed, naming the commit.

## Verification

QA checks a sample of the references; the signature is the human's.

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-001, RISK-004, RISK-006 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:protective` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-11) — CR-012 D-6: SR-031 AC 6 (signed review before merge) was missed, so the review is made on the release candidate and PRB-103 records the deviation. Tests that already exist are no longer planned here.
