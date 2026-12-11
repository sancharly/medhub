---
id: "PRB-104"
type: problem-report
title: "Own-account deletion audit test fails with 503 when run after the workers tests in one session"
status: open
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
criticality: minor
links: []
tags: ["test-infrastructure", "celery", "found-in:TASK-249"]
---

# PRB-104 — Own-account deletion audit test fails with 503 when run after the workers tests in one session

## Observed

Found while building TASK-249 (CR-012). `backend/tests/audit/test_authz_decision_audit.py::test_allowed_deletion_of_own_account_writes_one_row`
returns 503 instead of 200 when it runs after `backend/tests/workers/`, for example
`uv run pytest -q tests/workers tests/audit/test_authz_decision_audit.py`. It passes in the full-suite order. It fails the
same way with and without the TASK-249 change.

## Impact

A test run in a non-default order or selection reports a false failure. The product code is correct; only test
infrastructure is affected and the full-suite order stays green.

## Investigation

Same mechanism as PRB-085. The test patches `send_erasure_code_email.delay` in the test thread and sends the request through
a `TestClient` that is not entered, so the lifespan's `_bind_celery_app()` does not run. After the workers tests a scratch
`Celery(...)` app is the current app of the test thread, so the patch lands on that app's task while the request thread
resolves another app's task, whose `.delay` is not patched. The real enqueue fails and the endpoint answers 503.
A scratch app is not required: any current app of the test thread other than the one the request thread resolves
triggers it, for example `medhub` current with no default app set.

## Safety evaluation

No product behaviour is affected (endpoint and erasure ordering behave as designed). The risk is a false failure, or a
real failure ignored because the test is known to be order-sensitive. No data, safety-related function or release is
affected. Criticality `minor`; the human sets the final criticality.

## Resolution

Not fixed here. Apply the TASK-249 pattern (the `world` fixture of `backend/tests/api/test_erasure_rollback.py`): make the
configured Celery app the default and the current app of the test thread, import `celery_app` only after the `monkeypatch.setattr` that saves the current app, and let
`_restore_default_celery_app` (`backend/tests/conftest.py`) restore the default app.
Verify with `pytest tests/workers tests/audit/test_authz_decision_audit.py` and the full suite.
