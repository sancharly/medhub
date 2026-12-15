---
id: SR-035
type: software-requirement
title: Patient notification and confirmation of scheduled appointments
status: approved
version: "1.3"
author: Carlos Santiago Liceras
created: "2026-07-07"
updated: "2026-12-15"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-15"
approved_digest: bc379b14d096be5c6de99d9be25e6f72565b6e243b22124176c4d5c5bef4b940
approval_note: self-approved
links:
  - target: RISK-009
    relation: mitigates
  - target: UN-013
    relation: derives_from
  - target: UN-007
    relation: derives_from
tags:
  - control:design
---

## Summary

The system shall notify the patient when an appointment is created for them, maintain a confirmation state on each appointment, and allow the patient to confirm or decline the appointment before it takes place.

## Description

When an appointment is created (per SR-010), it enters a **Pending** state. The patient associated with the appointment receives a notification immediately after creation. The patient can then view the appointment and take one of two actions: confirm attendance or decline. Confirming transitions the appointment to **Confirmed**; declining transitions it to **Declined**. The doctor and administrative personnel can see the current confirmation state. An appointment that has not been confirmed by the patient before its scheduled date and time is treated as unconfirmed and does not authorize clinical data access (see SR-036).

## Acceptance Criteria

1. Every appointment created via SR-010 is assigned an initial confirmation state of **Pending**.
2. Immediately after an appointment is created, the system sends a notification to the associated patient. The notification includes: the doctor's name, the scheduled date and time stated in the clinic's configured time zone with the zone named (the same clock time and zone that the appointment pages show, SR-010 AC 1), and a direct link or path to the appointment view. This holds for both the in-application notification and the email of criterion 3.
3. The notification is delivered as an in-application notification visible in the patient's appointment view. An additional email notification is sent to the patient's registered email address.
4. The patient's appointment view lists all their appointments with their current confirmation state (Pending, Confirmed, or Declined).
5. The patient can confirm a Pending appointment, transitioning its state to **Confirmed**.
6. The patient can decline a Pending appointment, transitioning its state to **Declined**.
7. The patient can decline a previously Confirmed appointment, transitioning its state back to **Declined**.
8. The doctor and administrative personnel associated with the appointment can view the current confirmation state of that appointment.
9. The doctor cannot confirm or decline an appointment on the patient's behalf; only the patient associated with the appointment may perform confirmation or declination.
10. Each confirmation and declination event is recorded in the audit log (per SR-023) with: patient identity, doctor identity, appointment identifier, action taken, and timestamp.

## Origin Requirement

Derived from: User Need UN-013 "Patient notification and confirmation of scheduled appointments" and User Need UN-007 "Appointment scheduling between doctors and patients".

## Risk Analysis

### Rationale

Without notification and an explicit confirmation step, patients may be unaware of appointments scheduled on their behalf and may unknowingly trigger clinical data access grants (SR-036). The confirmation workflow is the patient-facing consent action required before the appointment can proceed and before the associated doctor gains access to clinical records.

### Potential Risks

- **Privacy:** If the patient is not notified, they cannot exercise their consent rights before the appointment date.
- **Usability:** If the notification is not prominent or timely, patients may miss it and leave appointments in Pending state, preventing the doctor from accessing data needed for the encounter.
- **Usability:** A notification that states the time in a zone other than the one the appointment was entered in, or without naming the zone, gives the patient a wrong time, and the patient misses the appointment (RISK-009; PRB-117).
- **Safety:** A doctor expecting clinical data access for an upcoming confirmed appointment may not be aware if the patient has declined.

### Control Measures

- Dual-channel notification (in-app and email, criterion 3) reduces the chance of a missed notification due to platform access patterns.
- The confirmation state is visible to all appointment participants (criterion 8) so the doctor can see whether the patient has confirmed before the encounter.
- Only the patient can confirm or decline (criterion 9); this cannot be delegated to administrative personnel to ensure the consent action is unambiguously the patient's.
- Audit logging (criterion 10) creates a traceable record of each consent action.
- The notification states the time in the clinic's configured time zone with the zone named (criterion 2), the same time and zone as the appointment pages (SR-010 AC 1). Verified by TS-006 (TASK-268).

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-009 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:design` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-14) — Content change, so the approval is cleared and the record returns to review (CR-012 D-15, option A, GitHub sancharly/medhub#30). AC 2: the notification, in-app and e-mail, states the scheduled time in the clinic's configured time zone with the zone named, as the pages do. Reason: PRB-117, the e-mail said UTC while the page showed the browser's zone.
