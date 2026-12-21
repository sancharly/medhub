---
id: "TASK-273"
type: task
title: "Look up the activation link by its token hash, reading at most one account row"
status: in_review
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
links:
  - target: "SR-026"
    relation: implements
  - target: "SR-033"
    relation: implements
  - target: "RISK-007"
    relation: mitigates
  - target: "ADD-008"
    relation: relates_to
  - target: "ADD-016"
    relation: relates_to
  - target: "TS-018"
    relation: relates_to
  - target: "PRB-130"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-130", "backend", "performance", "security", "control:design"]
---

# TASK-273 — Look up the activation link by its token hash, reading at most one account row

- **Software item / unit:** SI-IDENTITY (ADD-008) `U-ID-Activation` (`GET /activation/{token}`); SI-PERSIST (ADD-016) migration 0016, `AccountRepository`
- **Implements:** SR-026 AC 6 ("validating an activation token reads at most one account row"), now for the GET route too; SR-033 AC 2, AC 3 unchanged and re-verified
- **Mitigates:** RISK-007 (availability; control row drafted in RISK-007 1.25)
- **Resolves:** PRB-130 (`major`), through CR-012 (D-23)
- **Depends on:** nothing unfinished. No SR or ADD content change: SR-026 AC 6 already states the rule.
- **Size:** S

## Objective

Checking an activation link costs one indexed lookup whatever the number of accounts.

## Defect (from PRB-130)

`backend/app/api/routers/activation.py` `validate_token` iterates `repo.list()` and compares every account's `activation_token_hash` in Python. The route is public and not rate-limited, so each call reads the whole account table. TC-018.6 covers only the POST (`ActivationService.activate`, by account id).

## Design decision (Architect)

- Migration 0016 adds a partial index `ix_account_activation_token_hash` on `account (activation_token_hash) WHERE activation_token_hash IS NOT NULL` (upgrade and downgrade, as 0011 and 0012). Not unique: a SHA-256 of a random token does not collide, and a unique constraint would add a failure path to token issue for no gain.
- `AccountRepository.get_by_activation_token_hash(hash)` (one `SELECT ... WHERE activation_token_hash = :h`). The route computes the hash, looks it up, and keeps its current answers: `valid: true` with the account id only for an unexpired token, otherwise `valid: false` with the same body for a wrong, expired or used token. The expiry check moves to `ActivationService` so the GET and the POST share one rule (`_validate_token`); the constant-time comparison stays.
- No rate limit on this route in this task: the human's decision (D-23) is the one-row lookup. With it, a call costs one index probe, like an unauthenticated `GET /healthz`. A per-client limit on the activation routes stays possible later under SR-042.

## Files likely touched

- `backend/app/db/alembic/versions/0016_account_activation_token_hash_index.py`, `backend/app/db/models/account.py` (`__table_args__`)
- `backend/app/db/repositories/account_repo.py`, `backend/app/api/routers/activation.py`, `backend/app/identity/activation.py`
- `backend/tests/identity/test_activation_one_row.py`, `backend/tests/db/test_migration_0016_index.py` (new), `backend/tests/api/test_activation_router.py`

## Acceptance criteria

- [ ] AC 1 — Test first (real PostgreSQL): `GET /activation/{token}` with 1 and with 1 001 accounts issues the same number of statements on `account` and fetches at most one row; the test fails on the current route (TC-018.6 extended). Negative control: the lookup replaced by a `list()` scan fails it.
- [ ] AC 2 — Migration 0016 upgrades and downgrades on an empty and a populated database (row counts unchanged); after `ANALYZE`, `EXPLAIN` of the lookup uses `ix_account_activation_token_hash` and has no `Seq Scan`; at revision 0015 it is a `Seq Scan`; the ORM and migration stay in sync (`test_migration.py`).
- [ ] AC 3 — Behaviour unchanged (SR-033): a valid token answers `valid: true` with the account id; a wrong, expired, used or resent-over token answers the same `valid: false` body; the POST still activates and invalidates the link; the activation workflow spec passes on three engines.
- [ ] AC 4 — The CI test sets on Node 20 pass; `traceability-check` on TASK-273, PRB-130, TS-018, SR-026, RISK-007, CR-012: 0 errors.
- [ ] AC 5 — The security review `docs/security/security-review-mvp.md` is updated for this change before the human signs TASK-113: PRB-130 marked resolved with the commit, the SR-033 and SR-026 AC 6 rows re-checked.

## Verification

```
cd backend && uv run pytest -q tests/identity/test_activation_one_row.py tests/db/test_migration_0016_index.py tests/api/test_activation_router.py tests/db/test_migration.py
frontend/tests/e2e/run-ci.sh <group with auth.pw.ts>   # Node 20
```

## Record updates in this task

- **TS-018:** TC-018.6 covers the GET route and the index; QA re-approves.
- **ADD-008:** `U-ID-Activation` names the indexed lookup if its text describes the GET; **ADD-016** lists migration 0016. `in_review`.
- **RISK-007:** planned verification of the new row replaced by the tests that ran.
- **PRB-130:** Resolution filled; `resolved` when QA approves.

## Version history

- 1.0 (2026-12-21) — Created (Software Architect role) for PRB-130, CR-012 D-23, plan row 13b, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
