---
id: "PRB-117"
type: problem-report
title: "The appointment time typed on the page is stored as UTC and shown shifted"
status: resolved
version: "1.6"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-15"
criticality: major
links:
  - target: "SR-010"
    relation: relates_to
  - target: "SR-035"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
  - target: "RISK-009"
    relation: relates_to
tags: ["appointments", "frontend", "time-zone", "found-in:TASK-111"]
---

# PRB-117 — The appointment time typed on the page is stored as UTC and shown shifted

## Observed

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). In a browser whose zone is not UTC (Playwright, Europe/Madrid), typing 09:30 for an appointment shows 11:30 in the list. The API returns the time as UTC.

## Impact

A doctor schedules a time two hours off in the zone of the browser; the patient sees the shifted time and the notification mail states UTC.

## Investigation

`frontend/src/core/appointments/CreateAppointmentForm.tsx` sends the `datetime-local` string without a zone, which the API reads as UTC; the list shows `new Date(scheduledAt).toLocaleString()`. The clinical entry form converts with `new Date(...).toISOString()`.

## Safety evaluation

Safety-relevant through RISK-009 (appointment notification not delivered, in effect a wrong time communicated): a doctor in a time zone other than UTC schedules a time that is shifted by the offset, and the patient is given the shifted time. No stored clinical record is wrong. Criticality proposed `major`; the human sets the final value.

On an installation that already holds appointments made on the page before the correction (TASK-268 review, CR-012 D-18): those rows hold the time typed as UTC clock time, the correction moves none of them, and they now show the typed time plus the clinic's offset, labelled. A patient could still be given a time that is two hours (summer, Europe/Madrid) off for such an appointment. No data fix is made: `infra/DEPLOY.md` ("The clinic's time zone", upgrade note) tells the operator to list every upcoming `PENDING` and `CONFIRMED` appointment made before the upgrade with a read-only query and, for each one whose time is not the one intended, to schedule it again at the right time and then contact the patient to say which time is valid and to ask them to decline the old appointment. Staff cannot decline, cancel or delete an appointment (only the patient can decline their own), so until the patient does, the old row and the mail already sent still give the wrong time. No release has been tagged, so only test stacks are known to hold such rows.

## Resolution

The TASK-111 spec that states the correct behaviour (`appointments.pw.ts: the typed time in a Europe/Madrid browser`) carries `test.fail` naming this PRB; it is expected to fail until the fix, and the annotation is removed with it.

Corrected by TASK-268 in CR-012 (decision D-15, option A: the clinic's time zone; SR-010 1.1, SR-035 1.3).

- The new required setting `CLINIC_TIME_ZONE` (IANA `Region/City` name) names the clinic's zone. Start-up refuses a missing, empty, unknown, fixed-offset or abbreviated value (API, worker, `db-migrate`; Compose guards it with no default); `infra/.env.example`, `infra/DEPLOY.md` and ADD-026 document it.
- The web form reads the time typed as clock time in that zone and sends it with the zone's offset on that date (`Intl`, no new dependency); a time the clocks skip is not sent. `AppointmentCreate.scheduled_at` is an `AwareDatetime`: a date-time without an offset is refused (the API's validation answer, 400) and no appointment is created. `GET /me` carries the zone for the page.
- The appointments page, the in-app notification and the e-mail show the same clock time with the zone named (`Friday 16 May 2031 at 09:30 (Europe/Madrid)`, the same text on the page and in the mail), whatever zone the browser is in.
- Verification: TS-006 TC-006.7 to TC-006.9 and TS-012 TC-012.7. The TASK-111 spec `appointments.pw.ts` "is shown as it was typed" lost its `test.fail` and passes on the three engines with the browser set to America/New_York; no `test.fail` remains in the five specs.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10f): `open` to `investigating`; Resolution names the planned correction (TASK-268). Criticality unchanged, for the human.
- 1.3 (2026-12-15) — TASK-268 (CR-012 plan row 10f): Resolution filled with the correction made. Status and criticality unchanged (`investigating` until QA approves TASK-268; the human sets the criticality).
- 1.4 (2026-12-15) — QA approved TASK-268: `investigating` to `resolved`. Criticality unchanged; closing is the human's, in MedTrace. Open for the human (TASK-268 QA M-1, M-2): the repeated hour of the autumn clock change, and appointments stored before the upgrade.
- 1.5 (2026-12-15) — TASK-268 follow-up (CR-012 D-18): the safety evaluation records the appointments made before the correction and the operator review in `infra/DEPLOY.md`. Status (`resolved`) and criticality unchanged.
- 1.6 (2026-12-15) — TASK-268 follow-up (QA H-1): the operator instruction is the one in `infra/DEPLOY.md`: a read-only query lists the appointments to review, each wrong one is scheduled again, and the patient is asked to decline the old one (staff cannot). Status (`resolved`) and criticality unchanged.
