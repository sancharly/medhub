---
id: "PRB-110"
type: problem-report
title: "POST /consents with a doctor id that does not exist answers 500"
status: open
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-12"
updated: "2026-12-12"
criticality: minor
links:
  - target: "TASK-254"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
  - target: "SR-008"
    relation: relates_to
tags: ["consent", "api", "error-handling", "found-in:TASK-254"]
---

# PRB-110 — POST /consents with a doctor id that does not exist answers 500

## Observed

Found by the TASK-254 QA review (round 2) and reproduced by the Developer on a throwaway stack on 2026-12-12.

Signed in as a patient (any active patient, CSRF token and cookies of the session):

```
POST /api/v1/consents
{"doctorId": "00000000-0000-4000-8000-000000000000", "source": "MANUAL"}
```

answers `500` with the problem document `type .../errors/internal-error`, `detail "An unexpected error occurred."`. The same request with an existing doctor answers `201`. The backend log shows `sqlalchemy.exc.IntegrityError ... ForeignKeyViolation ... violates foreign key constraint "fk_consent_grant_doctor_id"` reaching the generic handler.

## Impact

A malformed or stale request is reported as a server fault and logs a stack trace for what is a client error. No data is written (the insert fails). The 201 / 500 difference also tells a signed-in patient whether an id belongs to an account (the id is a random UUID, so the practical exposure is small).

## Investigation

The consent service inserts the grant without checking that `doctorId` names an existing, active account of type DOCTOR; the foreign key is the only check. Whether an existing account that is not a doctor is accepted was not tested here.

## Safety evaluation

No clinical decision or stored data is affected. Criticality proposed `minor`; the human sets the final criticality.

## Resolution

Not fixed here. Check the doctor before the insert and answer 404 (or 422) with the usual problem document, with a test for an unknown id and for an account that is not a doctor.

## Version history

- 1.0 (2026-12-12) — Raised during TASK-254 (QA round 2). `open`; criticality proposed `minor`, to be set by the human.
