---
id: "TASK-262"
type: task
title: "Send the delete confirmation from the web app"
status: approved
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
links:
  - target: "SR-034"
    relation: implements
  - target: "SR-024"
    relation: implements
  - target: "RISK-008"
    relation: mitigates
  - target: "PRB-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-095"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-111", "frontend", "backend-test", "control:protective"]
---

# TASK-262 — Send the delete confirmation from the web app

- **Software item / unit:** web app account list (`LifecycleActions`, `ApiClient`); SI-IDENTITY (ADD-008) is unchanged
- **Implements:** SR-034 AC 5, AC 6; SR-024 AC 1 (the erasure is started from the product's own screen)
- **Mitigates:** RISK-008 (control row "Explicit confirmation showing the account's address and type before deletion")
- **Resolves:** PRB-111, through CR-012
- **Depends on:** TASK-261 (same files; its 409 message stays)
- **Size:** S

## Objective

Confirming "Delete permanently" in the account list erases the account: the web app sends the confirmation body the API requires, with the target account's own address and type, and a test fails if it does not.

## Implementation detail

- `frontend/src/api/generated/types.ts`: add the named alias `export type DeleteConfirmationRequest = components["schemas"]["DeleteConfirmationRequest"];`, beside the other aliases. The shape comes from `openapi.ts`; no field is written by hand. The schema and `openapi.ts` do not change (no backend change), so there is nothing to regenerate.
- `ApiClient.deleteAccount(id: string, confirmation: DeleteConfirmationRequest)`: sends it as the JSON body of `DELETE /accounts/{id}` through the existing `request` (which sets `Content-Type: application/json` and the CSRF header).
- `LifecycleActions`: the delete mutation calls `apiClient.deleteAccount(account.id, { confirmEmail: account.email, confirmAccountType: account.userType })` — the values of the row the dialog shows. `DeleteConfirmDialog` is unchanged.
- Nothing else: no new dialog field, no change to the return type, the 409 handling of TASK-261 or the backend.

### Why this verification

The defect lived in the gap between two kinds of test: the web tests mocked the endpoint without looking at the body, and the backend tests built the body by hand. The task closes the gap with three links, each the lightest that covers its part:

1. **Shape, client to server** — the body is typed from the generated schema, so `npm run typecheck` fails if the client sends anything else, and the `openapi-lint` job already fails if `openapi.ts` drifts from the backend's Pydantic schema. No new test is needed for this link.
2. **What the screen sends** — the web test's DELETE handler reads the request and asserts the body and its content type. This is the test that would have caught PRB-111.
3. **That the real API accepts those values** — one backend test on `create_app()` with real PostgreSQL takes the target's `email` and `userType` from the `GET /api/v1/accounts` response (the data `LifecycleActions` receives), sends exactly `{confirmEmail, confirmAccountType}` built from them, and gets 200 with the account erased. This proves the comparison in the route (exact address, enum value) accepts what the list returns. It reuses the real-database harness of `backend/tests/api/test_last_sysadmin.py`.

Not chosen: a Playwright flow (TASK-111 runs later, needs the started stack and would hold Checkpoint C); a shared JSON fixture read by both suites (a second contract beside the OpenAPI schema).

## Files likely touched

- `frontend/src/api/generated/types.ts` (one alias), `frontend/src/api/client.ts`, `frontend/src/core/admin/accounts/LifecycleActions.tsx`
- `frontend/src/core/admin/accounts/AccountsPage.test.tsx`
- `backend/tests/api/test_last_sysadmin.py` (one test), or a new file beside it with the same fixtures
- Records (see below): TS-003, TASK-095, RISK-008, PRB-111

## Acceptance criteria

- [x] AC 1 — Confirming the delete dialog sends `DELETE /api/v1/accounts/{id}` with `Content-Type: application/json` and the body `{"confirmEmail": <row's email>, "confirmAccountType": <row's userType>}`; a web test's handler asserts this for a PATIENT and a SYSADMIN row (SR-034 AC 6).
- [x] AC 2 — In the web test, after the API answers 200 the account list is fetched again and the dialog closes; cancelling still sends no request (SR-034 AC 5, SR-027 AC 2).
- [x] AC 3 — The request body is typed by the `DeleteConfirmationRequest` alias of `types.ts` (derived from `openapi.ts`); no hand-written body type exists in the web app.
- [x] AC 4 — On `create_app()` with real PostgreSQL, a system administrator lists the accounts, builds the body from the listed target's `email` and `userType`, and the DELETE returns 200: the account is erased and a dataset exists. A DELETE without a body returns 400 `validation-error` and changes nothing (the PRB-111 behaviour, kept as the API's contract).
- [x] AC 5 — The web body test fails on the code before this task (old `deleteAccount(id)`, body `""`), shown by reverting `LifecycleActions.tsx` and `client.ts` in a scratch copy. (The backend test of AC 4 passes before and after: the API was right; it pins what the screen relies on.)

## Verification

```
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/admin/accounts/AccountsPage.test.tsx
cd backend && uv run pytest -q tests/api/test_last_sysadmin.py tests/api/test_lifecycle_router.py
```

Then every CI test set, on Node 20: `backend-quality` (Ruff, Black, mypy), `backend-tests` (full pytest with coverage, dicom_viewer), `frontend-quality` (lint, typecheck), `frontend-tests` (`npm test -- --run`), `openapi-lint` (export unchanged, `openapi.ts` identical), `image-pins` (`infra/tests`), and `object-store-integration` only if a file it covers changes (none expected). `traceability-check` on TASK-262, PRB-111, CR-012, TS-003, TASK-095, RISK-008, SR-034 and SR-024: 0 errors.

## Record updates in this task

Made by the Developer in the task's commit; each edited approved record has its approval record cleared, goes to `in_review` and gets a version-history line.

- **TS-003 TC-003.4 (SR-034):** add the web path — `frontend/src/core/admin/accounts/AccountsPage.test.tsx` (the body-asserting delete tests) and the new real-PostgreSQL test; expected result adds "the account screen sends the confirmation body built from the row and the real API accepts it"; pass criterion adds "the handler asserts the body; the old client fails it". Note that `test_lifecycle_router.py` mocks the database and the erasure, so it does not show the real API accepting the screen's values. QA re-approves.
- **TASK-095:** add a "Correction (PRB-111, TASK-262)" section: the criteria "System administrators can ... delete accounts" and "Delete shows a confirmation ... (SR-034.6)" were ticked from tests that mocked the DELETE endpoint without checking the body; the delete did not work from the screen from cd25243 until TASK-262; the evidence is now TASK-262's tests. Correct the interface line to `apiClient.deleteAccount(id, confirmation)`. The original ticks stay as the history of what was claimed. QA re-approves.
- **RISK-008, control row "Explicit confirmation showing the account's address and type before deletion":** Implemented by → `SR-034 AC 6; TASK-095, TASK-262 (PRB-111)`; Verified by → `TS-003 TC-003.4` with the API test and the web body test named. No score changes. The human re-approves in MedTrace.
- **PRB-111:** Resolution filled with the fix and its evidence; `investigating → resolved` when QA approves this task. Criticality stays with the human; closing is done by the human in MedTrace.
- Not edited: `TR-002` (a historical report; the UI path is verified again by TR-003 in TASK-258), `SR-034`, `SR-024` (unchanged requirements), ADD-008.

## Developer notes

- Changed: `frontend/src/api/generated/types.ts` (alias, human-approved; `openapi.ts` untouched), `frontend/src/api/client.ts`, `frontend/src/core/admin/accounts/LifecycleActions.tsx`, `frontend/src/core/admin/accounts/AccountsPage.test.tsx` (one `it.each` test, PATIENT and SYSADMIN rows), `backend/tests/api/test_last_sysadmin.py` (one test); records TS-003, TASK-095, RISK-008, PRB-111 (Resolution only; status and criticality untouched).
- AC 5: in a scratch copy with the pre-task `client.ts` and `LifecycleActions.tsx`, both new web cases fail (2 failed, 13 passed); with the fix 15 passed. The backend test passes before and after, as planned.
- The web test handler answers 200 with a `DeletionResponse`-shaped JSON and counts the list GETs (2 after the delete).
- Prettier not run (not in CI); only changed lines formatted by hand.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-111, CR-012 plan row 8b, GitHub sancharly/medhub#30. `draft`.
- 1.0 (2026-12-14) — Implemented (Developer role); `draft` to `in_review`.
- 1.0 (2026-12-14) — QA review round 1: APPROVED; `in_review` to `approved`; AC 1 to AC 5 ticked (status only).
