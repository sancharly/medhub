---
id: SR-010
type: software-requirement
title: Appointment creation
status: approved
version: "1.1"
author: Carlos Santiago Liceras
created: "2026-07-07"
updated: "2026-12-15"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-15"
approved_digest: c425ea00f9ef5ded9b76ebd218e35209c11d9f77aaf743d02c55b9adca6091ab
approval_note: self-approved
links:
  - target: UN-007
    relation: derives_from
  - target: RISK-009
    relation: mitigates
tags: []
---

## Summary

The system shall allow an authorized user to create an appointment that associates one doctor and one patient at a specified date and time.

## Description

This requirement implements appointment creation. An appointment record links exactly one doctor and one patient and stores a date and time. Administrative personnel, and the involved doctor and patient (per visibility rules), can create appointments. The system validates that the referenced doctor and patient exist and that the date/time is provided.

Appointment times are expressed in the clinic's time zone: the time zone of the place where appointments take place, configured once per installation as a required setting (`CLINIC_TIME_ZONE`, an IANA zone name such as `Europe/Madrid`, CR-012 D-15). The time a user types is read as clock time in that zone, the appointment is stored as an unambiguous instant, and every page that shows the time shows it in that zone with the zone named. A user in another time zone therefore sees clinic time, labelled. The installation does not start with the setting missing or naming an unknown zone (a design rule in ADD-026). §5.2.2 categories b (input data: the date and time and its zone) and h (installation: the required setting).

## Acceptance Criteria

1. An authorized user can create an appointment specifying a doctor, a patient, and a date and time. The date and time are entered in, and shown on every page that displays the appointment in, the clinic's configured time zone, with the zone named next to the time. The system stores the appointment time as an unambiguous instant: a request whose date and time does not state its time zone (a UTC offset) is rejected and no appointment is created.
2. The system rejects an appointment that is missing the doctor, the patient, or the date/time.
3. A created appointment is persisted and retrievable.
4. Administrative personnel can create appointments without accessing clinical data.

## Origin Requirement

Derived from: User Need UN-007 "Appointment scheduling between doctors and patients".

## Risk Analysis

### Rationale

Appointment creation is the operational mechanism that connects patients to clinical encounters in the hub.

### Potential Risks

- Operational risk: invalid or incomplete appointments cause scheduling failures.
- Privacy risk: scheduling must not require or expose clinical data.
- Operational risk: a time stored or shown in a different zone from the one it was entered in gives the patient and the doctor a wrong appointment time, so the patient misses the appointment (RISK-009; PRB-117).

### Control Measures

- Validate required fields and entity references on creation.
- Restrict administrative-personnel data access via SR-009; visibility governed by SR-011.
- One configured clinic time zone for entry and display, the zone named wherever the time is shown, and rejection of a time without a zone (criterion 1) remove the ambiguity of a time with no zone; the notification uses the same zone (SR-035 AC 2). Verified by TS-006 (TASK-268).

## Version history

- 1.1 (2026-12-14) — Content change, so the approval is cleared and the record returns to review (CR-012 D-15, option A, GitHub sancharly/medhub#30). AC 1: the time is entered and shown in the clinic's configured time zone with the zone named, stored as an instant, and a time without a zone is rejected. `mitigates` link to RISK-009 added. Reason: PRB-117, a time typed on the page was stored as UTC and shown in the browser's zone without a label.
