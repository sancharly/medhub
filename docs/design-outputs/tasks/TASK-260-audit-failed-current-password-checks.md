---
id: "TASK-260"
type: task
title: "Audit a failed current-password check on the password change"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-023"
    relation: implements
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-006"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "PRB-088"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "audit", "control:protective"]
---

# TASK-260 — Audit a failed current-password check on the password change

- **Software item / unit:** SI-AUTH password change endpoint, SI-AUDIT actions
- **Implements:** SR-023 AC 1
- **Mitigates:** RISK-005, RISK-006
- **Resolves:** PRB-088, through CR-012
- **Depends on:** TASK-250
- **Size:** S (2 product files, plus tests)

## Objective

Each wrong current password on `POST /auth/password` leaves one FAILURE audit entry, also though the request ends in a 400.

## Implementation detail

- Record a FAILURE event for the signed-in account before the `ValidationProblem` is raised. A FAILURE row is committed on its own transaction (ADR-0016), so it survives the rollback.
- Correct the vacuous assertion named in PRB-088 and reverse its pinning test.
- The response is unchanged. Out of scope: an attempt limit, which needs an SR-029 change.

## Files likely touched

- `backend/app/api/routers/auth.py`, `backend/app/audit/actions.py`
- `backend/tests/api/test_auth_router.py`, `backend/tests/audit/`, and the TS that covers SR-023 AC 1

## Acceptance criteria

- [ ] N wrong current passwords leave N committed FAILURE entries with actor, time and source address (real PostgreSQL; fails without the change).
- [ ] The password stays unchanged and no session ends; the response is still 400 with rule `CURRENT_PASSWORD_INCORRECT`.
- [ ] No entry contains a password.

## Verification

`cd backend && uv run pytest -q tests/api/test_auth_router.py tests/audit`, then the full suite.

## Version history

- 1.0 (2026-12-11) — Created on the human's decision at the CR-012 Plan gate (GitHub sancharly/medhub#30).
