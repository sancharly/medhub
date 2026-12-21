---
id: "PRB-135"
type: problem-report
title: "An erasure audit test fails with 503 when the activation tests run before it"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
criticality: minor
links:
  - target: "TASK-113"
    relation: relates_to
tags: ["test-isolation", "found-in:TASK-113", "github:sancharly/medhub#30"]
---

# PRB-135 — An erasure audit test fails with 503 when the activation tests run before it

## Observed

Found while running the TASK-113 review tests (2026-12-21), reported by QA. `backend/tests/audit/test_authz_decision_audit.py::test_allowed_deletion_of_own_account_writes_one_row` returns 503 instead of 200 when `backend/tests/identity/test_activation.py` runs before it in the same pytest session. Reproduction, from `backend/`:

`uv run pytest tests/identity/test_activation.py tests/audit/test_authz_decision_audit.py -q -p no:cacheprovider`

gives "1 failed, 33 passed" with that test failing. The test passes alone and in the order of the full suite run used for the review (287 and 920 passed).

## Impact

A test-order dependency: a run of a subset in an unlucky order reports a failure of an audit test that is not a defect of the product code. It can hide a real failure or send a reviewer after a false one. No effect on the application.

## Investigation

Mechanism not confirmed. The 503 is the answer when the erasure e-mail cannot be enqueued; the likely cause is the Celery application state left by the activation tests, as seen in TASK-249. Not fixed here.

## Safety evaluation

No effect on data integrity, security or a clinical decision: a test-isolation defect. Proposed `minor`. No released version is affected. The criticality is proposed by the reviewer; the human sets it.

## Resolution

Not fixed. Reproduction above.

## Version history

- 1.0 (2026-12-21) — Raised from the TASK-113 QA review (round 1) of commit 1618db3. `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `minor` by the human (CR-012 D-23). `open`.
