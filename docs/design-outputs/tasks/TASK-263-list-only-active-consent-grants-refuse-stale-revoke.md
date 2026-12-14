---
id: "TASK-263"
type: task
title: "List only active consent grants and refuse a revoke that changes nothing"
status: draft
version: "1.1"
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

- [ ] AC 1 — Reproduction first: a backend test on `create_app()` with real PostgreSQL does grant, revoke, grant again, then DELETE of the revoked grant, and asserts the fixed behaviour: 409, `/me/consents` holds one row, and a DELETE of that row then makes the doctor's next read 403. Committed before the fix, it fails (204 on the revoked row, two rows listed); with the fix it passes.
- [ ] AC 2 — `GET /me/consents` lists only active grants; after grant, revoke, grant it returns one row, the active one (SR-036 AC 7).
- [ ] AC 3 — DELETE of a revoked grant answers 409 `consent-grant-not-active`, writes no CONSENT_REVOKED SUCCESS row and changes no grant; DELETE of another patient's grant still answers 404; DELETE of the active grant answers 204 and the doctor is refused on the next request (SR-008 AC 4).
- [ ] AC 4 — Two MANUAL grants for the same doctor, sequential and concurrent (real PostgreSQL, two connections), leave one active MANUAL row; one revoke then removes the doctor's access. An APPOINTMENT grant beside a MANUAL one is unaffected (SR-036 AC 4 tests still pass).
- [ ] AC 5 — Web: the Consent page shows only active grants; a 409 on Revoke shows the problem detail and refetches (vitest with MSW). In `frontend/tests/e2e/appointments.pw.ts` the `test.fail` of "a revoked consent is no longer listed as a grant (PRB-118)" is removed and the spec passes on Chromium, Firefox and WebKit; a new spec step covers grant, revoke, grant (one row listed).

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

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-118, CR-012 plan row 10a, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16), with the architect's choices: only active grants in `/me/consents`, 409 on revoking an inactive grant. `draft`.
