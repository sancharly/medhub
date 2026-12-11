---
id: "TASK-251"
type: task
title: "Encrypt credentials and addresses passed to background tasks"
status: approved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-022"
    relation: implements
  - target: "SR-043"
    relation: implements
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-008"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "PRB-074"
    relation: relates_to
  - target: "ADD-017"
    relation: relates_to
  - target: "TS-017"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "worker", "security", "control:design"]
---

# TASK-251 — Encrypt credentials and addresses passed to background tasks

- **Software item / unit:** SI-IDENTITY, SI-WORKER (ADD-008, ADD-017)
- **Implements:** SR-022 (protection at rest), SR-043 (no credential disclosed)
- **Mitigates:** RISK-005, RISK-008
- **Resolves:** PRB-074, through CR-012
- **Depends on:** TASK-249
- **Size:** M (4 files)

## Objective

Redis (with its append-only file) must not hold a usable activation token, retrieval code or erased user's e-mail address.

## Implementation detail

- Encrypt those arguments with `app.db.crypto.encrypt` before `.delay(...)` and decrypt them at the start of the task. Both processes already hold the key; retired keys keep queued messages readable during a rotation.
- Identifiers stay plain. A value that cannot be decrypted ends the task with an ERROR naming identifiers only.
- No schema change and no new setting. Messages queued by an older version are not supported: the queue is drained before an upgrade (`infra/DEPLOY.md`; round 2: both `llen celery` and `hlen unacked`).

## Files likely touched

- `backend/app/identity/account_service.py`, `activation.py`, `erasure.py`
- `backend/app/workers/email_tasks.py`
- `backend/tests/workers/`, `backend/tests/identity/`; ADD-017, TS-017

## Acceptance criteria

- [x] For activation, resend and erasure the arguments handed to Celery contain neither the raw token or code nor the address, in any argument or in the task's `repr`. Evidence: `tests/identity/test_account_service.py::test_create_hands_celery_an_encrypted_token`, `test_activation.py::test_resend_hands_celery_an_encrypted_token`, `test_erasure.py::test_erase_hands_celery_an_encrypted_address_and_code` build the real Celery message (`celery_messages` fixture) and search headers incl. `argsrepr`/`kwargsrepr`, body and message repr; the secret arguments are `mh1:` envelopes that decrypt to the right value. Started stack: the Redis queue and the append-only file hold none of the known values (TC-017.10).
- [x] The e-mail is still sent with the right link, code and address, also after a retry and with a retired key. Evidence: `tests/workers/test_task_argument_encryption.py` (`test_activation_e_mail_has_the_decrypted_token_in_the_link`, `test_erasure_e_mail_has_the_decrypted_address_and_code`, `test_activation_retry_after_smtp_failure_sends_the_same_link_and_carries_no_token`, `test_erasure_retries_carry_no_decrypted_value`, `test_a_message_queued_under_a_retired_key_is_still_sent`); the commit-check retries of `test_erasure_code_email_gate.py` run with envelopes. Started stack: the sink received the four e-mails with the right link, the code and the erased address.
- [x] An undecryptable argument logs no value and sends nothing. Evidence: `test_activation_with_an_undecryptable_token_sends_nothing` and `test_erasure_with_an_undecryptable_argument_sends_nothing` (plaintext, tampered, unknown key id, not a string; address and code): one ERROR with the id only, no value, no `exc_info`, no send, no retry, no commit check.

## Verification

`cd backend && uv run pytest -q tests/workers tests/identity tests/api`; on a started stack, `infra/log-secrets-check.sh` passes and a search of the Redis queue entry does not find the known token.

## Implementation notes and verification results (2026-12-11)

Files: `backend/app/identity/account_service.py`, `activation.py`, `erasure.py` (encrypt before `.delay`, inside the existing try, so a failure is fail-closed); `backend/app/workers/email_tasks.py` (`_open_argument`, decrypt per attempt, ERROR on failure, `SmtpSendError`); `infra/DEPLOY.md` (drain line); ADD-017 1.7, TS-017 1.6 (TC-017.10, TC-017.11); arc42 sections 05, 06, 08, 11, 12; PRB-074 resolved; PRB-105 created. Tests: new `tests/workers/test_task_argument_encryption.py` (18), call-site tests in `tests/identity/` (3), `test_activation_email_retry_and_failure_logs_hold_no_token`, fixture `celery_messages` in `tests/conftest.py`; existing task tests now pass envelopes.

Call sites scanned (`.delay` and `apply_async` in `backend/app`): only the three above carry a token, code or address. `send_appointment_notification(appointment_id)`, `propagate_session_kill(account_id)` and the beat sweep take identifiers only and stay plain.

Decisions: an undecryptable message is dropped with an ERROR, not retried (a retry cannot make it decryptable); the erasure task raises `SmtpSendError` with the exception class name instead of the SMTP exception whose text carries the address.

Verification: `uv run pytest -q tests/workers tests/identity tests/api` 399 passed; full `uv run pytest -q` 1808 passed, 10 skipped (PRB-104 not hit); `black --check`, `ruff check`, `mypy app` clean. Negative control (the `app/` changes reverted, tests kept): 25 tests of `tests/workers` and `tests/identity` fail, among them every test of the new file except the logging guard `test_activation_email_retry_and_failure_logs_hold_no_token`, which is a regression guard. Started stack (own project `t251chk`, existing `infra-backend` image with the current `backend/app` mounted read-only, throwaway secrets, SMTP sink; removed with `down -v`): see PRB-074 Resolution. `infra/log-secrets-check.sh` on it: 35 passed, 2 failed (step 5, PRB-105, not caused by this task); the retrieval code and the addresses were searched in the logs of all services separately: 0 matches.

## QA review — round 1 (2026-12-11): CHANGES REQUESTED

Verified and confirmed: the three call sites are the only ones carrying a token, code or address (every `.delay`/`apply_async`/`send_task` in `backend/app` checked); decryption per attempt, retry arguments, `SmtpSendError` and the undecryptable path (mutants M1-M4, M7-M9 killed); the retired-key test really decrypts with a retired keyring entry; 25 tests fail with the `app/` change reverted; full suite 1808 passed, 10 skipped; Black, Ruff (check and format) and mypy clean; on a started stack (project `qa251`) the queue and the append-only file held only envelopes and the sink received the four e-mails. Traceability: 0 errors.

Findings to fix:

- **HIGH H-1 — the upgrade drain check passes while an older-version message is still pending, and a committed erasure's code is lost** (`infra/DEPLOY.md:165`). `llen celery` counts only the waiting list. A task waiting for a retry with a countdown (erasure SMTP retries of 60/120/240 s, commit re-checks up to 60 s) is held by the worker and sits in the `unacked` hash. Reproduced on a started stack with the HEAD code: an erasure e-mail retrying after an SMTP failure gave `llen celery` 0 and `hlen unacked` 1, and that entry held the plaintext address and code. Stopping the worker as the line says put it back on the `celery` list. The TASK-251 worker then logged "could not be decrypted; nothing sent" for that dataset and nothing reached the sink. The retrieval code of a committed erasure is never stored, so it is lost for good. The backend also keeps enqueuing while the operator waits. → Rewrite the line: stop `backend` and `celery-beat` first, so nothing new is queued. Wait until both `redis-cli llen celery` and `redis-cli hlen unacked` answer `0` (worst case about 17 minutes: about 10 min of commit re-checks plus the SMTP retries). Only then stop the worker and upgrade. State that a message still pending is dropped, and that a pending erasure code cannot be recovered. Update the "queue is drained" wording in ADD-017, arc42 11 and PRB-074 to match.
- **MEDIUM M-1 — the key-rotation procedure can drop queued messages under the retired key** (`infra/DEPLOY.md:940`, step 6 of "Field-encryption key rotation"). Messages queued before step 4 carry envelopes under the old key id, and erasure retries can stay pending for about 17 minutes. Step 6 removes the old key once `--check` shows no stored value under it. That check covers the database, not the queue, and a message still pending then hits `UnknownKeyError` and is dropped like the case above. The task's premise is that "retired keys keep queued messages readable during a rotation". → Add a precondition to step 6: `llen celery` and `hlen unacked` both answer `0`, or at least 20 minutes have passed since step 4.
- **MEDIUM M-2 — "encryption fails closed, no plaintext fallback" has no test** (`backend/app/identity/erasure.py:131-134`, `account_service.py:107-111`, `activation.py:142-146`). ADD-017 1.7 and the PRB-074 Resolution state this property. A mutant that falls back to `.delay(original_email, raw_code, ...)` when `encrypt` raises passes every test in `tests/workers` and `tests/identity` (128 passed). → Add tests that patch `app.db.crypto.encrypt` to raise. Erasure: `ErasureNotificationUnavailableProblem`, `.delay` not called, sessions not invalidated. Create and resend: `.delay` not called, and one WARNING with the account id only.
- **LOW L-1 — PRB-105 misses the cause and history of the step-5 failure** (`docs/problem-reports/PRB-105-log-secrets-check-step-5-has-no-celery-broker.md`, Investigation). QA ran step 5's snippet verbatim against each revision's code. The enqueue raised `OperationalError` (default app, no broker) at every revision, including `e69aebb` (TASK-202) and `b2e7a1c^`. Up to `b2e7a1c^` the failure was swallowed and the code was still returned. From `b2e7a1c` (TASK-141, CR-006, 2026-11-14, already on `main`) the erasure rolls back, so the step fails. It fails the same way at `1127932`, `68efc6c` and `677bd1b` (the full script at HEAD gives 35 passed, 2 failed, as with TASK-251). So TASK-251 and the other tasks of this branch did not cause it. The 38/0 of 2026-11-08 never exercised the e-mail task, and the script's header comment (`infra/log-secrets-check.sh:251-252`, "The task is really enqueued") has been wrong since TASK-206. → Record the introducing commit, the earlier false pass of the e-mail leg and the wrong header comment in PRB-105, and add a `relates_to` link to TASK-141.

## Round 2 — answers to QA round 1 (2026-12-11)

- **H-1 answered.** `infra/DEPLOY.md` now has "Draining the e-mail queue before an upgrade from a version older than TASK-251": stop `backend` and `celery-beat`; wait, with the worker running, until both `llen celery` and `hlen unacked` answer 0 (worst case about 17 minutes); only then stop the worker and upgrade; a message still pending is dropped and an erasure code cannot be recovered. ADD-017 1.8, arc42 11 and PRB-074 carry the same wording.
- **M-1 answered.** Step 6 of "Field-encryption key rotation" (`infra/DEPLOY.md`) now requires `llen celery` and `hlen unacked` both 0 (or at least 20 minutes since step 4) before the retired key is removed, and says why the `--check` of step 5 does not cover the queue.
- **M-2 answered.** `test_create_with_a_failing_encryption_enqueues_nothing`, `test_resend_with_a_failing_encryption_enqueues_nothing`, `test_erasure_with_a_failing_encryption_fails_closed_and_enqueues_nothing` patch `app.db.crypto.encrypt` to raise: no `.delay`, one WARNING with the account id only (create, resend), `ErasureNotificationUnavailableProblem` with the sessions kept and no audit row (erasure). Mutant check: with a plaintext fallback (`_fb(encrypt, value)` returning the value when `encrypt` raises) at each of the three call sites, all three tests fail; with the real code they pass. TS-017 1.7 TC-017.10 lists them.
- **L-1 answered.** PRB-105 Investigation completed (introduced by `b2e7a1c`, TASK-141; the 2026-11-08 38/0 run passed falsely; the header comment was wrong since TASK-206), `relates_to` TASK-141 added.
- **PRB-105 fixed.** Step 5 of `infra/log-secrets-check.sh` binds the configured Celery app (`celery_app.set_default()`), the comment is corrected, and two checks were added: a positive control that the worker log names `workers.send_erasure_code_email`, and the erased address as a second known value. PRB-105 is `resolved`; CR-012 `resolves` PRB-105 (CR-012 1.2, still `in_progress`).
- **Verification.** Full `uv run pytest -q`: 1811 passed, 10 skipped. Black, `ruff check` and `mypy app` clean (`ruff format --check` lists four files not touched by this task). Started stack (own project `t251chk`, existing `infra-backend` image with `backend/app` mounted read-only, throwaway secrets, SMTP sink): `infra/log-secrets-check.sh` 40 passed, 0 failed; the retrieval code taken from the sink matched 0 lines in the logs of all services and in the append-only file; `llen celery` and `hlen unacked` were 0 after delivery; project removed with `down -v`.
- The three `unacked` and 17-minute figures are QA's; the DEPLOY.md procedure was not run end to end by the developer.

## QA review — round 2 (2026-12-11): APPROVED

- **H-1 fixed.** QA ran the new DEPLOY.md drain procedure end to end on its own started stack (project `qa251`).
  - Setup: HEAD `677bd1b` code, SMTP down, an erasure e-mail retrying (`llen celery` 0, `hlen unacked` 1).
  - Step 1 stopped `backend` and `celery-beat`. Step 2 kept the operator waiting while `hlen unacked` was 1 (polled every 10 s).
  - With SMTP restored, the 60 s retry delivered the e-mail to the right address with the code. Only then did both counters reach 0.
  - Step 3 stopped the worker (both counters still 0). The TASK-251 code then started with no queued message and no ERROR.
- **M-1 fixed.** Step 6 of the key rotation now requires both counters at 0, or 20 minutes since step 4.
- **M-2 fixed.** Plaintext-fallback mutants at the erasure, create and resend call sites are each caught by the new test. So are mutants that add `exc_info` to the erasure WARNING or invalidate sessions before the enqueue. Re-enabling the module logger hides nothing: only `db-migrate` runs Alembic's `fileConfig` (`entrypoint.sh`); the API and worker processes never do. It only removes a test-order dependency.
- **L-1 / PRB-105 fixed.** `infra/log-secrets-check.sh` on QA's stack gave 40 passed, 0 failed. The worker received and ran the erasure task, and the sink got the e-mail. With a mutant worker that logs the code, the run gives `[FAIL] the retrieval code ...: 1 matching line(s): celery-worker=1`.
- Full suite 1811 passed, 10 skipped. Black, Ruff (check and format) on the changed files and mypy all clean. Traceability: 0 errors; the 34 warnings are approved records linking to records still `in_review` for the human.

Carried, not blocking:

- **MEDIUM — the new step-6 positive control cannot fail** (`infra/log-secrets-check.sh`, `TASK_RAN=$(grep -cF 'workers.send_erasure_code_email' ...)`).
  - The worker's start-up banner lists `. workers.send_erasure_code_email`, so the count is at least 1 even if the task never ran.
  - QA showed this on a fresh worker that was stopped before the run: 40 passed, 0 failed while the message was still waiting in Redis (`llen celery` 1).
  - PRB-105's Resolution ("so the step cannot pass without the task running") overstates the control.
  - → Count only task-run lines, e.g. `grep -cE 'Task workers\.send_erasure_code_email\[[^]]+\] succeeded'`, and correct the sentence in PRB-105.
- **LOW — the step-5 comment overstates what `set_default()` adds.** Importing `app.workers.celery_app` already makes the configured app current in the importing (main) thread. A run with only the import also enqueued and passed. The comment's "without it `.delay()` resolves Celery's built-in app" applies to the original snippet, which had no import. → Reword when the control is fixed.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
- 1.1 (2026-12-11) — Built. Criteria ticked with evidence; `in_review`.
- 1.2 (2026-12-11) — QA review round 1: CHANGES REQUESTED (H-1, M-1, M-2, L-1 above); `draft`.
- 1.3 (2026-12-11) — Round 2: H-1, M-1, M-2, L-1 and PRB-105 answered (section above); `in_review`.
- 1.4 (2026-12-11) — QA review round 2: APPROVED (`in_review` to `approved`); one MEDIUM and one LOW carried (section above).
