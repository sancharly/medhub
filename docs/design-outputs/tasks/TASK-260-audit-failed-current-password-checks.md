---
id: "TASK-260"
type: task
title: "Audit a failed current-password check on the password change"
status: approved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-023"
    relation: implements
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-006"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "PRB-088"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "audit", "control:protective"]
---

# TASK-260 — Audit a failed current-password check on the password change

- **Software item / unit:** SI-AUTH password change endpoint, SI-AUDIT actions
- **Implements:** SR-023 AC 1
- **Mitigates:** RISK-005, RISK-006
- **Resolves:** PRB-088, through CR-012
- **Depends on:** TASK-250
- **Size:** S (2 product files, plus tests)

## Objective

Each wrong current password on `POST /auth/password` leaves one FAILURE audit entry, even though the request ends in a 400.

## Implementation detail

- Record a FAILURE event for the signed-in account before the `ValidationProblem` is raised. A FAILURE row is committed on its own transaction (ADR-0016), so it survives the rollback.
- Correct the vacuous assertion named in PRB-088 and reverse its pinning test.
- The response is unchanged. Out of scope: an attempt limit, which needs an SR-029 change.

## Files likely touched

- `backend/app/api/routers/auth.py`, `backend/app/audit/actions.py`
- `backend/tests/api/test_auth_router.py`, `backend/tests/audit/`, and the TS that covers SR-023 AC 1 (TS-009; TS-001 TC-001.11 also, round 2)

## Acceptance criteria

- [x] N wrong current passwords leave N committed FAILURE entries with actor, time and source address (real PostgreSQL; fails without the change).
  Evidence: `test_wrong_current_password_leaves_one_committed_failure_row_per_attempt` (TC-009.15): 3 wrong attempts, 3 committed `PASSWORD_CHANGE_FAILED` rows read on a separate session; with `auth.py` reverted it fails (`assert 0 == 3`).
- [x] The password stays unchanged and no session ends; the response is still 400 with rule `CURRENT_PASSWORD_INCORRECT`.
  Evidence: the same test asserts 400, the rule and the stored hash still verifying; the unit test asserts `list_account_session_ids` and `invalidate` are not called. No frontend change.
- [x] No entry contains a password.
  Evidence: target is the account id (closed shape, `AuditFieldError` otherwise); the real-DB test asserts the wrong password is in no stored field.

## Verification

`cd backend && uv run pytest -q tests/api/test_auth_router.py tests/audit`, then the full suite.

## QA review — round 1 (2026-12-11): CHANGES REQUESTED

The code change is correct and verified: with `auth.py` reverted both new tests fail (`assert 0 == 3`; `record` called 0 times); with `AuditService.record` mutated to keep FAILURE rows in the request transaction the real-DB test fails (`assert 0 == 3`), so the row survives the rollback only through the independent write. Full suite 1786 passed, 10 skipped; Black, Ruff check, Ruff format and mypy clean. `traceability-check` on TASK-260, TS-009, PRB-088 and their links: 0 errors. The findings are records that still describe the old behaviour.

1. **[HIGH] TS-001 TC-001.11 still says the wrong-current-password test asserts "no audit row".** `docs/design-outputs/tests-specifications/TS-001-authentication-password-policy-lockout-and-session.md:54` (approved) lists `TestChangePasswordWrongCurrentPassword: 400 validation-error on currentPassword, no password change, no audit row, no commit, no session invalidation`. The test now asserts one `PASSWORD_CHANGE_FAILED` FAILURE row, so an approved verification record contradicts the code. → Replace "no audit row" with "one `PASSWORD_CHANGE_FAILED` FAILURE row (TC-009.15)", bump TS-001's version, set it to `in_review` with a version-history line, and list it under "Files likely touched".
2. **[MEDIUM] arc42 section 11 still lists PRB-088 as open technical debt.** `docs/design/11-risks-and-technical-debt.md:65`: "the attempt leaves no audit row ... PRB-088 (minor, open)". → Reword as for PRB-060 at line 41: the failed check is audited since CR-012 (TASK-260); what remains is the missing attempt limit (needs an SR-029 change), PRB-088 resolved.
3. **[MEDIUM] RISK-006 change analysis says PRB-088 "stays as an accepted anomaly".** `docs/risks/RISK-006-incomplete-audit-trail.md:108`, contradicted by CR-012 D-11 and by this task's `mitigates RISK-006` link. → Add TASK-260 to the CR-012 change-analysis paragraph (failed current-password checks are now recorded, independent write) and remove the accepted-anomaly sentence; RISK-006 stays `in_review` for the human.
4. **[LOW] PRB-088 record hygiene.** `docs/problem-reports/PRB-088-*.md:9`: `updated` is still `2026-11-16` although version 1.2 is dated 2026-12-11 → set `2026-12-11`. Lines 48-50: the 1.2 entry is above 1.0 and 1.1 while the list is ascending → move it to the end.
5. **[LOW] Wording in this task.** Objective, line 35: "also though" → "even though".

Checked, no finding: the password is in no stored column (all string columns are scanned); the response, the stored hash and the sessions are unchanged; no attempt limit is added (D-11). `AuditAction` reaches neither `openapi.json` nor the frontend, and the writer's action set is built from `vars(AuditAction)`, so no other list needs the new value. Patching `AuditService` in `test_wrong_current_password_is_400_on_current_password` hides nothing: with the `MagicMock` session the real independent write cannot run, and the real-DB test covers it. The class docstring of `TestChangePasswordWrongCurrentPassword` does not say that nothing is audited, so it needs no change; the stale statement is the one in TS-001 (finding 1).

## QA review — round 2 (2026-12-11): APPROVED

All five round-1 findings are fixed, checked with `git diff`: TS-001 TC-001.11 now names one `PASSWORD_CHANGE_FAILED` FAILURE row (TC-009.15), version 1.12, `in_review`, history line; arc42 section 11 keeps only the missing attempt limit, PRB-088 resolved; RISK-006 change analysis names TASK-260 and no longer calls PRB-088 accepted (stays `in_review` for the human); PRB-088 `updated` is 2026-12-11 and its history is in order; the Objective reads "even though". No code or test file changed since round 1 (same diff, file times before the round-1 runs); the task's tests rerun: 27 passed. `traceability-check` over TASK-260, TS-009, TS-001, PRB-088, RISK-006 and their links (52 records): 0 errors; the W5 warnings are records awaiting the human, and those on TS-001 and TS-009 clear with this approval.

QA corrections made with the approval (records only): TS-001 `updated` set to 2026-12-11 (it still read 2026-11-15 for version 1.12); the round-1 text of finding 5 restored (the wording fix had also replaced it); this history list put back in descending order.

## Version history

- 1.4 (2026-12-11) — QA round 2: APPROVED (`in_review` to `approved`).
- 1.3 (2026-12-11) — Round 2: the five QA findings answered (records only). `draft` to `in_review`.
- 1.2 (2026-12-11) — QA round 1: CHANGES REQUESTED (`in_review` to `draft`); one HIGH, two MEDIUM, two LOW findings recorded.
- 1.1 (2026-12-11) — Built: `PASSWORD_CHANGE_FAILED` added and recorded in `change_password` before the 400; tests in `test_auth_router.py` and `test_failure_audit_persistence.py`; TS-009 TC-009.15; arc42 8.4 names the event. `draft` to `in_review`.
- 1.0 (2026-12-11) — Created on the human's decision at the CR-012 Plan gate (GitHub sancharly/medhub#30).
