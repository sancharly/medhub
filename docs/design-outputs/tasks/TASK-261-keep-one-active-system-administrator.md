---
id: "TASK-261"
type: task
title: "Keep one active system administrator"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-13"
updated: "2026-12-13"
links:
  - target: "SR-034"
    relation: implements
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-007"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "frontend", "control:design"]
---

# TASK-261 — Keep one active system administrator

- **Software item / unit:** SI-IDENTITY (ADD-008) lifecycle and erasure services; account list in the web app
- **Implements:** SR-034 AC 9
- **Mitigates:** RISK-005, RISK-007 (no one can manage accounts)
- **Decision:** CR-012 D-13
- **Depends on:** TASK-115, TASK-253
- **Size:** S

## Objective

Deactivating or deleting the last active system administrator is refused, by any route, so the installation always has one.

## Implementation detail

- One check in the service layer, used by deactivation and by deletion (erasure, including self-erasure): when the target is a SYSADMIN and no other SYSADMIN is ACTIVE, refuse.
- Concurrency: two administrators deactivating or deleting each other at once must not both succeed. Serialise the check and the change (for example a transaction-scoped advisory lock shared by the two paths, or locking the SYSADMIN rows), and test it on real PostgreSQL.
- The refusal is a 409 problem response with its own rule name, changes nothing (no dataset, no e-mail, no pending deletion) and writes a FAILURE audit row with the account identifier only.
- The web app shows the refusal message; no new screen.
- Regenerate the OpenAPI schema and frontend types only if the contract changes.

## Files likely touched

- `backend/app/identity/lifecycle.py`, the erasure service, `backend/app/audit/actions.py` or the existing failure action, the routers if the error mapping needs it
- `backend/tests/identity/`, `backend/tests/api/`; the account-list component if the message is not already shown
- ADD-008, TS-003 (SR-034)

## Acceptance criteria

- [ ] The only active system administrator cannot delete its own account: 409, and nothing changes (no dataset, no e-mail, account still active). (It cannot deactivate itself already, SR-034 AC 1; only an active administrator can act, so these are the routes that reach the last one.)
- [ ] With two active system administrators, one can be deactivated or deleted; the remaining one then cannot.
- [ ] Two concurrent requests that would each remove one of the last two active administrators leave one active (real PostgreSQL; fails without the serialisation).
- [ ] Each refusal leaves one FAILURE audit row with the account identifier and no e-mail address.
- [ ] Other account types are unaffected.

## Verification

`cd backend && uv run pytest -q tests/identity tests/api`, then the full suite and every CI test set.

## Version history

- 1.0 (2026-12-13) — Created (CR-012 D-13, GitHub sancharly/medhub#30).
