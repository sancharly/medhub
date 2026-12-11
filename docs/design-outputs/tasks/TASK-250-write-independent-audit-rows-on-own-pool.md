---
id: "TASK-250"
type: task
title: "Write independent audit rows on their own pool and include allowed decisions"
status: approved
version: "1.2"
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

- [x] With every request-pool connection held, a failed login still leaves its committed audit row (real PostgreSQL; fails without the change).
- [x] A request allowed by the decision point that then fails leaves exactly one `AUTHZ_ALLOWED` row.
- [x] A rolled-back business write leaves no SUCCESS row other than the decision.
- [x] A failed independent write still raises.
- [x] The 20-client load run has no 5xx and p95 within 3 s.

## Verification

`cd backend && uv run pytest -q tests/audit tests/db` and the full suite; `backend/scripts/load_test.py` against a started stack, result recorded here.

## Implementation notes (2026-12-11)

Files: `backend/app/db/repositories/session.py` (`get_independent_engine`, `dispose_independent_engines`, fork hook), `backend/app/db/repositories/audit_repo.py`, `backend/app/audit/service.py` (`AUTHZ_ALLOWED` independent), `backend/app/main.py` (pool closed at shutdown), `backend/tests/conftest.py` and `backend/modules/dicom_viewer/tests/conftest.py` (autouse dispose after each test), tests below, arc42 sections 7, 8 and 11, `infra/DEPLOY.md`, ADD-013 1.5, TS-009 1.13, PRB-058 and PRB-060 resolved.

- The engine is built from the request engine's `URL` object, not `str(url)` (password masked there); the request engine passes no other connect argument, so nothing else is carried over. Runtime role unchanged, no extra privilege.
- Fork (Celery prefork): `os.register_at_fork` drops the cache in the child with `dispose(close=False)`, so the child never uses or closes the parent's sockets. Shutdown and test teardown call `dispose_independent_engines()`.
- Connections: API process 20 + 20 (request) + 5 + 5 (independent) = at most 50; one API worker (gunicorn default), Celery worker 4 children x at most 2, beat and `db-migrate` one each: about 60 against `max_connections` 100. The ADR-0022 start-up check only compares threads with the request pool (`_check_pool_sizes`); it counts no connections, so it is unchanged.
- Stop condition not triggered: the only test that relied on the old behaviour besides the pinning test was the `events` fixture of `tests/api/test_erasure_rollback.py`, which counted the independent session's commit as a request commit; it now counts only sessions bound to the request engine. No other fixture or product code broke.

### Verification run

| Command | Result |
|---|---|
| `cd backend && uv run pytest -q tests/audit tests/db` | passed (329 before the new tests; `tests/audit` and the new `tests/db/test_independent_engine.py` 169 passed) |
| `cd backend && uv run pytest -q` | 1785 passed, 10 skipped (PRB-104 did not show) |
| `cd backend && uv run pytest -q modules/dicom_viewer/tests` | 91 passed |
| `uv run black --check .`, `uv run ruff check .` | clean |
| New tests without the change (service set and repository reverted by hand) | 4 failed: `test_authz_allowed_success_event_goes_through_add_independent`, `test_allowed_row_is_kept_when_the_handler_then_fails_prb_060`, `test_success_events_other_than_the_decision_roll_back_with_the_request`, `test_failed_login_row_persists_while_the_request_pool_is_held` |
| `backend/scripts/load_test.py run --clients 20 --duration 120` (project `t250`, API worker with pool 20+20 and timeout 10 s) | 19 626 requests, 0 5xx, 0 transport errors, no `QueuePool limit` in the server log; p95 per operation 0.14 to 0.52 s (healthz probe 0.06 s); 13 058 `AUTHZ_ALLOWED` rows written |

Load run environment: the Docker daemon could not reach any registry from the build (base-image metadata fetch hung), so the scratch stack used the existing `infra-backend:latest` image (Python 3.12.15, dependencies unchanged since its build) with the current `backend/app` and `backend/scripts` mounted read-only. Throwaway secrets, own project name and ports, `down -v` afterwards; nothing of the `infra` project was touched.

## QA review — round 1 (2026-12-11): APPROVED

Run by QA on the working tree at HEAD 68efc6c: full suite 1785 passed, 10 skipped; `modules/dicom_viewer/tests` 91 passed; Black and Ruff (check and format) clean on the 11 changed Python files; `traceability-check` 0 errors (feature scope and whole project). Mutants on a scratch copy (`tests/audit tests/db tests/api/test_erasure_rollback.py`, 341 tests): set and repository reverted, the 4 claimed failures; set only, 3; repository only, the pool test (and the erasure test, whose filter then sees the request engine); `str(url)`, 36 (authentication fails); `dispose()` in the child, the fork test; an extra SUCCESS action made independent, 4. A real fork and 64 concurrent first calls gave one engine per URL and an empty cache in the child. The load run with the existing image and mounted code is adequate for AC 5: no dependency, Dockerfile or module change since the image was built.

Non-blocking findings (LOW), to be fixed in a later CR-012 task or the release records:

- **QA-1 [LOW] Stale compose comment** — `infra/docker-compose.yml:99-100` still says the 40 connections are "2x threads because a FAILURE audit row takes a second one (ADR-0016)". Since this task the FAILURE row uses its own pool. Fix: give the current reason (a connection belongs to the request, PRB-081) and mention the separate 5 + 5 audit pool.
- **QA-2 [LOW] PRB-060 says re-measured, but the frame path was not** — `docs/problem-reports/PRB-060-allowed-authz-audit-row-rolled-back-when-request-fails.md:84`. A frame request now makes two independent commits (module and attachment decisions). Fix: say the DICOM frame path is measured by TASK-112 AC 3 (series opening under load), which depends on this task.
- **QA-3 [LOW] Version history out of order** — `docs/design-outputs/architecture/ADD-013-audit-service.md:96`: 1.5 is listed above 1.2 in an ascending list. Fix: move it below 1.4.
- **QA-4 [LOW] Unwrapped line** — `infra/DEPLOY.md:224-225`: the changed sentence runs to about 150 characters where the paragraph wraps at 100. Fix: rewrap the changed lines.

Observations: RISK-006 still describes PRB-058 and PRB-060 as open (sections at lines 100, 114-131, 142); TASK-258 re-scores RISK-006 and must remove planned verification, so it should update that text then. The ADR-0022 start-up check is right to stay unchanged: the audit pool is fixed and the check concerns threads against the request pool; the connection total is documented in arc42 section 7 and `infra/DEPLOY.md`. Clearing ADD-013's approval for a content change is correct; the human re-approves it.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
- 1.1 (2026-12-11) — Build: implemented; `draft` to `in_review`.
- 1.2 (2026-12-11) — QA round 1: APPROVED (`in_review` to `approved`), four LOW findings recorded.
