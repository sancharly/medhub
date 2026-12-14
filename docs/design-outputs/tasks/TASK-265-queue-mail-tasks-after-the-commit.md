---
id: "TASK-265"
type: task
title: "Queue the activation and appointment mail after the request commits"
status: approved
version: "1.3"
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

- [x] AC 1 — Reproduction first: a backend test on real PostgreSQL patches the task's `delay` to read the account (or appointment) through a separate connection at the moment of the call, as the worker does, and asserts the row is visible. Committed before the fix it fails for account creation, resend and appointment creation; with the fix it passes.
- [x] AC 2 — A request that rolls back after the call site (forced failure later in the request) queues nothing; a broker that refuses inside the hook leaves the request committed with its 2xx and logs one warning with the identifier only (log-capture test, no address, no token).
- [x] AC 3 — The erasure code mail is still queued before the commit and a broker failure still rolls the erasure back (existing tests of SR-024 AC 6 pass unchanged).
- [x] AC 4 — In `frontend/tests/e2e/auth.pw.ts` the `test.fail` of "every activation mail arrives without a resend when accounts are made together (PRB-113)" is removed and the spec passes, twice in a row on a reset stack; the resend fallback in `seed.ts` and in the first test of `auth.pw.ts` is removed and the five workflow specs still pass on three engines.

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

## Developer notes (handoff, 2026-12-14)

- **Helper:** `backend/app/workers/dispatch.py` `enqueue_after_commit(session, task, *args)`: a closure registered on the session's `after_commit` and `after_rollback` events, with a `pending` flag instead of `once=True` or `event.remove` (removing a listener while the event is being dispatched is unsafe). A rollback clears the flag; a later commit of the same session sends nothing. The warning names `task.name` and `args[0]` (the account or appointment id) only; no `exc_info`.
- **Session access:** `Repository` gains a read-only `session` property (`backend/app/db/repositories/base.py`); the three services pass `self._repo.session`. The encrypt call stays inside each site's existing `try/except`, so a failing `encrypt` still enqueues nothing and logs the service's WARNING (existing fail-closed tests unchanged).
- **Tests that patched `.delay`:** the four unit tests with a `MagicMock` repo now give it a real `Session()` and commit it before asserting (and assert `delay` is not called before the commit); `test_create_logs_a_warning_when_enqueue_fails` (appointments) asserts the WARNING from `app.workers.dispatch` on commit. Nothing was loosened.
- **AC 1:** `backend/tests/api/test_mail_after_commit.py` (9 tests, real PostgreSQL, real `get_db`). For the resend the worker-side check is that the new token is stored, because the account row exists already. Run before the fix: 9 failed; after: 9 passed. `backend/tests/workers/test_dispatch.py` (4 unit tests) covers the helper alone.
- **AC 3:** the erasure tests (`tests/api/test_erasure_rollback.py`, `tests/identity/test_erasure.py`) pass unchanged; `app/identity/erasure*` and `session_tasks` untouched.
- **AC 4:** see the run results in the handoff message. The `prb113` project and tag stay (the test now has to pass); only `test.fail` and the fallbacks went.
- **Not checked by me:** `traceability-check` on the records listed in Verification (left to QA).

## QA review — round 1 (2026-12-14): APPROVED

Reviewed on HEAD 432da79 plus the task's uncommitted changes. No CRITICAL or HIGH finding.

- **M-1 (MEDIUM, carried) The helper misreads savepoints** — `backend/app/workers/dispatch.py:45-46`. SQLAlchemy 2.0.51 fires `after_commit` when a savepoint is released and `after_rollback` when a savepoint is rolled back (`sqlalchemy/orm/session.py:1318-1326`, `:1362-1366`). QA probe on real PostgreSQL: (a) register, then a savepoint that rolls back (the `ConsentRepository.add_manual` pattern), then the outer commit: **nothing is sent and nothing is logged**; (b) register, then a savepoint that is released: the task is **sent before the outer commit**, and still sent if the outer transaction then rolls back. Plain commit, commit twice, rollback, never-committed close, failed commit and session reuse all behave correctly. Not reachable today: none of the three request paths (`POST /accounts`, `POST /accounts/{id}/resend-activation`, `POST /appointments`) opens a savepoint, and the only `begin_nested` (`consent_repo.py:45`) is on `POST /consents`. But the helper is a RISK-009 control and the docstring promises "send nothing if it rolls back". A later call site on a path with a savepoint would bring back PRB-113 without any failing test. → Act only for the root transaction: in `_send` and `_discard`, return early while `session.in_nested_transaction()`, or listen to `after_transaction_end` and act when `transaction.parent is None`. Add two cases to `tests/workers/test_dispatch.py` (savepoint released then outer rollback: nothing sent; savepoint rolled back then outer commit: sent once), on PostgreSQL or on SQLite with a savepoint-capable connection. QA suggests the orchestrator fixes this before the commit, or raises a minor PRB for it.
- **L-1 (LOW) RISK-009 has no CR-012 change analysis in its body** — `docs/risks/RISK-009-notification-not-delivered.md` "Residual risk" and "Risks introduced by controls". Earlier CRs (CR-004, CR-006) each add a dated paragraph. CR-012 is only in the version-history line. → Add a "Change analysis (CR-012, TASK-265)" paragraph: PRB-113 was a cause the 2 × 2 residual did not reflect, the control removes it, and the scores stay 2 × 2. Add "CR-012: none" under "Risks introduced by controls", or record M-1 there if it is not fixed. For the human, together with the re-approval.

**What QA checked:**

- **AC 1 (test first).** HEAD 432da79 plus the two new test files, on a scratch copy: `test_mail_after_commit.py` failed 9 of 9 for the stated reasons. The three worker-view tests fail on "queued before … committed", the three rollback tests fail on `delay` called once, and the three broker tests fail on the missing `app.workers.dispatch` WARNING. `test_dispatch.py` cannot be imported on HEAD. With the fix, 13 of 13 pass. The worker view is real: `_WorkerView` opens its own pooled connection (`pg_engine.connect()`) inside `delay`, while the request session still holds its connection. Under READ COMMITTED it sees only committed rows, which is exactly what a worker sees.
- **Mutants:** 12 run, 12 caught (tests: `test_mail_after_commit`, `test_dispatch`, `test_account_service`, `test_activation`, `test_notify`):

  | Mutant | Failing tests |
  |---|---|
  | send at registration | 11 |
  | send on rollback too | 4 |
  | broker failure re-raised | 5 |
  | all args logged | 1 (unit test only; the integration private-text check uses the token hash, not the envelope) |
  | `exc_info=True` | 5 |
  | exception text logged | 5 |
  | no `pending` reset after send | 1 |
  | no rollback discard | 1 |
  | account-creation site back to `.delay` | 4 |
  | resend site back to `.delay` | 4 |
  | appointment site back to `.delay` | 5 |
  | plaintext token | 3 |

- **`after_commit` semantics:**
  - The listener is registered on the `Session` instance. `get_db` builds a new session per request and closes it, and the closed session is garbage-collected. A new session from the same factory has 0 listeners, so nothing can leak into the next request.
  - A commit that fails (deferred unique violation) sends nothing.
  - A request whose commit succeeds cannot then turn into a 500: under ADR-0023 the commit is the last step of `get_db`, and the response is serialised before it.
  - So mail is sent exactly when the data is committed, which is right. Savepoints: M-1.
- **AC 3:** no erasure or `session_tasks` file is changed. `test_erasure_rollback.py` and `test_erasure.py` pass in the full suite.
- **Adjusted unit tests:** each still asserts the call and its arguments. They now also assert there is no call before the commit, and the encrypted-token tests commit before reading the broker capture. Nothing is weakened.
- **AC 4 (e2e).** Project `qa265e` (subnet 10.81.81, ports 18473/18083, cached `infra-*` images, backend `app` mounted from the working tree, fresh `vite build`), run under `caffeinate -dimsu`:
  - Run 1, fresh stack, the five specs on Chromium, Firefox, WebKit and prb113: 142 expected, 0 unexpected, 0 flaky, 3 skipped, 241 s. The expected failures are the other PRBs' `test.fail`s. The worker log has 46 tasks succeeded and 0 "not found".
  - Run 2, fresh stack, prb113 alone `--repeat-each 20 --workers 1`: 20 of 20 passed. The worker ran 364 activation tasks, all succeeded, 0 "not found", and 364 mails arrived.
  - Both stacks were removed with `down -v`; no container or volume is left.
- **CI sets (Node 20.19.0 for the frontend):**
  - backend: `pytest --cov=app --cov-fail-under=85` gives 1968 passed, 13 skipped, 96.03 % (`dispatch.py` 100 %); `modules/dicom_viewer/tests` gives 91 passed.
  - infra: `infra/tests` gives 189 OK; `check_image_pins.py` rc 0.
  - backend quality: `uv lock --check` 0; `ruff check .` 0; `black --check .` 0 (324 files); `mypy app` 0 (147 files); `ruff format --check` and `ruff check` on the 10 changed Python files both 0.
  - OpenAPI export: no diff.
  - frontend: lint 0, typecheck 0, tests 897 passed and 24 skipped; Prettier on `auth.pw.ts` and `seed.ts` 0.
- **Records:**
  - TS-003 TC-003.11, TS-006 TC-006.6, TS-017 TC-017.12 and TC-017.6, and TS-012 TC-012.7 match the tests and runs above.
  - RISK-009 control row: QA filled "Verified by". Its scores are unchanged (L-1).
  - ADD-017 1.9 is accurate.
  - PRB-113 Resolution matches the evidence.
  - `traceability-check` (TASK-265, TS-003, TS-006, TS-012, TS-017, RISK-009, ADD-017, PRB-113, SR-033, SR-035, CR-012; scope 170): 0 errors before and after the status changes. Warnings: 92 before and 86 after, all W5 (approved records linking to records under review, such as SR-035, RISK-009 and ADD-017).

## Developer notes — QA follow-up (2026-12-14)

- **MEDIUM fixed:** SQLAlchemy 2.0.51 fires `after_commit` for a released savepoint and `after_rollback` for a rolled-back one (`orm/session.py`, `SessionTransaction.commit` and `rollback`). `enqueue_after_commit` now returns early from both hooks while `session.in_nested_transaction()`, so only the outermost commit sends and only the outermost rollback drops the call.
- **Evidence:** two tests added to `backend/tests/workers/test_dispatch.py` on real PostgreSQL (released savepoint then outer rollback sends nothing; rolled-back savepoint then outer commit sends once). Against the code without the guards: 2 failed, 4 passed; with the guards: 6 passed.
- **LOW fixed:** RISK-009 gets the CR-012 change-analysis paragraph and "CR-012: none" under "Risks introduced by controls" (still 1.8, `in_review`); ADD-017 1.10 states the outermost-only rule.

## QA follow-up check (2026-12-14): APPROVED

- **M-1 fixed:** checked with the savepoint probe on real PostgreSQL, 19 orderings. Each case gives the right result:

  | Ordering | Sent |
  |---|---|
  | Savepoint rolled back, with or without a prior outer flush, then outer commit | once |
  | Savepoint released, then outer rollback | never |
  | Savepoint released, then outer commit | once, only at the outer commit |
  | Outer rollback while a savepoint is still open, then the session is reused and commits | never |
  | `commit()` while a savepoint is open | once |
  | Two savepoint levels: inner rolled back, outer released, then commit | once |
  | Savepoint fails, then outer rollback, then the session is reused | never |
  | Plain cases (commit twice, rollback, never commits, commit fails) | unchanged |

- **Mutants:** 17 of 17 caught. Each of the 5 new savepoint-guard mutants is caught: `_send` guard removed (1 test fails), `_discard` guard removed (1), `_send` guard inverted (17), `_discard` guard inverted (2), both guards inverted (17). The 12 earlier mutants are all still caught.
- **Observation, not a finding:** a call registered inside a savepoint that is then rolled back is still sent at the outer commit. The documented rule is "outermost transaction only". No call site registers inside a savepoint.
- **L-1 fixed:** RISK-009 1.8 has the CR-012 change-analysis paragraph and the CR-012 line under "Risks introduced by controls". ADD-017 1.10 states the outermost-only rule.
- **QA record edits:** the RISK-009 "Verified by" cell and the PRB-113 Resolution no longer describe the savepoint limit, which is now fixed.
- **Checks run:**
  - backend `pytest --cov=app --cov-fail-under=85`: 1970 passed, 13 skipped, coverage 96.03 %.
  - `ruff check .`, `black --check .`, `mypy app`, and `ruff format --check` on the 2 changed files: all exit 0.
  - `traceability-check` on TASK-265, RISK-009 and ADD-017 (146 records in scope): 0 errors, 67 warnings, all W5.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-113, CR-012 plan row 10c, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16); ADR-0028 accepted. `draft`.
- 1.2 (2026-12-14) — Implemented (Software Developer role); `draft` to `in_review`. Developer notes below.
- 1.2 (2026-12-14) — QA review round 1: APPROVED (M-1 and L-1 carried, see QA review). `approved` (status only; content unchanged).
- 1.3 (2026-12-14) — QA follow-up (savepoint handling of the hook, RISK-009 text). Status unchanged (`approved`); QA confirms.
- 1.3 (2026-12-14) — QA follow-up check: M-1 and L-1 verified. Stays `approved` (status only; content unchanged).
