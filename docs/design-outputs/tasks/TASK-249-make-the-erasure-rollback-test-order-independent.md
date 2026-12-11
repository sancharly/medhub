---
id: "TASK-249"
type: task
title: "Make the erasure rollback test independent of the test order"
status: approved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-024"
    relation: implements
  - target: "RISK-008"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "PRB-085"
    relation: relates_to
  - target: "TS-004"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "tests", "control:protective"]
---

# TASK-249 — Make the erasure rollback test independent of the test order

- **Software item / unit:** SI-IDENTITY tests only; no product code
- **Implements:** verification of SR-024 AC 6
- **Mitigates:** RISK-008 (the rollback control is only verified while its test can run)
- **Resolves:** PRB-085, through CR-012
- **Depends on:** none
- **Size:** S (1 file)

## Objective

`backend/tests/api/test_erasure_rollback.py` builds its client without the application lifespan, so the configured Celery app is not the default one. The file passes alone but fails (503) when a test that leaves another Celery app current in the test thread runs first (PRB-085). Make it pass alone and in any order.

## Implementation detail

Call `celery_app.set_default()` in the `world` fixture, or enter the `TestClient` as a context manager. Do not change the assertions.

## Files likely touched

- `backend/tests/api/test_erasure_rollback.py`

## Acceptance criteria

- [x] The file passes when run alone and within the full suite, and after `tests/workers/test_celery_results.py` (the order of PRB-085).
- [x] No assertion and no product file changes.

## Verification

`cd backend && uv run pytest -q tests/api/test_erasure_rollback.py`, then the full `uv run pytest -q`.

## Verification results

- Before: `cd backend && uv run pytest -q tests/workers/test_celery_results.py tests/api/test_erasure_rollback.py` gave 1 failed, 5 passed (503 instead of 200 in `test_erasure_with_a_working_broker_commits_before_the_response`). The file alone passed at that commit; PRB-085's failure needs the preceding test.
- After: the file alone, 2 passed; with `test_celery_results.py` first, 6 passed; with all of `tests/workers` first, 60 passed; full `uv run pytest -q`, 1775 passed, 10 skipped; `uv run black --check .` clean.
- Implementation note: `set_default()` alone did not fix it (the scratch Celery app of `test_celery_results.py` is the test thread's current app), so the fixture also calls `set_current()`, with `monkeypatch` restoring the thread's current app (the `celery_app` import comes after that `monkeypatch.setattr`, F-1) and the autouse `_restore_default_celery_app` of `tests/conftest.py` restoring the default app (F-4).
- Found outside the task: PRB-104 (`test_authz_decision_audit.py` fails after `tests/workers`, same mechanism, present before this change). Not fixed here.

## QA findings — round 1 (2026-12-11): CHANGES REQUESTED

- **F-1 [HIGH] The fixture leaks the Celery app and breaks an order that passed before** — `backend/tests/api/test_erasure_rollback.py:115-123`. The first import of `app.workers.celery_app` makes `medhub` the current app of the test thread. It runs before `monkeypatch` saves `current_app`, so the saved (and restored) value is already `medhub`. `pytest tests/api/test_erasure_rollback.py tests/audit/test_authz_decision_audit.py` gave 20 passed at HEAD and gives 1 failed (503), 19 passed with the change. The comment "nothing leaks into the next one" is therefore false. Fix: move the `celery_app` import after the `monkeypatch.setattr(celery_state._tls, ...)` line. QA tried this: 20 passed for that order, 6 passed for the PRB-085 order, 430 passed for `tests/api tests/audit`. Add the order to the verification results.
- **F-2 [MEDIUM] The stated cause is still wrong** — the Objective above says the file "fails when run alone" (it passes alone). PRB-085 Investigation says the patch lands on the `medhub` app's task and that import order explains it; its Resolution says the scratch app's task, which is what QA observed (`current_app` is `scratch`, no default app). Fix: correct the Objective, and make the PRB-085 Investigation agree with its Resolution. Also correct the claim there that both values are restored, once F-1 is fixed.
- **F-3 [LOW] PRB-104 cause is incomplete** — the failure needs any current app other than the request thread's, not only a scratch one: with `medhub` current and no default it fails too. Fix: say so in its Investigation.
- **F-4 [LOW] Redundant restore** — `test_erasure_rollback.py:120`; the autouse `_restore_default_celery_app` fixture (`backend/tests/conftest.py`) already restores `default_app`. Fix: drop the line and have the comment name that fixture.

## Round 2 (2026-12-11) — how each finding was answered

- F-1: the `celery_app` import now follows `monkeypatch.setattr(celery_state._tls, "current_app", None, ...)`, so the saved value is the real "before". Verified: file alone 2 passed; `test_celery_results.py` then the file 6 passed; the file then `tests/audit/test_authz_decision_audit.py` (the F-1 order) passed; results under "Round 2 results".
- F-2: Objective corrected (the file passes alone); PRB-085 Investigation rewritten to match its Resolution.
- F-3: PRB-104 Investigation now says any current app other than the request thread's triggers it. PRB-104 is still not fixed.
- F-4: the `default_app` restore is dropped; the comment names `_restore_default_celery_app`.

### Round 2 results

- `uv run pytest -q tests/api/test_erasure_rollback.py`: 2 passed.
- `... tests/workers/test_celery_results.py tests/api/test_erasure_rollback.py`: 6 passed.
- `... tests/api/test_erasure_rollback.py tests/audit/test_authz_decision_audit.py` (F-1 order): 20 passed.
- Full `uv run pytest -q`: 1775 passed, 10 skipped; `uv run black --check .`: 297 files unchanged; `uv run ruff check .`: all checks passed.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
- 1.1 (2026-12-11) — Built; handed to QA (`in_review`).
- 1.2 (2026-12-11) — QA round 1: CHANGES REQUESTED, returned to `draft`.
- 1.3 (2026-12-11) — QA round 1 findings F-1 to F-4 answered; handed to QA again (`in_review`).
- 1.4 (2026-12-11) — QA round 2: APPROVED.
