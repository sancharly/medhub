---
id: "PRB-114"
type: problem-report
title: "The Groups page sends an e-mail address typed in the member field as an account id, and shows no error"
status: investigating
version: "1.2"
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

Planned resolution: Corrected by TASK-270 in CR-012 (plan row 10h, D-14).

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10h): `open` to `investigating`; Resolution names the planned correction (TASK-270). Criticality unchanged, for the human.
