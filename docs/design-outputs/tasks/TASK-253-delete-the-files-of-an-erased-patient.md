---
id: "TASK-253"
type: task
title: "Delete the files of an erased patient and refuse late writes"
status: approved
version: "1.5"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-12"
links:
  - target: "SR-024"
    relation: implements
  - target: "SR-043"
    relation: implements
  - target: "RISK-008"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-116"
    relation: relates_to
  - target: "SR-040"
    relation: relates_to
  - target: "ADD-008"
    relation: relates_to
  - target: "TS-004"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "object-store", "control:design"]
---

# TASK-253 — Delete the files of an erased patient and refuse late writes

- **Software item / unit:** SI-IDENTITY, SI-CLINICAL, SI-ATTACH, SI-PERSIST object storage
- **Implements:** SR-024 AC 9 (files); SR-043 AC 1; keeps SR-040 AC 3
- **Mitigates:** RISK-008
- **Depends on:** TASK-116
- **Size:** M (5 files)

## Objective

Remove the files listed by TASK-116 from the object store, retry until it works, and prevent new clinical data for an erased patient.

## Implementation detail

- The **backend** process deletes the files (ADR-0027): a periodic loop started in the lifespan (every 10 minutes and at start-up); the erasure response only wakes it (QA M-2), so no pass runs in a request thread. The worker must not do it: SR-040 AC 3 keeps the worker off the object-store network.
- Each pending row is taken `FOR UPDATE SKIP LOCKED`, so several processes do not collide; the row is removed only after the store confirms. A missing object counts as deleted.
- `ObjectStorageClient.delete_object` swallows errors: add a variant that raises; its current callers keep today's behaviour.
- Log failures with the pending row's id and a count. Never log the storage key: it contains the patient id and the file name.
- Creating an entry or uploading a file takes the patient's account row `FOR KEY SHARE` before writing and is refused when the account is DELETED. A doctor's consent survives the erasure, so without this an erased patient can receive new clinical data (TASK-116 QA H-1: a doctor with an active grant created an entry and uploaded a file for an erased patient).
- An appointment notification must not be written for a DELETED account (TASK-116 QA L-6): `send_appointment_notification` (`app/workers/email_tasks.py`) skips the insert when the patient or the doctor account is DELETED, checked after the insert's lock on the account row, since the insert waits for a running erasure and would otherwise store the patient's first name after the erasure deleted the notifications.

## Files likely touched

- `backend/app/core/object_storage.py`, a small module for the drain, `backend/app/main.py`
- `backend/app/clinical/` service, `backend/app/attachments/service.py`
- `backend/tests/`; arc42 6.7, TS-004

## Acceptance criteria

- [x] After an erasure with the real store, the patient's objects are gone and another patient's remain. *Evidence:* `tests/integration/test_object_store_erasure.py::test_after_an_erasure_through_the_api_the_patients_objects_are_gone` and `::test_the_drain_deletes_the_patients_objects_and_leaves_another_patients` against a real SeaweedFS 4.51 (the CI image, started by hand on a throwaway key); `tests/api/test_erasure_file_deletion.py::test_after_an_erasure_the_patients_objects_are_gone_and_the_others_remain` (fake store). A started stack (own Compose project, real store): erasing a patient with two files left 0 pending rows and 0 of its objects, the other patients' objects stayed.
- [x] With the store down the erasure still succeeds, a failure is logged without personal data, and the files are deleted once the store returns, also after a backend restart. *Evidence:* `test_with_the_store_down_the_erasure_succeeds_and_logs_no_personal_data`, `test_the_files_are_deleted_once_the_store_returns_also_after_a_restart`, `test_a_down_store_keeps_every_row_and_the_pass_stops_after_three_failures` (fake store); `test_an_unreachable_store_keeps_the_rows_logs_no_key_and_is_retried` (real client against a closed port: botocore's error text holds the key, the log holds the row id and `EndpointConnectionError`). Started stack: object store stopped, erasure answered 200, 2 pending rows, two WARNINGs with row ids and no key; store started and backend restarted: 0 pending rows, objects gone.
- [x] Nothing is deleted from the store when the erasure rolls back. *Evidence:* `test_a_rolled_back_erasure_deletes_nothing_from_the_store` (the e-mail cannot be queued: 503, no delete call, no pending row) and `test_a_pass_while_an_erasure_is_uncommitted_sees_none_of_its_keys` (a pass during an open transaction and after its rollback deletes none of its keys). Fake store.
- [x] Two processes draining at once delete each object once, without error. *Evidence:* `test_two_passes_at_once_delete_each_object_once_without_error` (two threads, two connections, 10 rows, slow store: each key once, no failure, both took part) and `test_a_row_another_process_holds_is_skipped_not_waited_for`. Fake store, real PostgreSQL. Every gunicorn worker runs the loop (one by default); `SKIP LOCKED` makes that safe.
- [x] An entry or upload for an erased patient is refused; one committed before the lock is included in the erasure. *Evidence:* `test_an_entry_for_an_erased_patient_is_refused`, `test_an_entry_that_waits_for_a_running_erasure_is_refused_when_it_commits`, `test_an_upload_refused_after_the_erasure_leaves_no_object` (no `put_object`), `test_an_entry_and_a_file_committed_before_the_erasures_lock_are_included`. Refusal is 404 `not-found` ("Patient ... not found"), as for a patient that does not exist; no OpenAPI change (the export is identical to `backend/openapi/openapi.json`). Started stack: a doctor's entry for an erased patient answered 404.
- [x] An appointment notification for a DELETED patient or doctor is not stored, also when the task's insert was waiting on the erasure's lock. *Evidence:* `test_no_notification_is_stored_for_an_already_erased_account[patient|doctor]` and `test_no_notification_is_stored_when_the_insert_waited_for_the_erasure[patient|doctor]` (the task is seen waiting in `pg_stat_activity`, the erasure commits, nothing is stored and no e-mail is sent), `test_a_notification_for_two_live_accounts_is_still_stored`.
- [x] The worker still cannot reach the object store (smoke test). *Evidence:* `infra/smoke-test.sh` on a started scratch stack (Compose project `t253smoke`, the `infra-backend` image with the working tree's `backend/app` mounted): 83 passed, 0 failed, including "celery-worker cannot reach object-store:8333". The deletion runs in the backend only; no worker code or network changed.

## Verification

`cd backend && uv run pytest -q tests/identity tests/attachments tests/clinical tests/integration`; `infra/smoke-test.sh` on a started stack.

### Verification results (Developer, 2026-12-12)

Full backend suite with coverage: 1880 passed, 13 skipped (the `object_store` tests, run by hand against a real SeaweedFS: 13 passed), coverage 95.7 %, `app/identity/object_deletion.py` 100 %. `modules/dicom_viewer/tests`: 91 passed. `infra/tests`: 189 OK. `check_image_pins.py`: exit 0. Black, Ruff, mypy, `uv lock --check`: clean. The OpenAPI export is unchanged, so no frontend types or tests are affected.

Negative controls (each mutant applied to a scratch copy of `backend/`, never the working tree; the named test fails, the unmutated tree passes):

| Mutant | Fails |
|---|---|
| the account lock takes no row lock | `test_an_entry_that_waits_for_a_running_erasure_is_refused_when_it_commits` |
| the lock ignores DELETED | `test_an_entry_for_an_erased_patient_is_refused` |
| the upload checks after the store write | `test_an_upload_refused_after_the_erasure_leaves_no_object` |
| drain without `SKIP LOCKED` | `test_a_row_another_process_holds_is_skipped_not_waited_for` |
| drain without any row lock | `test_two_passes_at_once_delete_each_object_once_without_error` |
| the erasure deletes the files before the commit | `test_a_rolled_back_erasure_deletes_nothing_from_the_store` |
| the row is removed when the delete failed | `test_with_the_store_down_the_erasure_succeeds_and_logs_no_personal_data` |
| the log carries the exception text | the same test |
| the notification task reads the accounts without the lock and status check | `test_no_notification_is_stored_when_the_insert_waited_for_the_erasure` |
| the lifespan runs the first pass inline | `test_start_up_and_shutdown_do_not_wait_for_a_store_that_hangs` |
| no background task in the router | `test_after_an_erasure_the_patients_objects_are_gone_and_the_others_remain` |
| the loop ends on a failing pass | `test_a_failing_pass_does_not_end_the_loop` |
| the loop does not wake on stop | `test_a_long_interval_does_not_delay_shutdown` |

Design notes (corrected in round 2). The passes run only in the lifespan's loop task, one at a time per process; the erasure response calls `request_drain`, which only wakes the loop, so no request thread, request-pool connection or row lock waits on the store. A pass uses the independent connection pool (ADR-0016), one connection at a time, and runs in `asyncio.to_thread`, not in the request thread limiter. The store client has a 5 s connect and a 10 s read timeout and one retry (botocore's defaults are 60 s and several calls). Logs never carry the key or exception text. Open points from round 1, answered below.

## QA review — round 1 (2026-12-12): CHANGES REQUESTED

Confirmed: the full backend suite with coverage (1880 passed, 13 skipped, 95.74 %), the dicom_viewer tests (91), `infra/tests` (189), `check_image_pins.py`, Black, Ruff check, mypy, `uv lock --check` and the OpenAPI export (no diff). The `object_store` tests pass against a real SeaweedFS 4.51 started by digest: 13 passed, not the 12 the evidence states. A QA probe on the real store showed that a rolled-back erasure (503) keeps every object, also after a later pass. The same erasure, once it commits, deletes only the patient's objects. QA mutants, each on a fresh copy of the working tree, were all killed: the erasure deletes files before the commit; a row is removed when its delete failed; the notification reads the accounts without a lock; a failed row is not excluded from the rest of the pass; the lock ignores DELETED. The traceability check of the scope (23 records) found no errors. The W5 warnings are expected while ADD-008 and TS-004 are `in_review`.

Findings to fix:

- **[HIGH] H-1 `ruff format --check` fails on a new file.** It fails at `backend/app/identity/object_deletion.py:70-72`, where the `attempted` annotation's trailing comment makes Black and Ruff wrap the line differently. Fix: put the comment on its own line above `attempted: list[uuid.UUID] = []`.
- **[MEDIUM] M-1 Three keys the store always refuses block every other patient's files.** The cause is at `object_deletion.py:80-84` and `:101`. The claim has no `ORDER BY`, so the failed rows come first in every pass, and three failures end the pass. A QA probe added 3 failing keys and then 2 good keys, and ran 10 passes: 30 delete calls, all on the failing keys, and both good files were never deleted. This breaks SR-024 AC 9 ("deleted by a later retry") and ADR-0027 ("always ends with the files deleted") for other patients. Fix:
  - Claim the rows in an order that sends a failed row to the back. Either `.order_by(func.random())`, or a `next_attempt_at` or `attempts` column ordered ascending.
  - Optionally end a pass early only on connection-class errors.
  - Add a test that runs several passes with 3 refused keys and 1 good key, and expects the good key to be deleted.
- **[MEDIUM] M-2 The deletion after the response runs in the request thread limiter, with no limit on how many run at once, and with botocore's default timeouts.** The task is added at `backend/app/api/routers/lifecycle.py:112`. Starlette runs a sync background task through `run_in_threadpool`, which is anyio's default limiter (`API_THREADPOOL_SIZE`). A QA probe saw it run on an "AnyIO worker thread". Each erasure starts its own pass, and each pass holds one request thread, one connection from the independent pool (5 + 5) and one row lock, for as long as the store call lasts. That call can take 5 attempts of 60 s per row (botocore 1.43 defaults: legacy retry mode, `DEFAULT_TIMEOUT = 60`), so a blackholed store holds them for up to about 15 minutes per pass. Meanwhile requests need that pool for FAILURE and AUTHZ_ALLOWED rows (ADR-0016 amendment, TASK-250). This contradicts `object_deletion.py:14-17`, arc42 section 8 ("does not compete with requests") and this task's design note. Fix:
  - Make the background task only wake the lifespan loop (for example, an `asyncio.Event` the loop waits on alongside `stop`), or make it async and run `asyncio.to_thread` under a per-process guard that skips when a pass is already running.
  - Give the deletion client a bounded botocore `Config`, for example `connect_timeout=5`, `read_timeout=10` and `retries={"max_attempts": 2}`.
  - Correct the documents.
- **[MEDIUM] M-3 An erasure now waits for the appointment e-mail of the account's doctor, and indefinitely when SMTP stalls.** The locks are taken at `backend/app/workers/email_tasks.py:321-322` and held through `_send_smtp` (`:366`) until the commit (`:377`). Nothing bounds that wait:
  - `_erase` takes `FOR UPDATE` without a `lock_timeout`.
  - `smtplib.SMTP` has no timeout (`:84`, `:90`, `:97`). A QA probe stayed blocked for more than 15 s on a listener that never sends a banner.
  - There is no Celery time limit.

  A QA probe slowed the SMTP send to 3 s. Erasing the doctor took 0.09 s at HEAD and 3.10 s with this change (new). Erasing the patient took 3.12 s before and 3.13 s after: that half already existed through the insert's FK lock. Behind the reverse proxy (default `proxy_read_timeout` 60 s) a stalled send makes the client receive 504 for an erasure that commits later. The erasure also holds a request thread and a request-pool connection the whole time. Fix:
  - Lock, check the status and insert the QUEUED row, then commit before `_send_smtp`, so the locks are released.
  - Send the e-mail, then update the status in a short second transaction (no row if an erasure deleted it).
  - Add a test: with the send slowed, erasing the doctor or the patient does not wait for it.
  - Raise a PRB for the missing SMTP timeout (pre-existing).
- **[LOW] L-1 A doctor's roster still lists the erased patient (blank name), and creating an entry for that patient answers 404 "Patient <id> not found."** QA probe: `GET /api/v1/clinical-entries/patients` returns the erased id with null names. The roster query is `consent_repo.py:35-46` and existed before this change (D-2 keeps the consents). The 404 itself is right and needs no OpenAPI change. The roster makes it misleading. Recommend a PRB: `list_patients_for_doctor` should leave out DELETED accounts.
- **[LOW] L-2 `ClinicalDataService._account_repo` (`backend/app/clinical/service.py:30`) is no longer used** after `create_entry` moved to `lock_patient_for_write`. Remove it, or record why it stays.
- **[LOW] L-3 `backend/tests/api/test_erasure_file_deletion.py:656` keeps unused imports alive with `_ = Iterator, Appointment`.** Remove the imports and the line.
- **[LOW] L-4 "Shutdown does not wait for a store that hangs" holds for the lifespan, not for the process.** With the grace at 1 s and a pass stuck for 12 s, `stop_drain_loop` returned after 1.0 s, but `asyncio.run` returned only after 12.0 s, because the default executor joins the thread. Gunicorn or Docker kill bounds this in deployment. Fix it through M-2's timeouts, and narrow the TS-004 fault-handling line (`:62`).
- **[LOW] L-5 The evidence says "12 passed" for the `object_store` tests; there are 13.**
- **[LOW] L-6 ADD-012 lists `U-ATT-Upload`'s refusals but not the new refusal of an erased patient.** ADD-011 (`U-CLIN-EntryCrud`) and ADD-017 (`U-WK-Email`) are one-line units whose narrative is arc42 section 5, which is updated. They need no change for traceability. A one-clause update of ADD-012 (and optionally ADD-011) is recommended, for the human to approve.

### Developer answers — round 2 (2026-12-12)

- **H-1** `ruff format --check` of the new file: the comment is on its own line above `attempted`; `ruff format --check` on every changed and new Python file: 21 files already formatted.
- **M-1** Migration 0014 adds `pending_object_deletion.attempts` (integer, not null, default 0; upgrade and downgrade tested on a populated table; the head is 0014, the ORM agrees with it). The claim orders by `attempts`, then `created_at`; a failed delete adds one in its own commit. Tests: `test_refused_keys_do_not_starve_a_good_file_over_several_passes` (3 refused keys and 1 good key: the good file is deleted by the second pass), `test_a_failed_row_is_claimed_after_the_rows_that_have_not_failed` (the failed row is first on disk and by age; only the order puts the other first), `test_upgrade_and_downgrade_0014_on_a_populated_table`.
- **M-2** `DELETE /accounts/{id}` now calls `request_drain` after its response, which wakes the lifespan loop with `call_soon_threadsafe`; the passes run only there, one at a time per process. `_default_store` builds the client with `connect_timeout=5`, `read_timeout=10` and one retry. The module docstring, arc42 sections 5, 6.7, 8.9 and 11, ADD-008 (1.8) and the design note above are corrected. Tests: `test_the_erasure_request_runs_no_pass_and_only_wakes_the_loop` (not called for a rolled-back erasure), `test_request_drain_wakes_the_loop_from_another_thread`, `test_request_drain_without_a_loop_does_nothing`, `test_a_burst_of_requests_never_runs_two_passes_at_once` (five wake-ups during a pass give one more pass, never two at once), `test_the_deletion_client_has_short_timeouts_and_few_retries`. The tests that need the files deleted after a response now start the loop in a thread (`DrainLoopThread`), as the lifespan does.
- **M-3** The task commits its QUEUED row (after the DELETED check, under the locks) before it sends, then updates the status in a second short transaction, which finds no row when an erasure deleted it. Tests: `test_a_slow_send_does_not_hold_up_the_erasure_of_either_account[patient|doctor]` (the send blocked; the erasure finishes; the task ends without error and leaves no row), `test_the_notification_status_is_updated_after_the_send`. PRB-107 (no SMTP timeout, no Celery time limit; `major`) raised and left open.
- **L-1** PRB-108 raised (`minor`, open); not fixed here.
- **L-2** `ClinicalDataService` no longer takes an account repository (`app/api/deps.py`, `app/api/routers/clinical.py` and the unit test updated).
- **L-3** The `_ = Iterator, Appointment` line and the unused imports are removed.
- **L-4** The claim of TS-004 is narrowed: the lifespan returns from shutdown after its 10 s grace, and a call stuck in the store is bounded by the client's timeouts (the interpreter joins that thread).
- **L-5** The evidence says 13.
- **L-6** Left as is, for the human (ADD-012).

Negative controls of round 2 (scratch copy of `backend/`, never the working tree; each fails the named test): the claim without `ORDER BY` fails `test_a_failed_row_is_claimed_after_the_rows_that_have_not_failed`; the failed row's `attempts` not raised fails `test_refused_keys_do_not_starve_a_good_file_over_several_passes`; the router running the pass itself fails `test_the_erasure_request_runs_no_pass_and_only_wakes_the_loop`; `request_drain` doing nothing fails `test_request_drain_wakes_the_loop_from_another_thread`; `request_drain` running a pass in the caller fails `test_a_burst_of_requests_never_runs_two_passes_at_once`; an unbounded client fails `test_the_deletion_client_has_short_timeouts_and_few_retries`; the commit after the send fails `test_a_slow_send_does_not_hold_up_the_erasure_of_either_account`; a column without a default fails `test_upgrade_and_downgrade_0014_on_a_populated_table`.

## QA review — round 2 (2026-12-12): APPROVED

Each fix was checked against `git diff` and a scratch copy refreshed from the working tree.

- **H-1:** `ruff format --check` on the 21 changed and new Python files: all formatted.
- **M-1:** migration 0014 is correct (`attempts` integer, not null, server default 0). The claim orders by `attempts`, then `created_at`, and the increment commits separately while the row is still locked. The QA starvation probe added 3 refused keys, then 2 good ones, and ran 5 passes. The per-pass results were (0,3), (2,3), (0,3), (0,3), (0,3): both good files were deleted in pass 2.
- **M-2:**
  - The request's background task is now only `request_drain`. It runs `call_soon_threadsafe` on an anyio worker thread for microseconds, and does no pass and no database or store call. A QA spy confirmed no pass runs in the request.
  - Passes run only in the loop task, one at a time per process. A wake-up during a pass gives exactly one more pass. `wake.clear()` runs on the loop thread with no await in between, so no wake-up is lost.
  - `_default_store` is the only store client the drain builds: connect 5 s, read 10 s, `total_max_attempts` 2.
  - QA probe against a listener that never answers, with the real bounded client and 4 rows: the pass ended after 63 s with 3 failed rows and 6 TCP connections (2 attempts per row), and 0 independent-pool connections checked out afterwards. No request thread was involved.
  - `DrainLoopThread` registers its wake-up before `__enter__` returns. The developer's N4 mutant (`request_drain` does nothing) also fails the end-to-end test, so the start-up pass does not hide the wake-up.
- **M-3:** the QUEUED row commits under the locks before the send, and the status update is a second short transaction. QA slow-send probe (3 s): erasing the patient took 0.11 s and the doctor 0.10 s (round 1: 3.1 s). The task ended without error and left no row, because the erasure deleted it in between.
- **L-1 to L-5:** fixed, or raised as PRB-108 and PRB-107. PRB-107 (`major`) and PRB-108 (`minor`) are open, with observation, impact, investigation, safety evaluation and resolution sections. Their criticalities are reasonable for the human to confirm.

Runs:

| Check | Result |
|---|---|
| Backend pytest with coverage | 1891 passed, 13 skipped, 95.78 %; `object_deletion.py` 100 % |
| `modules/dicom_viewer/tests` | 91 passed |
| `infra/tests` | 189 OK |
| `check_image_pins.py` | exit 0 |
| Black, Ruff check, mypy, `uv lock --check` | clean |
| OpenAPI export | no diff |
| `object_store` tests on SeaweedFS 4.51 (by digest) | 13 passed |
| QA real-store probe | a rolled-back erasure keeps all 6 objects; the next erasure with the loop running deletes only the patient's |
| Traceability, 25 records | no errors; W5 only, from ADD-008 being `in_review` |

QA mutants, on fresh copies of the working tree, were all killed; the unmutated `test_erasure_file_deletion.py` passed 36 of 36:

| Mutant | Failed |
|---|---|
| N1, no `ORDER BY` | 1 test |
| N2, attempts not raised | 1 test |
| N3, the router runs the pass | 1 test |
| N4, `request_drain` does nothing | 2 tests |
| N6, unbounded retries | 1 test |
| N7, commit after the send | 2 tests |

Not blocking:

- `test_request_drain_wakes_the_loop_from_another_thread` and `test_a_burst_of_requests_never_runs_two_passes_at_once` rely on fixed sleeps of 0.2 s and 0.3 s. They could flake on a heavily loaded runner.
- PRB-107's safety evaluation could name RISK-008, since the retrieval code may not be delivered.
- ADD-012 (L-6) is left to the human.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
- 1.1 (2026-12-12) — From the TASK-116 QA review (round 1): H-1 (consent still allows writes after an erasure) stays here as planned and its probe is recorded in the detail; L-6 (notification insert for a DELETED account) added to the detail and the acceptance criteria. Still `draft`.
- 1.2 (2026-12-12) — Build stage (Developer): implemented; criteria ticked with evidence; `in_review`.
- 1.3 (2026-12-12) — QA review round 1: CHANGES REQUESTED (H-1, M-1 to M-3, L-1 to L-6 above); `draft`.
- 1.4 (2026-12-12) — Developer answers to QA round 1 (H-1, M-1 to M-3, L-1 to L-5; L-6 left for the human); PRB-107 and PRB-108 raised; `in_review`.
- 1.5 (2026-12-12) — QA review round 2: APPROVED; `approved`.
