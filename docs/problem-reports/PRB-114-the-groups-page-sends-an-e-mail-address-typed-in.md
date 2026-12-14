---
id: "PRB-114"
type: problem-report
title: "The Groups page sends an e-mail address typed in the member field as an account id, and shows no error"
status: resolved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
criticality: minor
links:
  - target: "SR-014"
    relation: relates_to
  - target: "SR-027"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["groups", "frontend", "usability", "found-in:TASK-111"]
---

# PRB-114 — The Groups page sends an e-mail address typed in the member field as an account id, and shows no error

## Observed

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). The member field of a group is labelled "Account ID or email". Typing an e-mail address and pressing Add member sends `POST /groups/{id}/members {"accountId": "<address>"}`, which answers 400 (`Input should be a valid UUID`). The page shows no message and the member is not added.

## Impact

An administrator who follows the label cannot add the member and is not told why (SR-027 AC 3).

## Investigation

`frontend/src/core/admin/groups/GroupMembers.tsx` passes the field value as `accountId`; `AddMemberRequest.account_id` is a UUID (`backend/app/api/schemas/groups.py`); the add mutation has no `onError`. The unit test types a UUID-like value, so it does not see it.

## Safety evaluation

Not safety-relevant: no clinical data, access decision or notification is involved; a member is not added and the administrator is not told why, which is the usability defect of SR-027 AC 3. Criticality proposed `minor`; the human sets the final value.

## Resolution

The TASK-111 spec that states the correct behaviour (`profile.pw.ts: the member added by e-mail address`) carries `test.fail` naming this PRB; it is expected to fail until the fix, and the annotation is removed with it.

Corrected by TASK-270 in CR-012 (plan row 10h, D-14):

- `AddMemberRequest` takes exactly one of `accountId` or `email` (both or neither: 422); the service resolves the address like a sign-in (trim, lower case) and applies the rules of an id; an unknown address is 404 `account-not-found` ("No account has this e-mail address."). The audit row holds ids only.
- `GroupMembers.tsx` sends `email` when the value contains `@`, else `accountId`, shows the problem detail of a refusal and keeps the typed value.
- Verification: `backend/tests/api/test_group_member_by_email.py` (real DB), `GroupsPage.test.tsx` (two new cases, failing before the fix), and the `test.fail` of `profile.pw.ts` removed; the five workflow specs pass on Chromium, Firefox, WebKit and `prb113`. Recorded in TS-005 TC-005.9 and TS-012 TC-012.7. QA (TASK-270 round 1, 2026-12-14) reproduced it test-first on HEAD 8f9f55f (7 of 8 API cases and both web cases fail, the account-id case passes as a characterisation), caught 16 of 18 mutants (the two survivors are LOWs in TASK-270), and ran the five specs on a fresh stack: 142 expected, 0 unexpected, the PRB-114 spec passing on Chromium, Firefox and WebKit. QA M-1 (a value with no `@` that is not an account id showed only "Request validation failed.") was fixed in the same task: the page now refuses such a value before sending it, with "Enter the account's e-mail address or its account id." (verified in the QA follow-up check).

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10h): `open` to `investigating`; Resolution names the planned correction (TASK-270). Criticality unchanged, for the human.
- 1.3 (2026-12-14) — TASK-270: Resolution filled with the correction and its verification. Status unchanged (`investigating`); QA resolves it.
- 1.4 (2026-12-14) — QA approved TASK-270: verification evidence recorded in the Resolution. Status: `investigating` to `resolved` (CR-012 `resolves` it). Criticality unchanged, for the human; the human closes the PRB in MedTrace.
- 1.4 (2026-12-14) — QA follow-up check of TASK-270: Resolution updated for the pre-send check (status unchanged, `resolved`).
