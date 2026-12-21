---
id: "PRB-128"
type: problem-report
title: "The password chosen at activation is not recorded in the password history"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
criticality: minor
links:
  - target: "SR-025"
    relation: relates_to
  - target: "SR-033"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "RISK-005"
    relation: relates_to
tags: ["security", "found-in:TASK-113", "github:sancharly/medhub#30"]
---

# PRB-128 — The password chosen at activation is not recorded in the password history

## Observed

Retrospective security review of 2026-12-21 (TASK-113). `ActivationService.activate` (`backend/app/identity/activation.py:61-114`) validates and hashes the new password with `PasswordService()` that has no history repository and never calls `record_history` (`backend/app/auth/password.py:136`). Probe on the integration stack: after activating with password P0, `POST /auth/password` from P0 to P0 returned 204; P0 to P1 returned 204; P1 to P0 then returned 400 (the history held P0 only after the first change).

## Impact

SR-025 AC 4 rejects a new password equal to any of the last 12. The password set at activation is the first of those 12, but a user can change it to itself once, which also restarts its age (SR-025 AC 7). The bootstrap command records history (`identity/bootstrap_sysadmin.py`); activation does not.

## Investigation

Mechanism: the activation path builds its own `PasswordService` without the history dependency. Not fixed here. Direction: record the activation password in `password_history` in the same transaction.

## Safety evaluation

No effect on data integrity or a clinical decision; weakens a password-hygiene control (RISK-005). Proposed `minor`. No released version is in use. The criticality is proposed by the reviewer; the human sets it.

## Resolution

Not fixed. Found by the retrospective security review `docs/security/security-review-mvp.md`, which does not change code.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3. `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `minor` by the human (CR-012 D-23). `open`.
