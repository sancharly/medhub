---
id: TS-006
type: test-specification
title: Appointments and notification verification
status: approved
version: "1.4"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-14"
links:
  - target: SR-010
    relation: verifies
  - target: SR-035
    relation: verifies
tags:
  - level:unit
  - class:B
---

# TS-006 — Appointments and notification verification

## Scope

Software requirements covered: SR-010, SR-035.
Software items under test: SI-APPT, SI-WORKER, SI-FE-CORE.
Levels: unit, integration.

## Preconditions and environment

Build: branch `doc/agentic-os-migration`, commit `40401a1`. Backend Python 3.12 with the
dependencies locked in `backend/uv.lock`; frontend Node 24 LTS (build stage node:24.22.2-trixie-slim; CI node-version 24) with `frontend/package-lock.json`.
Unit and service tests run with no external services (in-memory repositories and a fake mailer; Celery in eager mode). Tests marked *real DB* require a
PostgreSQL 16 container through testcontainers and therefore a working Docker daemon.
Exact SOUP versions: the `soup` records in [`../../soup/`](../../soup/).

## Test cases

| ID | Verifies | Automated test reference | Expected result | Pass criteria |
|---|---|---|---|---|
| TC-006.1 | SR-010 | `backend/tests/appointments/test_appointment_create.py`, `backend/tests/api/test_appointments_router.py` | Appointments validate their references and datetime | Past datetimes and unknown participants rejected |
| TC-006.2 | SR-035 | `backend/tests/appointments/test_appointment_state.py`, `backend/tests/appointments/test_state_table.py` | Only the patient confirms or declines; transitions follow the state table | Every illegal transition rejected |
| TC-006.3 | SR-035 | `backend/tests/appointments/test_notify.py`, `backend/tests/workers/test_email_tasks.py` | In-app and email notifications are dispatched on the relevant transitions | Both channels asserted; failures are logged |
| TC-006.4 | SR-011, SR-035 | `frontend/src/core/appointments/AppointmentsPage.test.tsx` | The patient sees the appointment and can confirm or decline | Confirm and decline both asserted |
| TC-006.5 | SR-035 AC 1, 5 to 7, 9 | `backend/tests/integration/test_consent_and_appointments_flow.py` *(real PostgreSQL and Redis, the application through HTTP; TASK-110; the same module as TC-002.11)* | An appointment created through the API is Pending; the patient confirms it, or declines it (Pending or Confirmed); the doctor's own confirmation is refused with 403 and creates no grant; declining an appointment already declined is refused with 409 and changes no access | The tests named in TC-002.11 pass; the access consequences are verified there (SR-036), not repeated here |
| TC-006.6 | SR-035 AC 2, AC 3 (TASK-265, PRB-113, ADR-0028) | `backend/tests/api/test_mail_after_commit.py` *(real PostgreSQL; the application through HTTP with the real `get_db`)*: `test_the_worker_finds_the_appointment_when_it_is_created`, `test_an_appointment_that_rolls_back_queues_nothing`, `test_a_broker_that_refuses_leaves_the_appointment_created`; `backend/tests/appointments/test_notify.py::test_create_calls_delay_after_commit` | The notification task is queued only once the creation has committed: when it is called the appointment exists on another connection, as the worker needs; a request that rolls back after the call site queues nothing; a broker that refuses on the commit leaves the appointment created (201) | Before the fix the worker-view test and the rollback test fail; calling `.delay` at the call site again fails them |

## Acceptance criteria (class B unit level, §5.5.3)

- Fault handling: an unavailable broker must log and surface the failure (currently PRB-013).
- Boundary: confirmation of an already declined appointment is refused.

## Notes

Delivery is best effort by design (no proof of delivery at MVP), so TC-006.3 verifies dispatch, not receipt.

## Version history

- 1.0 (2026-09-17): added with TS-001..013 (verification records); approved 2026-10-21.
- 1.1 (2026-10-29): TASK-162 (PRB-035). Frontend build and CI run on Node 24 LTS: the build note names Node 24. Approval cleared, `in_review`; approved 2026-10-30.
- 1.2 (2026-12-14): TASK-110 (CR-012 plan row 9). TC-006.5 added (confirm and decline through HTTP on real PostgreSQL and Redis). Content change on an approved record: the 1.1 approval record is cleared, `in_review`.
- 1.2 (2026-12-14): QA review of TASK-110: `approved` (status only; content unchanged).
- 1.3 (2026-12-14) — TASK-110 QA round 1 (L-6). Version history completed with the 1.0 and 1.1 lines. Content change on a record with no approval: `in_review`.
- 1.3 (2026-12-14): QA review of TASK-110 (round 2): `approved` (status only; content unchanged).
- 1.4 (2026-12-14) — TASK-265 (CR-012 plan row 10c, PRB-113, ADR-0028). TC-006.6 added (the appointment notification is queued after the commit and is visible to the worker). Content change on an approved record: `in_review`.
- 1.4 (2026-12-14) — QA review of TASK-265 (round 1): `approved` (status only; content unchanged).
