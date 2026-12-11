---
id: "TASK-110"
type: task
title: "Integration tests of the composed runtime flows"
status: draft
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-11"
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

- [ ] Each flow runs end to end without mocked repositories or services.
- [ ] Breaking the consent union query by hand makes flow 1 fail (negative control, recorded).
- [ ] The suite passes alone, in the full run and in the existing CI job.

## Verification

`cd backend && uv run pytest -q tests/integration`, then the full suite.

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-002 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:protective` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-11) — Reduced to what is not covered: login and lockout, DICOM access, commit order, erasure rollback and retention already run on a real database. Three composed flows remain. Links to the SRs and tasks of the removed flows dropped.
