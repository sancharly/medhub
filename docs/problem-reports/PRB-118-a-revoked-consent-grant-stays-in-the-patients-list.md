---
id: "PRB-118"
type: problem-report
title: "A revoked consent grant stays in the patient's list as if it were active"
status: resolved
version: "1.4"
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

Corrected by TASK-263 in CR-012 (plan row 10a, D-14); approved by QA on 2026-12-14 (round 2). `GET /me/consents` lists only the active grants (revoked ones stay in the database and the audit log); `DELETE /consents/{id}` of a grant that is no longer active answers 409 `consent-grant-not-active` and changes nothing; a second MANUAL grant for a doctor who already has an active one returns the existing grant (partial unique index `uq_consent_grant_active_manual`, migration 0015, which first deactivates the surplus active MANUAL rows of a pair already stored and keeps the oldest). The Consent page lists only active grants and, on a 409, shows the problem detail and refetches. The reproduction (grant, revoke, grant, DELETE of the revoked row) was committed failing first (204 and two rows listed) and passes; the `test.fail` of the TASK-111 spec is removed and the spec passes on Chromium, Firefox and WebKit, with a new spec for grant, revoke, grant and for a repeated grant (one row). Evidence: TS-002 TC-002.12.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10a): `open` to `investigating`; Resolution names the planned correction (TASK-263). Criticality unchanged, for the human.
- 1.3 (2026-12-14) — TASK-263 implemented: Resolution filled with the fix and its evidence. Status stays `investigating` until QA approves the task; criticality unchanged, for the human.
- 1.4 (2026-12-14) — QA approved TASK-263. The reproduction fails on HEAD 757941f (4 of 5) and passes with the fix. Every mutant is caught. The PRB-118 specs pass on Chromium, Firefox and WebKit. Status: `investigating` to `resolved` (CR-012 `resolves` it). Criticality unchanged, for the human; the human closes the PRB in MedTrace.
