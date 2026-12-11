---
id: "PRB-085"
type: problem-report
title: "Erasure rollback test fails with 503 when run after the Celery results test in one session"
status: resolved
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-11-14"
updated: "2026-12-11"
criticality: minor
links: []
tags: ["test-infrastructure", "celery", "found-in:TASK-141-228-review"]
---

# PRB-085 — Erasure rollback test fails with 503 when run after the Celery results test in one session

## Observed

`backend/tests/api/test_erasure_rollback.py::test_erasure_with_a_working_broker_commits_before_the_response` returns 503
instead of 200 when it runs after `backend/tests/workers/test_celery_results.py` in the same pytest session. It passes in
the full-suite order. QA reproduced it at commit `b2e7a1c` (TASK-141 review).

## Impact

A test run in a non-default order or selection (for example `pytest tests/workers/test_celery_results.py tests/api/test_erasure_rollback.py`)
reports a false failure. The product code is correct. Only test infrastructure is affected, and the full-suite order stays green.

## Investigation

The test builds its client without entering it as a context manager (`test_erasure_rollback.py:115`, `TestClient(...)`
without `with`), so the application lifespan never runs, and neither do `_bind_celery_app()` and `set_default()`.

Celery keeps the "current app" per thread. The test's `patch(...send_erasure_code_email.delay)` runs in the test thread
and patches the task object that the current app of that thread resolves. `TestClient` runs the request in another
thread, which resolves the process default app (or Celery's fallback). When `tests/workers/test_celery_results.py` runs
first, its scratch `Celery("scratch")` is the current app of the test thread, so the patch lands on the scratch app's
task, while the request thread resolves a different app's task whose `.delay` is not patched. The real enqueue is
attempted, fails (no broker), and the endpoint answers 503. In the full-suite order nothing else is current in the test
thread, both threads resolve the same task object, and the test passes. The file alone also passes.

Root cause: a test-isolation assumption (the patched task object is the one the request thread uses) that holds only
when no other Celery app is current in the test thread.

## Safety evaluation

No product behaviour is affected: the failure is in the test, the endpoint and the erasure commit ordering (TASK-228) behave
as designed. No data integrity, safety-related function or clinical decision is involved, and no released version is
affected, so no notification is needed. The risk is a false failure, or a masked real failure if people learn to ignore
that test. Criticality `minor`.

## Resolution

Fixed by TASK-249 (CR-012). `backend/tests/api/test_erasure_rollback.py`, `world` fixture only; no assertion and no
product file changed. The fixture makes the configured `medhub` app both the process default (what the request thread
resolves) and the current app of the test thread (where the patch resolves), so both see the same task object. It does
this with `celery_app.set_default()` and `celery_app.set_current()`. `monkeypatch` restores the thread's current app (the
`celery_app` import comes after that `monkeypatch.setattr`, because the first import itself makes `medhub` current), and
the autouse `_restore_default_celery_app` fixture in `backend/tests/conftest.py` restores the default app.

`set_default()` alone was not enough: the scratch `Celery("scratch")` created in
`tests/workers/test_celery_results.py` is the current app of the test thread, so the patch still landed on its task.
Leaving `set_current()` in place without the restore broke `tests/audit/test_authz_decision_audit.py` in the full suite,
hence the `monkeypatch`.

Verified: `pytest tests/workers/test_celery_results.py tests/api/test_erasure_rollback.py` failed before (503) and passes
(6 passed); the file alone passes; full suite 1775 passed, 10 skipped; `black --check .` clean. The same mechanism
affects `tests/audit/test_authz_decision_audit.py` after `tests/workers`: PRB-104.
