---
id: "TASK-250"
type: task
title: "Write independent audit rows on their own pool and include allowed decisions"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-023"
    relation: implements
  - target: "RISK-006"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "PRB-058"
    relation: relates_to
  - target: "PRB-060"
    relation: relates_to
  - target: "ADD-013"
    relation: relates_to
  - target: "TS-009"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "audit", "control:design"]
---

# TASK-250 — Write independent audit rows on their own pool and include allowed decisions

- **Software item / unit:** SI-AUDIT (ADD-013), SI-PERSIST session
- **Implements:** SR-023 AC 1, AC 7
- **Mitigates:** RISK-006
- **Resolves:** PRB-058 and PRB-060, through CR-012
- **Depends on:** TASK-249; ADR-0016 amendment of 2026-12-11 accepted by the human
- **Size:** M (4 product files, plus tests)

## Objective

A refusal or failure audit row must not be lost when the request pool is exhausted, and an allowed authorization decision must keep its row when the request then fails.

## Implementation detail

- A small second engine serves only independent writes: pool 5, overflow 5, timeout 5 s, created lazily and cached per database URL of the request session's engine (so the testcontainers databases work). `AuditRepository.add_independent` uses it.
- `AuditService.record` treats `AUTHZ_ALLOWED` as independent, as well as today's cases. Other SUCCESS rows stay in the request's transaction.
- Reverse the pinning test `test_allowed_row_is_lost_when_the_handler_then_fails_prb_060`.
- Connections per API process rise from 40 to at most 50; confirm the sum over processes stays below PostgreSQL's `max_connections`.
- Out of scope: login rate limiting and a fallback audit log.
- Every allowed request now commits one more transaction: rerun `backend/scripts/load_test.py` with 20 clients. Tests that rely on rolling back `AUTHZ_ALLOWED` rows must clean `audit_log` themselves; if more than test fixtures break, stop and return to the architect.

## Files likely touched

- `backend/app/audit/service.py`, `backend/app/db/repositories/audit_repo.py`, `backend/app/db/repositories/session.py`
- `backend/tests/audit/` (including the pinning test)
- `docs/design/08-crosscutting-concepts.md`, `docs/design/11-risks-and-technical-debt.md`, ADD-013, TS-009

## Acceptance criteria

- [ ] With every request-pool connection held, a failed login still leaves its committed audit row (real PostgreSQL; fails without the change).
- [ ] A request allowed by the decision point that then fails leaves exactly one `AUTHZ_ALLOWED` row.
- [ ] A rolled-back business write leaves no SUCCESS row other than the decision.
- [ ] A failed independent write still raises.
- [ ] The 20-client load run has no 5xx and p95 within 3 s.

## Verification

`cd backend && uv run pytest -q tests/audit tests/db` and the full suite; `backend/scripts/load_test.py` against a started stack, result recorded here.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
