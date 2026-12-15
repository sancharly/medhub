---
id: "PRB-112"
type: problem-report
title: "The Account Management page lists only the first 20 accounts, in no defined order"
status: resolved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-15"
criticality: major
links:
  - target: "SR-032"
    relation: relates_to
  - target: "SR-034"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
  - target: "RISK-008"
    relation: relates_to
  - target: "RISK-005"
    relation: relates_to
tags: ["accounts", "frontend", "api", "found-in:TASK-111"]
---

# PRB-112 — The Account Management page lists only the first 20 accounts, in no defined order

## Observed

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). Signed in as a system administrator on a stack with more than 20 accounts, `GET /api/v1/accounts` answers `total` above 20 with `items` of 20, and the page (`frontend/src/api/client.ts` `listAccounts`, `frontend/src/core/admin/accounts/AccountsPage.tsx`) shows those 20 only: there is no paging control, so accounts beyond the first 20 cannot be seen, deactivated or deleted on the page.

## Impact

An administrator cannot manage an account on the page once the installation holds more than 20, and which 20 are shown is not defined (the account list query has no ORDER BY).

## Investigation

`backend/app/api/routers/accounts.py` `list_accounts` slices `repo.list()` with `page_size` default 20; `backend/app/db/repositories/base.py` `list` is an unordered `select`; the client calls it without `page` and keeps `items` only.

## Safety evaluation

Account management is not a clinical function and no stored data is wrong. It is safety-relevant through RISK-008 (an account that should be erased or deactivated cannot be reached on the page) and RISK-005 (the deactivation of a compromised account, SR-034, cannot be done from the page once the account is beyond the first 20, and which 20 are shown is not defined). The API still lists every page, so an administrator with API access can act. Criticality proposed `major`; the human sets the final value.

## Resolution

Not fixed here: TASK-111 writes tests only. No spec asserts this defect: the TASK-111 specs avoid it by keeping the stack at 20 accounts or fewer (a world of five accounts, three per browser, and a reset of the stack between full runs, noted in `playwright.config.ts`). Once the page lists every account, that limit and the reset can go.

Corrected by TASK-266 in CR-012 (plan row 10d, D-14): `GET /api/v1/accounts` orders the accounts by surname, first name and id (case-insensitive, an account without a name last) and pages them in the database with `ORDER BY ... OFFSET/LIMIT` and a count, so every account is reachable and the order is the same between requests; the Account Management page shows a paging control (20, 50 or 100 to a page) driven by `total`, and reloads the page shown after a lifecycle action. The API contract is unchanged (`page`, `page_size`, `total`). Verified by TC-003.13 (TS-003 1.15): real-PostgreSQL tests with 23 and 45 accounts, three web tests, and an end-to-end step that finds an account on a later page and deactivates it there on three engines; the 20-account limit and the reset of the stack between runs are gone from the e2e specs. The reproduction tests failed before the fix. Status and criticality are left to the human and QA.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10d): `open` to `investigating`; Resolution names the planned correction (TASK-266). Criticality unchanged, for the human.
- 1.3 (2026-12-15) — TASK-266: Resolution filled with the correction and its verification. Status and criticality unchanged.
- 1.4 (2026-12-15) — QA approved TASK-266: `investigating` to `resolved`. Criticality unchanged; closing is the human's, in MedTrace.
