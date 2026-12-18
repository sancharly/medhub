---
id: ADD-010
type: architecture-doc
title: Appointments & Notifications (SI-APPT)
status: approved
version: "1.2"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-18"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-18"
approved_digest: 61690fb3841991c736874fd00c9898f9d34752d031458929010e7ed7cc73d3ac
approval_note: self-approved
links:
  - target: SR-010
    relation: implements
  - target: SR-011
    relation: implements
  - target: SR-035
    relation: implements
  - target: SR-036
    relation: implements
  - target: RISK-009
    relation: relates_to
  - target: RISK-004
    relation: relates_to
  - target: SOUP-014
    relation: relates_to
tags:
  - software-item:SI-APPT
  - class:B
  - layer:backend
---

# ADD-010 — Appointments & Notifications (SI-APPT)

## Responsibility

Appointment CRUD, state machine, confirmation, notification dispatch

## Software units (IEC 62304 §5.4.1)

- `U-APPT-Crud` — create (validate refs/datetime), list scoped (SR-010, SR-011). The appointment time is an instant: the API takes a date-time that states its UTC offset and refuses one that does not (`AwareDatetime`, SR-010 AC 1); the web app reads the time typed as clock time in the clinic's zone (`CLINIC_TIME_ZONE`, ADD-026) and sends it with that zone's offset on the date, and shows it in that zone with the zone named, in the mail's form and a fixed locale so the browser's locale changes neither the order, the calendar nor the digits (`frontend/src/core/appointments/clinicTime.ts`, `Intl`; CR-012 D-15, PRB-117, TASK-268). A clinic time that does not exist (the clocks go forward) or happens twice (the clocks go back) is refused on the page, so the instant sent is never a guess (D-18).
- `U-APPT-State` — PENDING/CONFIRMED/DECLINED transitions, patient-only confirm/decline (SR-035).
- `U-APPT-Notify` — enqueue in-app + email notification via the `Notification` abstraction (best-effort send, `status` field + post-send hook as the extension point for future delivery/read tracking) (SR-035.2/3, section 8.12). The scheduled time in the e-mail and the in-app text is written by `app/core/clinic_time.py` in the clinic's zone with the zone named (`Friday 16 May 2031 at 09:30 (Europe/Madrid)`), the same clock time and zone the page shows (SR-035 AC 2, TASK-268).
- `U-APPT-ConsentLink` — on confirm create / on decline revoke `APPOINTMENT:{id}` grant (SR-036).

Class B requires decomposition down to software units, not per-unit detailed design
(§5.4.2–5.4.4 are class C). Each unit above is independently unit-testable and is the granularity
at which unit verification records (TS) are written.

## Requirements implemented

Software requirements: SR-010, SR-011, SR-035, SR-036.
Non-functional requirements constraining this item: —.

## Interfaces

Provided and consumed interfaces are specified in
[12-interfaces.md](../../design/12-interfaces.md); the runtime interactions this item takes part in
are in [06-runtime-views.md](../../design/06-runtime-views.md) and the sequence diagrams under
[`../../specifications/`](../../specifications/).

## Architecture narrative

This record is a summary and traceability anchor, not the narrative. The design itself is in the
arc42 sections — [05 building blocks](../../design/05-building-blocks.md) for the decomposition,
[04 solution strategy](../../design/04-solution-strategy.md),
[08 cross-cutting concepts](../../design/08-cross-cutting-concepts.md) and, for deployment,
[07 deployment view](../../design/07-deployment-view.md). Governing decisions: [ADR-0006](../../design/adr/).

## Risk relevance

Participates in RISK-009, RISK-004 (see `docs/risks/`); the control measures are carried by the SRs and TASKs listed there.

## Version history

- 1.0 (2026-10-21) — Created; approved 2026-10-21.
- 1.1 (2026-12-15) — TASK-268 (CR-012 plan row 10f, PRB-117, D-15): `U-APPT-Crud` and `U-APPT-Notify` state that the appointment time is an instant, typed and shown in the clinic's zone with the zone named. Content change on an approved record: approval cleared, `in_review`.
- 1.2 (2026-12-15) — TASK-268 follow-up (CR-012 D-18): the page writes the time as the mail does, in a fixed locale; a repeated clinic hour is refused like a skipped one. `in_review`.
