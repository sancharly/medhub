---
id: TS-006
type: test-specification
title: Appointments and notification verification
status: approved
version: "1.6"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-15"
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
| TC-006.7 | SR-010 AC 1, AC 3 (TASK-268, PRB-117, CR-012 D-15) | `backend/tests/api/test_appointment_time.py` *(real PostgreSQL; the application through HTTP)*: `test_a_date_time_without_an_offset_is_refused_and_nothing_is_stored`, `test_the_stored_instant_is_the_time_typed_in_the_clinic_zone`; `frontend/src/core/appointments/clinicTime.test.ts` and `AppointmentsPage.test.tsx` (browser zone America/New_York, clinic Europe/Madrid, set in `vitest.config.ts`): `clinicWallTimeToIso` cases, "09:30 typed in a New York browser is sent as 09:30 with the Madrid offset", "the offset follows the daylight-saving change of the date typed", "a time that does not exist in the clinic zone is not sent", "a time that happens twice when the clocks go back is not sent, and the page says why", "the hour either side of the repeated hour is sent with its own offset" | A date and time with no UTC offset is refused with the API's validation answer (400, names `scheduledAt`) and no appointment row is created; a date and time with an offset is stored as that instant (09:30+02:00 on 16 May 2031 is 07:30Z), on either side of both clock changes of 2031 (30 March, 26 October); the web form sends the time typed read in the clinic's zone with that zone's offset on that date, whatever zone the browser is in; a time the clocks skip, and a time that happens twice when the clocks go back (02:30 on 26 October 2031), are not sent and the page says why (CR-012 D-18); the hour either side of the repeated hour is sent with its own offset | Before the fix the offset-less request is created (201) and the form sends the time without an offset (these failed); sending the browser's offset or none fails them |
| TC-006.8 | SR-010 AC 1, SR-035 AC 2 (TASK-268, PRB-117) | `backend/tests/api/test_appointment_time.py::test_the_notification_and_the_mail_show_the_clinic_time_and_zone` *(the notification task runs on the stored row; only the SMTP send is captured)*; `backend/tests/core/test_clinic_time_zone.py::test_the_time_is_written_in_the_clinic_zone_with_the_zone_named`; `backend/tests/api/test_me_router.py::TestGetMe::test_get_me_carries_the_clinic_time_zone`; `frontend/src/core/appointments/clinicTime.test.ts` (`formatClinicTime`) and `AppointmentsPage.test.tsx`: "the list shows the clinic's clock time with the zone named, not the browser's"; on the started stack TS-012 TC-012.7 (`appointments.pw.ts`, "is shown as it was typed, in the clinic's zone, in the list and in the mail") | The e-mail and the in-app notification say "Friday 16 May 2031 at 09:30 (Europe/Madrid)" for an appointment typed as 09:30 on 16 May 2031, and no "UTC"; the page lists the same text, `Friday 16 May 2031 at 09:30 (Europe/Madrid)`, in a browser whose zone is not the clinic's and whatever its locale (th-TH, fa-IR, ar-EG and a Japanese calendar are tested); a 16:45 case and a mail test with a configured zone other than Europe/Madrid pin the 24-hour clock and the setting; `GET /me` carries the clinic's zone for the page | Before the fix the mail says "07:30 UTC" and the list shows the browser's zone without a label |
| TC-006.9 | SR-010 AC 1 (TASK-268, ADD-026) | `backend/tests/core/test_clinic_time_zone.py` (settings and the API and worker entry points as subprocesses); `infra/tests/test_compose_secrets.py`, `test_compose_settings_coverage.py`, `test_ci_compose_env.py`, `test_smoke_test_env.py`; `backend/tests/test_env_example.py` | `CLINIC_TIME_ZONE` is required: unset, empty, an unknown name (`Europe/Madird`), a fixed offset or an abbreviation (`+01:00`, `CET`, `UTC`, `Etc/GMT+5`; `Etc/UTC` is accepted) stop the settings with a message naming the setting; the API lifespan and the worker module exit non-zero with it and without any other setting's value; Compose passes it to the four Python services with a `:?` guard and no default; `infra/.env.example` lists it and the CI job and smoke test set it | The entry points exit non-zero for each of the five bad values; `docker compose config` stops with `CLINIC_TIME_ZONE must be set` when it is unset or empty |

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
- 1.5 (2026-12-15) — TASK-268 (CR-012 plan row 10f, PRB-117, D-15). TC-006.7 (an offset is required, the stored instant, DST, the form), TC-006.8 (the zone and clock time in the page, the notification and the mail) and TC-006.9 (the required `CLINIC_TIME_ZONE` setting) added. Content change on an approved record: `in_review`.
- 1.5 (2026-12-15) — QA review of TASK-268 (round 1): `approved` (status only; content unchanged).
- 1.6 (2026-12-15) — TASK-268 follow-up (CR-012 D-18). TC-006.7: the repeated hour is refused. TC-006.8: the page text matches the mail's and does not depend on the browser's locale; 16:45 and other-zone mail cases. TC-006.9: `Etc/` fixed-offset names refused. Content change on an approved record: approval cleared, `in_review`.
- 1.6 (2026-12-15) — QA check of the TASK-268 follow-up (round 2): `approved` (status only; content unchanged).
