---
id: TS-004
type: test-specification
title: Personal data erasure and retention verification
status: approved
version: "1.6"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-12"
links:
  - target: SR-024
    relation: verifies
tags:
  - level:unit
  - class:B
---

# TS-004 — Personal data erasure and retention verification

## Scope

Software requirements covered: SR-024.
Software items under test: SI-IDENTITY, SI-WORKER, SI-PERSIST.
Levels: unit, integration.

## Preconditions and environment

Build: branch `doc/agentic-os-migration`, commit `40401a1`. Backend Python 3.12 with the
dependencies locked in `backend/uv.lock`; frontend Node 24 LTS (build stage node:24.22.2-trixie-slim; CI node-version 24) with `frontend/package-lock.json`.
Unit and service tests run with no external services (in-memory repositories; frozen clock for deadlines). Tests marked *real DB* require a
PostgreSQL 16 container through testcontainers and therefore a working Docker daemon; so do TC-004.8 to TC-004.12.
Exact SOUP versions: the `soup` records in [`../../soup/`](../../soup/).

## Test cases

| ID | Verifies | Automated test reference | Expected result | Pass criteria |
|---|---|---|---|---|
| TC-004.1 | SR-024 | `backend/tests/identity/test_erasure.py` | Deletion anonymizes the account | No identifying field survives |
| TC-004.2 | SR-024 | `backend/tests/api/test_anonymized_retrieve.py` | Retrieval with the correct code works before the deadline and is refused after it | Only the salted hash of the code is stored |
| TC-004.3 | SR-024 AC 4 | `backend/tests/workers/test_retention_erase.py` | The scheduled job erases datasets past the five-year deadline | Erasure recorded; datasets before the deadline untouched |
| TC-004.4 | SR-024 AC 6 | `backend/tests/identity/test_erasure.py`: `test_erasure_enqueue_failure_raises_retryable_problem_and_keeps_sessions`; `backend/tests/api/test_erasure_rollback.py`: `test_erasure_enqueue_failure_rolls_back_and_returns_503` (control: `test_erasure_with_a_working_broker_commits_before_the_response`); `backend/tests/workers/test_celery_results.py::test_enqueue_with_unreachable_redis_raises` | With the broker raising, `DELETE /accounts/{id}` answers 503 `application/problem+json`, type `erasure-notification-unavailable`, with `Retry-After`; the account row, its PII and password hash, its sessions are unchanged; no anonymized dataset and no `ACCOUNT_DELETED` / `DATA_ANONYMIZED` audit row exists; the request transaction (`DbSession`, `scope="function"`, ADR-0023) rolled back before the response started. Converse case (enqueued, then the commit fails): no e-mail is sent for an erasure that did not commit (TC-004.6; PRB-083) | Both tests pass; moving the enqueue after `invalidate_all`, or swallowing the failure, fails them (negative control, TASK-141 "Verification results") |
| TC-004.5 | SR-024 AC 5 | `backend/tests/workers/test_retention_tasks.py`: `test_sweep_failing_dataset_closes_every_session`, `test_sweep_retries_at_most_three_times_then_logs_count`, `test_sweep_dataset_failing_once_then_succeeding_is_erased`, `test_sweep_never_deletes_before_deadline_across_retries`; `backend/tests/workers/test_retention_erase.py::test_erase_per_dataset_failure_isolation` | A dataset whose delete raises is rolled back alone; sessions opened = sessions closed; later datasets are erased; the task runs once and retries 3 times (4 runs) and then logs the failed count; a dataset that fails once is erased by the retry; a dataset whose deadline is in the future is never deleted, in any run | All listed tests pass |
| TC-004.6 | SR-024 AC 6 | `backend/tests/workers/test_erasure_code_email_gate.py`: `test_sends_when_the_dataset_is_committed`, `test_rechecks_until_the_dataset_is_committed`, `test_drops_the_e_mail_when_the_erasure_never_commits`, `test_sends_when_the_commit_cannot_be_confirmed`, `test_smtp_retry_budget_unchanged_after_commit_checks`, `test_commit_check_session_closed_on_every_path`, `test_gate_does_not_see_an_uncommitted_erasure` (real DB); `backend/tests/identity/test_erasure.py::test_erase_enqueues_email_with_pre_erasure_address` (the task receives the dataset id) | The retrieval-code e-mail is sent only when the erasure's `anonymized_dataset` row is visible to the worker's own session: present on the first check, one send and no retry; absent, `self.retry` with countdowns 2, 4, 8, 16, 32 s then 60 s (14 re-checks, about 10 minutes) and `commit_checks` counted apart from the 3 SMTP retries (60, 120, 240 s); absent at the last check, no send, one WARNING naming only the dataset id, the task returns; the check raising at every attempt, the e-mail is sent after the last re-check with a WARNING; every check session is closed; on PostgreSQL an open erasure transaction with its dataset flushed is reported absent and, after the commit, present | All listed tests pass. Negative control: sending without the check fails `test_drops_the_e_mail_when_the_erasure_never_commits` and 8 more of the gate tests (TASK-228 "Verification results") |
| TC-004.7 | SR-024 AC 3, AC 5 | `backend/tests/workers/test_retention_lock.py` (real DB): `test_second_sweep_waits_and_writes_no_audit_row`, `test_second_sweep_erases_after_the_first_rolls_back`, `test_locked_select_rechecks_the_deadline`; the TC-004.3 and TC-004.5 tests unchanged in assertions (their fake session answers `execute` for the locked select) | A sweep that reaches a dataset another sweep has deleted but not committed waits on the row lock (seen as `wait_event_type = 'Lock'` in `pg_stat_activity`); when the other commits, it finds no row: `erased == 0`, `failed == 0`, one `ANONYMIZED_DATASET_ERASED` row for the dataset; when the other rolls back, it erases the dataset and writes exactly one row; the statement is `FOR UPDATE` without `SKIP LOCKED` and carries the deadline, so a dataset not yet due is not returned | All listed tests pass. Negative control: removing `.with_for_update()` fails `test_second_sweep_waits_and_writes_no_audit_row` and `test_locked_select_rechecks_the_deadline` (TASK-228 "Verification results") |
| TC-004.8 | SR-024 AC 7 | `backend/tests/api/test_erasure_rekeying.py`: `test_retrieval_returns_every_entry_in_full_by_month_with_files_removed`, `test_a_patient_without_entries_gets_an_empty_list`, `test_the_month_is_taken_in_utc` (real DB, full request, retrieval through the API) | Retrieving with the code returns every entry in `occurred_at` order with its full text and its `YYYY-MM`, and per file only content type, size and `removed: true` | All listed tests pass. Negative control: storing no entries fails six of them (TASK-116 "Verification results", mutation table) |
| TC-004.9 | SR-024 AC 8, SR-022 AC 2 | `backend/tests/api/test_erasure_rekeying.py`: `test_nothing_that_identifies_the_patient_or_the_doctor_is_stored_or_returned`, `test_the_stored_column_is_ciphertext_in_sql`, `test_a_name_in_the_free_text_is_kept`, `test_only_the_media_type_of_a_content_type_is_kept`; `backend/tests/db/test_erasure_rekeying_db.py`: `test_listing_the_datasets_does_not_decrypt_the_clinical_entries` | The whole stored row (ciphertext column, its decrypted JSON, the plain JSONB payload) and the API response, searched case-insensitively for every value of the fixture's needle table (the patient's and doctor's names, e-mail addresses, birth date in four formats, times of day, ids, appointment and notification ids, a name in the parameters of a file's content type, the `fhir_extensions` value, entry and attachment ids, file names, storage keys, full dates in five formats, DICOM name, id, UID, institution and attribute name, checksum), contain none; the column is an `mh1` envelope. The entries' free text is the stated exception: the fixture keeps names out of it, and one test shows a name typed into the text is kept verbatim | All listed tests pass |
| TC-004.10 | SR-024 AC 9 | `backend/tests/api/test_erasure_rekeying.py`: `test_after_the_erasure_the_originals_are_gone_and_only_the_patients_rows`, `test_other_account_types_lose_notifications_and_password_history_only`, `test_a_second_erasure_of_the_same_account_is_refused`, `test_service_refuses_an_account_already_erased`, `test_an_entry_cannot_be_added_between_the_read_and_the_delete` (the erasure paused after reading the entries; an insert from another connection waits on the account row and times out), `test_two_concurrent_erasures_give_one_dataset_and_one_e_mail` (the second request is seen waiting on the lock in `pg_stat_activity`; 200 and 404, one dataset, one `.delay`) (real DB); `backend/tests/db/test_erasure_rekeying_db.py`: `test_the_lock_holds_back_a_new_entry_for_the_patient_until_the_transaction_ends` | No entry or attachment of the patient remains; the pending table gains exactly the patient's storage keys and keeps older rows; another patient's entries, files and notifications (also with the same doctor), the doctors' accounts and appointments, other accounts' password history are unchanged; a doctor's or sysadmin's erasure touches no entry, attachment or pending row and removes its notifications and password history; while the erasure holds the account row an insert of an entry for the patient waits | All listed tests pass |
| TC-004.11 | SR-024 AC 9 | `backend/tests/api/test_erasure_rekeying.py`: `test_a_failure_at_any_step_changes_nothing` (9 points: after reading the entries, adding the dataset, recording the keys, deleting the rows, deleting the notifications, deleting the password history, each of the two audit rows, ending the sessions), `test_a_failure_to_enqueue_the_e_mail_changes_nothing`, `test_a_failure_of_the_commit_changes_nothing` (real DB, full request) | At every point, after the step ran, the response is 5xx (503 for the enqueue) and every database row of every table involved equals its snapshot from before the request (the Redis sessions are not a database row: after a failure of the end-sessions step or of the commit they are gone, and the user must sign in again), with no dataset, pending row or erasure audit row | All listed tests pass. Negative controls: dropping the row delete, the key record, the notification delete or the password-history delete, rekeying every account type, removing the already-erased refusal, or ending the sessions before the enqueue each fail the tests that name it (TASK-116 "Verification results", mutation table) |
| TC-004.12 | SR-022 AC 2, AC 8; SR-034 AC 5 | `backend/tests/db/test_erasure_rekeying_db.py`: `test_a_value_written_under_the_old_key_reads_after_the_rotation`, `test_upgrade_and_downgrade_0013_on_a_populated_database`, `test_the_orm_and_the_migrations_agree_at_head`, `test_the_runtime_role_can_use_the_new_table_and_column`; `backend/tests/db/test_reencrypt.py::test_discovery_finds_every_encrypted_string_column_of_the_models` | `anonymized_dataset.clinical_entries` is found and converted by `python -m app.db.reencrypt` and reads after the old key is retired; migration 0013 upgrades and downgrades on a populated database and the ORM agrees with it at head; the runtime role, granted by `app.db.roles`, can insert, select, update and delete on the new table and column | All listed tests pass |

## Acceptance criteria (class B unit level, §5.5.3)

- Boundary: retrieval exactly at the deadline, one second before and one second after.
- Fault handling: a failure mid-sweep must not leave a partially erased dataset or leak a session (TC-004.5).
- Fault handling: an erasure whose code e-mail cannot be enqueued is rolled back as a whole and reports a retryable error (TC-004.4).
- Fault handling: the code e-mail of an erasure that did not commit is not sent, and the code of a committed erasure is never dropped on an unknown state (TC-004.6).
- Concurrency: two overlapping sweeps erase a dataset once and write one audit row (TC-004.7).
- Fault handling: an erasure that fails at any step, including the e-mail enqueue and the commit, leaves every row as it was (TC-004.11).
- Data: no identifying value of the patient or the doctor is stored or returned except in the entries' free text (TC-004.9); another patient's rows are untouched (TC-004.10).

## Notes

The re-keying (TASK-116, CR-012) is verified by TC-004.8 to TC-004.12 on PostgreSQL. File deletion after the commit is TASK-253 and is not covered here. The sweep tests use an in-memory fake of the session (counting opens and closes), not PostgreSQL; the erasure rollback test (TC-004.4), the commit visibility test (TC-004.6) and the lock tests (TC-004.7) use PostgreSQL through testcontainers and therefore a working Docker daemon.

## Version history

- 1.1 (2026-10-30): approved baseline.
- 1.2 (2026-11-14): TASK-141 (CR-006). TC-004.4 (erasure rolled back when the code e-mail cannot be enqueued, SR-024 AC 6) and TC-004.5 (sweep isolation, session release, at most 3 retries, SR-024 AC 5) added; TC-004.3 names AC 4; fault-handling criteria extended. Approval cleared, `in_review`.
- 1.2 (2026-11-14): QA review of TASK-141 (round 1): `approved` (status only; content unchanged).
- 1.3 (2026-11-14): TASK-228 (CR-006 D-30; PRB-083, PRB-084). TC-004.4 converse case rewritten (no e-mail for an erasure that did not commit); TC-004.6 (commit-gated erasure e-mail, SR-024 AC 6) and TC-004.7 (concurrent sweeps, SR-024 AC 3, AC 5) added; fault-handling criteria extended; notes updated (PRB-012 no longer open). Approval cleared, `in_review`.
- 1.3 (2026-11-14): QA review of TASK-228 (round 1): `approved` (status only; content unchanged).
- 1.4 (2026-11-14): TASK-225 (QA of TASK-228): rows TC-004.6 and TC-004.7 had six cells against the five-column header; the "Negative control" text is merged into the Pass criteria cell. No change of content. Content change on an approved record, so the 1.3 approval record is cleared: `in_review`.
- 1.4 (2026-11-15): QA review of TASK-225 (round 2): `approved` (status only; content unchanged).
- 1.5 (2026-12-11): TASK-116 (CR-012, SR-024 AC 7 to AC 9, SR-022 AC 2). TC-004.1 narrowed to the account (the clinical re-keying has its own cases); TC-004.8 to TC-004.12 added (retrieval content, whole-dataset search, originals removed and other rows untouched, failure at every step, key rotation and migration 0013); fault-handling criteria and notes updated. Approval cleared, `in_review`.
- 1.6 (2026-12-12): TASK-116 QA round 1 (M-1 to M-3, L-2, L-4, L-5). TC-004.9 adds times, appointment ids, a parameterised content type and `fhir_extensions`; TC-004.10 adds the two concurrency tests; TC-004.11 says "every database row". Approval fields stay cleared, `in_review`.
- 1.6 (2026-12-12): QA review of TASK-116 (round 2): `approved` (status only; content unchanged).
