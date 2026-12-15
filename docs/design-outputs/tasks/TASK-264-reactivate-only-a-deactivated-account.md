---
id: "TASK-264"
type: task
title: "Reactivate only a deactivated account, and offer it on the page"
status: approved
version: "1.5"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-15"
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

- [x] AC 1 — Reproduction first: tests on `create_app()` with real PostgreSQL send `POST /accounts/{id}/reactivate` for a DELETED (erased) and an INACTIVE account and assert 409 with the account unchanged (SR-034 AC 4, the refusal sentence) (still DELETED, still INACTIVE with a usable activation link) and one FAILURE audit row with the identifier only. Committed before the fix they fail (204, ACTIVE).
- [x] AC 2 — Reactivation of a DEACTIVATED account still answers 204; the account signs in with its existing password and no activation mail is queued (SR-034 AC 4); ACTIVE → 409, unchanged.
- [x] AC 3 — A reactivation racing an erasure of the same account (two connections) never leaves a DELETED account ACTIVE; the test fails with the row lock removed.
- [x] AC 4 — The account list offers Reactivate on DEACTIVATED rows only and Resend activation on INACTIVE rows only (vitest). In `frontend/tests/e2e/profile.pw.ts` the `test.fail` of "reactivates the deactivated account on the page (PRB-115)" is removed and the spec passes on three engines.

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

## QA review — round 2 (2026-12-15): APPROVED

Round 1 HIGH fixed: `deactivate` (`backend/app/identity/lifecycle.py`) reads the row `FOR UPDATE` after the last-administrator rule and refuses any non-ACTIVE account with 409 `account-not-active` and one FAILURE row. QA probe on real PostgreSQL: deactivate then reactivate on a DELETED and an INACTIVE account, PATIENT and SYSADMIN, gives 409 and 409 and leaves the state unchanged. A SYSADMIN-target deactivation racing an erasure, in both orders, ends DELETED with no deadlock (about 1.8 s). Mutants all killed: no deactivate state check (5 fail), DELETED-only check (3), no re-read or a plain re-read (the deactivation race test fails), no FAILURE audit row (4). The race tests pass 3 of 3 runs unmutated. The round 1 LOWs are fixed.

Carried LOWs (not blocking):
- `backend/tests/api/test_last_sysadmin.py::test_only_active_administrators_count` checks 409 for the deactivation of a DEACTIVATED and a pending administrator but not the problem type. AC 9 is not weakened (deactivating a non-active account no longer removes an active administrator, and the erasure half still shows the counting), but asserting `account-not-active` would tell the two 409s apart.
- The deactivation refusal's row refresh (`onError` in `LifecycleActions.tsx`) has no vitest; only the reactivation refusal's refresh is tested.
- The acceptance criteria above cover reactivation only. Round 2's deactivation control is recorded in version 1.4 and TS-003 TC-003.12, not as an AC.

## QA review — round 1 (2026-12-15): CHANGES REQUESTED

- **[HIGH] An erased account can still be made ACTIVE, by deactivating it first** — `backend/app/identity/lifecycle.py:43-55` (`deactivate`) — `deactivate` checks no state and reads without a lock, so `POST /accounts/{id}/deactivate` on a DELETED account answers 204 and sets DEACTIVATED, and the new `reactivate` then accepts it: DELETED → DEACTIVATED → ACTIVE with two system-administrator calls. The same two calls take an INACTIVE (never activated) account to ACTIVE with no password, the other PRB-115 impact. Reproduced by QA on real PostgreSQL through `create_app()` (scratch copy of `test_reactivate_only_deactivated.py`): deactivate 204 → DEACTIVATED, reactivate 204 → ACTIVE, for a DELETED and for an INACTIVE account. So the RISK-008 control row added by this task ("an erased account cannot be made active"), the ADD-008 text and the PRB-115 Resolution claim more than the code does, and the SR-034 control measure ("an erased (deleted) account cannot be made active again") is not met. A deactivation racing an erasure is also a lost update (no row lock), which can turn DELETED into DEACTIVATED. → Either (a) in this task: `deactivate` reads the row `FOR UPDATE` and refuses a DELETED account (and decide INACTIVE explicitly: refusing it keeps its activation path) with a 409 and a FAILURE audit row, as `reactivate` does, plus real-PostgreSQL tests of the two-call path and of a deactivation racing an erasure; this needs a decision on SR-034 AC 1 wording (human, MedTrace) before the build; or (b) narrow the RISK-008 control row, ADD-008, TS-003 TC-003.4 and the PRB-115 Resolution to what holds (reactivation itself refuses DELETED and INACTIVE) and raise a new PRB for deactivation of a DELETED or INACTIVE account, linked to RISK-008 and SR-034, criticality for the human; PRB-115 cannot be `resolved` while its erased-account impact remains reachable. Route the choice through the architect and the human (CR-012).
- **[LOW] RISK-008 1.11 history says "approval record is cleared"** — `docs/risks/RISK-008-personal-data-lifecycle-failure.md` (version history 1.11) — RISK-008 was already `in_review` with no approval fields at 1.10; nothing was cleared. → Say "Content change; still `in_review`, for the human".
- **[LOW] The e2e reactivation check matches DEACTIVATED too** — `frontend/tests/e2e/profile.pw.ts` "reactivates the deactivated account on the page" — `toContainText("ACTIVE")` also matches the text "DEACTIVATED", so the row check passes before the refetch; the new `signInStatus() === 200` carries the assertion. → Assert the state cell exactly (or `not.toContainText("DEACTIVATED")`) and add `expectNoPageErrors` as the neighbouring tests do.
- **[LOW] After a 409 the list is not refreshed** — `frontend/src/core/admin/accounts/LifecycleActions.tsx` (`reactivateMutation`) — on a refusal the row keeps its stale state and Reactivate stays offered. → `onError: () => queryClient.invalidateQueries({ queryKey: ["accounts"] })` (optional).

Verified and fine: the state check and the row lock in `reactivate` (mutants: no state check, 4 tests fail; DELETED-only check, 2 fail; no lock, the race test fails 3/3 and the race test passes 3/3 unmutated; no FAILURE audit, 3 fail); 156 tests in the new and changed backend files pass; ruff, ruff format, Black, mypy clean; OpenAPI export and type regeneration give no diff; ESLint, `tsc`, vitest (17) pass on Node 20.19.0; Prettier findings in `AccountsPage.test.tsx` are all pre-existing (same 12 hunks at HEAD); traceability check 0 errors.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-115, CR-012 plan row 10b, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16). SR-034 AC 4 gained the refusal sentence; the task references it and waits for SR-034 1.5 to be re-approved in MedTrace. `draft`.
- 1.2 (2026-12-15) — Built (Software Developer role): refusal test first (failed before the fix), row lock, 409 `account-not-deactivated`, Reactivate on DEACTIVATED rows. `in_review`, for QA. The e2e spec `frontend/tests/e2e/profile.pw.ts` lost its `test.fail`, and its later delete test no longer reactivates through the API (the account was reactivated on the page by then).
- 1.3 (2026-12-15) — QA review round 1: CHANGES REQUESTED (an erased or never-activated account still reaches ACTIVE through deactivate then reactivate). `draft`.
- 1.4 (2026-12-15) — Round 2 built (Software Developer role; CR-012 D-17): `deactivate` accepts ACTIVE only under a row lock (409 `account-not-active`, FAILURE audit row), after the last-administrator rule; refusals reload the row; e2e state cell asserted exactly; records state both controls. `in_review`, for QA.
- 1.5 (2026-12-15) — QA review round 2: APPROVED. `approved`.
