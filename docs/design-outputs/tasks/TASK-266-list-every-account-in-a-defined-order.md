---
id: "TASK-266"
type: task
title: "List every account on the Account Management page, in a defined order"
status: draft
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
links:
  - target: "SR-034"
    relation: implements
  - target: "SR-032"
    relation: implements
  - target: "RISK-008"
    relation: mitigates
  - target: "RISK-005"
    relation: mitigates
  - target: "PRB-112"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-112", "backend", "frontend", "control:design"]
---

# TASK-266 — List every account on the Account Management page, in a defined order

- **Software item / unit:** SI-IDENTITY (ADD-008) account list route and `AccountRepository`; web app `ApiClient.listAccounts`, `AccountsPage`, `AccountList`
- **Implements:** SR-034 AC 1, AC 4, AC 5 (an administrator can reach every account to act on it); SR-032 (the created account is found in the list)
- **Mitigates:** RISK-008 (an account to erase cannot be reached), RISK-005 (a compromised account cannot be deactivated from the page)
- **Resolves:** PRB-112, through CR-012
- **Depends on:** TASK-264 (same files: `LifecycleActions` / `AccountsPage.test.tsx`), TASK-111 approved
- **Size:** M

## Objective

Every account can be reached on the Account Management page, whatever their number, and the order of the list is defined and stable between requests.

## Defect (from PRB-112)

`GET /api/v1/accounts` pages with `page_size` 20 by default over an unordered `select` (`backend/app/db/repositories/base.py` `list`, sliced in `backend/app/api/routers/accounts.py` `list_accounts`). `ApiClient.listAccounts` asks for page 1 only and keeps `items`; the page has no paging control.

## Design decisions (Architect)

- **Order:** surname, first name, then id (stable tie-break), case-insensitive. Alternative: creation time, newest first. Chosen by name because an administrator looks a person up by name; the human may prefer the other at the plan gate.
- **Paging in the database:** `ORDER BY … LIMIT/OFFSET` plus a `COUNT(*)`, instead of loading every row and slicing in Python. Page-number paging stays (the existing `page`/`page_size` contract; no cursor), so the OpenAPI schema does not change unless a new query parameter is needed.
- **Page:** MUI `TablePagination` driven by `total`, page size 20 (25/50/100 selectable within the API's `le=100`). No search field: not required by a defect; noted as a possible improvement only.
- No SR change.

## Implementation detail

- `AccountRepository.list_page(offset, limit)` and `count()`, ordered as above; `list_accounts` uses them.
- `ApiClient.listAccounts(page, pageSize)` returns `{ items, total }` (types from `types.ts`); `AccountsPage` keeps the page in state and the query key; after a lifecycle action the current page is refetched.
- Remove the 20-account limitation notes and the "reset the stack between full runs" requirement from `frontend/tests/e2e/playwright.config.ts` and `seed.ts` once the e2e spec of AC 4 passes.

## Files likely touched

- `backend/app/db/repositories/account_repo.py`, `backend/app/api/routers/accounts.py`
- `backend/tests/api/`, `backend/tests/db/`
- `frontend/src/api/client.ts`, `frontend/src/core/admin/accounts/AccountsPage.tsx`, `AccountList.tsx`, `AccountsPage.test.tsx`
- `frontend/tests/e2e/profile.pw.ts` (new step), `playwright.config.ts`, `seed.ts`
- Records below

## Acceptance criteria

- [ ] AC 1 — Reproduction first: a web test (MSW) with a `total` of 23 and a backend test with 23 accounts on real PostgreSQL assert that the 21st to 23rd accounts are reachable (page 2 requested and shown; API pages disjoint and covering all 23). Committed before the fix, the web test fails (no page 2 request).
- [ ] AC 2 — The API returns accounts ordered by surname, first name, id; two calls give the same order; pages are disjoint and their union is every account (real PostgreSQL, 45 accounts, `page_size` 20).
- [ ] AC 3 — The page shows a paging control with the total; Deactivate on an account of page 2 refetches page 2 and the row shows its new state (vitest).
- [ ] AC 4 — An e2e step in `profile.pw.ts` creates enough accounts to exceed 20, finds an account on page 2 and deactivates it from the page, on three engines; the 20-account limitation and the stack-reset note are removed from `playwright.config.ts` and `seed.ts`, and the five workflow specs pass twice in a row without a reset.

## Verification

```
cd backend && uv run pytest -q tests/api tests/db -k "account"
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/admin/accounts
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts auth.pw.ts profile.pw.ts appointments.pw.ts clinical.pw.ts responsive.pw.ts   # Node 20, started stack, twice without reset
```

Then every CI test set on Node 20 (`backend-quality`, `backend-tests`, `frontend-quality`, `frontend-tests`, `openapi-lint`, `image-pins`; `object-store-integration` if affected). `traceability-check` on TASK-266, PRB-112, CR-012, TS-003, RISK-008, RISK-005, SR-034, SR-032: 0 errors.

## Record updates in this task

- **TS-003:** a case for the ordered, complete account list (API and page). QA re-approves.
- **RISK-008** and **RISK-005:** add TASK-266 to the "Implemented by" of the lifecycle-action rows if the human prefers; no new control row is needed (the list is a precondition of existing controls). Proposed: a note in the TASK-266 resolution only.
- **PRB-112:** Resolution filled; `investigating → resolved` when QA approves.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-112, CR-012 plan row 10d, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16), with the architect's choice: accounts sorted by name and paged. `draft`.
