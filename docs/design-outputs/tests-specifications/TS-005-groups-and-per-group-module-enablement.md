---
id: TS-005
type: test-specification
title: Groups and per-group module enablement verification
status: approved
version: "1.9"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-14"
links:
  - target: SR-014
    relation: verifies
  - target: SR-015
    relation: verifies
tags:
  - level:unit
  - class:B
---

# TS-005 — Groups and per-group module enablement verification

## Scope

Software requirements covered: SR-014, SR-015.
Software items under test: SI-GROUPS, SI-AUTHZ, SI-FE-CORE, SI-FE-MODREG.
Levels: unit, integration.

## Preconditions and environment

Build: branch `doc/agentic-os-migration`, commit `40401a1`. Backend Python 3.12 with the
dependencies locked in `backend/uv.lock`; frontend Node 24 LTS (build stage node:24.22.2-trixie-slim; CI node-version 24) with `frontend/package-lock.json`.
Unit and service tests run with no external services (in-memory repositories). Tests marked *real DB* require a
PostgreSQL 16 container through testcontainers and therefore a working Docker daemon.
Exact SOUP versions: the `soup` records in [`../../soup/`](../../soup/).

## Test cases

| ID | Verifies | Automated test reference | Expected result | Pass criteria |
|---|---|---|---|---|
| TC-005.1 | SR-014 | `backend/tests/groups/test_group_service.py`, `backend/tests/groups/test_membership.py`, `backend/tests/api/test_groups_router.py` | Group CRUD works; membership is assigned automatically by user type and manually | Name uniqueness enforced; both membership paths covered |
| TC-005.2 | SR-015 | `backend/tests/groups/test_module_enablement.py`, `backend/tests/authz/test_module_guard.py`, `backend/tests/modules/test_module_gating.py` | A module is reachable only for groups where it is enabled | Disabled group receives a denial, not an empty success |
| TC-005.3 | SR-014, SR-015 | `frontend/src/core/admin/groups/GroupsPage.test.tsx` | The admin UI creates groups, manages members and toggles modules | Each action asserted against the typed client |
| TC-005.4 | SR-014 (AC 4), SR-026 AC 6 | `backend/tests/groups/test_groups_of.py` (real DB): `test_groups_of_characterisation`, `test_groups_of_lists_a_group_once_per_account`, `test_groups_of_skips_a_membership_whose_group_is_missing`, `test_groups_of_query_count_constant` (the PRB-024 case), `test_module_gate_query_count_constant` (module gating: `ModuleAccessGuard.is_module_enabled` and the two repository calls of `GET /me/modules`), (TASK-220, RISK-004) | `GroupService.groups_of` returns the same set of groups before and after the single-query rewrite for 0, 1 and several AUTO and MANUAL memberships, a group once per account, a membership without a group row skipped; the query count of `groups_of` and of the module-gating paths is equal for 1, 10 and 100 memberships. Order is unspecified (no ORDER BY) and compared sorted | All listed tests pass; the characterisation tests were green on the per-membership implementation (`c69d7dc`) and `test_groups_of_query_count_constant` failed there with `{1: 3, 10: 12, 100: 102}`; the module-gating test passes on it (constant 3 queries) and fails with a planted N+1 |
| TC-005.5 | SR-015 (AC 5) | `frontend/src/modules/useMyModules.test.tsx`: `module disabled elsewhere disappears within 60 s`, `module enabled elsewhere appears within 60 s`, `remount (next navigation) refetches`, `failed refetch keeps the last known modules`, `the change shows within 60 s when the server and the network are slow` (1 s MSW delay, change right after the server read), `a failed refetch leaves the cached list in place`, `admin module mutation invalidates myModules`, `admin add-member mutation invalidates myModules`, `admin remove-member mutation invalidates myModules`, `only useMyModules calls apiClient.listMyModules()`, `only queryKeys.ts spells the myModules key` (TASK-221, TASK-237, RISK-004) | A change of a module's enablement made by someone else reaches the list read by `useMyModules` (observed through a test-only probe component in the test file) within 60 s (interval refetch every 50 s) or on the next mount, without a reload; a failed refetch keeps the last known list; the administrator's own mutations (module toggle, member add or remove) invalidate the list; one hook and one key spelling serve every module-dependent reader | All listed tests pass; each fails when its mechanism is removed by hand (a 60 s interval: 4 fail; no `refetchInterval`: 4 fail; no `refetchOnMount`: remount fails; the query function swallowing an error into `[]`: 2 fail; no invalidation in `GroupModules`, in the add-member or in the remove-member path: 1 fails each; the key spelled inline: the key test fails) |
| TC-005.6 | SR-015 (AC 3, AC 4) | **Retired 2026-11-25 (CR-008 D-5): the viewer link it verified is removed; SR-015 AC 3 and AC 4 keep their server-side verification, TC-005.2.** Formerly `frontend/src/core/clinical/AttachmentItem.test.tsx` (TASK-146, PRB-017, RISK-004); the file now verifies SR-017 AC 11 (TC-019.12). | Not executed | Retired; the ID is not reused |
| TC-005.7 | SR-015 (AC 3, AC 4) | `frontend/src/modules/ModuleGate.test.tsx`: `renders the module page when the module is in the user's list`, `shows the not-available page with a way back, and never imports the chunk, when the module is not in the list`, `shows nothing of the module while the list is pending (fail closed)`, `shows nothing of the module when the first load fails (fail closed)`, `keeps the module page when a refetch fails (RISK-004)`, `replaces the module page with the not-available page within 60 s of a disablement`; `frontend/src/app/App.test.tsx::treats a registered /modules/<key>/ route as registry-owned and gates it`; `frontend/src/core/nav/AppNavigation.test.tsx` (`AppNavigation module entries`: `shows the entry of an enabled module`, `hides the entry of a module that is not in the list`, `keeps the entry of an enabled module when a refetch fails (RISK-004)`) (TASK-101, RISK-004, RISK-001) | The client gate of a module route (the server `ModuleAccessGuard` stays the control, TC-005.2): the route's page mounts, and so its lazy chunk is imported and its requests are issued, only when the module key is in the list read by `useMyModules`. A module not in the list gets the "This module is not available to you" page with a link back and no chunk import; while the list has never loaded (pending, or the first load failed) nothing of the module renders (a progress indicator, or an alert after the failure); a failed refetch keeps the module page (last list kept); a module's optional navigation entry appears only while the module is in the list | All listed tests pass on Node 24.22.2 and 20.19.0. Negative control (2026-11-27): the gate's key check replaced by `if (false)` makes `shows the not-available page ...`, `replaces the module page ...` and the `App.test.tsx` case fail; the gate treating a failed refetch as not loaded (`if (!modules || isError)`) makes `keeps the module page when a refetch fails` fail (it asserts after the batched re-render, QA-R1-1) |
| TC-005.8 | SR-015 (AC 5) | `frontend/src/core/clinical/AttachmentItem.test.tsx`: `shows and hides the viewer action within 60 s of an enablement change`, `offers only Download when the module is not in the user's list`, `offers no viewer before the list has loaded, nor when the first load fails (fail closed)` (waits for the retried request and a re-render), `keeps the viewer action when a refetch fails (RISK-004)` (TASK-101, RISK-004) | An attachment action of a module (here a test module registered for the test only) appears within 60 s (interval refetch every 50 s) of the module being enabled for the user, and disappears within 60 s of it being disabled, with no reload; it is absent before the first successful load and when the first load fails. The one reader of the module list is `useMyModules` | All listed tests pass. Negative control (2026-11-27): the action rendered for every registered module, without filtering by the list, makes the three listed tests and the disabled-module case of TC-019.12 fail |
| TC-005.9 | SR-014 (AC 3), SR-027 (AC 3, AC 4) | `backend/tests/api/test_group_member_by_email.py` (real DB): `test_add_by_account_id`, `test_add_by_email_address`, `test_add_by_email_address_normalised_like_login`, `test_unknown_email_address_is_404_with_a_clear_detail`, `test_unknown_account_id_is_404`, `test_both_or_neither_field_is_422`, `test_422_detail_fits_both_cases`, `test_authorisation_comes_before_the_422`, `test_audit_row_has_the_account_id_and_no_address` (a padded, mixed-case address; searched in any case in the log and the audit row); `frontend/src/core/admin/groups/GroupsPage.test.tsx`: `an e-mail address typed in the member field is sent as email, not as accountId`, `a refused addition shows the server's reason and keeps the typed value`; `frontend/tests/e2e/profile.pw.ts`: `a member can be added by e-mail address, as the field says (PRB-114)` (TASK-270, PRB-114) | A group member is added by account id or by e-mail address (204): the address is normalised as at login (trimmed, lower case); an address that matches no account is 404 `account-not-found` ("No account has this e-mail address."), an unknown id is 404 `account-not-found` ("Account <id> not found."); a doctor posting `{}` gets 403 before the 422; both fields or neither is 422 ("Give an account id or an e-mail address, but not both."); the audit row `GROUP_MEMBER_ADD` names `group_id:account_id` and neither it nor the log holds the address. The member field sends `email` when the value contains `@`, else `accountId`; a refused addition shows the problem detail under the field and keeps the typed value; a value with no `@` that is not an account id (a name, an address without `@` or with a full-width `＠`) sends nothing and shows "Enter the account's e-mail address or its account id." (`GroupsPage.test.tsx`: three cases, and an account id is sent as `accountId`; `useMyModules.test.tsx` types an account id) | All listed tests pass. The two web tests and the two API cases for the address failed before the fix (`accountId` sent, no message; 400 for an address) and the system spec was `test.fail` until TASK-270 (TC-012.7) |

## Acceptance criteria (class B unit level, §5.5.3)

- Data flow: enablement changes are read by the guard on the next request.
- Boundary: a user in several groups with conflicting enablement resolves to enabled.
- Module-gated attachment unit (`AttachmentItem`): TC-005.6 was retired 2026-11-25 (CR-008 D-5); from 1.7 (TASK-101) the unit reads the list again, only through `useMyModules`, and only when a registered module declares an attachment action (TC-005.8). The module gate (`ModuleGate`) is verified by TC-005.7.

## Notes

TC-005.3 verifies the admin action; its propagation to other users' UI is verified by TC-005.5 (PRB-015, TASK-221).

## Version history

- 1.1 (2026-10-30): approved (self-approved).
- 1.2 (2026-11-14): TASK-220. Added TC-005.4 (`groups_of` characterisation and constant query count); `test_membership.py::test_groups_of_returns_groups_for_all_memberships` now stubs `groups_for_account` (TC-005.1). Content change, so the approval record is removed. `in_review`.
- 1.2 (2026-11-14, round 2): TC-005.4 lists `test_module_gate_query_count_constant`; stub test asserts the repository call. Still `in_review`.
- 1.2 (2026-11-14): QA review of TASK-220 (round 2): `approved` (status only; content unchanged).
- 1.3 (2026-11-14): TASK-221. Added TC-005.5 (module refresh within 60 s, on remount, kept on failure, invalidation by admin mutations) and rewrote the note on PRB-015. Content change, so the approval is removed. `in_review`.
- 1.4 (2026-11-14): TASK-221 round 2. Interval 50 s, latency test, stronger failed-refetch test, add-member test; TC-005.5 lists them. Still `in_review`.
- 1.4 (2026-11-14) — QA review of TASK-221 (round 2): `approved` (status only; content unchanged).
- 1.5 (2026-11-14) — TASK-146 (CR-006 D-9; PRB-017): added TC-005.6 (`AttachmentItem` unit test, SR-015 AC 3 and AC 4) and a unit acceptance criterion. Content change, so the approval of 1.4 is cleared: `in_review`.
- 1.5 (2026-11-14) — QA review of TASK-146 (round 1): `approved` (status only; content unchanged).
- 1.6 (2026-11-25) — TASK-237 (CR-008 D-5; PRB-048): TC-005.6 retired (viewer link removed, SR-015 AC 3 and AC 4 stay verified by TC-005.2); TC-005.5 reworded (the hook is observed through a test probe, not the link) and its tests re-pointed; unit acceptance line retired. Content change, so the approval of 1.5 is cleared: `in_review`.
- 1.6 (2026-11-25) — QA review of TASK-237 (round 1): `approved` (status only; content unchanged).
- 1.7 (2026-11-27) — TASK-101 (issue #29; SR-015 AC 3, AC 4, AC 5, RISK-004): added TC-005.7 (client module gate, fail closed, last list kept) and TC-005.8 (the attachment action follows the list within 60 s); unit acceptance line updated; TC-005.6 stays retired (IDs are not reused). Content change on an approved record, so the approval record is cleared: `in_review`.
- 1.7 (2026-11-27, round 2) — TASK-101 QA round 1 (QA-R1-1 to QA-R1-3): TC-005.7 records the failed-refetch mutant and the nav-entry case; TC-005.8 lists the failed-refetch case and the retried first-load case. Still `in_review`.
- 1.7 (2026-11-27) — QA review of TASK-101 (round 2): `approved` (status only; content unchanged).
- 1.8 (2026-12-14) — TASK-270 (CR-012 plan row 10h, PRB-114). Added TC-005.9 (add a member by e-mail address or id, 404 for an unknown address, 422 for both or neither, audit row without the address, the web page sends `email` and shows a refusal). Content change on an approved record: approval cleared, `in_review`.
- 1.8 (2026-12-14) — QA review of TASK-270 (round 1): `approved` (status only; content unchanged).
- 1.9 (2026-12-14) — TASK-270 QA round 1 follow-up (M-1, L-1, L-3, L-4). TC-005.9 quotes the message of an unknown id, the 422 wording, the authorisation-first test, the case-insensitive log check and the pre-send check of the member field. Content change: approval cleared, `in_review`.
- 1.9 (2026-12-14) — QA follow-up check of TASK-270: `approved` (status only; content unchanged).
