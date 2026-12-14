---
id: "TASK-263"
type: task
title: "List only active consent grants and refuse a revoke that changes nothing"
status: approved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
links:
  - target: "SR-008"
    relation: implements
  - target: "SR-036"
    relation: implements
  - target: "RISK-001"
    relation: mitigates
  - target: "PRB-118"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-118", "backend", "frontend", "control:design"]
---

# TASK-263 — List only active consent grants and refuse a revoke that changes nothing

- **Software item / unit:** SI-AUTHZ (ADD-007) `ConsentService`, `consents` router; web app Consent page (`ConsentPage`, `ConsentList`, `RevokeAction`)
- **Implements:** SR-008 AC 3, AC 4; SR-036 AC 7
- **Mitigates:** RISK-001 (clinical data disclosed against the patient's withdrawal)
- **Resolves:** PRB-118, through CR-012
- **Depends on:** TASK-111 approved (its spec files are final before this task removes a `test.fail`)
- **Size:** M
- **Test-first:** yes. The reproductions are written and seen failing before the fix.

## Objective

A patient who presses Revoke on the Consent page withdraws the doctor's access, or is told that nothing changed. The page shows only the grants that give access.

## Defect (from PRB-118 and TASK-111 QA round 1)

Grant, revoke, grant again: `GET /me/consents` returns two rows, the revoked one with `active: false`; the page shows both the same way, each with Revoke. `DELETE /consents/{revoked id}` answers 204 because `ConsentService.revoke` returns early for an inactive grant (`backend/app/authz/consent.py:83`); the doctor keeps access through the active row. The same shape follows from granting the same doctor twice (`ConsentService.grant` always inserts): two active MANUAL rows, one revoke leaves access.

## Design decisions (Architect; confirm at the plan gate)

1. **`GET /me/consents` returns active grants only.** The endpoint answers "who has access" (SR-036 AC 7); revoked grants stay in the database and the audit log as history. The `active` field stays in the response (always `true`) so the contract does not break. Alternative considered: the page filters on `active` and the API is unchanged. Rejected as the only fix: every other client would keep the trap; the page still ignores rows that are not active, as defence in depth.
2. **`DELETE /consents/{id}` of a grant that is no longer active answers 409** (`consent-grant-not-active`, problem response) and changes nothing; no audit SUCCESS row. A stale page (two tabs) then tells the patient, and refetches. Alternative: keep 204 (idempotent DELETE). Rejected: a 204 is what the patient reads as "revoked" (PRB-118).
3. **A MANUAL grant for a doctor who already has an active MANUAL grant from this patient creates no second row**: the existing grant is returned (201 with the existing id; no second CONSENT_GRANTED row). APPOINTMENT grants are per appointment (SR-036 AC 4) and are not merged.

No SR change is needed: SR-008 AC 3/4 and SR-036 AC 7 already require this.

## Implementation detail

- `ConsentService.list_grants` (or the router) returns active grants only; `ConsentRepository.list_active_for_patient` if a query is added.
- `ConsentService.revoke(grant_id)`: an inactive grant raises a new `ConsentGrantNotActiveProblem` (409) instead of returning; the router's 404 for a grant of another patient is unchanged and checked first.
- `ConsentService.grant`: for MANUAL, return the active MANUAL grant of the pair if one exists (lock or unique partial index if a concurrent double submit must be covered; a partial unique index `(patient_id, doctor_id) WHERE active AND source_type = 'MANUAL'` with a migration is preferred, as it holds under concurrency).
- Router: `responses` entry for 409 on the DELETE; regenerate `backend/openapi/openapi.json` and `frontend/src/api/generated/openapi.ts` per CLAUDE.md.
- Web app: `ConsentList` renders only `grant.active` rows; `RevokeAction` shows the problem detail on 409 and refetches the list (SR-027 AC 3).

## Files likely touched

- `backend/app/authz/consent.py`, `backend/app/api/routers/consents.py`, `backend/app/api/errors.py`, `backend/app/db/repositories/consent_repo.py`, a migration (partial unique index)
- `backend/tests/authz/`, `backend/tests/api/` (real-PostgreSQL test of the scenario)
- `frontend/src/core/consent/ConsentList.tsx`, `RevokeAction.tsx`, `ConsentPage.test.tsx`
- `frontend/tests/e2e/appointments.pw.ts` (remove `test.fail` of PRB-118; add the duplicate-row case)
- OpenAPI and generated types; records below

## Acceptance criteria

- [x] AC 1 — Reproduction first: a backend test on `create_app()` with real PostgreSQL does grant, revoke, grant again, then DELETE of the revoked grant, and asserts the fixed behaviour: 409, `/me/consents` holds one row, and a DELETE of that row then makes the doctor's next read 403. Committed before the fix, it fails (204 on the revoked row, two rows listed); with the fix it passes.
- [x] AC 2 — `GET /me/consents` lists only active grants; after grant, revoke, grant it returns one row, the active one (SR-036 AC 7).
- [x] AC 3 — DELETE of a revoked grant answers 409 `consent-grant-not-active`, writes no CONSENT_REVOKED SUCCESS row and changes no grant; DELETE of another patient's grant still answers 404; DELETE of the active grant answers 204 and the doctor is refused on the next request (SR-008 AC 4).
- [x] AC 4 — Two MANUAL grants for the same doctor, sequential and concurrent (real PostgreSQL, two connections), leave one active MANUAL row; one revoke then removes the doctor's access. An APPOINTMENT grant beside a MANUAL one is unaffected (SR-036 AC 4 tests still pass).
- [x] AC 5 — Web: the Consent page shows only active grants; a 409 on Revoke shows the problem detail and refetches (vitest with MSW). In `frontend/tests/e2e/appointments.pw.ts` the `test.fail` of "a revoked consent is no longer listed as a grant (PRB-118)" is removed and the spec passes on Chromium, Firefox and WebKit; a new spec step covers grant, revoke, grant (one row listed).

## Verification

```
cd backend && uv run pytest -q tests/authz tests/api -k "consent"
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/consent
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts appointments.pw.ts   # Node 20, started stack (TS-012 TC-012.7)
```

Then every CI test set, on Node 20: `backend-quality` (Ruff, Black, mypy), `backend-tests` (full pytest with coverage, dicom_viewer), `frontend-quality` (lint, typecheck), `frontend-tests` (`npm test -- --run`), `openapi-lint` (export regenerated and committed, `openapi.ts` identical), `image-pins` (`infra/tests`), `object-store-integration` if a file it covers changes. The five workflow specs of TASK-111 on three engines: no unexpected result. `traceability-check` on TASK-263, PRB-118, CR-012, TS-002, RISK-001, SR-008, SR-036: 0 errors.

## Record updates in this task

Each edited approved record has its approval record cleared, goes to `in_review` and gets a version-history line.

- **TS-002:** add a test case (or extend the SR-008 case) for grant, revoke, grant; the 409; the duplicate MANUAL grant; the web list of active grants.
- **RISK-001:** add a control row "A revoke of a grant that is no longer active is refused; the patient's list shows only grants that give access; one active manual grant per doctor (CR-012, PRB-118)" — Design — SR-008 AC 3/4, SR-036 AC 7; TASK-263 — TS-002 (the new case). No score change proposed; the human re-approves.
- **ADD-007:** one line on the revoke and list rules (Document Writer may do the arc42 side).
- **PRB-118:** Resolution filled; `investigating → resolved` when QA approves. Criticality and closing stay with the human.

## Developer notes (handoff to QA)

- AC 1: `backend/tests/integration/test_consent_revocation_flow.py` was written first (not committed: the orchestrator commits) and seen failing (4 of 5 failed: two rows listed, 204 on the revoked row, no merge of a second manual grant). With the fix all 5 pass.
- Backend: `ConsentGrantNotActiveProblem` (409, `consent-grant-not-active`); `ConsentRepository.list_active_for_patient`, `get_active_manual`, `add_manual` (savepoint; the loser of a concurrent insert reads the winner's row); `list_for_patient` removed (unused after the change). Migration 0015 builds `uq_consent_grant_active_manual`; before it, every active MANUAL row of a pair beyond the oldest (`created_at`, `id`) is set inactive with `revoked_at` = now, so the doctor's access does not change; nothing is deleted and no audit row is written (no person acted). Tested on a populated table (`test_migration_0015_one_active_manual_grant.py`).
- Web: the page filters on `active` (so the empty message shows when only revoked rows come back) instead of `ConsentList`; `RevokeAction` passes the problem (not the bare error) to the toast, so the detail shows, and refetches on any error.
- Existing tests changed because the list no longer holds revoked rows: `test_consent_and_appointments_flow.py` (Case A list is empty; the audit test reads the grant id from the table), `test_erasure_rekeying_db.py` (head is 0015), `test_migration_0012_indexes.py` (drift at 0011 now includes the new index), `test_consent_service.py`.
- Not done, for the human or QA: TS-012 TC-012.7 still says PRB-118 is stated under `test.fail`; the sentence is stale now (record not in this task's list, left unedited). RISK-001 control row "verified by" cell says "to be confirmed by QA". Records edited and returned to `in_review`: TS-002 1.12, RISK-001 1.10, ADD-007 1.3; PRB-118 stays `investigating` until QA approves.
- Verification run (HEAD working tree, Node 20): backend pytest 1954 passed, 13 skipped, coverage 95.99% (gate 85); dicom_viewer 91 passed; `infra/tests` 189 OK; `check_image_pins.py` 0; vitest 897 passed, 24 skipped; eslint and tsc clean; ruff, black, mypy, `uv lock --check` clean; OpenAPI export regenerated and identical to the committed file; e2e on a fresh throwaway stack (project `t263`, `down -v` done): 142 passed, 3 skipped, exit 0 on Chromium, Firefox, WebKit and prb113 (the remaining marks are the expected `test.fail` of PRB-113, 114, 115, 116, 117, 119, 120, 121; PRB-118 specs pass on all three engines).

## QA review — round 1 (2026-12-14): CHANGES REQUESTED

The behaviour is right and well tested: every AC holds, the reproduction fails on HEAD 757941f (4 of 5) and passes with the fix, 12 mutants are all killed, three simultaneous grants that block on the index leave one row (5 of 5 runs), and the five workflow specs pass on a fresh stack (142 expected, 3 skipped, 0 unexpected; PRB-118 specs pass on all three engines). Three things block approval.

- **H-1 (HIGH) Prettier violation in a new line** — `frontend/src/core/consent/ConsentPage.test.tsx:246-248` (test "PRB-118: a list with only revoked grants shows the empty message"): `npx --no-install prettier --check` fails on this hunk; Prettier puts the handler on one line. → Reflow only that hunk to ``http.get(`${BASE}/me/consents`, () => HttpResponse.json([{ ...manualGrant, active: false }]))``. The other Prettier differences in this file (lines 56, 85, 176) and in `RevokeAction.tsx:33` are already at HEAD: leave them.
- **M-1 (MEDIUM) Migration 0015 is not in the deployment documentation** — `infra/DEPLOY.md:492` ("Migrations 0011 and 0012: index builds block writes"), `docs/design/07-deployment-view.md:68` (lock windows) and `docs/design/05-building-blocks.md:130` (`U-PER-Migrations`, which lists every migration up to 0014). 0015 takes a `SHARE` lock on `consent_grant` (held until `db-migrate` commits, as `env.py` runs the upgrade in one transaction) and, unlike 0011/0012, changes data: surplus active MANUAL grants are deactivated with `revoked_at` = now, no audit row, and the downgrade does not undo it. The operator is told nothing of this, though the docstring asks for the operator's go-ahead. → Add 0015 to the three places: the lock (writes to `consent_grant` wait), the data change (which rows, access unchanged, not undone by downgrade), and a query to count the affected pairs before the upgrade (`SELECT patient_id, doctor_id, count(*) FROM consent_grant WHERE active AND source_type = 'MANUAL' GROUP BY 1, 2 HAVING count(*) > 1`) so the count is kept with the deployment record. QA judgement on the audit question: no audit row is acceptable. SR-008 AC 5 and SR-036 AC 6 cover a patient's grant and revoke actions, none is taken, and the doctor's access does not change. But because the change is not in the audit log, it has to be visible to the operator.
- **M-2 (MEDIUM) TS-012 TC-012.7 is false once this task lands** — `docs/design-outputs/tests-specifications/TS-012-usability-responsiveness-and-theming.md:57` lists PRB-118 among the defects stated under `test.fail`; this task removes that `test.fail` and adds a spec (grant, revoke, grant). → In this task: drop PRB-118 from that list and mention the new PRB-118 steps in the Appointments-and-consent sentence; TS-012 1.6, approval cleared, `in_review`, version-history line. An approved test record must not describe a test that no longer exists.
- **L-1 (LOW) Small window between the deduplication and the index build** — `backend/app/db/alembic/versions/0015_one_active_manual_consent_grant.py:52`. The `UPDATE` takes only `ROW EXCLUSIVE`, so an old backend still running could insert a duplicate before `CREATE UNIQUE INDEX` runs. The index build would then fail and the whole migration would roll back: this is safe but surprising. The documented order (`db-migrate` before `backend`) already avoids it. → Optional: run `LOCK TABLE consent_grant IN SHARE MODE` before the `UPDATE`, or state the order in the M-1 text.

Observation (not a finding): the 409 entry of `DELETE /consents/{grant_id}` in the OpenAPI declares no `application/problem+json` body. This is the established convention (`lifecycle.py` `_LAST_SYSADMIN_409`), so it is left as is.

Records: TS-002 1.12 is correct and stays `in_review` until round 2. RISK-001 1.10: QA filled the control row's verification cell, and the record stays `in_review` for the human. ADD-007 1.3 is correct. PRB-112 to PRB-121: `investigating`, the task mapping matches CR-012 rows 10a to 10h, criticality is unchanged. PRB-118 stays `investigating`. `traceability-check` (TASK-263, TS-002, TS-012, RISK-001, ADD-007, PRB-112..121, SR-008, SR-036, CR-012): 0 errors, 97 warnings (W5 links to records under review, W6).

## Developer notes — round 2

- **H-1:** the handler of the "only revoked grants" test is on one line; `prettier --check` on the file now reports only the three older hunks (lines 56, 85, 176), left alone as asked.
- **M-1:** migration 0015 is in `infra/DEPLOY.md` (section renamed "Migrations 0011, 0012 and 0015"), `docs/design/07-deployment-view.md` (same rename) and `docs/design/05-building-blocks.md` (`U-PER-Migrations`): SHARE lock held until `db-migrate`'s transaction commits, data change (surplus active MANUAL grants deactivated, `revoked_at` set), no audit row and why, downgrade does not undo it, and the pre-upgrade SQL that counts affected pairs and rows to keep with the deployment record.
- **M-2:** TS-012 1.6 (`in_review`): PRB-118 dropped from the `test.fail` list in TC-012.7, the grant, revoke, grant step named; the 1.4 history line no longer carries the round-2 and 3 changes (moved into the 1.5 line).
- **L-1:** migration 0015 runs `LOCK TABLE consent_grant IN SHARE MODE` before the deduplication; a test pins the order of the two statements (it does not race a live insert). The text of M-1 states it.
- Re-run: backend pytest 1955 passed, 13 skipped, coverage 95.88%; ruff, black, mypy clean; vitest 897 passed, 24 skipped; eslint and tsc clean. No frontend runtime code changed, so no e2e rerun.

## QA review — round 2 (2026-12-14): APPROVED

- **H-1 fixed:** the new hunk of `ConsentPage.test.tsx` passes Prettier. The file's remaining differences (lines 56, 85, 176) and `RevokeAction.tsx:33` are at HEAD.
- **M-1 fixed:** 0015 is in `infra/DEPLOY.md`, arc42 07 and arc42 05 (lock, data change, no audit row and why, downgrade). The count query is the same in DEPLOY.md and arc42 07. QA ran it on a populated 0014 database (three active grants for one pair, two for another, one for a third, plus revoked and appointment rows). It gave 0 pairs / 0 rows on the empty table, 2 pairs / 3 rows before the upgrade, and 0 / 0 after. The upgrade deactivated exactly 3 rows.
- **M-2 fixed:** TS-012 1.6 TC-012.7 drops PRB-118 from the `test.fail` list and names the grant, revoke, grant step. The 1.4 and 1.5 history lines are corrected.
- **L-1 fixed:** `LOCK TABLE consent_grant IN SHARE MODE` runs before the deduplication. QA probe: with the upgrade held open before the index build, an insert from a second connection is refused (`LockNotAvailable` at a 500 ms lock timeout). Mutants: lock removed, or lock after the UPDATE, are both caught by the order test.
- **Migration mutants re-run:** all 9 are caught. They are: index not unique (migration only, and migration plus model), no deduplication, newest kept, `revoked_at` not set, downgrade no-op, no lock, lock after the UPDATE. The weak-lock variant is covered by the same exact-statement assertion.
- **Observation:** the order test imports inside the function with `# noqa: PLC0415`, a rule that is not selected. This is existing test convention (5 other files), so it is not a finding.
- **e2e:** the round-1 run stands. Since that run only `ConsentPage.test.tsx` changed on the frontend; no runtime code changed.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-118, CR-012 plan row 10a, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16), with the architect's choices: only active grants in `/me/consents`, 409 on revoking an inactive grant. `draft`.
- 1.2 (2026-12-14) — Implemented (Software Developer role); `in_review` for QA. Developer notes added.
- 1.3 (2026-12-14) — QA review round 1: CHANGES REQUESTED (H-1, M-1, M-2, L-1). `draft`.
- 1.4 (2026-12-14) — Round 2 fixes (H-1, M-1, M-2, L-1) by the Software Developer role; `in_review` for QA.
- 1.4 (2026-12-14) — QA review round 2: APPROVED (H-1, M-1, M-2, L-1 verified). `approved` (status only; content unchanged).
