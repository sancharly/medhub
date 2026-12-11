---
id: "PRB-105"
type: problem-report
title: "log-secrets-check.sh step 5 cannot enqueue the erasure e-mail: its erasure process has no Celery broker"
status: resolved
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
criticality: minor
links:
  - target: "PRB-071"
    relation: relates_to
  - target: "TASK-141"
    relation: relates_to
  - target: "TASK-251"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["test-infrastructure", "celery", "infra", "found-in:TASK-251"]
---

# PRB-105 — log-secrets-check.sh step 5 cannot enqueue the erasure e-mail: its erasure process has no Celery broker

## Observed

Found while running `infra/log-secrets-check.sh` on a started stack for TASK-251 (CR-012). Step 5 runs
`ErasureService.delete` in a `python -` process inside the backend container. The process never calls
`_bind_celery_app()` (the API's lifespan does, PRB-071), so `send_erasure_code_email.delay(...)` resolves Celery's
built-in default app, which has no broker. The enqueue raises `OperationalError`, the erasure rolls back with
`ErasureNotificationUnavailableProblem`, and the script reports `[FAIL] the erasure ran and produced a retrieval
code` and `[FAIL] the retrieval code is absent from every log: value not available`. Result on the stack of
2026-12-11: 35 passed, 2 failed; every other check passed. The script's header says the task "is really enqueued".

## Impact

The pass criterion of SR-043 AC 4 for the retrieval code is not exercised by the script; a run always ends with
two failures, so a real failure of another check can be overlooked. The product is not affected: the API path
binds the app (`backend/tests/workers/test_api_celery_broker.py`).

## Investigation

`docker compose exec backend python` with `from app.workers.email_tasks import send_erasure_code_email as t`
shows `t.app.main == "default"` and `t.app.conf.broker_url is None`. It is independent of TASK-251 (the app
binding is the same before and after).

QA round 1 of TASK-251 ran the step-5 snippet verbatim against each revision of the code. The enqueue raised
`OperationalError` (default app, no broker) at every revision, including `e69aebb` (TASK-202) and `b2e7a1c^`. Up
to `b2e7a1c^` the failure was swallowed (best-effort enqueue) and the code was still returned, so the step
passed without the e-mail task ever running: the 38 passed, 0 failed of 2026-11-08 never exercised the e-mail
leg. From `b2e7a1c` (TASK-141, CR-006, 2026-11-14, on `main`) a failed enqueue rolls the erasure back (SR-024
AC 6), so the step fails; it fails the same way at `1127932`, `68efc6c` and `677bd1b` (35 passed, 2 failed).
TASK-251 and the other tasks of CR-012 did not cause it. The script's header comment ("The task is really
enqueued", `infra/log-secrets-check.sh`, step 5) has been wrong since TASK-206.

## Safety evaluation

Test and verification tooling only; no data, safety function or release is affected. Criticality `minor`; the
human sets the final criticality.

## Resolution

Resolved in CR-012 by TASK-251 (round 2, 2026-12-11). The step-5 snippet of `infra/log-secrets-check.sh` imports
`app.workers.celery_app` and calls `celery_app.set_default()` before `service.delete(...)`, as the API's lifespan does
(`_bind_celery_app`); the header comment is corrected. Two checks were added so the step cannot pass without the task
running: a positive control that the worker log shows `workers.send_erasure_code_email` succeeded (not merely named, as the start-up banner lists every task; corrected after the TASK-251 QA round 2), and the erased address as a
second known value searched in every log. Verified on a started stack (own project, throwaway secrets, SMTP sink): 40
passed, 0 failed; the sink received the erasure e-mail, and its retrieval code matched 0 lines in the logs of all
services and in the Redis append-only file.

## Version history

- 1.0 (2026-12-11) — Created from TASK-251. `open`, `minor`.
- 1.1 (2026-12-11) — Investigation completed from TASK-251 QA round 1 (introduced by b2e7a1c, TASK-141); fixed in TASK-251 round 2. `resolved`; the human closes it after the merge.
