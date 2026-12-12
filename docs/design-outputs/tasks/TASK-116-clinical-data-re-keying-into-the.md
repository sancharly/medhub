---
id: "TASK-116"
type: task
title: "Clinical data re-keying into the anonymized dataset on erasure"
status: approved
version: "1.7"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-12"
links:
  - target: "SR-024"
    relation: implements
  - target: "SR-022"
    relation: implements
  - target: "RISK-002"
    relation: mitigates
  - target: "RISK-008"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-121"
    relation: relates_to
  - target: "TASK-036"
    relation: relates_to
  - target: "TASK-045"
    relation: relates_to
  - target: "TASK-044"
    relation: relates_to
  - target: "TASK-253"
    relation: relates_to
  - target: "ADD-008"
    relation: relates_to
  - target: "TS-004"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "control:design", "control:protective"]
---

# TASK-116 — Clinical data re-keying into the anonymized dataset on erasure

- **Software item / unit:** SI-IDENTITY `U-ID-Erasure` (ADD-008), SI-PERSIST
- **Implements:** SR-024 AC 7, AC 8, AC 9 (database part); SR-022 AC 2; ADR-0027
- **Mitigates:** RISK-002, RISK-008
- **Depends on:** TASK-251 (same code); ADR-0027 accepted
- **Size:** M (5 product files, plus tests)

## Objective

Erasing a patient moves the clinical text into the anonymized dataset and removes the originals from the database, in one transaction.

## Implementation detail

Within the request's transaction, for a PATIENT:

1. Lock the account row (`FOR UPDATE`).
2. Per clinical entry, in `occurred_at` order, build `{"month": "YYYY-MM", "text": <full text>, "files": [{"content_type", "size", "removed": true}]}`. Nothing else.
3. Store the list as JSON in a new nullable `EncryptedString` column `clinical_entries` of `anonymized_dataset` (migration 0013). The existing `payload` column is plain JSONB and must not hold clinical text. Key rotation covers the column without more code; a test proves it. Retrieval adds the list to the returned payload, so the API schema does not change.
4. Insert every storage key into the new table `pending_object_deletion` (same migration: id, storage_key, created_at). TASK-253 empties it.
5. Delete the attachment rows, then the clinical entries.

For every erased account, also delete:

- the `in_app_notification` rows of appointments where the account is patient or doctor. Checked on 2026-12-11: `message` holds the rendered e-mail, with the patient's first name and the doctor's surname, in plain text, and no endpoint reads it;
- its `password_history` rows (credentials, SR-034 AC 5), which the erasure leaves behind today.

A doctor's authored entries belong to their patients and stay. Out of scope (accepted, D-2): appointment, consent and audit rows that still point at the renamed account.

## Files likely touched

- `backend/app/identity/erasure.py` and its two factories (`api/routers/lifecycle.py`, `api/routers/anonymized_data.py`)
- `backend/app/db/models/` (anonymized dataset, pending deletion), migration `0013`, repositories
- `backend/tests/identity/`, `backend/tests/api/`, `backend/tests/db/`; arc42 5 and 6.7, ADD-008, TS-004

## Acceptance criteria

- [x] On real PostgreSQL, retrieving with the code returns every entry's full text, its month and year, and per file only content type, size and the removed marker (AC 7). Evidence: `tests/api/test_erasure_rekeying.py::test_retrieval_returns_every_entry_in_full_by_month_with_files_removed` (full request, real PostgreSQL, retrieval through the API); empty-list and UTC-month cases beside it.
- [x] A search of the whole stored and returned dataset for the patient's and doctor's names, addresses, birth dates and identifiers, the entry and attachment identifiers, file names, storage keys, full dates and DICOM values finds none (AC 8). Evidence: `test_nothing_that_identifies_the_patient_or_the_doctor_is_stored_or_returned`: whole stored row, decrypted column, plain JSONB payload and API response searched for every needle; free-text exception shown by `test_a_name_in_the_free_text_is_kept`; a file with a parameterised content type (a name, a birth date and a file name inside it) is in the fixture, and `test_only_the_media_type_of_a_content_type_is_kept` covers the reduction.
- [x] After success no entry or attachment row of the patient remains, and every storage key is pending deletion; another patient's rows are untouched (AC 9). Evidence: `test_after_the_erasure_the_originals_are_gone_and_only_the_patients_rows` (another patient's and another doctor's rows, older pending row, appointments unchanged); `test_other_account_types_lose_notifications_and_password_history_only`.
- [x] A failure at any step, including the e-mail enqueue and the commit, leaves every database row as it was (AC 9); the Redis sessions are not a database row and are gone after a failed end-sessions step or a failed commit. Evidence: `test_a_failure_at_any_step_changes_nothing` (9 points), `test_a_failure_to_enqueue_the_e_mail_changes_nothing`, `test_a_failure_of_the_commit_changes_nothing`: every table equals its pre-request snapshot; `test_an_entry_cannot_be_added_between_the_read_and_the_delete` and `test_two_concurrent_erasures_give_one_dataset_and_one_e_mail` (lock and fresh re-read).
- [x] The stored column is ciphertext in SQL and readable after a key rotation. Evidence: `test_the_stored_column_is_ciphertext_in_sql`; `tests/db/test_erasure_rekeying_db.py::test_a_value_written_under_the_old_key_reads_after_the_rotation` (the rotation command converts the column, no code added to it).
- [x] No notification or password-history row of the account remains. Evidence: `test_after_the_erasure_the_originals_are_gone...` (patient) and `test_other_account_types_lose_notifications_and_password_history_only` (doctor, sysadmin).
- [x] Migration 0013 upgrades and downgrades, and the runtime role can use the new table. Evidence: `tests/db/test_erasure_rekeying_db.py::test_upgrade_and_downgrade_0013_on_a_populated_database`, `test_the_orm_and_the_migrations_agree_at_head`, `test_the_runtime_role_can_use_the_new_table_and_column`; `infra/alembic-head.sh` prints 0013.

## Verification

`cd backend && uv run pytest -q tests/identity tests/api tests/db tests/workers`, then the full suite, `uv run ruff check .`, `uv run mypy app`; export the OpenAPI schema and confirm no diff.

## Implementation notes (Build, 2026-12-11; round 2, 2026-12-12)

- Files: `app/identity/erasure.py`, `app/db/repositories/erasure_repo.py` (new), `app/db/repositories/account_repo.py` (`get_by_id_for_update`), models `anonymized_dataset.py` (`clinical_entries`, deferred) and `pending_object_deletion.py` (new), migration `0013`, the two router factories, `retrieval_payload`.
- Step order in `_erase`: lock the account, read the entries, add the dataset, record the keys, delete the rows, delete notifications and password history, enqueue, audit, end the sessions last. An already erased account is refused (`NotFoundError`) after the lock.
- The retrieval key is `clinical_entries` in the returned payload (snake case, like `original_user_type`); the OpenAPI schema is unchanged (export gives no diff).
- Round 2: the stored content type is only the lowercased media type (`_media_type`: parameters cut, `application/octet-stream` when it is not `type/subtype`); `account.fhir_extensions` is set to `None` with the other personal fields; the module docstring gives the order enqueue, audit, end the sessions.
- Open for TASK-253: it must delete the files and then the `pending_object_deletion` rows; the table has no index and no attempt counter.

## QA review — round 1 (2026-12-12): CHANGES REQUESTED

Verified and confirmed: the step order in `_erase` matches the notes; every failure point runs the real step and then raises, and the commit-failure simulation is meaningful (the request's commit raises before the response, `get_db` rolls back, the answer is 500, and the e-mail task drops the code, PRB-083). No write leaves the transaction except the Redis sessions (last) and the pre-existing independent `AUTHZ_ALLOWED` row, which records the decision and not the erasure. The delete statements touch only the erased account's rows. Erasing a doctor deletes the notifications of their patients' appointments, as the task says, and no endpoint reads that table. The UTC `%Y-%m` month cannot carry a day or a time. Migration 0013 upgrades and downgrades, alembic head is 0013, the runtime role can use the new table, and `discover()` finds the column. The three changed existing tests keep their meaning (L-3 below is a small weakening). With the current code, two concurrent `DELETE` requests give 200 and 404, one dataset and one enqueue, and an entry insert between the read and the delete times out on the lock (QA probes on PostgreSQL). Full backend suite 1840 passed, 10 skipped, coverage 95.51 %. DICOM module 91 passed. infra 189 OK. Pin check, Black, Ruff (check and format), mypy, `uv lock --check` clean. OpenAPI export: no diff. Traceability: 0 errors.

Findings to fix:

- **HIGH H-1: after the erasure, the patient's active consent still allows clinical writes and reads** (`backend/app/identity/erasure.py:147-155`; no status check in `app/clinical/service.py:54` or `app/authz/`). QA probe on PostgreSQL: a doctor with a `MANUAL` grant erased the patient, then `POST /patients/{id}/clinical-entries` answered 201, `GET` returned the new entry, and one `clinical_entry` row of the erased patient remained. The attachment upload has the same path, and its file goes to `attachments/<patient id>/…`, which no erasure ever queues for deletion. This defeats SR-024 AC 9 and the ADR-0027 consequence that a committed erasure ends with no originals. D-2 keeps the consent rows that point at the renamed account, but it does not keep them active. → In `_erase`, in the same transaction, deactivate every consent grant of the account (`active = false`, `revoked_at = now`, as patient or doctor). The rows stay, as D-2 says. Add a real-DB test: after the erasure, creating an entry and uploading a file for the patient both answer 403, and no row is added. If the human prefers to keep the grants active, record that as a CR-012 decision and open a PRB.
- **MEDIUM M-1: the service-level lock and the fresh re-read have no behavioural test** (`erasure.py:127`, `account_repo.py:19-27`). `test_the_lock_holds_back…` tests the repository method only, and `test_a_second_erasure…` is sequential and stops at the 400 confirmation check. Mutants on a scratch copy: with `_erase` calling `get_by_id` (no lock), only mock-wiring unit tests failed. On PostgreSQL a concurrent entry insert committed and stayed, and two concurrent erasures produced two datasets and two e-mails. Removing `populate_existing=True` passed every developer test, and two concurrent erasures again gave two datasets and two e-mails, against D-12. → Add two real-DB API tests. (a) Pause the erasure after `entries_with_attachments`, try an entry insert from another connection with `lock_timeout`, and assert that it fails and that no entry of the patient remains. (b) Send two concurrent `DELETE` requests, the second one waiting on the lock (`pg_stat_activity.wait_event_type = 'Lock'`), and assert 200 and 404, one dataset and one `.delay`. Add both to TC-004.10.
- **MEDIUM M-2: the stored content type is the client's header, parameters included** (`erasure.py:65`; source `app/api/routers/attachments.py:115`, no validation in `app/attachments/service.py`). QA probe: the multipart part header `Content-Type: application/pdf; name="Okonkwo Marguerite 1980-05-17.pdf"` reaches `content_type` unchanged, so the dataset would keep a name, a birth date and a file name (SR-024 AC 8). → In `_rekeyed_entry`, keep only the media type: cut at `;`, strip and lowercase it, and replace anything that does not match `^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$` with `application/octet-stream`. Add a fixture file with a parameterised content type to the AC 8 needle test.
- **MEDIUM M-3: TS-004 cites evidence that does not exist** (`TS-004` TC-004.8 and TC-004.11, "TASK-116 'Verification results'"). This record has no such section and no mutation table, so the negative controls cannot be checked. → Add a "Verification results" section with the commands run, their results and the mutation table: each mutant, the tests that failed, and the survivors.
- **LOW L-1: the module docstring gives the wrong order** (`erasure.py:13-14`: "enqueue the e-mail, end the sessions, audit"). The code audits before it ends the sessions, as ADD-008 says. → Correct the docstring.
- **LOW L-2: "leaves everything as it was" overstates the case for the sessions.** After a failure of the "end the sessions" step, or of the commit, the Redis sessions are already deleted, and the tests compare only database rows. → Say "every database row" in the AC text, and state (in ADD-008 or a test) that a failed commit logs the user out.
- **LOW L-3: the 0011 drift check is weaker than before** (`tests/db/test_migration_0012_indexes.py:216`). Keeping only the `add_index` entries hides any other drift at 0011. → Remove exactly the two 0013 items (`add_table pending_object_deletion`, `add_column anonymized_dataset.clinical_entries`) and assert that the rest equals the two indexes.
- **LOW L-4: the needle table has no time of day and no appointment id** (`tests/api/test_erasure_rekeying.py:281-316`). AC 8 names "full date or time of an entry". The code cannot leak either today, but the test does not show it. → Add "09:30", "16:45", "08:05" and the appointment ids.
- **LOW L-5: `account.fhir_extensions` is not cleared.** No application code writes it (only the model and migration 0001 name it), so it is not a gap against SR-024 today. → Set it to `None` in the sever block of `_erase` so that a future writer cannot keep identifiers.
- **LOW L-6: an appointment notification can still be written after the erasure.** `send_appointment_notification` (`app/workers/email_tasks.py:314-347`) reads the names, then inserts the notification. That insert waits on the account lock and then succeeds, with the patient's first name in it. The window is narrow. → Record it in a PRB, or have the task skip an account whose status is `DELETED` after the insert lock.

### Answers to round 1 (Software Developer, 2026-12-12)

- **H-1:** deferred to TASK-253 by the approved plan: entry creation and upload take the patient's account row `FOR KEY SHARE` and are refused when the account is DELETED, and consents survive the erasure (CR-012 D-2). The probe is recorded in TASK-253's implementation detail. Not changed here.
- **M-1:** fixed. `test_an_entry_cannot_be_added_between_the_read_and_the_delete` pauses the erasure after `entries_with_attachments` and shows an insert from another connection waiting on the account row and timing out, and no entry of the patient left. `test_two_concurrent_erasures_give_one_dataset_and_one_e_mail` shows the second request waiting on the lock in `pg_stat_activity`, then 200 and 404, one dataset, one `.delay`. Both are in TC-004.10. Both mutants are caught (see Verification results).
- **M-2:** fixed in `_media_type`; the fixture has an attachment with `Application/PDF; name="Marguerite Okonkwo 1980-05-17 okonkwo-letter.pdf"` and the AC 8 search finds none of the three values; the unit test covers nine inputs.
- **M-3:** the Verification results section below.
- **L-1:** docstring order corrected (audit, then end the sessions).
- **L-2:** acceptance criterion and TC-004.11 say "every database row"; ADD-008 and the `erasure.py` docstring state that a failed end-sessions step or commit logs the user out.
- **L-3:** the 0011 drift check removes exactly `add_table pending_object_deletion` and `add_column anonymized_dataset.clinical_entries` and asserts that the rest equals the two indexes.
- **L-4:** the needle table has "09:30:00", "16:45:00", "08:05:00" (with seconds, so a server timestamp cannot match), the appointment ids and the notification ids.
- **L-5:** `account.fhir_extensions = None` in the sever block; the fixture stores a value and the success test asserts it is cleared (the failure snapshot includes it).
- **L-6:** added to TASK-253's detail and acceptance criteria (the notification task skips a DELETED account after its insert lock). Not changed here.

Pre-existing, not blocking: the audit log links `ACCOUNT_DELETED` (account id) and `DATA_ANONYMIZED` (dataset id) by the same actor and the same timestamp, so the dataset can be re-identified through the audit log (ADR-0013 design).

## QA review — round 2 (2026-12-12): APPROVED

- **No leftover mutant.** The whole diffs of `app/identity/erasure.py` and `app/db/repositories/account_repo.py` against HEAD contain only the intended changes. Both files are identical to the round-1 reviewed versions apart from the round-2 fixes. `erasure_repo.py` and the model are also unchanged since round 1. Note: the developer's mutation script mutated the repository working tree, and it overwrote QA's runner in the shared scratchpad. Future mutation runs should use a scratch copy.
- **H-1 and L-6 deferred to TASK-253 by the plan.** TASK-253 v1.1 (`draft`) carries both, in its implementation detail and in its acceptance criteria. The refusal of entries and uploads under `FOR KEY SHARE` was already in v1.0. The notification skip for a DELETED account was added as detail and as an AC.
- **M-1 fixed.** On QA's scratch copy, refreshed from the working tree:
  - `_erase` calling `get_by_id` (no lock) now fails both new real-database tests.
  - Removing `populate_existing` fails `test_two_concurrent_erasures_give_one_dataset_and_one_e_mail`.
  - Ten consecutive runs of the two concurrency tests all passed (about 4 s each), some of them while the mutation runner loaded Docker in parallel.
  - Every wait is bounded at 30 s, and the pause's `finally` releases the paused erasure. A failing mutant took about 58 s instead of 30 s, so a regression cannot hang CI.
- **M-2 fixed.** `_media_type` cuts at `;`, strips, lowercases and fully matches `type/subtype`; anything else becomes `application/octet-stream`. The fixture's parameterised content type is caught by the AC 8 search. Mutants: removing the lowercasing, the cut or the call each fail the tests; replacing `fullmatch` with `match` survives (LOW below).
- **M-3 fixed.** "Verification results" now gives the commands, their results and the mutation table, and TS-004 points to it.
- **L-1 to L-5 fixed.**
  - L-1: the docstring order is correct.
  - L-2: the AC, TC-004.11, ADD-008 and the docstring say "every database row" and that the user is logged out.
  - L-3: the 0011 drift check removes exactly the two 0013 items.
  - L-4: the needles include the times (with seconds), the appointment and notification ids, the content-type parameter and the `fhir_extensions` value.
  - L-5: `fhir_extensions` is cleared and the test asserts it.
- **Round-1 mutants rerun by QA:** repository without the lock, full date, notifications widened or narrowed, `deferred` removed, already-erased check removed, password history widened, the entry read inverted, and `fhir_extensions` kept. All were caught.
- **Runs:**
  - Full backend suite with coverage: 1851 passed, 10 skipped, 95.52 %.
  - DICOM module: 91 passed. `infra/tests`: OK.
  - Pin check, Black, Ruff check, mypy and `uv lock --check`: clean. `ruff format --check` on the changed and new files: clean.
  - OpenAPI export: no diff. Alembic head: 0013.
  - Traceability: 0 errors.
- **Carried LOW (not blocking).** The nine-case `_media_type` test has no input with a valid type followed by trailing text and no `;`, such as `application/pdf Jane Doe`, so the `fullmatch` → `match` mutant survives. The code is correct. Add that case when the file is next touched. Also, a client can still put text in the subtype itself (`application/x-jane-doe`): only an allow-list of media types would remove that, and SR-024 AC 7 does not require one.

## Verification results

Run from `backend/` (2026-12-12, after round 2):

| Command | Result |
|---|---|
| `uv run pytest --cov=app --cov-report=term-missing --cov-fail-under=85` | 1851 passed, 10 skipped; coverage 95.52 % |
| `uv run pytest -q modules/dicom_viewer/tests` | 91 passed |
| `python3 -m unittest discover -s infra/tests` | 189 tests, OK |
| `python3 infra/check_image_pins.py` | exit 0 |
| `uv run black --check .`, `uv run ruff check .`, `uv run mypy app`, `uv lock --check` | clean |
| `uv run python -m app.export_openapi --output openapi/openapi.json` | no diff in `backend/openapi` or `frontend` |
| `sh infra/alembic-head.sh app/db/alembic/versions` | 0013 |

`uv run ruff format --check .` reports four files (`tests/api/test_openapi_contract.py`, `tests/auth/test_session_service.py`, `tests/test_env_example.py`, `tests/workers/test_retention_lock.py`); none is touched by this task and CI runs Black, not `ruff format`. The frontend tests were not run: no frontend file changed.

### Mutation table (each mutant applied alone to `app/identity/erasure.py` or `account_repo.py`, then restored)

Tests run for every mutant: `tests/api/test_erasure_rekeying.py` and `tests/identity`.

| Mutant | Tests that fail |
|---|---|
| skip `delete_attachments_and_entries` | `test_a_failure_at_any_step_changes_nothing[delete the rows]`, `test_after_the_erasure_the_originals_are_gone_and_only_the_patients_rows` |
| skip `add_pending_deletions` | failure point `record the keys`, originals-gone test |
| `clinical_entries=None` in the dataset | 6 tests: retrieval content, whole-dataset search, ciphertext column, free-text exception, empty list, UTC month |
| skip notification delete | failure point `delete the notifications`, originals-gone, doctor case |
| skip password-history delete | failure point `delete the password history`, originals-gone, doctor and sysadmin cases |
| re-key every account type | doctor and sysadmin cases |
| remove the already-erased refusal | `test_service_refuses_an_account_already_erased` |
| end the sessions before the enqueue | `test_a_failure_to_enqueue_the_e_mail_changes_nothing` and 2 unit tests in `tests/identity/test_erasure.py` |
| `get_by_id` instead of `get_by_id_for_update` (no lock) | `test_an_entry_cannot_be_added_between_the_read_and_the_delete`, `test_two_concurrent_erasures_give_one_dataset_and_one_e_mail`, and 10 mock-wiring unit tests |
| `populate_existing=True` removed | `test_two_concurrent_erasures_give_one_dataset_and_one_e_mail` only |
| content type stored as the client sent it | retrieval content, whole-dataset search, free-text exception |
| `fhir_extensions` not cleared | `test_after_the_erasure_the_originals_are_gone_and_only_the_patients_rows` |

Survivors: none among these. Not mutated: the repository-level lock test (`tests/db/test_erasure_rekeying_db.py`), which the "no lock" mutant does not reach because it replaces the call, not the method. H-1 and L-6 are open by plan (TASK-253).

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-002, RISK-008 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:design`, `control:protective` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-11) — Rewritten to SR-024 1.6 AC 7 to AC 9 and CR-012 D-1, D-2: no attachment file is copied, so the binary copy, checksum, DICOM allow-list and retention-worker extension are gone; the dataset's clinical text is encrypted (SR-022 AC 2); file deletion is TASK-253. Stale text removed.
- 1.4 (2026-12-11) — Build: implemented; all acceptance criteria ticked with evidence; `in_review`.
- 1.5 (2026-12-12) — QA review round 1: CHANGES REQUESTED (H-1, M-1 to M-3, L-1 to L-6 above); `draft`.
- 1.6 (2026-12-12) — Round 2: M-1, M-2, M-3, L-1 to L-5 fixed; H-1 and L-6 deferred to TASK-253 by the plan (recorded there, v1.1); answers and Verification results added; `in_review`.
- 1.7 (2026-12-12) — QA review round 2: APPROVED (`in_review` to `approved`); M-1 to M-3 and L-1 to L-5 verified, H-1 and L-6 in TASK-253 v1.1, one LOW carried (section above).
