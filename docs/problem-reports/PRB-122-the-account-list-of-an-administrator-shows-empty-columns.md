---
id: "PRB-122"
type: problem-report
title: "The account list of an administrator shows empty columns"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-15"
updated: "2026-12-18"
criticality: minor
links:
  - target: "SR-009"
    relation: relates_to
  - target: "TASK-266"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["frontend", "contract", "found-in:TASK-266"]
---

# PRB-122 — The account list of an administrator shows empty columns

## Observed

Found by code reading in the TASK-266 QA review (2026-12-15); not yet seen in a browser. For an ADMIN, `GET /api/v1/accounts` returns the administrative projection `AdminAccountResponse` (`id`, `accountType`, `firstName`, `familyName`, `dateOfBirth`; SR-009). `frontend/src/core/admin/accounts/AccountList.tsx` reads `surname`, `email`, `userType` and `state`, which that projection does not have. An ADMIN lands on `/admin/accounts` after sign-in (`routeRoles.ts`, `LoginPage.tsx`).

## Impact

An administrator's account list shows each account's first name only; the surname, e-mail, role and status columns are empty, and the status chip has no label. The route declares `response_model=None`, so the OpenAPI type check in CI cannot catch the mismatch.

## Investigation

To do: confirm in a browser as an ADMIN; decide which columns the ADMIN projection is meant to show under SR-009 (the projection has no e-mail and no state by design) and make the page render the projection it receives, typed from the generated contract.

## Safety evaluation

Not safety-relevant on the evidence so far: no clinical data is shown or altered, and an ADMIN has no actions on this page (only a SYSADMIN does). The projection itself withholds the fields, so nothing is disclosed beyond SR-009. A usability and contract defect. Criticality `minor`, confirmed by the human on 2026-12-18.

## Resolution

Not yet planned.

## Version history

- 1.0 (2026-12-15) — Raised from the TASK-266 QA review (pre-existing, not introduced by TASK-266). `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-18) — The human confirmed the criticality `minor`. Status unchanged (`open`).
