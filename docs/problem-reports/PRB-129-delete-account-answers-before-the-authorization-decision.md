---
id: "PRB-129"
type: problem-report
title: "DELETE /accounts/{id} answers 404 or 400 before the authorization decision and reveals whether an account exists"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
criticality: minor
links:
  - target: "SR-023"
    relation: relates_to
  - target: "SR-031"
    relation: relates_to
  - target: "SR-034"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "RISK-001"
    relation: relates_to
tags: ["security", "found-in:TASK-113", "github:sancharly/medhub#30"]
---

# PRB-129 — DELETE /accounts/{id} answers 404 or 400 before the authorization decision and reveals whether an account exists

## Observed

Retrospective security review of 2026-12-21 (TASK-113). In `backend/app/api/routers/lifecycle.py:134-141` the handler loads the target account and checks the confirmation e-mail and type before it calls `svc.delete`, whose first step is the authorization decision. Probe (mocked repositories, a PATIENT actor): unknown id gave 404, a matching id with a wrong confirmation gave 400, a matching id and confirmation gave 403.

## Impact

Any signed-in user can learn whether an account id exists and, by guessing, whether an e-mail and a type belong to it. Account ids are random UUIDs, so guessing an id is not practical; the confirmation oracle needs an id already known. No authorization row is written for the 404 and 400 answers, so SR-023 AC 7 (every decision on account-lifecycle operations is audited) is not fully met. The same pattern (404 before the decision) exists for clinical-entry and attachment ids; there it only discloses the existence of a UUID.

## Investigation

Mechanism: the existence and confirmation checks were placed in the router, ahead of the service. Not fixed here. Direction: take the decision first (a patient for another account is denied), then look up and compare.

## Safety evaluation

Confidentiality of account existence only (RISK-001, low likelihood). No effect on data integrity or a clinical decision. Proposed `minor`. No released version is in use. The criticality is proposed by the reviewer; the human sets it.

## Resolution

Not fixed. Found by the retrospective security review `docs/security/security-review-mvp.md`, which does not change code.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3. `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `minor` by the human (CR-012 D-23). `open`.
