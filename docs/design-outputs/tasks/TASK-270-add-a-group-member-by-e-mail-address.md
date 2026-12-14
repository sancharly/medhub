---
id: "TASK-270"
type: task
title: "Add a group member by e-mail address and show why an addition fails"
status: draft
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
links:
  - target: "SR-014"
    relation: implements
  - target: "SR-027"
    relation: implements
  - target: "PRB-114"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-114", "backend", "frontend"]
---

# TASK-270 — Add a group member by e-mail address and show why an addition fails

- **Software item / unit:** SI-GROUPS (ADD-009) `AddMemberRequest`, `add_member` route, `GroupService.add_member`; web app `GroupMembers`
- **Implements:** SR-014 AC 3; SR-027 AC 3, AC 4
- **Mitigates:** none (PRB-114 is not safety-relevant; no RISK link)
- **Resolves:** PRB-114, through CR-012
- **Depends on:** TASK-111 approved. Independent of the other CR-012 tasks (can run in parallel with TASK-263 to TASK-269 if a second developer is available).
- **Size:** M (contract change: schema, OpenAPI, generated types)

## Objective

The member field does what its label says: an administrator adds a member by account id or by e-mail address, and any failure shows a clear message.

## Defect (from PRB-114)

`GroupMembers.tsx` sends what is typed as `accountId`; `AddMemberRequest.account_id` is a UUID, so an address gives 400 (`Input should be a valid UUID`); the mutation has no `onError`, so nothing is shown.

## Design decision (Architect)

- `AddMemberRequest` takes exactly one of `accountId` (UUID) or `email` (string); both or neither is 422. The service resolves the address with `AccountRepository.get_by_email` (same normalisation as login) and then applies the same rules as for an id. An unknown address is 404 `account-not-found` ("No account has this e-mail address."). The audit row names the account id only, never the address (SR-023).
- The web app sends `email` when the value contains `@`, else `accountId`; it shows the problem detail of any failure (SR-027 AC 3) and keeps the typed value.
- Alternatives: relabel the field "Account ID" (rejected: the account list does not show ids, so an administrator cannot complete the task from on-screen guidance, SR-027 AC 4); an account picker fed by the account list (rejected for now: larger UI change, depends on TASK-266 paging; a possible later improvement).
- No SR change.

## Files likely touched

- `backend/app/api/schemas/groups.py`, `backend/app/api/routers/groups.py`, `backend/app/groups/service.py`
- `backend/tests/groups/`, `backend/tests/api/`
- `backend/openapi/openapi.json`, `frontend/src/api/generated/openapi.ts`, `types.ts` alias if needed (regenerated per CLAUDE.md)
- `frontend/src/api/client.ts`, `frontend/src/core/admin/groups/GroupMembers.tsx` and its test
- `frontend/tests/e2e/profile.pw.ts` (remove the PRB-114 `test.fail`)

## Acceptance criteria

- [ ] AC 1 — Reproduction first: a web test types an e-mail address, presses Add member and asserts the request body carries `email` and that a failure shows its message (fails before the fix: `accountId` sent, no message). In `profile.pw.ts` the `test.fail` of "a member can be added by e-mail address, as the field says (PRB-114)" is removed and the spec passes on three engines.
- [ ] AC 2 — API: adding by e-mail and by id both add the member (204, real PostgreSQL); an unknown address is 404 with a clear detail; both or neither field is 422; the audit row has the account id and no address (log and audit assertions).
- [ ] AC 3 — The OpenAPI export and `openapi.ts` are regenerated and committed; `npm run typecheck` passes with no hand-written request type.

## Verification

```
cd backend && uv run pytest -q tests/groups tests/api -k "group"
cd backend && uv run python -m app.export_openapi --output openapi/openapi.json && cd ../frontend && npm run generate:types
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/admin/groups
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts profile.pw.ts   # Node 20, started stack
```

Then every CI test set on Node 20 (`backend-quality`, `backend-tests`, `frontend-quality`, `frontend-tests`, `openapi-lint`, `image-pins`) and the five workflow specs on three engines. `traceability-check` on TASK-270, PRB-114, CR-012, TS-005, SR-014, SR-027: 0 errors.

## Record updates in this task

- **TS-005:** the SR-014 AC 3 case adds the e-mail path, the 404 and the message. QA re-approves.
- **ADD-009:** the request shape.
- **PRB-114:** Resolution filled; `investigating → resolved` when QA approves.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-114, CR-012 plan row 10h, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16), with the architect's choice: group members added by e-mail address. `draft`.
