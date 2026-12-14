---
id: PRB-111
type: problem-report
title: The web app's Delete account request carries no confirmation body, so the API refuses it
status: investigating
version: "1.2"
author: Carlos Santiago Liceras
created: "2026-12-13"
updated: "2026-12-14"
criticality: major
links:
  - target: TASK-261
    relation: relates_to
  - target: CR-012
    relation: relates_to
  - target: SR-034
    relation: relates_to
  - target: TASK-262
    relation: relates_to
tags:
  - frontend
  - accounts
  - found-in:TASK-261
---

# PRB-111 — The web app's Delete account request carries no confirmation body

## Observed

Found while building TASK-261. `DELETE /api/v1/accounts/{id}` requires a body `{confirmEmail, confirmAccountType}` (`DeleteConfirmationRequest`, SR-034 AC 6). The web app's `ApiClient.deleteAccount(id)` (`frontend/src/api/client.ts`) sends no body, and `LifecycleActions` calls it from the confirm dialog without passing the two values, so the API answers 400 validation error before the erasure runs. The web tests mock the endpoint and do not check the body, so they pass.

Reproduced by the TASK-261 QA review (round 1): in the real `AccountsPage`, an MSW handler captured the DELETE body as `""` with no `Content-Type`. `create_app()` on PostgreSQL answers a body-less `DELETE /api/v1/accounts/{id}` with 400 `validation-error` ("Request validation failed.", rule `missing`), and nothing changes. `LifecycleActions` is the only caller of `deleteAccount`. It has been so since cd25243 (2026-06-23).

## Impact

No account of any type can be erased from the web app. SR-034 AC 5 and AC 6 (erasure, with the explicit confirmation) and SR-024 AC 1 (an erasure the data subject's request leads to) have no working path in the UI; erasure is reachable only by a direct API call with a session and a CSRF token. The web tests that cover deletion mock the endpoint and do not check the request body, so they pass. Before TASK-261 the screen showed nothing on failure; after it, the 400 detail is shown. No data is touched. TASK-261's web test proves the 409 message is displayed when the API sends it, not that the screen reaches the erasure.

## Investigation

Reproduction above. Verification records that rest on web tests which only mock the endpoint:

- `TASK-095` (admin account management): its criterion "Delete shows a confirmation ... and cannot proceed without explicit confirmation (SR-034.6, SR-027.2, ADR-0013)" is ticked from `AccountsPage.test.tsx`, where the DELETE handler is a mock. It is the only record found that claims the delete flow from web tests.
- `TS-003` TC-003.4 (SR-034) cites backend tests only, so it does not claim the UI path. `TR-002` lists SR-034 as verified through TS-003 and so does not cover the UI path either.
- `RISK-008` control row "Explicit confirmation showing the account's address and type before deletion" (SR-034 AC 6, verified by TS-003): the API side is verified; the web side of the control does not work.

## Safety evaluation

No clinical decision or stored data is affected, and nothing is erased wrongly. The effect is the opposite direction, on RISK-008 (personal data retained or erased contrary to its lawful basis): a data subject's erasure cannot be carried out through the product's own screen, so the control "explicit confirmation before deletion" is not usable and the retention side of the hazard grows (data kept past a request) until the API is called by hand. Criticality now proposed `major` (was `minor`); the human sets the final criticality.

## Resolution

Planned: CR-012 (which `resolves` this report), plan row 8b, **TASK-262**, before Checkpoint C and the first push. The web client sends `{confirmEmail, confirmAccountType}` typed from the generated schema, with the target row's address and type; the web test asserts the body; a real-PostgreSQL test on `create_app()` shows the API accepts the values the account list returns. TASK-262 also corrects TASK-095, TS-003 TC-003.4 and RISK-008's control row. Not yet fixed.

## Version history

- 1.0 (2026-12-13) — Raised during TASK-261. `open`; criticality proposed `minor`, to be set by the human.
- 1.1 (2026-12-13) — TASK-261 QA round 1 (M-2): reproduction added; impact widened to SR-034 AC 5/6 and SR-024 AC 1; verification records named; criticality now proposed `major`, to be set by the human.
- 1.2 (2026-12-14) — Human approved planning the fix in CR-012 (TASK-262); `open` to `investigating`; Resolution names the plan. Criticality unchanged, for the human.
