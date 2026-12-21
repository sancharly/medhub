---
id: "PRB-133"
type: problem-report
title: "The lockout audit row cannot hold the attempted username and an unknown address is never audited"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
criticality: minor
links:
  - target: "SR-029"
    relation: relates_to
  - target: "SR-023"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "RISK-006"
    relation: relates_to
tags: ["security", "found-in:TASK-113", "github:sancharly/medhub#30"]
---

# PRB-133 — The lockout audit row cannot hold the attempted username and an unknown address is never audited

## Observed

Retrospective security review of 2026-12-21 (TASK-113). SR-029 AC 5 asks for "username (or attempted username), source IP address, and timestamp" in each lockout row. `LockoutService.record_failure` (`backend/app/auth/lockout.py:80-88`) writes `ACCOUNT_LOCKOUT` only for an existing account, with the account id as target; the closed audit shapes (`backend/app/audit/service.py:34-49`) have no field for an e-mail address (SR-023 AC 9). A lockout of an unknown address (counted under a hash, `lockout.py:60-79`) writes no row.

## Impact

An operator reading the audit log sees which account locked and from where, but not that someone is probing an address that has no account. The decision D-10 (CR-012) moved SR-032 AC 7, SR-033 AC 9 and SR-034 AC 8 to the account identifier; SR-029 AC 5 was not changed.

## Investigation

Not fixed here. Direction for the human: align SR-029 AC 5 with D-10 (identifier only; the attempted address is not logged), or record the attempt in a non-reversible form (a hash) and add a closed target shape for it.

## Safety evaluation

No effect on data integrity or a clinical decision; an audit completeness gap (RISK-006). Proposed `minor`. No released version is in use. The criticality is proposed by the reviewer; the human sets it.

## Resolution

Not fixed. Found by the retrospective security review `docs/security/security-review-mvp.md`, which does not change code.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3. `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `minor` by the human (CR-012 D-23). `open`.
