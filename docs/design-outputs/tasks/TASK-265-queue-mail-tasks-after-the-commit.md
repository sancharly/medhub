---
id: "TASK-265"
type: task
title: "Queue the activation and appointment mail after the request commits"
status: draft
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
links:
  - target: "SR-033"
    relation: implements
  - target: "SR-035"
    relation: implements
  - target: "RISK-009"
    relation: mitigates
  - target: "PRB-113"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-113", "adr:ADR-0028", "backend", "workers", "control:design"]
---

# TASK-265 — Queue the activation and appointment mail after the request commits

- **Software item / unit:** SI-WORKER (ADD-017) task dispatch; SI-IDENTITY (ADD-008) `AccountService.create`, activation resend; SI-APPT (ADD-010) `AppointmentService.create`
- **Implements:** SR-033 AC 1 (activation mail sent after creation), AC 7 (resend); SR-035 AC 2, AC 3 (notification sent after creation)
- **Mitigates:** RISK-009 (activation or appointment notification not delivered)
- **Resolves:** PRB-113, through CR-012
- **Decision:** ADR-0028 (accepted 2026-12-14, CR-012 D-16)
- **Depends on:** TASK-111 approved
- **Size:** M
- **Test-first:** yes

## Objective

The activation mail of a new account, the resend and the appointment notification are queued only once the request's transaction has committed, so a worker never reads before the data exists and no mail is dropped for that reason.

## Defect (from PRB-113)

`send_activation_email.delay` (`backend/app/identity/account_service.py:111`, and `activation.py:146` for the resend) and `send_appointment_notification.delay` (`backend/app/appointments/service.py:72`) run before `get_db` commits. A quicker worker logs `account <id> not found` (WARNING) and returns without a retry. Measured on a started stack: about one account in four lost in sequence, 17 of 18 in bursts of six.

## Implementation detail (ADR-0028)

- New helper, e.g. `backend/app/workers/dispatch.py`: `enqueue_after_commit(session, task, *args)` registers an `after_commit` listener (once) on the session; on `after_rollback` the registration is discarded. Inside the hook the `.delay()` is wrapped: a broker failure is logged with the identifier only (no `exc_info`, TASK-207) and does not raise.
- Pass the request session to the three call sites (they already hold a repository bound to it); replace `.delay(...)` by `enqueue_after_commit(session, task, ...)`. The encrypted arguments (TASK-251) are unchanged.
- Unchanged: the erasure code mail (queued before the commit on purpose, SR-024 AC 6; its task waits for the commit, TASK-228) and `propagate_session_kill` (does not read the database).
- The workers' "not found" branch stays a warning without retry (a row deleted after the commit).
- Remove the resend fallback that TASK-111 added for PRB-113 in `frontend/tests/e2e/seed.ts` (`activationTokenOf`) and in the first test of `auth.pw.ts`.

## Files likely touched

- `backend/app/workers/dispatch.py` (new), `backend/app/identity/account_service.py`, `backend/app/identity/activation.py`, `backend/app/appointments/service.py`
- `backend/tests/workers/`, `backend/tests/identity/`, `backend/tests/appointments/test_notify.py`, and tests that patch `.delay` on these sites
- `frontend/tests/e2e/auth.pw.ts`, `frontend/tests/e2e/seed.ts`
- ADR-0028; records below

## Acceptance criteria

- [ ] AC 1 — Reproduction first: a backend test on real PostgreSQL patches the task's `delay` to read the account (or appointment) through a separate connection at the moment of the call, as the worker does, and asserts the row is visible. Committed before the fix it fails for account creation, resend and appointment creation; with the fix it passes.
- [ ] AC 2 — A request that rolls back after the call site (forced failure later in the request) queues nothing; a broker that refuses inside the hook leaves the request committed with its 2xx and logs one warning with the identifier only (log-capture test, no address, no token).
- [ ] AC 3 — The erasure code mail is still queued before the commit and a broker failure still rolls the erasure back (existing tests of SR-024 AC 6 pass unchanged).
- [ ] AC 4 — In `frontend/tests/e2e/auth.pw.ts` the `test.fail` of "every activation mail arrives without a resend when accounts are made together (PRB-113)" is removed and the spec passes, twice in a row on a reset stack; the resend fallback in `seed.ts` and in the first test of `auth.pw.ts` is removed and the five workflow specs still pass on three engines.

## Verification

```
cd backend && uv run pytest -q tests/workers tests/identity tests/appointments tests/api
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts auth.pw.ts profile.pw.ts appointments.pw.ts clinical.pw.ts responsive.pw.ts   # Node 20, started stack, twice
```

Then every CI test set on Node 20 (`backend-quality`, `backend-tests`, `frontend-quality`, `frontend-tests`, `openapi-lint` (no contract change expected), `image-pins`; `object-store-integration` if affected). `traceability-check` on TASK-265, PRB-113, CR-012, TS-003, TS-006, TS-017, RISK-009, SR-033, SR-035: 0 errors.

## Record updates in this task

- **TS-003** (SR-033 AC 1, AC 7) and **TS-006** (SR-035 AC 2): add the "visible to the worker" case. **TS-017**: the hook's log case. QA re-approves.
- **RISK-009:** control row "Best-effort mail queued only after the commit; a rolled-back request sends nothing (CR-012, PRB-113, ADR-0028)" — Design — SR-033 AC 1, SR-035 AC 2; TASK-265 — TS-003, TS-006. The human re-approves.
- **ADD-017:** the dispatch rule and the ADR-0028 reference.
- **PRB-113:** Resolution filled; `investigating → resolved` when QA approves.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-113, CR-012 plan row 10c, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16); ADR-0028 accepted. `draft`.
