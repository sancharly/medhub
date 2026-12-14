---
id: "PRB-118"
type: problem-report
title: "A revoked consent grant stays in the patient's list as if it were active"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
criticality: critical
links:
  - target: "SR-008"
    relation: relates_to
  - target: "SR-036"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
  - target: "RISK-001"
    relation: relates_to
tags: ["consent", "frontend", "found-in:TASK-111"]
---

# PRB-118 — A revoked consent grant stays in the patient's list as if it were active

## Observed

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). After Revoke and the confirmation, `GET /me/consents` returns the grant with `active: false` and the Consent page still lists it, with its Revoke button, under a heading that says there are no active grants when the list is empty.

## Impact

The patient cannot tell from the page that the revocation worked (the doctor is refused, which the TASK-111 spec checks). After a grant, a revoke and a new grant, two rows look the same and the Revoke button of the revoked one answers 204 without changing anything: the doctor keeps access.

## Investigation

`frontend/src/core/consent/ConsentPage.tsx` and `ConsentList.tsx` render every grant returned and never read `active`; `ConsentService.list_grants` returns revoked grants too.

## Safety evaluation

Safety-relevant through RISK-001 (clinical data disclosed without consent) and SR-008 (the patient can withdraw access). The revocation itself works for a grant that is listed once. QA reproduced through the API: grant, revoke, grant again. `/me/consents` then lists two rows, which the page shows the same way ("Doctor: <id>", MANUAL), the revoked one with its Revoke button. `DELETE` of the revoked row answers 204, because `ConsentService.revoke` returns early for an inactive grant (`backend/app/authz/consent.py:83`), and the doctor still reads the entries (200) and still lists the patient. A patient who picks the wrong row has a revocation that seems to work and changes nothing, so the doctor keeps access against the patient's withdrawal. The patient's view of who has access is also wrong (SR-036 AC 7). Criticality proposed `critical` (QA's view); the human decides. A `critical` PRB blocks a release.

## Resolution

The TASK-111 spec that states the correct behaviour (`appointments.pw.ts: the revoked grant is not listed as active`) carries `test.fail` naming this PRB; it is expected to fail until the fix, and the annotation is removed with it. The duplicate-row case (the 204 on an already revoked grant while the doctor keeps access) is not covered by a spec.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
