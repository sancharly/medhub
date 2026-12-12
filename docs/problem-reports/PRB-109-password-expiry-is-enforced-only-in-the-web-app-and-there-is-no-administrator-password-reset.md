---
id: "PRB-109"
type: problem-report
title: "Password expiry is enforced only in the web app, and there is no administrator password reset"
status: open
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-12"
updated: "2026-12-12"
criticality: major
links:
  - target: "SR-025"
    relation: relates_to
  - target: "TASK-254"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["auth", "password", "sr-025", "found-in:TASK-254"]
---

# PRB-109 — Password expiry is enforced only in the web app, and there is no administrator password reset

## Observed

Found by the TASK-254 QA review (round 2, H-1) and reproduced by the Developer on a throwaway stack on 2026-12-12.

- An account whose `password_changed_at` is older than 180 days signs in with HTTP 200 and `mustChangePassword: true`. The API then serves it normally: `GET /api/v1/me` 200, `GET /api/v1/me/consents` 200, `POST /api/v1/consents` 201. The only enforcement is the web application's `ForcedPasswordGate` (`frontend/src/auth/ForcedPasswordGate.tsx`); the backend only reports the expiry (`backend/app/api/routers/auth.py:87`, `routers/me.py:40`, `PasswordService.is_expired`).
- The change the gate asks for requires the current password (`POST /api/v1/auth/password`), so whoever knows an expired password completes the change and keeps the account.
- No administrator function resets a password: the application has no such route or service (lifecycle has deactivate, reactivate and delete only).

## Impact

An expired credential, the case the 180-day limit exists for (a password that may be known to someone else), is accepted by every API client other than the web application. Consequences found in TASK-254: after a restore, an operator has no way to make users choose a new password that a holder of the old one cannot bypass; the guide says so and uses deactivation instead. Mitigations present: account lock-out (SR-029), password history, and the web application's gate for honest users.

## Investigation

Against the approved SR-025 (version 1.4):

- AC 7: "required to change their password at next login after expiry". The description says rules are "enforced server-side at every point where a password is set or changed; client-side validation is supplementary only". An expiry enforced only in the browser does not meet that: **this is a defect against an approved requirement** (AC 7 and the description), not a missing feature.
- AC 5 lists "administrator-initiated password reset" among the points where the rules are enforced, and AC 6 a "system-assigned (temporary) password" that must be changed before any other action. There is no administrator-initiated reset to enforce them on. Whether that is a defect of AC 5 or a requirement the product never implemented is for the human to decide; the expiry gap stands either way.

## Safety evaluation

Harm path: someone holding an expired or old password keeps reading and writing patient data through the API. That is a privacy harm under RISK-005 (unauthorised access), with no direct physical harm; RISK-010 is also linked from SR-025. No version has been released, so no notification is needed. The verification records overstate SR-025: TS-001 says every SR-025 criterion maps to a test case, but AC 5 to AC 7 have none, and TR-002 counts SR-025 as verified. Both are to be corrected when this report is worked. The human sets the criticality; the Developer proposes `major`: the control is partly present (lock-out, history, client gate) and the exposure needs a known old password.

## Resolution

Not fixed here. Direction, for the human to decide: refuse every API call except the password change, sign-out and `GET /me` while the password is expired (session flag or dependency), and decide on an administrator reset (a temporary password mailed to the account, forced change at first login, SR-025 AC 6) or record that the requirement is dropped.

## Version history

- 1.0 (2026-12-12) — Raised during TASK-254 (QA round 2, H-1). `open`; criticality proposed `major`, to be set by the human.
