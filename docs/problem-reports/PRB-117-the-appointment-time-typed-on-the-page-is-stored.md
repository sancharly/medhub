---
id: "PRB-117"
type: problem-report
title: "The appointment time typed on the page is stored as UTC and shown shifted"
status: investigating
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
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

## Resolution

The TASK-111 spec that states the correct behaviour (`appointments.pw.ts: the typed time in a Europe/Madrid browser`) carries `test.fail` naming this PRB; it is expected to fail until the fix, and the annotation is removed with it.

Planned resolution: Corrected by TASK-268 in CR-012 (plan row 10f, D-14). D-15 decided: the appointment time is stored and shown in the clinic's time zone.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10f): `open` to `investigating`; Resolution names the planned correction (TASK-268). Criticality unchanged, for the human.
