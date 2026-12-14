---
id: "TASK-110"
type: task
title: "Integration tests of the composed runtime flows"
status: approved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-14"
links:
  - target: "SR-006"
    relation: implements
  - target: "SR-008"
    relation: implements
  - target: "SR-024"
    relation: implements
  - target: "SR-033"
    relation: implements
  - target: "SR-034"
    relation: implements
  - target: "SR-035"
    relation: implements
  - target: "SR-036"
    relation: implements
  - target: "RISK-002"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-028"
    relation: relates_to
  - target: "TASK-035"
    relation: relates_to
  - target: "TASK-061"
    relation: relates_to
  - target: "TASK-062"
    relation: relates_to
  - target: "TASK-066"
    relation: relates_to
  - target: "TS-002"
    relation: relates_to
  - target: "TS-003"
    relation: relates_to
  - target: "TS-004"
    relation: relates_to
  - target: "TS-006"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "tests", "control:protective"]
---

# TASK-110 — Integration tests of the composed runtime flows

- **Software item / unit:** SI-API with SI-AUTHZ, SI-IDENTITY, SI-CLINICAL, SI-PERSIST
- **Implements:** integration verification (§5.6) of SR-006, SR-008, SR-024, SR-033 to SR-036
- **Mitigates:** RISK-002
- **Depends on:** TASK-253, TASK-250
- **Size:** M (one fixture module, three test modules)

## Objective

Exercise, through HTTP on real PostgreSQL and Redis, the three flows today's tests cover only with mocks or in parts.

## Implementation detail

1. **Consent and appointments:** SR-036 Cases A, B and C; confirming or declining one source does not remove access granted by another; revoking takes effect on the next request.
2. **Account life cycle:** create, activate, log in, deactivate (session refused within the limit), reactivate, log in.
3. **Erasure:** patient with entries and files, delete, retrieve with the code, deadline passed, retention sweep, retrieval refused.

The clients log in through the API. Only e-mail is captured. No duplicate of an existing case: link to it in the TS instead.

## Files likely touched

- `backend/tests/integration/` (new modules and a fixture)
- TS-002, TS-003, TS-004, TS-006

## Acceptance criteria

- [x] Each flow runs end to end without mocked repositories or services.
- [x] Breaking the consent union query by hand makes flow 1 fail (negative control, recorded).
- [ ] The suite passes alone, in the full run and in the existing CI job. *(Alone and in the full run: verified by QA. The existing CI job: pending the next push; see the QA review.)*

## Verification

`cd backend && uv run pytest -q tests/integration`, then the full suite.

## Handoff notes (Developer)

Built: `backend/tests/integration/conftest.py` (the composed runtime), `test_consent_and_appointments_flow.py` (11 tests), `test_account_life_cycle_flow.py` (2), `test_erasure_and_retention_flow.py` (1). TS-002 (TC-002.11), TS-003 (TC-003.10), TS-004 (TC-004.16) and TS-006 (TC-006.5) name them; each TS is back in `in_review` with its approval cleared. The ticks above are not set: they are QA's.

- **What is real.** `create_app()` with the real `get_db` against a PostgreSQL container (`POSTGRES_IMAGE`) and the real Redis client against a Redis container from the image in `infra/docker-compose.yml`. The clients log in through `POST /api/v1/auth/login` and send the CSRF token it set. The sweep and the file deletion run the real code (`erase_expired_anonymized_datasets`, `drain_pending_deletions`); `propagate_session_kill` runs against the real Redis.
- **What is not (three seams, listed in the `conftest` docstring).** (1) The broker: `celery_messages` builds each task message and stops before the broker; the only mail the flows read is the encrypted activation token and retrieval code in those messages, opened with `decrypt` as the worker opens them. (2) The object store: `MemoryObjectStore` answers `ObjectStorageClient` (the SeaweedFS runs only in the `object_store` job). (3) The clock: the dataset's deadline is moved with an `UPDATE`.
- **Seeding.** The accounts the flows do not create are inserted with a real Argon2id hash (`Stack.seed`); every entry, file, grant, appointment and erasure goes through the API. Flow 2 creates and activates its account through the API.
- **Reading the access.** A doctor's access is what `GET /patients/{id}/clinical-entries` and the roster answer, not a repository call.
- **No duplicate.** Each TS case names the unit cases it builds on (TC-002.3, TC-006.2, TC-003.3, TC-003.4, TC-004.2, TC-004.3, TC-004.8 to TC-004.13) instead of repeating them.
- **Two Docker containers per suite run** (session-scoped), about 3 s to start; the three modules take about 20 s together. The CI job `backend-tests` already has Docker (`testcontainers` for PostgreSQL); its Redis service is not used by these tests. Hosted CI has not run them: the first run there is the evidence for "the existing CI job".
- `tests/integration/` also holds the `object_store` tests; the new `conftest.py` defines fixtures only (none autouse), so those tests are unaffected.

### Runs (Developer, local, macOS, Docker Desktop)

- `uv run pytest -q tests/integration`: 14 passed, 13 skipped (the `object_store` tests), three times in a row, about 12 s.
- Full suite with `--cov=app --cov-fail-under=85`: 1945 passed, 13 skipped, 95.98 %. `modules/dicom_viewer/tests`: 91 passed. `infra/tests`: 189 OK. `check_image_pins.py`: exit 0. `uv lock --check`, `ruff check`, `black --check`, `ruff format --check` (changed files), `mypy app`: exit 0. OpenAPI export: no diff (no backend code changed; the frontend is untouched).

### Negative control (AC 2), run by hand and restored

Each mutant was applied to `app/`, flow 1 run, the file restored from a copy (`git status app/` clean afterwards).

| Mutant | Result of `tests/integration/test_consent_and_appointments_flow.py` |
|---|---|
| M1: the `active` filter removed from `ConsentRepository.list_active_for_patient_doctor` (the union query) | 4 failed: Case A, Case B (two tests), revoke on the next request |
| M2: the union cut to the oldest grant (`order_by(created_at).limit(1)`) | 1 failed: Case B with a manual grant |
| M3: a decline revokes every active grant of the doctor for the patient | 4 failed: Case B (two tests), the manual grant after the decline, Case C with a prior grant |

Flows 2 and 3, same method: a deactivation that does not end the sessions fails flow 2; an erasure that keeps the originals, a sweep that deletes nothing and a retrieval that ignores the deadline each fail flow 3.

## QA review — round 1 (2026-12-14): APPROVED

No CRITICAL, HIGH or MEDIUM finding. AC 1 and AC 2 are met. AC 3 is met locally; its hosted-CI part stays open until the next push.

**AC 1 — what is real.** `create_app()` runs with the real `get_db`, a PostgreSQL testcontainer (`POSTGRES_IMAGE`) and a Redis testcontainer started from the digest-pinned Compose image. Only `get_engine`, `REDIS_URL` and `ObjectStorageClient` are patched. Every engine and Redis client in `app/` comes from those (`get_engine` x4 call sites, `Redis.from_url` x2), so nothing reaches another database or Redis. The three substitutes are justified:
- the broker: `celery_messages` stops only `send_task_message`, and the flows read only what the worker would receive;
- the object store: SeaweedFS has its own CI job (`-m object_store`);
- the clock: one `UPDATE` of the stored deadline.

`propagate_session_kill`, `erase_expired_anonymized_datasets` and `drain_pending_deletions` run their real code against the containers, through `.apply()` and a direct call. Mutants in each are killed (Q11, E2, Q17).

**AC 2 — negative controls**, reproduced on a scratch copy (`app/` in the repo untouched, `git status backend/app` clean):
- M1 (no `active` filter): 4 failed.
- M2 (oldest grant only): 1 failed.
- M3 as recorded (a decline revokes every grant of the pair): 4 failed.
- QA's variants: a decline revoking the first active grant fails 2. A confirm that grants nothing fails 5. A decline that revokes nothing fails 5. A revoke-by-id no-op fails 2. A roster that ignores `active` fails 2. A grant audited as `CONSENT_REVOKED` fails 1.
- Flow 2: sessions not killed on deactivation (D1), reactivation a no-op (Q7), the e-mail as audit target (Q9) and no propagation enqueued (Q11) are all killed.
- Flow 3: originals kept (E1), a sweep that deletes nothing (E2), a retrieval that ignores the deadline (E3), no pending deletions (Q12), the TASK-262 confirmation check removed (Q13), e-mail kept (Q14), surname kept (Q15), a drain that skips the store (Q17) and no retrieval audit (Q18) are all killed.
- Survivors:
  - Q6 (`break` removed in revoke-by-source) is equivalent: one row per appointment.
  - Q8 (the token not cleared on activation) and Q10 (`_active_account` accepting any non-DELETED status) are masked by the status checks of activation and login. They are defence in depth, not this task's claim.
  - Q16 is L-1.

**AC 3 — local.** `tests/integration` alone: 4 runs in the repository and 1 on the scratch copy, 14 passed and 13 skipped each time, in 12 to 18 s. The full suite gave 1945 passed, 13 skipped, 95.98 %. The flows use no sleep. "401 within 30 s" is a monotonic bound around a synchronous kill: it cannot be flaky, and the 401 itself is what discriminates (D1).

**Pending: the hosted-CI part of AC 3.** On the next push, `backend-tests` must show these 14 tests passed, not skipped. That run shows the Redis testcontainer starts from the digest image on the Linux runner, next to the job's own Redis service on 6379. Testcontainers maps a random host port, so the two should not clash. The same pattern already runs green there in `tests/auth/test_session_cap_concurrency.py` (run 49239302832 at 8ccccd9).

Findings (all LOW, not blocking):
- **L-1 — flow 3 does not see whether the erasure ends the sessions.** `backend/tests/integration/test_erasure_and_retention_flow.py:95`. The 401 comes from the `_active_account` status check (`app/api/deps.py:104`). Mutant Q16 (no `invalidate_all` in `ErasureService.delete`) passes the flow. `tests/api/test_erasure_rekeying.py` kills it (3 failed), so the behaviour is verified, but TC-004.16 says "sessions ... end". → Before the erasure, keep `patient.session_cookie`; after it, assert `stack.redis.exists(f"session:{cookie}") == 0`, as flow 2 does at `test_account_life_cycle_flow.py:85`.
- **L-2 — the list of substitutes misses the lifespan.** `backend/tests/integration/conftest.py:3-16`. The `TestClient` is never entered, so `_lifespan` (module registry sync, drain loop) never runs. The file deletion is a direct `drain_pending_deletions` call. The Celery tasks run in-process with `.apply()`. → Add these to the docstring. Say in TC-004.16 that the drain pass is invoked directly.
- **L-3 — TS rows claim more criteria than the flows exercise.**
  - TC-003.10 lists SR-033 AC 3, but only the mismatch is sent, not a policy-violating password. It lists SR-032 AC 1, but no request without an admin session is made. It lists SR-033 AC 9, but "link sent" is not asserted.
  - TC-002.11 lists SR-036 AC 6 and SR-008 AC 5, but only the action names are counted, not actor, doctor or appointment.
  
  → Narrow the AC lists to what is asserted (the other cases already carry them), or add the assertions.
- **L-4 — the comment at `test_account_life_cycle_flow.py:86` is not asserted.** It says the propagation task "changes nothing", but only `SESSION_KILL_PROPAGATED` is asserted. → Assert that the status is still DEACTIVATED and that `account_sessions:{id}` is empty after `.apply()`, or reword the comment.
- **L-5 — `infra/check_image_pins.py:54-56` is now stale.** The docstring says the one `DockerContainer` use is the Redis call in `test_session_cap_concurrency.py`; there are now two, and `_pinned_redis_image` is duplicated. The fail-open limit itself is documented and both copies read the Compose image at run time, so nothing escapes the pin. → Name both files in the docstring, or move the helper into one shared module and name that module.
- **L-6 — TS-006's new version history starts at 1.2.** → Add the 1.0 and 1.1 lines from the git history.

Follow-up for the Architect or the human (not this task): RISK-002's control table (line 72) still says "none yet (planned: TASK-110 ...)" for this control. Update it at the TASK-258 re-scoring.

Runs (QA, local, macOS, Docker Desktop):
- `uv run pytest -q tests/integration`: 4 runs in the repository, 14 passed and 13 skipped each.
- Full suite with `--cov=app --cov-fail-under=85`: 1945 passed, 13 skipped, 95.98 %.
- `modules/dicom_viewer/tests`: 91 passed. `infra/tests`: 189 OK. `check_image_pins.py`: exit 0.
- `uv lock --check`, `ruff check .`, `black --check .` (317 files) and `mypy app` (145 files): all exit 0.
- `ruff check`, `ruff format --check` and `black --check` on the 4 new files: all exit 0. CI does not run mypy on tests, the same as the existing test files.
- OpenAPI export: identical.
- `traceability-check` (TASK-110, TS-002/003/004/006, SR-006/008/024/032/033/034/035/036 and one hop, 173 records): 0 errors, 32 W5 warnings. Every W5 points at the `in_review` TS records, the `in_review` RISK-008 or the `draft` TASK-111/112/113. None comes from this task's links.

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-002 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:protective` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-11) — Reduced to what is not covered: login and lockout, DICOM access, commit order, erasure rollback and retention already run on a real database. Three composed flows remain. Links to the SRs and tasks of the removed flows dropped.
- 1.4 (2026-12-14) — Built; handed to QA (`draft` to `in_review`). TS-002, TS-003, TS-004 and TS-006 updated.
- 1.4 (2026-12-14) — QA review, round 1: `approved` (status only). Hosted-CI part of AC 3 pending the next push.
