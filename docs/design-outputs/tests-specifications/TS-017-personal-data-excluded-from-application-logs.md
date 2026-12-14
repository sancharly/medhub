---
id: "TS-017"
type: test-specification
title: "Personal data excluded from application logs verification"
status: approved
version: "1.8"
author: "Carlos Santiago Liceras"
created: "2026-11-06"
updated: "2026-12-14"
links:
  - target: "SR-043"
    relation: verifies
  - target: "SR-033"
    relation: verifies
  - target: "SR-023"
    relation: verifies
  - target: "SR-024"
    relation: verifies
  - target: "SR-022"
    relation: verifies
tags: ["level:unit", "level:integration", "class:B", "cr:CR-004"]
---

# TS-017 — Personal data excluded from application logs verification

## Scope

Software requirements covered: SR-043 AC 1, AC 2, AC 3 (TASK-138) and AC 4 (TASK-206), SR-033 (the activation link and token, TASK-206), SR-023 (the enqueue-failure warning, TC-017.6, TASK-207), SR-024 AC 5 and AC 6 (the sweep's failed count and the erasure enqueue warning, TC-017.7, TC-017.8, TASK-141; the commit-gate WARNINGs, TC-017.9, TASK-228). Software items under test: SI-API
logging `U-API-Logging` (`backend/app/core/logging.py`, ADD-005) and SI-WORKER logging
(`backend/app/workers/email_tasks.py`, `backend/app/workers/celery_app.py`, ADD-017). Levels: unit
(TC-017.1, TC-017.2, TC-017.5) and integration (TC-017.2 handler wiring, TC-017.3 over Celery's own task
retry and failure logging).

## Preconditions and environment

Branch `fix/review-2026-07-security`. Backend Python 3.12 with the dependencies locked in
`backend/uv.lock`; Celery 5.6.3 (SOUP-014). No Redis, SMTP or database is needed: `_send_smtp` and the
repositories are patched. Log output is captured from the real root handler: `configure_logging()`
for the API, and Celery's `setup_logging` signal (`setup_logging.send`) for the worker and scheduler.
A failing task runs through `Task.apply()`, so Celery's own `celery.app.trace` retry and failure
records are emitted.

## Test cases

| ID | Verifies (SR / AC) | Automated test reference | Expected result | Pass criteria |
|---|---|---|---|---|
| TC-017.1 | SR-043 AC 1 | `backend/tests/workers/test_email_tasks_logging.py`: `test_success_records_hold_no_address_at_the_source`, `test_activation_email_success_logs_no_address`, `test_erasure_code_email_success_logs_no_address`, `test_appointment_notification_failure_logs_no_address`; `backend/tests/test_log_redaction.py`: `test_identifiers_survive`, `test_failed_insert_with_personal_data_does_not_reach_the_log` (engine with `hide_parameters=True`; negative control: remove it and the test fails). Negative control: restore `extra={"recipient": recipient_email}` in `send_erasure_code_email`: the source-record test fails | The records the tasks create (before any filter) hold no address; the logs name the account, appointment and dataset by id; UUIDs and account ids survive redaction | All listed tests pass; the negative control fails `test_success_records_hold_no_address_at_the_source` |
| TC-017.2 | SR-043 AC 2 | `backend/tests/test_log_redaction.py`: `test_extra_field_under_an_arbitrary_name_is_redacted`, `test_message_args_and_nested_values_are_redacted`, `test_exception_text_and_traceback_are_redacted`, `test_personal_and_credential_fields_are_redacted_by_name`, `test_malformed_format_string_does_not_leak_or_raise`, `test_every_handler_gets_the_filter_including_non_propagating_loggers`, `test_filter_is_what_redacts`, `test_unicode_idn_and_percent_encoded_addresses_are_redacted`, `test_celery_node_name_with_a_container_id_is_kept`, the linear-time, fail-closed and key tests named under the unit criteria; `backend/tests/workers/test_email_tasks_logging.py::test_setup_logging_signal_installs_the_filtered_handler`. Negative controls: no filter attached; filter blind to extra fields and exception text | Email-shaped values (also `%40`) in the message, `%s` args, nested dict/list values, dict keys, exception text and traceback are replaced by `[REDACTED-EMAIL]`; names, date of birth, clinical text, tokens and task arguments are replaced by field name; the filter is on the root handler (API, worker, scheduler through `setup_logging`) and on handlers of non-propagating loggers; configuring twice adds it once | All listed tests pass; filter not attached fails 8 tests; filter blind to extra and exceptions fails 5 (TASK-138 "Verification results") |
| TC-017.3 | SR-043 AC 3 | `backend/tests/workers/test_email_tasks_logging.py`: `test_erasure_code_email_failure_logs_no_address` (SMTPRecipientsRefused with the address, three Celery retries and the final failure record), `test_erasure_code_email_success_logs_no_address`, `test_activation_email_success_logs_no_address`; `backend/tests/test_log_redaction.py::test_extra_field_under_an_arbitrary_name_is_redacted` | With a known recipient address the captured worker output, success and failure, does not contain it, nor the retrieval code or activation token; an address in a field with an arbitrary name does not reach the record | All listed tests pass; both negative controls fail the failure-path test |
| TC-017.4 | SR-043 AC 4; SR-033 | `infra/log-secrets-check.sh` (started stack, destructive, by hand: a known activation token on the API path, the page path and the e-mail query form, one unhandled exception with `postgres` stopped, one upstream error with `backend` stopped and an activation page Referer, on the lower-case and on a case-variant activation path, the activation `POST` with a rejected and an accepted body, a sign-in with authenticated and CSRF-protected requests, an erasure and a retrieval; `grep -F` of the activation, session and CSRF tokens, the passwords, the retrieval code and the secrets read from `infra/.env` (database passwords, object-store secret key, at-rest key, object-store SSE key; never printed; the object-store access key and the `object-store` service stay out because the store logs that key itself at start-up) over the logs of backend, celery-worker, celery-beat, reverse-proxy, frontend, db-migrate); `infra/tests/test_proxy_access_log.py` (every `access_log` uses the allow-list `medhub_redacted` format, no `$request`, `$request_uri`, `$args`, `$query_string`, `$arg_*` or header variable, both activation paths redacted, every case variant of the activation paths matched (`test_activation_matching_ignores_case`: `~*` in the map and in both locations), both activation locations at `error_log crit`, `Referrer-Policy: no-referrer` with the three server headers repeated, frontend `access_log off`, no backend access log option); `backend/tests/api/test_error_logging.py` (`test_unhandled_exception_logs_route_template_not_token`, `test_unhandled_exception_on_unmatched_path_logs_placeholder`, `test_unhandled_exception_log_keeps_method_and_traceback`, and `test_real_app_500_logs_the_router_template`: through `create_app()` the record names `/activation/{token}`, the router prefix without `/api/v1`, and not the token); the non-destructive token check in `infra/smoke-test.sh` (the four case variants `/ACTIVATION/`, `/Activation/`, `/API/V1/ACTIVATION/`, `/api/v1/Activation/`; the page variants answer `Referrer-Policy: no-referrer`) | No value of the activation token, the session token, the CSRF token or the password is in any service log; the 500 record names the route template (`/activation/{token}` on the real app); the proxy log holds no request line, query string or header; every case variant is redacted and takes the activation locations | `log-secrets-check.sh` exits 0 with every check passed and 0 matches per value; the unit and infra tests pass |
| TC-017.5 | SR-043 AC 2, AC 4 | `backend/tests/workers/test_celery_logging_level.py`: `test_receiver_with_loglevel_debug_sets_the_root_level`, `test_receiver_accepts_a_level_name`, `test_receiver_without_loglevel_defaults_to_info`, `test_debug_record_is_emitted_redacted`, `test_debug_task_message_does_not_carry_the_task_arguments`; started stack: worker with `--loglevel=debug` (Compose override) | `--loglevel` sets the worker's and beat's root level; a DEBUG record is redacted; Celery's `TaskPool: Apply` record no longer carries `argsrepr` or `kwargsrepr` | The tests pass; the worker log at debug holds 40 DEBUG records and 0 occurrences of the activation token or the address |
| TC-017.6 | SR-043 AC 1; SR-023 | `backend/tests/identity/test_lifecycle.py::test_deactivate_logs_a_warning_when_enqueue_fails`, `backend/tests/appointments/test_notify.py::test_create_logs_a_warning_when_enqueue_fails` (since TASK-265 the appointment site's WARNING is written by the after-commit hook, `app.workers.dispatch`; TC-017.12) | A failed enqueue at the session-kill and the appointment-notification call sites writes one WARNING naming only the account or appointment id (no `exc_info`, so a broker URL in the exception stays out; no address or name), and the request still succeeds | Both tests pass; putting `pass` back at either site fails its test |
| TC-017.7 | SR-043 AC 1; SR-024 AC 6 | `backend/tests/identity/test_erasure.py::test_erasure_enqueue_failure_logs_warning_without_personal_data` | A failed enqueue of the erasure retrieval-code e-mail writes one WARNING naming only the dataset id (no `exc_info`; no address, retrieval code or broker URL, though the raised exception carries them), and the request then fails with the 503 problem | The test passes; adding `exc_info=True` or the exception text fails it |
| TC-017.8 | SR-043; SR-024 AC 5 | `backend/tests/workers/test_retention_tasks.py::test_sweep_retries_at_most_three_times_then_logs_count` | After the third retry the sweep logs one ERROR holding the number of datasets not erased (an integer) and no dataset id or content; the per-dataset ERROR holds the dataset id and the exception class, not its text | The test passes; logging a dataset id in the final record fails it |
| TC-017.9 | SR-043; SR-024 AC 6 | `backend/tests/workers/test_erasure_code_email_gate.py::test_erasure_e_mail_drop_and_unconfirmed_logs_hold_no_personal_data` | With a known address and retrieval code, the WARNING of the drop path (erasure never committed) and of the unconfirmed path (the check cannot be made, exception text carrying the address) each name only the dataset id; they hold neither the address, the code nor the exception text, and have no `exc_info`; the re-check retries are made without `exc` | The test passes; passing `exc=` to the re-check retry, or logging the exception, fails it |
| TC-017.10 | SR-022; SR-043; RISK-005, RISK-008 (TASK-251, PRB-074) | `backend/tests/identity/test_account_service.py::test_create_hands_celery_an_encrypted_token`, `backend/tests/identity/test_activation.py::test_resend_hands_celery_an_encrypted_token`, `backend/tests/identity/test_erasure.py::test_erase_hands_celery_an_encrypted_address_and_code`, and the fail-closed tests `test_create_with_a_failing_encryption_enqueues_nothing`, `test_resend_with_a_failing_encryption_enqueues_nothing`, `test_erasure_with_a_failing_encryption_fails_closed_and_enqueues_nothing` (`encrypt` raises: no `.delay`, one WARNING with the id only, erasure 503 with the sessions kept) (fixture `celery_messages`, `backend/tests/conftest.py`: the real Celery message is built and stops before the broker); started stack: a search of the Redis queue entries and of the append-only file | For account creation, resend and erasure the message Celery builds (headers incl. `argsrepr`/`kwargsrepr`, body, message repr) holds neither the raw token or code nor the address; the secret arguments are `mh1:` envelopes that decrypt to the right values and the identifiers stay plain. On a started stack with the worker stopped, the queue holds the four messages with envelopes only, and neither the queue nor the append-only file (before and after delivery) holds the tokens, the code or the three addresses | The tests pass and fail without the change; the stack search finds 0 occurrences of every known value |
| TC-017.11 | SR-022; SR-043 AC 3 (TASK-251) | `backend/tests/workers/test_task_argument_encryption.py` (all), `backend/tests/workers/test_email_tasks_logging.py::test_activation_email_retry_and_failure_logs_hold_no_token` | The e-mails are sent with the right link, code and address, also after an SMTP retry and with a key retired by a rotation while the message waited; retry keyword arguments and exceptions hold no decrypted value, and the final SMTP failure of the erasure task names the exception class only. An argument that is plaintext, tampered, under an unknown key id or not a string (each of the address and the code) ends the task with one ERROR naming the account or dataset id, no value and no exception info; nothing is sent, nothing is retried, and the commit check is not run | The tests pass and fail without the change (the logging test is a regression guard) |
| TC-017.12 | SR-043 AC 1; SR-033 AC 7; SR-035 AC 3 (TASK-265, ADR-0028) | `backend/tests/workers/test_dispatch.py::test_a_broker_failure_is_logged_with_the_identifier_only_and_does_not_raise`; `backend/tests/api/test_mail_after_commit.py`: `test_a_broker_that_refuses_leaves_the_account_created`, `test_a_broker_that_refuses_leaves_the_resend_accepted`, `test_a_broker_that_refuses_leaves_the_appointment_created` *(log capture; the broker error carries a URL with a password)* | A broker that refuses inside the after-commit hook writes one WARNING naming the account or appointment id only (no `exc_info`, no broker URL, no address, no token or its envelope) and the committed request keeps its 2xx | The three API tests and the unit test pass; adding `exc_info=True` to the hook's warning, or logging an argument other than the identifier, fails them |

## Acceptance criteria (class B unit level)

Unit acceptance (§5.5.3): `redact_text` and `redact_value` are pure; scalars and objects whose text
has no address (UUID) are returned unchanged; containers are rebuilt, not mutated; a record whose
format string is malformed is emitted without its arguments; the filter never raises and never drops a record (evidence: `test_extra_whose_str_raises_does_not_raise_or_lose_the_record`, `test_self_referencing_and_very_deep_values_are_cut_not_raised`, `test_a_failure_inside_the_filter_fails_closed_and_keeps_the_record`, `test_extra_that_breaks_the_walk_is_dropped_not_raised`, `test_non_string_dict_keys_do_not_drop_the_record`); redaction runs in linear time (`test_redaction_runs_in_linear_time`, `test_a_long_message_with_an_address_is_still_redacted_quickly`, each under 50 ms).

## Verification results

Recorded in TASK-138 "Verification results" (2026-11-06): 1387 passed, coverage 94.38 %, three negative controls fail as listed in TC-017.1 to TC-017.3.

## Verification results (TASK-206)

See TASK-206 "Verification results" (2026-11-07): backend suite, infra tests, started-stack steps and negative controls.

## Verification results (TASK-207)

See TASK-207 "Implementation notes and verification results" (2026-11-07): backend suite, infra tests, started stack and negative controls.

## Verification results (TASK-251)

See TASK-251 "Implementation notes and verification results" (2026-12-11): backend suite, negative control and the started-stack search of Redis.

## Version history

- 1.0 (2026-11-06): TASK-138. Created for SR-043 AC 1 to AC 3 (TC-017.1 to TC-017.3). `in_review`.
- 1.1 (2026-11-07): TASK-138 round 2 (QA round 1). Unit criterion evidence updated (never raises, linear time); Unicode/IDN, database error text and fail-closed cases added to TC-017.1 and TC-017.2. `in_review`.
- 1.1 (2026-11-07): TASK-138 QA review round 2: `approved` (status only; content unchanged).
- 1.2 (2026-11-07): TASK-206. TC-017.4 (SR-043 AC 4 pass criterion) and TC-017.5 (`--loglevel` honoured and redacted) added; `verifies` SR-033 added. Approval cleared, `in_review`.
- 1.2 (2026-11-07): QA review of TASK-206: `approved` (status only; content unchanged).
- 1.3 (2026-11-07): TASK-207 (TASK-206 QA findings 2, 3, 6). TC-017.4 adds the case variants, the widened `log-secrets-check.sh` and the real form of the 500 record; TC-017.6 (enqueue failure logged with the id only) added; `verifies` SR-023 added. Approval cleared, `in_review`.
- 1.3 (2026-11-08): QA review of TASK-207 and TASK-206 re-approval: `approved` (status only; content unchanged).
- 1.4 (2026-11-14): TASK-141 (CR-006). TC-017.7 (erasure enqueue-failure WARNING without personal data) and TC-017.8 (retention sweep failed-count log) added; `verifies` SR-024 added. Approval cleared, `in_review`.
- 1.4 (2026-11-14): QA review of TASK-141 (round 1): `approved` (status only; content unchanged).
- 1.5 (2026-11-14): TASK-228 (CR-006 D-30). TC-017.9 (drop and unconfirmed WARNINGs of the commit-gated erasure e-mail without personal data) added; TC-017.3 still passes with three SMTP retries (`test_erasure_code_email_failure_logs_no_address`, task now takes the dataset id). Approval cleared, `in_review`.
- 1.5 (2026-11-14): QA review of TASK-228 (round 1): `approved` (status only; content unchanged).
- 1.6 (2026-12-11): TASK-251 (CR-012, PRB-074). TC-017.10 (the broker message holds only envelopes; Redis search on a started stack) and TC-017.11 (task side: right e-mail, retry, retired key, undecryptable argument) added; `verifies` SR-022 added. Approval cleared, `in_review`.
- 1.7 (2026-12-11): TASK-251 round 2 (QA M-2). TC-017.10 adds the three fail-closed tests (`encrypt` raising); a plaintext-fallback mutant at each call site fails them. `in_review`.
- 1.7 (2026-12-11): QA review of TASK-251 (round 2): `approved` (status only; content unchanged).
- 1.8 (2026-12-14) — TASK-265 (CR-012 plan row 10c, PRB-113, ADR-0028). TC-017.12 added (the log of a broker failure inside the after-commit hook); TC-017.6 notes that the appointment site's WARNING now comes from the hook. Content change on an approved record: `in_review`.
- 1.8 (2026-12-14) — QA review of TASK-265 (round 1): `approved` (status only; content unchanged).
