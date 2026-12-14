---
id: "TASK-264"
type: task
title: "Reactivate only a deactivated account, and offer it on the page"
status: draft
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
links:
  - target: "SR-034"
    relation: implements
  - target: "SR-024"
    relation: implements
  - target: "RISK-008"
    relation: mitigates
  - target: "PRB-115"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-115", "backend", "frontend", "control:design"]
---

# TASK-264 — Reactivate only a deactivated account, and offer it on the page

- **Software item / unit:** SI-IDENTITY (ADD-008) `LifecycleService.reactivate`; web app account list (`LifecycleActions`)
- **Implements:** SR-034 AC 4 (reactivation of a deactivated account), AC 8 (audit); SR-024 (an erased account stays erased)
- **Mitigates:** RISK-008 (an erased record loses its protection when its account is made ACTIVE)
- **Resolves:** PRB-115, through CR-012
- **Depends on:** **SR-034 1.5 re-approved by the human in MedTrace** (`in_review` since 2026-12-14, CR-012 D-16); TASK-263 (order by risk only; no shared file), TASK-111 approved
- **Size:** S
- **Test-first:** yes

## Objective

Reactivation turns a DEACTIVATED account into ACTIVE and nothing else. On any other state the API refuses and changes nothing. The account list offers Reactivate on DEACTIVATED rows, and only there.

## Defect (from PRB-115 and TASK-111 QA round 1)

`LifecycleService.reactivate` (`backend/app/identity/lifecycle.py:107`) sets ACTIVE whatever the state. On a DELETED (erased) account it answers 204 and sets ACTIVE: the erasure guards key on DELETED (`clinical_repo.py:46` refuses clinical writes for a DELETED patient only; `erasure.py:157` skips an erasure already done), so the erased record loses its protection. On an INACTIVE account it sets ACTIVE with no password, and the activation link then answers 401. The page shows Reactivate on INACTIVE rows and not on DEACTIVATED ones.

## Design decision and SR note

- Reactivation from a state other than DEACTIVATED answers **409** with its own problem type (`account-not-deactivated`), changes nothing, and writes an `ACCOUNT_REACTIVATED` FAILURE audit row with the account identifier only (the precedent of SR-034 AC 9 / TASK-261). A DELETED account is answered the same way as any other non-DEACTIVATED state; not 404, because the system administrator sees the erased row in the list.
- Concurrency: the state is read with the row locked (`SELECT … FOR UPDATE`) so a reactivation racing an erasure cannot set a DELETED account ACTIVE.
- **SR change — decided (CR-012 D-16, 2026-12-14):** SR-034 AC 4 (version 1.5) now ends: "For an account in any other state the system refuses, changes nothing and records the refusal as a failure." The task implements that sentence: the refusal is the 409 above, nothing changes, and the failure is the FAILURE audit row of AC 8. SR-034 is `in_review`; the task is not built until the human re-approves it in MedTrace.

## Implementation detail

- `LifecycleService.reactivate`: lock the row, check `status == DEACTIVATED`, else raise `AccountNotDeactivatedProblem` (409) after the FAILURE audit row (independent audit, as TASK-261 does).
- Router `responses` entry for 409; regenerate the OpenAPI schema and frontend types.
- `LifecycleActions.tsx`: Reactivate when `account.state === "DEACTIVATED"`; Resend activation stays on INACTIVE; show the problem detail on a refusal.

## Files likely touched

- `backend/app/identity/lifecycle.py`, `backend/app/api/errors.py`, `backend/app/api/routers/accounts.py` (or the lifecycle router), `backend/app/db/repositories/account_repo.py` (locked read if missing)
- `backend/tests/identity/`, `backend/tests/api/`
- `frontend/src/core/admin/accounts/LifecycleActions.tsx`, `AccountsPage.test.tsx`
- `frontend/tests/e2e/profile.pw.ts` (remove the `test.fail` of PRB-115)
- OpenAPI and generated types; records below

## Acceptance criteria

- [ ] AC 1 — Reproduction first: tests on `create_app()` with real PostgreSQL send `POST /accounts/{id}/reactivate` for a DELETED (erased) and an INACTIVE account and assert 409 with the account unchanged (SR-034 AC 4, the refusal sentence) (still DELETED, still INACTIVE with a usable activation link) and one FAILURE audit row with the identifier only. Committed before the fix they fail (204, ACTIVE).
- [ ] AC 2 — Reactivation of a DEACTIVATED account still answers 204; the account signs in with its existing password and no activation mail is queued (SR-034 AC 4); ACTIVE → 409, unchanged.
- [ ] AC 3 — A reactivation racing an erasure of the same account (two connections) never leaves a DELETED account ACTIVE; the test fails with the row lock removed.
- [ ] AC 4 — The account list offers Reactivate on DEACTIVATED rows only and Resend activation on INACTIVE rows only (vitest). In `frontend/tests/e2e/profile.pw.ts` the `test.fail` of "reactivates the deactivated account on the page (PRB-115)" is removed and the spec passes on three engines.

## Verification

```
cd backend && uv run pytest -q tests/identity tests/api -k "reactivat or lifecycle"
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/admin/accounts
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts profile.pw.ts   # Node 20, started stack
```

Then every CI test set on Node 20 (`backend-quality`, `backend-tests`, `frontend-quality`, `frontend-tests`, `openapi-lint`, `image-pins`; `object-store-integration` if affected) and the five TASK-111 workflow specs on three engines. `traceability-check` on TASK-264, PRB-115, CR-012, TS-003, RISK-008, SR-034: 0 errors.

## Record updates in this task

- **TS-003:** the SR-034 AC 4 case gains the refusals (DELETED, INACTIVE, ACTIVE), the race and the page's button. QA re-approves.
- **RISK-008:** control row "Reactivation only from DEACTIVATED, under a row lock; an erased account cannot be made active (CR-012, PRB-115)" — Design — SR-034 AC 4; TASK-264 — TS-003. The human re-approves.
- **ADD-008:** the state machine line for reactivation.
- **PRB-115:** Resolution filled; `investigating → resolved` when QA approves.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-115, CR-012 plan row 10b, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16). SR-034 AC 4 gained the refusal sentence; the task references it and waits for SR-034 1.5 to be re-approved in MedTrace. `draft`.
