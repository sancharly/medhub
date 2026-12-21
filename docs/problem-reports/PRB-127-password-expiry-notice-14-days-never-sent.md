---
id: "PRB-127"
type: problem-report
title: "The 14-day password-expiry notice of SR-025 AC 7 is never given"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
criticality: minor
links:
  - target: "SR-025"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "RISK-005"
    relation: relates_to
tags: ["security", "found-in:TASK-113", "github:sancharly/medhub#30"]
---

# PRB-127 — The 14-day password-expiry notice of SR-025 AC 7 is never given

## Observed

Retrospective security review of 2026-12-21 (TASK-113). `PasswordService.expires_within` (`backend/app/auth/password.py:150`, constant `EXPIRY_WARNING_DAYS` 14) has no caller. No API response carries a days-left value and no screen shows a notice. Only its unit tests (`backend/tests/auth/test_password_service.py:203,210`) use it.

## Impact

SR-025 AC 7 asks that users are notified 14 days before the 180-day maximum age. They are not; they learn of the expiry when the forced change at the next login appears. Related and already open: PRB-109 (the expiry and the forced change are enforced in the web app only).

## Investigation

Mechanism: the helper was written and tested but never wired to `GET /me` or the login response. Not fixed here. Direction: report the days left in the `me` response and show a notice in the frontend when it is 14 or fewer.

## Safety evaluation

No effect on data integrity or a clinical decision; a convenience control around RISK-005. Proposed `minor`. No released version is in use. The criticality is proposed by the reviewer; the human sets it.

## Resolution

Not fixed. Found by the retrospective security review `docs/security/security-review-mvp.md`, which does not change code.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3. `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `minor` by the human (CR-012 D-23). `open`.
