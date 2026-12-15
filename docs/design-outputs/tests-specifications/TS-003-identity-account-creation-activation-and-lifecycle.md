---
id: TS-003
type: test-specification
title: Identity, account creation, activation and lifecycle verification
status: approved
version: "1.16"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-15"
links:
  - target: SR-003
    relation: verifies
  - target: SR-004
    relation: verifies
  - target: SR-032
    relation: verifies
  - target: SR-033
    relation: verifies
  - target: SR-034
    relation: verifies
tags:
  - level:unit
  - class:B
---

# TS-003 — Identity, account creation, activation and lifecycle verification

## Scope

Software requirements covered: SR-003, SR-004, SR-032, SR-033, SR-034.
Software items under test: SI-IDENTITY, SI-WORKER, SI-FE-AUTH, SI-FE-CORE.
Levels: unit, integration.

## Preconditions and environment

Build: branch `fix/review-2026-07-security`, the commit that carries TASK-188 (TC-003.6); TC-003.1 to TC-003.5 last verified on branch `doc/agentic-os-migration`, commit `40401a1`. Backend Python 3.12 with the
dependencies locked in `backend/uv.lock`; frontend Node 24 LTS (build stage node:24.22.2-trixie-slim; CI node-version 24) with `frontend/package-lock.json`.
Unit and service tests run with no external services (in-memory repositories and a fake mailer). Tests marked *real DB* require a
PostgreSQL 16 container through testcontainers and therefore a working Docker daemon.
Exact SOUP versions: the `soup` records in [`../../soup/`](../../soup/).

## Test cases

| ID | Verifies | Automated test reference | Expected result | Pass criteria |
|---|---|---|---|---|
| TC-003.1 | SR-003, SR-004 | `backend/tests/identity/test_account_service.py`, `backend/tests/db/test_constraints.py` *(real DB)* | Email is unique, the profile is readable, and a user type is mandatory | Duplicate email rejected at the database level |
| TC-003.2 | SR-032 | `backend/tests/api/test_accounts_router.py`, `frontend/src/core/admin/accounts/AccountsPage.test.tsx` | Only permitted roles create accounts, and only the roles they may create | Every forbidden combination rejected |
| TC-003.3 | SR-033 | `backend/tests/identity/test_activation.py`, `backend/tests/api/test_activation_router.py`, `frontend/src/auth/ActivationPage.test.tsx` | A single-use token expires after 72 hours; resend works; the UI matches the contract | Reuse and expiry both rejected; the e-mailed link is `{PUBLIC_BASE_URL}/activation/<token>`, the route the app serves, and the two definitions cannot diverge (`backend/tests/workers/test_email_tasks.py::test_activation_email_link_uses_the_activation_route`, `infra/tests/test_activation_link_route.py`, `frontend/src/core/nav/routeRoles.test.ts`); `backend/tests/workers/test_api_celery_broker.py` (the API lifespan sets the configured Celery app as default: activation e-mail, session-kill, erasure-code and appointment tasks see the Redis broker from a worker thread, PRB-071); on a started stack with no override a real e-mailed link renders the activation page, validates and activates a new account, and a deactivation reaches the worker |
| TC-003.4 | SR-034 | `backend/tests/identity/test_lifecycle.py`, `backend/tests/api/test_lifecycle_router.py`, `backend/tests/workers/test_session_revoke.py`; the web path (TASK-262, PRB-111): `frontend/src/core/admin/accounts/AccountsPage.test.tsx` (the body-asserting delete tests, for a PATIENT and a SYSADMIN row) and `backend/tests/api/test_last_sysadmin.py::test_the_delete_confirmation_built_from_the_account_list_is_accepted` *(real PostgreSQL)* | Deactivation kills sessions within the stated window; deletion requires confirmation and releases the email; the account screen sends the confirmation body built from the row and the real API accepts it (`test_lifecycle_router.py` mocks the database and the erasure, so it does not show that) | Session revocation propagation asserted; the web handler asserts the body and its content type, and the old client (no body) fails it; the real-PostgreSQL test erases an account with the values the account list returns and refuses a DELETE without a body with 400; and, for reactivation only from DEACTIVATED (TASK-264, PRB-115, SR-034 AC 4, AC 8), `backend/tests/api/test_reactivate_only_deactivated.py` *(real PostgreSQL; the application through HTTP; the race test uses two connections and two threads)*, `frontend/src/core/admin/accounts/AccountsPage.test.tsx` (the two TASK-264 cases) and `frontend/tests/e2e/profile.pw.ts` (reactivates the deactivated account on the page). A DELETED (erased), an INACTIVE and an ACTIVE account are refused with 409 (type `account-not-deactivated`), stay as they were, queue no mail and write one FAILURE audit row with the account id and no address; a DEACTIVATED account is reactivated with 204, keeps its password and gets no activation mail; a reactivation racing an erasure never leaves the account ACTIVE; the account list offers Reactivate on DEACTIVATED rows only and Resend activation on INACTIVE rows only. The refusal tests failed before the fix (204, ACTIVE); the race test fails with the row lock removed; the web test fails with the button on INACTIVE rows; the page reloads the row after a refusal. SR-034 AC 6 and SR-027 AC 5 (TASK-269, PRB-116): `AccountsPage.test.tsx` opens Delete and asserts that Cancel has the focus and that Enter closes the dialog with no request; it failed before `autoFocus` was set on Cancel, and `frontend/tests/e2e/profile.pw.ts` checks the same in three engines |
| TC-003.5 | SR-025, SR-033 | `frontend/src/auth/ChangePasswordPage.test.tsx`, `frontend/src/auth/ForcedPasswordGate.test.tsx` | A forced password change cannot be bypassed | Gate asserted against the real `/me` contract |
| TC-003.6 | SR-032 AC 1, AC 4, AC 5; SR-034 AC 1 | `backend/tests/authz/test_decision_table.py` (identity tables: `test_create_by_role_and_target`, `test_create_denied_for_actor_with_no_known_role`, `test_deactivate_by_role_and_relation`, `test_reactivate_by_role_and_relation`, `test_lifecycle_refusal_precedes_the_lookup`, `test_lifecycle_denied_for_actor_with_no_known_role`, `test_delete_by_role_and_relation`, `test_delete_denied_for_actor_with_no_known_role`, `test_resend_activation_by_role`, `test_resend_activation_denied_for_actor_with_no_known_role`), `backend/tests/identity/` | Account creation (creator role x target type), deactivate, reactivate, delete (actor role x self/other) and activation resend are decided in `AuthorizationService`; the table written against the old role comparisons stays green after the move, with every status code and `detail` message unchanged | 67 identity table cases pass before and after the move; the table fails if a moved rule is weakened |
| TC-003.7 | SR-033 AC 7; SR-034 AC 2 | `backend/tests/workers/test_celery_results.py` (`test_task_ignore_result_is_set`, `test_no_code_reads_a_task_result`, `test_enqueue_with_unreachable_redis_fails_fast`); `backend/tests/identity/test_lifecycle.py::test_deactivate_logs_a_warning_when_enqueue_fails` | Dispatching a task never waits on a result store: `task_ignore_result` is set, no code reads a task result, and `.delay()` with Redis unreachable ends within 5 s (19.88 s without the setting); a failed session-kill enqueue is logged with the account id and the deactivation still succeeds | Removing `task_ignore_result` fails the setting test and the fast-fail test; replacing the warning with `pass` fails the warning test |
| TC-003.8 | SR-032 AC 8; SR-025 AC 1 to 3; SR-023 AC 6 | `backend/tests/identity/test_bootstrap_sysadmin.py` *(real DB; two tests run the real process on a pseudo-terminal)* | On an empty database the host command creates one ACTIVE system administrator with its password history and automatic group, auditing `ACCOUNT_CREATED` with no actor and no address; a weak or unconfirmed password, an empty or malformed field and a registered address write nothing; a system administrator in any state (deleted included), or a second simultaneous run, changes nothing and exits non-zero; no terminal exits 2 without a traceback; the password is in no output, log, audit row, stored value or process argument; the runtime database role is enough | Every refusal leaves the row counts of `account`, `password_history`, `group_membership` and `audit_log` unchanged; exactly one account exists after two simultaneous runs |
| TC-003.9 | SR-034 AC 9 | `backend/tests/api/test_last_sysadmin.py` *(real PostgreSQL; two connections and two threads in the two concurrency tests)*; `frontend/src/core/admin/accounts/AccountsPage.test.tsx` (the two "last active administrator is shown" tests) | The only active system administrator cannot be deactivated or erased: 409 `last-active-system-administrator`, nothing changed (no dataset, e-mail, pending deletion, ended session), one FAILURE audit row with the account id and no e-mail address; with two, one can go and then the other cannot; a deactivated, pending or erased administrator is not counted as removable-active; other account types are unaffected and take no lock; two administrators removing each other at once, by deactivation or by erasure, leave one active; the web app shows the reason | All tests pass; removing the advisory lock fails both concurrency tests, unguarding either path fails its tests, counting a pending administrator as active fails the "only active administrators count" test, taking the lock for every type fails the "other account types" test, dropping the audit write fails the audit assertions, and removing the alert fails the two web tests |
| TC-003.10 | SR-032 AC 1; SR-033 AC 1, 3 to 6, 8, 9 (completion and no address; the link-sent row is TC-003.3); SR-034 AC 1, 2, 4, 8 | `backend/tests/integration/test_account_life_cycle_flow.py` *(real PostgreSQL and Redis, the application through HTTP; TASK-110)* | One account from creation to deactivation and back: created INACTIVE and refused at sign-in, and an anonymous client or a doctor cannot create one; a password that breaks the complexity rules is refused and leaves the account INACTIVE; the e-mailed token (read as the worker opens it) validates and activates once, with a confirmed password; the new user signs in; a deactivation refuses the open session and a new sign-in within 30 s, and the session-kill task the request sent runs and leaves the status DEACTIVATED with no session of the account in Redis; a reactivation signs in with the same credentials and sends no new activation e-mail; the audit rows hold ids and no address; a non-administrator cannot deactivate and changes nothing. The unit cases are TC-003.3 and TC-003.4 | Both tests pass; negative control: a deactivation that does not end the sessions fails the flow (recorded in TASK-110) |
| TC-003.11 | SR-033 AC 1, AC 7 (TASK-265, PRB-113, ADR-0028) | `backend/tests/api/test_mail_after_commit.py` *(real PostgreSQL; the application through HTTP with the real `get_db`; the task's `delay` is replaced by a function that reads the account on its own connection, as a worker does)*: `test_the_worker_finds_the_account_when_it_is_created`, `test_the_worker_finds_the_account_when_the_activation_is_resent`, `test_a_resend_that_rolls_back_queues_nothing`, `test_an_account_whose_response_fails_queues_nothing`, `test_a_broker_that_refuses_leaves_the_account_created`, `test_a_broker_that_refuses_leaves_the_resend_accepted`; `backend/tests/workers/test_dispatch.py`; `backend/tests/identity/test_account_service.py::test_create_enqueues_activation_email`, `backend/tests/identity/test_activation.py::test_resend_activation_enqueues_email`; end to end: the `@prb113` test of `frontend/tests/e2e/auth.pw.ts` (TC-012.7) | The activation mail of a new account and of a resend is queued only once the request has committed: when the task is called the account exists (and, for a resend, the new token is stored), so a worker never reads "account not found"; a request that rolls back after the call site queues nothing; a broker that refuses on the commit leaves the account created (201) and the resend accepted (202) and logs one WARNING with the account id | Before the fix the three worker-view tests and the rollback tests fail (the row is not visible at the call; a rolled-back request still queued the mail); queueing with `.delay` at the call site again fails them |
| TC-003.12 | SR-034 AC 1 (version 1.6), AC 4 (TASK-264 round 2, PRB-115) | `backend/tests/api/test_reactivate_only_deactivated.py` *(real PostgreSQL; the application through HTTP; the race test uses two connections and two threads)*, `frontend/src/core/admin/accounts/AccountsPage.test.tsx`, `frontend/tests/e2e/profile.pw.ts` | Only an ACTIVE account is deactivated: a DELETED, an INACTIVE and a DEACTIVATED account are refused with 409 (type `account-not-active`), stay as they were and write one FAILURE row with the account id and no address; deactivate then reactivate leaves a DELETED or INACTIVE account as it was; a deactivation racing an erasure of the same account leaves it DELETED; the page offers Deactivate on ACTIVE rows only | The tests failed before the fix (204 and DEACTIVATED, then ACTIVE); the race test fails with the row lock removed |
| TC-003.13 | SR-034 AC 1, AC 4, AC 5 (an administrator reaches every account to act on it); SR-032 (the created account is found in the list) (TASK-266, PRB-112) | `backend/tests/api/test_account_list_order.py` *(real PostgreSQL; the application through HTTP with the real `get_db`)*, `backend/tests/db/test_repositories.py::test_account_list_page_is_ordered_by_name_and_counted`, `backend/tests/api/test_accounts_router.py`, `frontend/src/core/admin/accounts/AccountsPage.test.tsx` (the three TASK-266 cases), `frontend/tests/e2e/profile.pw.ts` (an account beyond the first 20 is found on a later page and deactivated there) | The account list is ordered by surname, first name and id, ignoring case, with an account that has no name last; with 23 and with 45 accounts and `page_size` 20 or 10, the pages are disjoint, their union is every account and two calls give the same order, for a system administrator and for an administrator; `total` counts every account; the page shows a paging control with the total, asks for the page chosen and the size chosen (20, 50, 100), and after Deactivate on an account of page 2 reloads page 2 and shows the new state; in a browser, on three engines, an account that sorts past the first 20 is found on a later page and deactivated there | The order and coverage tests failed before the fix (accounts in heap order); the web tests failed before the fix (no page 2 request, no paging control); with 21 or more accounts held the e2e step needs no reset of the stack |

## Acceptance criteria (class B unit level, §5.5.3)

- Initialization: a newly created account cannot authenticate before activation.
- Fault handling: a failed activation email leaves the account in a resendable state.
- Boundary: token accepted at 71h59m, rejected at 72h01m.

## Notes

TC-003.1 partly depends on real-DB tests, which were blocked in TR-001 (no Docker daemon).

## Version history

- 1.2 (2026-10-31) — TASK-188: TC-003.6 added (identity and lifecycle access rules decided centrally, table unchanged, SR-032 AC 1/4/5, SR-034 AC 1). Approval record cleared; returned to `in_review`.
- 1.2 (2026-10-31) — QA review (TASK-188): approved (`in_review → approved`).
- 1.3 (2026-10-31) — TASK-189 (TASK-188 QA findings 1, 2): TC-003.6 table extended (SYSADMIN target rows for deactivate and delete; no role creates without a requested type, SYSADMIN included). Returned to `in_review`.
- 1.3 (2026-10-31) — QA review (TASK-189 round 2): approved (`in_review → approved`).
- 1.4 (2026-11-07) — CR-004 (TASK-206, PRB-070): TC-003.3 adds the activation link-route tests. Approval cleared, `in_review`.
- 1.5 (2026-11-07) — TASK-206 (PRB-071): TC-003.3 adds the API task-dispatch test and the started-stack e-mail and deactivation checks. `in_review`.
- 1.5 (2026-11-07) — QA review of TASK-206: `approved` (status only; content unchanged).
- 1.6 (2026-11-07) — TASK-207 (TASK-206 QA finding 1, PRB-013 call site): TC-003.7 added (dispatch does not wait on a result store; a failed session-kill enqueue is logged). Approval cleared, `in_review`.
- 1.6 (2026-11-08) — QA review of TASK-207 and TASK-206 re-approval: `approved` (status only; content unchanged).
- 1.7 (2026-12-12) — TASK-115 (CR-012, SR-032 AC 8): TC-003.8 added (the first system administrator command). Content change on an approved record: approval cleared, `in_review`.
- 1.7 (2026-12-12) — QA review of TASK-115: `approved` (status only; content unchanged).
- 1.8 (2026-12-13) — TASK-261 (CR-012 D-13, SR-034 AC 9): TC-003.9 added (the last active system administrator). Content change on an approved record: approval cleared, `in_review`.
- 1.8 (2026-12-13) — QA review of TASK-261: `approved` (status only; content unchanged).
- 1.9 (2026-12-14) — TASK-262 (PRB-111, SR-034 AC 5, AC 6): TC-003.4 extended with the web path and the real-PostgreSQL acceptance test. Content change on an approved record: approval cleared, `in_review`.
- 1.9 (2026-12-14) — QA review of TASK-262: `approved` (status only; content unchanged).
- 1.10 (2026-12-14) — TASK-110 (CR-012 plan row 9). TC-003.10 added (the account life cycle through HTTP on real PostgreSQL and Redis). Content change on an approved record: approval cleared, `in_review`.
- 1.10 (2026-12-14) — QA review of TASK-110: `approved` (status only; content unchanged).
- 1.11 (2026-12-14) — TASK-110 QA round 1 (L-2, L-3, L-4). TC-003.10 adds the refused creation without an administrator, the refused weak password and the state after the session-kill task; SR-033 AC 9 narrowed to the completion row and the absence of an address (the link-sent row is written by the e-mail worker, outside this suite). Content change: approval cleared, `in_review`.
- 1.11 (2026-12-14) — QA review of TASK-110 (round 2): `approved` (status only; content unchanged).
- 1.12 (2026-12-14) — TASK-265 (CR-012 plan row 10c, PRB-113, ADR-0028). TC-003.11 added (the activation mail is queued after the commit and is visible to the worker; a rolled-back request queues nothing). Content change on an approved record: `in_review`.
- 1.12 (2026-12-14) — QA review of TASK-265 (round 1): `approved` (status only; content unchanged).
- 1.13 (2026-12-15) — TASK-264 (CR-012 plan row 10b, PRB-115, SR-034 AC 4 version 1.5). TC-003.4 extended with the refusal of a reactivation from any state but DEACTIVATED, the race with an erasure and the page's Reactivate button. Content change on an approved record: `in_review`.
- 1.14 (2026-12-15) — TASK-264 round 2 (CR-012 D-17, SR-034 AC 1 version 1.6). TC-003.12 added (deactivation only from ACTIVE, the two-call path, the race with an erasure); TC-003.4 notes the row refresh after a refusal. Content change; still `in_review`.
- 1.14 (2026-12-15) — QA review of TASK-264 (round 2): `approved` (status only; content unchanged).
- 1.15 (2026-12-15) — TASK-266 (CR-012 plan row 10d, PRB-112, SR-034 AC 1, 4, 5). TC-003.13 added (the account list is complete and in a defined order, API and page). Content change on an approved record: `in_review`.
- 1.15 (2026-12-15) — QA review of TASK-266: `approved` (status only; content unchanged).
- 1.16 (2026-12-15) — TASK-269 (CR-012 plan row 10g, PRB-116). TC-003.4: the SR-034 AC 6 case names the focus on Cancel (web test and e2e). Content change on an approved record: `in_review`.
- 1.16 (2026-12-15) — QA review of TASK-269: `approved` (status only; content unchanged).
