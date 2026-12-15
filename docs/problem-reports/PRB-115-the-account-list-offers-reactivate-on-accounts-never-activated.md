---
id: "PRB-115"
type: problem-report
title: "The account list offers Reactivate on accounts never activated, not on a deactivated one"
status: resolved
version: "1.5"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-15"
criticality: major
links:
  - target: "SR-034"
    relation: relates_to
  - target: "SR-027"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
  - target: "RISK-008"
    relation: relates_to
tags: ["accounts", "frontend", "found-in:TASK-111"]
---

# PRB-115 — The account list offers Reactivate on accounts never activated, not on a deactivated one

## Observed

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). After Deactivate, the row shows state DEACTIVATED with only a Delete button. Reactivate and Resend activation are shown for state INACTIVE (never activated) instead. The API `POST /accounts/{id}/reactivate` works on a deactivated account, and also answers 204 and sets the account ACTIVE when it is DELETED (erased) or INACTIVE (never activated).

## Impact

A deactivation cannot be undone on the page; an erased account can be made ACTIVE again through the API, which removes the protection of its erased record; and a never-activated account is offered a Reactivate that sets it ACTIVE with no password (`reactivate` does not check the current state).

## Investigation

`frontend/src/core/admin/accounts/LifecycleActions.tsx` shows Reactivate for `account.state === "INACTIVE"`; `backend/app/identity/lifecycle.py` `reactivate` sets ACTIVE for any state.

## Safety evaluation

Safety-relevant through RISK-008. `reactivate` checks no state (`backend/app/identity/lifecycle.py:107`). Reproduced by QA through the API as a system administrator: `POST /accounts/{id}/reactivate` answers 204 on a DELETED (erased) account and sets it ACTIVE, and on an INACTIVE (never activated) account. For the erased account the erasure guards depend on the state DELETED (`backend/app/db/repositories/clinical_repo.py:46` refuses clinical writes for a DELETED patient only; `backend/app/identity/erasure.py:157` skips an erasure already done), so a reactivation removes the protection of an erased record. For the INACTIVE account the result is an ACTIVE account whose owner can no longer activate it (the activation answers 401) and that nobody holds the password of. The page offers neither (Reactivate is shown only on INACTIVE rows), so this is an API path, system administrator only. Criticality proposed `major`; the human may raise it because of the erased-account path.

## Resolution

The TASK-111 spec that states the correct behaviour (`profile.pw.ts: the deactivated account offers Reactivate`) carries `test.fail` naming this PRB; it is expected to fail until the fix, and the annotation is removed with it. The API paths on DELETED and INACTIVE accounts are not covered by a spec.

Corrected by TASK-264 in CR-012 (plan row 10b, D-14, D-16, D-17) with two controls, each reading the account under a row lock: `LifecycleService.reactivate` reactivates a DEACTIVATED account only (409 `account-not-deactivated` otherwise; SR-034 AC 4 version 1.5) and `LifecycleService.deactivate` deactivates an ACTIVE account only (409 `account-not-active` otherwise; SR-034 AC 1 version 1.6). Together they close the two-call path DELETED or INACTIVE, then DEACTIVATED, then ACTIVE. A refusal changes nothing and writes one FAILURE audit row with the account id only. The account list offers Reactivate on DEACTIVATED rows only. Verified by TS-003 TC-003.4 and TC-003.12: the refusal tests failed before the fix and pass after; the `test.fail` of the TASK-111 spec was removed and the spec passes. QA approved TASK-264 on 2026-12-15 (round 2); the status is `resolved`.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10b): `open` to `investigating`; Resolution names the planned correction (TASK-264). Criticality unchanged, for the human.
- 1.3 (2026-12-15) — TASK-264: Resolution filled in. Status and criticality unchanged.
- 1.4 (2026-12-15) — TASK-264 round 2: Resolution names the two controls. Status and criticality unchanged.
- 1.5 (2026-12-15) — QA approved TASK-264 (round 2): `investigating` to `resolved`. Criticality unchanged; closing is the human's, in MedTrace.
