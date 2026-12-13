---
id: "TASK-261"
type: task
title: "Keep one active system administrator"
status: approved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-13"
updated: "2026-12-13"
links:
  - target: "SR-034"
    relation: implements
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-007"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "frontend", "control:design"]
---

# TASK-261 — Keep one active system administrator

- **Software item / unit:** SI-IDENTITY (ADD-008) lifecycle and erasure services; account list in the web app
- **Implements:** SR-034 AC 9
- **Mitigates:** RISK-005, RISK-007 (no one can manage accounts)
- **Decision:** CR-012 D-13
- **Depends on:** TASK-115, TASK-253
- **Size:** S

## Objective

Deactivating or deleting the last active system administrator is refused, by any route, so the installation always has one.

## Implementation detail

- One check in the service layer, used by deactivation and by deletion (erasure, including self-erasure): when the target is a SYSADMIN and no other SYSADMIN is ACTIVE, refuse.
- Concurrency: two administrators deactivating or deleting each other at once must not both succeed. Serialise the check and the change (for example a transaction-scoped advisory lock shared by the two paths, or locking the SYSADMIN rows), and test it on real PostgreSQL.
- The refusal is a 409 problem response with its own rule name, changes nothing (no dataset, no e-mail, no pending deletion) and writes a FAILURE audit row with the account identifier only.
- The web app shows the refusal message; no new screen.
- Regenerate the OpenAPI schema and frontend types only if the contract changes.

## Files likely touched

- `backend/app/identity/lifecycle.py`, the erasure service, `backend/app/audit/actions.py` or the existing failure action, the routers if the error mapping needs it
- `backend/tests/identity/`, `backend/tests/api/`; the account-list component if the message is not already shown
- ADD-008, TS-003 (SR-034)

## Acceptance criteria

- [x] The only active system administrator cannot delete its own account: 409, and nothing changes (no dataset, no e-mail, account still active). (It cannot deactivate itself already, SR-034 AC 1; only an active administrator can act, so these are the routes that reach the last one.) Evidence: `backend/tests/api/test_last_sysadmin.py::test_the_only_active_sysadmin_cannot_erase_itself` (409, type `last-active-system-administrator`, no dataset, no `pending_object_deletion`, no e-mail enqueued, account ACTIVE, session alive). The deactivation route is covered by `test_the_only_active_sysadmin_cannot_be_deactivated_by_a_stale_actor`.
- [x] With two active system administrators, one can be deactivated or deleted; the remaining one then cannot. Evidence: `test_with_two_active_sysadmins_one_can_go_and_then_the_other_cannot` (deactivation and erasure); `test_only_active_administrators_count` (pending, deactivated and erased administrators are not counted).
- [x] Two concurrent requests that would each remove one of the last two active administrators leave one active (real PostgreSQL; fails without the serialisation). Evidence: `test_two_administrators_removing_each_other_at_once_leave_one_active` and `test_deactivating_one_while_the_other_erases_it_leaves_one_active` (real PostgreSQL, two connections, two threads); both fail with the lock removed (mutant M1).
- [x] Each refusal leaves one FAILURE audit row with the account identifier and no e-mail address. Evidence: the FAILURE-row assertions in the two refusal tests (action, `account` target, uuid only, actor id; the e-mail address is in no column); dropping the audit write fails them (mutant M6).
- [x] Other account types are unaffected. Evidence: `test_other_account_types_are_unaffected_and_take_no_lock` (patient and doctor deactivated and erased with one system administrator; the lock is never taken).

## Verification

`cd backend && uv run pytest -q tests/identity tests/api`, then the full suite and every CI test set.

## Handoff notes (Developer)

- Implementation: `backend/app/identity/sysadmin_guard.py` (one rule, called by `LifecycleService.deactivate` and `ErasureService._erase`), `AccountRepository.lock_sysadmin_removals` / `active_sysadmin_ids`, `LastActiveSystemAdministratorProblem` (409), `responses` entries on the two routes (OpenAPI and generated types regenerated), `LifecycleActions.tsx` shows the problem detail for a refused deactivation or deletion.
- The ticks above are the Developer's evidence; QA approval is separate.
- PRB-111 (found here): the web app's delete request carries no confirmation body, so it cannot reach the erasure; the web test shows the 409 message when the API sends it.

## QA review — round 1 (2026-12-13): CHANGES REQUESTED

The behaviour is right. All CI test sets pass. Ten backend mutants and two web mutants were all killed. `traceability-check` reports 0 errors. One HIGH style finding blocks approval.

- **HIGH H-1 — Prettier violations in new lines.** `frontend/src/core/admin/accounts/LifecycleActions.tsx:12-16` (`refusalMessage`), `:102-107` and `:110-115` (the two new Alerts), and `frontend/src/core/admin/accounts/AccountsPage.test.tsx:353-355` (new test). `npx --no-install prettier --check` exits 1. `LifecycleActions.tsx` was clean at HEAD; the other differences in the test file are pre-existing. → Run `npx prettier --write src/core/admin/accounts/LifecycleActions.tsx`. In the test file, apply Prettier's output only to the new tests' hunks (`await userEvent.click(await screen.findByRole("button", { name: /delete permanently/i }));` on one line) and leave the untouched lines as they are.
- **MEDIUM M-1 — two documents still say the last system administrator can be erased.** `docs/design-outputs/architecture/ADD-008-identity-and-account-lifecycle.md:44` (`U-ID-Bootstrap`: "erasing the only system administrator leaves the installation without one and the command refuses for good ... the deployment guide tells the operator to keep two") and `infra/DEPLOY.md:342-349` ("If the only system administrator is erased (deleted) ..."). Both now contradict SR-034 AC 9 and this task. → Say that the application refuses to deactivate or erase the last active system administrator (SR-034 AC 9). Keep the advice to keep two for the cases that remain: a locked-out administrator, or a lost password with no reset.
- **MEDIUM M-2 — PRB-111's record is incomplete now that it is reproduced.** `docs/problem-reports/PRB-111-web-app-delete-account-sends-no-confirmation-body.md:27, 31, 35, 39`. QA reproduced it: in the real `AccountsPage`, an MSW handler captured the DELETE body as `""` with no Content-Type. `create_app()` on PostgreSQL answers a body-less `DELETE /api/v1/accounts/{id}` with 400 `validation-error` ("Request validation failed.", rule `missing`), and nothing changes. `LifecycleActions` is the only call site of `deleteAccount`, so no account of any type can be erased from the web app. This has been so since cd25243 (2026-06-23). → Replace "Read from the code only; not reproduced" with the reproduction. Widen Impact: SR-034 AC 5 and AC 6 and SR-024 AC 1 have no working UI path; erasure is reachable only by a direct API call with a session and CSRF token; the web tests that cover deletion mock the endpoint. In the safety evaluation, consider RISK-008 (a data subject's erasure cannot be carried out through the product) and whether verification records claim SR-034 AC 5/6 from the web tests. Leave the criticality to the human.
- **LOW L-1 — test naming and leftovers.** `backend/tests/api/test_last_sysadmin.py:325`: in `test_deactivating_one_while_the_other_erases_it_leaves_one_active`, B erases A, not itself (the docstring says so). → Rename it, for example `..._while_the_other_erases_it_...`. Also fix `:208`, a half-finished comment ("... remove two"), and `:341`, where the `repo` parameter of `services` is unused.
- **LOW L-2 — the RISK records do not list the new control.** This TASK `mitigates` RISK-005 and RISK-007, but neither record's control table names SR-034 AC 9 / TASK-261. → Architect or human: add the row when the RISK records are next updated. This does not block the task.

Checked and found sound:
- **Every route is covered.** `deactivate` and `_erase` (administrator and self-erasure) are the only paths that remove an ACTIVE account. No route or service changes `user_type`. The other status writes only add administrators: reactivate, activation, creation (INACTIVE), and the bootstrap (creates only). The same goes for `setup_test_data.py`, a dev script that is not in the image. unlock and resend do not change status.
- **The lock.** It is taken on the request session, so it is in the same transaction as the change, and before the check. It is taken only for SYSADMIN targets: mutant M5 is killed.
- **No deadlock.** Neither path holds a row lock when it waits for the advisory lock: the router's and `deactivate`'s reads are plain, and audit has no FK. The holders of `FOR KEY SHARE` (clinical writes, the e-mail task, FK inserts) never take the advisory lock. So a sysadmin erasure can wait for such a holder, but no cycle can form.
- **A refusal changes nothing.** One independent FAILURE row is written, with ids only. Reusing `ACCOUNT_DELETED`/`ACCOUNT_DEACTIVATED` with FAILURE follows the precedent of `ATTACHMENT_ACCESS`.
- **The two ALLOWED entries and the `[sysadmin]` change in `test_erasure_rekeying.py`** are justified data rules or a needed fixture.
- **The concurrency tests prove serialisation.** The second transaction starts only after the first has taken the lock and checked. Both tests passed 5/5 on the baseline. The lock removed (M1), the lock taken after the check (M7) and the erasure unguarded (M2) each fail them. A session-level lock (M8) hangs the suite: no pytest timeout.

Runs, on a scratch copy of the working tree:
- Backend: full pytest with coverage, 1930 passed, 13 skipped, 95.85 %. dicom_viewer: 91 passed.
- `infra/tests`: 189 OK. `check_image_pins` exit 0.
- Ruff check, Black, ruff format (9 files), mypy (145 files) and `uv lock --check` all exit 0.
- OpenAPI export: identical.
- Node 20.19.0: lint 0, typecheck 0, vitest 892 passed / 24 skipped. Regenerated `openapi.ts`: identical. Prettier `--check` on the two changed web files: exit 1 (H-1).
- Mutants M1 to M10 were all killed. The web mutants (Alert removed, `onError` removed) were killed.

## QA review — round 2 (2026-12-13): APPROVED

Every round-1 finding was checked against its text:
- **H-1 fixed.** `prettier --check` exits 0 on `LifecycleActions.tsx`. In `AccountsPage.test.tsx`, Prettier's output differs from the file in 12 places, all outside the new hunk (lines 299-360). HEAD has the same 12 differences, so they predate this task. CI has no Prettier step (`.github/workflows/`: 0 matches).
- **M-1 fixed.** ADD-008:44 and `infra/DEPLOY.md:342-350` now say the application refuses.
- **M-2 fixed.** PRB-111 1.1 has the reproduction, the wider impact, and the records that rest on mocked tests (the TASK-095 claim was checked), and its safety evaluation covers RISK-008. The criticality stays with the human.
- **L-1 fixed.** The test is renamed, the comment is completed and the unused parameter is removed.

Carried, not blocking:
- **LOW L-2 (from round 1).** RISK-005 and RISK-007 do not yet list the SR-034 AC 9 control. For the Architect or the human.
- **LOW L-3.** `infra/DEPLOY.md:345` says that if the only administrator "is locked out", no one can sign in and there is no supported way back. ADD-008:44 says the same. But a lockout ends by itself after 30 minutes (`LOCK_DURATION = 1800`, `backend/app/auth/lockout.py:20`), so only a lost password (or an expired one) is permanent. → Say "locked out (for 30 minutes)", or drop lockout from the list of permanent cases. The round-1 fix text suggested this wording, so the slip is QA's as much as the Developer's.
- **LOW L-4.** The "Developer notes — round 2" section sits after "Version history". → Move it above "Version history" the next time the record is edited.

Runs, on a scratch copy refreshed from the working tree:
- Backend: full pytest with coverage, 1930 passed, 13 skipped, 95.85 %.
- `test_last_sysadmin.py` and `test_erasure_rekeying.py`: 41 passed. Mutants M1 (no lock), M2 (erasure unguarded) and M7 (lock after check) were killed again, against the renamed test too.
- Ruff check, ruff format (9 files), Black, mypy (145 files): all exit 0. OpenAPI export: identical.
- Node 20.19.0: lint 0, typecheck 0. vitest: 892 passed / 24 skipped; `AccountsPage.test.tsx` 13 passed.
- `traceability-check` (TASK-261, TS-003, ADD-008, SR-034, PRB-111, CR-012 plus one hop): 0 errors. The 8 W5 warnings all point at the `in_review` ADD-008/TS-003 and clear on their approval.

## Version history

- 1.0 (2026-12-13) — Created (CR-012 D-13, GitHub sancharly/medhub#30).
- 1.1 (2026-12-13) — Built; handed to QA (`draft` to `in_review`).
- 1.2 (2026-12-13) — QA review round 1: CHANGES REQUESTED (H-1, M-1, M-2, L-1, L-2 above); `in_review` to `draft`.
- 1.3 (2026-12-13) — Round-2 fixes by the Developer (H-1, M-1, M-2, L-1); handed back to QA (`draft` to `in_review`). L-2 is for the Architect or the human.
- 1.4 (2026-12-13) — QA review round 2: APPROVED (L-2, L-3, L-4 carried); `in_review` to `approved`.

## Developer notes — round 2

- H-1: `prettier --write` on `LifecycleActions.tsx` (check exits 0). In `AccountsPage.test.tsx` only the one line in the new test was changed; `prettier --check` on that file still exits 1 because of differences in earlier lines that predate this task, none inside the new tests' hunks (as QA asked).
- M-1: `ADD-008` (`U-ID-Bootstrap`) and `infra/DEPLOY.md` now say the application refuses to deactivate or erase the last active system administrator (SR-034 AC 9) and keep the "keep two" advice for lockout and lost passwords. ADD-008 stays 1.10, `in_review`.
- M-2: PRB-111 updated with the reproduction, widened impact, the verification records that rest on mocked web tests (TASK-095; RISK-008's control row via TS-003) and a proposed criticality of `major`. Not fixed.
- L-1: test renamed to `test_deactivating_one_while_the_other_erases_it_leaves_one_active`; the unfinished comment completed; the unused `repo` parameter removed.
