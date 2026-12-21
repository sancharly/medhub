---
id: "TASK-273"
type: task
title: "Look up the activation link by its token hash, reading at most one account row"
status: approved
version: "1.4"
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

- [x] AC 1 — Test first (real PostgreSQL): `GET /activation/{token}` with 1 and with 1 001 accounts issues the same number of statements on `account` and fetches at most one row; the test fails on the current route (TC-018.6 extended). Negative control: the lookup replaced by a `list()` scan fails it.
- [x] AC 2 — Migration 0016 upgrades and downgrades on an empty and a populated database (row counts unchanged); after `ANALYZE`, `EXPLAIN` of the lookup uses `ix_account_activation_token_hash` and has no `Seq Scan`; at revision 0015 it is a `Seq Scan`; the ORM and migration stay in sync (`test_migration.py`).
- [x] AC 3 — Behaviour unchanged (SR-033): a valid token answers `valid: true` with the account id; a wrong, expired, used or resent-over token answers the same `valid: false` body; the POST still activates and invalidates the link; the activation workflow spec passes on three engines.
- [x] AC 4 — The CI test sets on Node 20 pass; `traceability-check` on TASK-273, PRB-130, TS-018, SR-026, RISK-007, CR-012: 0 errors.
- [x] AC 5 — The security review `docs/security/security-review-mvp.md` is updated for this change before the human signs TASK-113: PRB-130 marked resolved with the commit, the SR-033 and SR-026 AC 6 rows re-checked.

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

## QA review — round 1 (2026-12-21, uncommitted on HEAD ec89eb3)

**Verdict: APPROVED** (2 LOW). The concurrent `ci.yml` and `infra/tests` edits for TASK-272 were left out of scope, as instructed.

- **AC 1.**
  - The GET test passes.
  - Mutant: the HEAD router (the `repo.list()` scan) restored in a scratch copy, with the package imported from the copy → `test_get_activation_reads_one_account_row` fails with `assert 1001 == 1`.
  - Mutant: a scan placed inside `get_by_activation_token_hash` itself → the same test fails.
  - Mutant: the expiry and comparison check dropped from `find_account_for_token` → the expired and other-hash router tests fail.
- **AC 2.** `tests/db/test_migration_0016_index.py` (4 tests), `test_migration.py` (no drift), `test_migration_0012_indexes.py` and `test_erasure_rekeying_db.py` pass on real PostgreSQL.
  - The partial index is usable: the planner proves `= :h` implies `IS NOT NULL`, and `EXPLAIN` names the index.
  - The lock note is right. Plain `CREATE INDEX` takes a SHARE lock that blocks writes to `account` while it builds; the table is small and the migration runs in the maintenance window.
- **AC 3. The answers are unchanged for every case.**
  - Valid: `{valid: true, accountId}`.
  - Unknown, used (the hash is cleared at activation, so the lookup finds nothing), resent-over (the hash is replaced), expired (the same `now > expires` boundary as before) and wrong hash: the same `{valid: false, accountId: null}` body.
  - An activated account has no hash, so it answers `valid: false`, as before. Neither the old nor the new GET looks at the status.
  - No new oracle. The lookup is by the SHA-256 of a 256-bit random token, so timing differences in the index can only reveal something about hash values, never a token. Every miss returns the same body. `compare_digest` is kept through `_validate_token`.
  - The workflow spec on three engines was not rerun by QA (developer's run: 144 passed, 3 skipped).
- **AC 4.**
  - Backend `pytest --cov`: 2102 passed, 13 skipped, 96.15 %. `dicom_viewer`: 91 passed.
  - `ruff check`, `black --check` and `ruff format --check` on the 10 changed files: clean. `mypy app` clean; `uv lock --check` 0.
  - The frontend is unchanged (developer's run: 956).
  - Records check on TASK-273, PRB-130, TS-018, SR-026, RISK-007, ADD-016 and CR-012: 0 errors.
- **AC 5.** Section 4b of the security review is written; it names the task instead of a hash.

**Not unique, argued.** Tokens are `secrets.token_urlsafe(32)` (256 bits), so a duplicate SHA-256 does not happen in practice. If one ever did, `scalar_one_or_none` would raise and the GET would answer 500 instead of naming either account. That fails closed. The POST is unaffected, because it looks the account up by id.

LOW:

1. Section 4b of the security review cites "SR-033 AC 2, AC 3" for "an expired, used or wrong link is refused; the POST activates and invalidates the link". In SR-033, AC 3 is the password form; single use is AC 1, invalidation AC 5, and resend AC 7. **Fix:** cite SR-033 AC 1, AC 2, AC 5 and AC 7.
2. `test_used_token_returns_valid_false` mocks the lookup to return `None`. The used and resent-over cases have no real-database test of the lookup itself; they are covered by reasoning (the hash is cleared or replaced). **Fix (optional):** a real-database case that activates and then calls the GET.

Records updated by QA: this task `approved`; TS-018 `approved` (1.14); PRB-130 `resolved` (1.3). SR-026, RISK-007, ADD-016 and CR-012 stay with the human.

## Version history

- 1.0 (2026-12-21) — Created (Software Architect role) for PRB-130, CR-012 D-23, plan row 13b, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
- 1.1 (2026-12-21) — Implemented (Software Developer role): migration 0016, `get_by_activation_token_hash`, `ActivationService.find_account_for_token` shared by the GET and the POST; TC-018.6 extended; security review section 4b; PRB-130 Resolution written. `in_review`.
- 1.2 (2026-12-21) — AC 3 and AC 4 run (Software Developer role): `run-ci.sh production` on a started stack with migration 0016 applied (Compose project `medhub-t273`, Node 20.19.0), chromium, firefox and webkit: the five workflow specs 144 passed, 3 skipped, 0 failed; `prb113` 1 passed; viewer specs 6 and 9 passed; exit code 0. Frontend lint 0, typecheck 0, vitest 956 passed, 24 skipped. `check_image_pins.py` exit 0. Stack removed with `down -v`. `in_review`.
- 1.3 (2026-12-21) — QA round 1: APPROVED (2 LOW). All ACs ticked. `in_review → approved`.
- 1.4 (2026-12-21) — QA: the commit (a3cdd1b) also passed the hosted CI: hosted CI run 50816329471 (https://github.com/sancharly/medhub/actions/runs/50816329471, push on 7d5e7ad, which contains ec89eb3 TASK-272, a3cdd1b TASK-273, 1c0cad1 TASK-274 and the CI follow-up 7d5e7ad): all 9 jobs succeeded, Backend Tests and End-to-end Tests among them. Status stays `approved`.
