---
id: "PRB-108"
type: problem-report
title: "A doctor's patient list still shows an erased patient with a blank name"
status: open
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-12"
updated: "2026-12-12"
criticality: minor
links:
  - target: "TASK-253"
    relation: relates_to
  - target: "TASK-116"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["clinical", "consent", "erasure", "found-in:TASK-253"]
---

# PRB-108 — A doctor's patient list still shows an erased patient with a blank name

## Observed

Found by the TASK-253 QA review (L-1). `GET /api/v1/clinical-entries/patients` returns the id of a patient who was erased,
with null first name and surname, to a doctor whose consent grant for that patient is still active. The roster query is
`ConsentRepository.list_patients_for_doctor` (`backend/app/db/repositories/consent_repo.py:35-46`); it does not look at the
account's status. Creating an entry for that patient answers 404 "Patient <id> not found" since TASK-253, which is right
but confusing next to the listing.

## Impact

A doctor sees a patient row without a name that can no longer be used. No personal data is shown (the names were severed);
the erased patient's id appears. The clinical data of the patient is not reachable (the entries were deleted).

## Investigation

TASK-116 (CR-012 D-2) leaves consent rows pointing at the renamed account on purpose; the roster joins consent to account
without excluding `AccountStatus.DELETED`.

## Safety evaluation

No clinical decision depends on the list entry, no data of the patient remains, and the refusal of new data is in place.
The defect is a misleading list. Criticality `minor`; the human sets the final criticality.

## Resolution

Not fixed here. Leave DELETED accounts out of `list_patients_for_doctor`, with a test that an erased patient is not
listed and a live one is.

## Version history

- 1.0 (2026-12-12) — Raised during TASK-253 (QA round 1, L-1). `open`.
