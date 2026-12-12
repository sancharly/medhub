---
id: "TASK-115"
type: task
title: "First system administrator command and deployment documentation"
status: approved
version: "1.5"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-12"
links:
  - target: "SR-032"
    relation: implements
  - target: "SR-025"
    relation: implements
  - target: "SR-028"
    relation: implements
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-007"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-004"
    relation: relates_to
  - target: "TASK-003"
    relation: relates_to
  - target: "TASK-030"
    relation: relates_to
  - target: "TASK-032"
    relation: relates_to
  - target: "NFR-006"
    relation: relates_to
  - target: "ADD-008"
    relation: relates_to
  - target: "TS-003"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "docs", "control:protective", "control:information"]
---

# TASK-115 — First system administrator command and deployment documentation

- **Software item / unit:** SI-IDENTITY (ADD-008), deployment documents
- **Implements:** SR-032 AC 8, SR-025, SR-028, NFR-006
- **Mitigates:** RISK-005 (no default administrator), RISK-007
- **Depends on:** TASK-252
- **Size:** M (4 files)

## Objective

A host-only command creates the first system administrator, and the deployment guide explains a new installation from start to first login.

## Implementation detail

- `python -m app.identity.bootstrap_sysadmin`, run with `docker compose run --rm`. It prompts for the SR-032 AC 2 fields and reads the password twice with `getpass`; never from an argument or environment variable.
- It validates the password with `PasswordService`, creates the account ACTIVE with its password history and automatic group, and audits `ACCOUNT_CREATED` with no actor, all in one transaction.
- Any SYSADMIN in any state, deleted included, makes it change nothing and exit non-zero. A PostgreSQL advisory lock makes two simultaneous runs safe.
- `AccountService.create` needs an acting user, so the command uses the repositories and services below it. No HTTP route.
- `infra/DEPLOY.md`: fresh installation, first login, monitoring. `README.md`: correct what is stale only.

## Files likely touched

- `backend/app/identity/bootstrap_sysadmin.py` (new), `backend/tests/identity/`
- `infra/DEPLOY.md`, `README.md`; ADD-008, TS-003

## Acceptance criteria

- [x] On an empty database the command creates one active system administrator who can log in.
  Evidence: `backend/tests/identity/test_bootstrap_sysadmin.py::test_creates_one_active_system_administrator_who_can_log_in` (ACTIVE SYSADMIN, hash verifies, history row, automatic membership) and `::test_the_real_process_leaks_the_password_nowhere` (real process on a terminal); started-stack run of 2026-12-12 on a fresh Compose project (guide steps 1 to 4, then the command): `POST /api/v1/auth/login` through the reverse proxy answered 200 with `userType SYSADMIN`, a wrong password 401, and `https://localhost/` answered 200 `text/html`.
- [x] A weak password is rejected and nothing is written.
  Evidence: `::test_a_weak_password_is_rejected_and_nothing_is_written` (six rules), `::test_two_different_passwords_write_nothing`, `::test_a_missing_or_malformed_field_writes_nothing`, `::test_an_address_already_registered_writes_nothing`: the row counts of `account`, `password_history`, `group_membership` and `audit_log` stay 0.
- [x] With an existing system administrator in any state, or on a second simultaneous run, nothing changes and the exit code is not zero.
  Evidence: `::test_an_existing_system_administrator_in_any_state_changes_nothing` (INACTIVE, ACTIVE, DEACTIVATED, DELETED), `::test_the_refusal_is_enforced_inside_the_transaction_too`, `::test_two_simultaneous_runs_create_exactly_one` (two connections on PostgreSQL); on the started stack a second run exited 1 with "already exists".
- [x] The audit row has no actor; no password appears in output, logs, process arguments or files.
  Evidence: `::test_audit_row_names_the_account_and_has_no_actor_and_no_address`, `::test_the_password_appears_in_no_output_log_or_stored_row`, `::test_the_password_cannot_be_given_as_an_argument`, `::test_the_real_process_leaks_the_password_nowhere` (`ps` of the waiting process); on the started stack the password is in no service log, no audit row and not in the host process list while the command waited at the prompt. The password never reaches a file: it is read with `getpass` only, and its hash is the one stored value.
- [x] The guide, followed literally on an empty host stack, ends in a successful login.
  Evidence: `infra/DEPLOY.md` steps 1 to 4 and "First system administrator and first login", run on 2026-12-12 in a scratch tree and a project of its own (`t115sys`); substitutions recorded in the Build notes below. Login: HTTP 200 as above.

## Build notes (2026-12-12)

- Files: `backend/app/identity/bootstrap_sysadmin.py` (new), `backend/tests/identity/test_bootstrap_sysadmin.py` (new), `backend/tests/authz/test_no_role_decisions_outside_authz.py` (one exception entry: the existence query is a data rule), `infra/DEPLOY.md`, `README.md`; ADD-008 1.9, TS-003 1.7 (TC-003.8).
- The command connects as the runtime role (`DATABASE_URL`, ADR-0017): INSERT on four tables is all it needs, and `::test_the_runtime_role_can_run_the_command` runs it as that role.
- A fresh database has no automatic group (no migration or code creates one): the automatic-membership step then adds nothing, and the test seeds a group to prove the step.
- Erasing the only system administrator leaves a DELETED SYSADMIN; the command then refuses for good (rule unchanged) and no administrator can be created through the application. DEPLOY.md says so and tells the operator to keep two.

## QA review — round 1 (2026-12-12): APPROVED

No CRITICAL or HIGH finding. `traceability-check` on the CR-012 records and the records linked to and from TASK-115, TS-003, ADD-008, SR-023, SR-025, SR-028, SR-032, RISK-005 and RISK-007 (257 records): 0 errors. The 20 warnings were already there (W5 on in-review ADD-008 and draft TASK-111..113, W6 on obsolete SOUP and ADD records).

Checked and confirmed:
- **Password exposure.** The password is read only with `getpass`, twice. It reaches only `validate_policy` and `hash`. The policy error names the rules only, raised `from None`. A database error prints only the exception class, and the engine has `hide_parameters=True`. The audit row has no details. No logger call takes it. Process arguments: argparse accepts none (exit 2).
- **Refusal.** A SYSADMIN in any state is refused before the prompts, and again after `pg_advisory_xact_lock` inside the transaction. The key `0x4D485359` is the only advisory lock in the repository.
- **Runtime role.** ADR-0017 grants it INSERT on `account`, `password_history` and `group_membership`, and SELECT, INSERT on `audit_log`. `pg_advisory_xact_lock` is executable by PUBLIC. `test_the_runtime_role_can_run_the_command` passes.
- **New account.** It is ACTIVE, with `password_changed_at` set to now, so it is not expired under SR-025 AC 7. It gets a history row and its AUTO memberships.
- **ALLOWED entry.** `_sysadmin_exists` checks whether data exists: no actor is involved and no permission is decided. It is a data rule, like the `list_auto_groups_for_type` entry.

Carried findings (not blocking):
- **[MEDIUM] M-1 arc42 not updated for the new unit.** ADD-008 1.9 adds `U-ID-Bootstrap` and "first system administrator" to the responsibility. `docs/design/05-building-blocks.md:18` (the SI-IDENTITY row) and `:71-77` (the SI-IDENTITY unit list) do not have them, although TASK-253 added `U-ID-ObjectDeletion` to both. `docs/design/07-deployment-view.md` does not mention the host-only one-off command, which is a new way to create an administrator. Fix (documentation only, before Checkpoint C):
  - add the `U-ID-Bootstrap` bullet to section 5 and "first system administrator" to the row;
  - in section 7, add one line: `docker compose run --rm backend python -m app.identity.bootstrap_sysadmin`, runtime role, no port, see `infra/DEPLOY.md`.
- **[LOW] L-1 The shell login check breaks on some valid passwords.** `infra/DEPLOY.md:357-358` builds the JSON with `printf '{"email":"%s","password":"%s"}'`. A password that contains `"` (a policy special character) or `\` gives invalid JSON and a 422, which the guide does not explain. Fix: build the body with a JSON encoder, for example `python3 -c 'import json,sys; print(json.dumps({"email":sys.argv[1],"password":sys.stdin.read().rstrip("\n")}))' "$EMAIL" <<<"$PW"` (the password goes through standard input, not an argument). Or say that 422 means the password holds `"` or `\`, and use the browser.
- **[LOW] L-2 The database-failure branch is untested.** `backend/app/identity/bootstrap_sysadmin.py:186-189` has no test. Fix: add a test that forces a `SQLAlchemyError` in `create_first_sysadmin` (for example an `IntegrityError` from a patched `accounts.add`). It should assert exit 1, stderr holding only the class name and no password or address, and the four row counts at 0.
- **[LOW] L-3 The operator gets no hint on a connection failure.** When the database cannot be reached, the command prints only `Failed: OperationalError` (same lines). Fix: for `OperationalError`, add "cannot reach the database: is the stack started (step 3)?".

Observations:
- TC-003.8 cites SR-025 and SR-023 AC 6, but TS-003 `verifies` neither. TC-003.5 already does the same, and both SRs are verified by other TS records, so this is not a gap.
- The guide run replaced the image build and pull, the subnet, the project name and typing at the prompts. None of these touches the new section. Steps 1 to 4 already existed and were run on a fresh volume under CR-005. The run therefore proves AC 5 for what this task added. A build on a host with no cached images is SR-028 AC 7 and TASK-215's evidence, not this task's.
- **Last system administrator.** The rule comes from SR-032 AC 8 as approved, so it is not a defect of this task. The consequence is larger than the guide says:
  - `account:delete` lets every account erase itself (basis `OWNER`, `app/authz/service.py:220-224`), so a sole system administrator can erase themselves with a confirmation. A system administrator can also erase every other one. The application has no guard for the last one.
  - Once that happens, nobody can unlock (`account:unlock`), deactivate or reactivate accounts, manage groups or modules, or create a system administrator. ADMIN can still create PATIENT, DOCTOR and ADMIN accounts.
  - A locked-out doctor then stays locked out, which affects the availability of clinical information (RISK-007).
  - The only recovery is undocumented work on the database as the owner. "Keep two" does not prevent this.
  - For the human: a PRB, or a requirement change, either refusing to erase or deactivate the last non-DELETED SYSADMIN, or having AC 8 count only non-DELETED accounts.

## Verification

`cd backend && uv run pytest -q tests/identity`; a fresh Compose project brought up by following `infra/DEPLOY.md` only.

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-007, RISK-011 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:information`, `control:protective` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-11) — Rewritten to SR-032 1.2 AC 8 and CR-012 D-3. `infra/DEPLOY.md` and the smoke test already exist, so only the missing parts are planned; backup moved to TASK-254. `mitigates` RISK-011 removed (nothing left here controls it) and RISK-005 added.
- 1.4 (2026-12-12) — Build complete: command, tests and guide written; handed to QA (`draft` to `in_review`). Evidence under each criterion; no content change to the task's scope.
- 1.5 (2026-12-12) — QA review round 1: APPROVED (M-1, L-1 to L-3 carried, see above); `approved`.
