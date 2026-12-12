---
id: SR-032
type: software-requirement
title: Role-constrained user account creation
status: approved
version: "1.3"
author: Carlos Santiago Liceras
created: "2026-07-07"
updated: "2026-12-12"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-12"
approved_digest: ec484eee4ea7d58315b06e4139896a053d2912b7bf20834fc6600c4ea33c61ad
approval_note: self-approved
links:
  - target: UN-012
    relation: derives_from
  - target: UN-003
    relation: derives_from
  - target: RISK-001
    relation: mitigates
tags: []
---

## Summary

The system shall allow only administrative personnel and system administrators to create new user accounts, enforcing minimum required fields and restricting each creator role to the account types it is permitted to create.

## Description

User account creation is a privileged operation that determines who gains access to PHI. This requirement defines the data required to create an account and the constraints on which user roles may create which account types. No self-registration mechanism shall exist. The constraint that administrative personnel cannot create system administrator accounts prevents privilege escalation: only an existing system administrator may grant system-level access.

## Acceptance Criteria

1. No user registration form or endpoint is accessible without an authenticated session belonging to an administrative personnel or system administrator account.
2. The following fields are mandatory for account creation; the system rejects submissions where any of these is absent or empty: first name, surname, email address.
3. The email address supplied must be unique across the system; the system rejects creation if the email is already registered to an existing account (active, inactive, or deleted).
4. An administrative personnel user can create accounts of the following types only: Patient, Doctor, Administrative Personnel. The system prevents selection or submission of the System Administrator type for this creator role.
5. A system administrator user can create accounts of all types: Patient, Doctor, Administrative Personnel, and System Administrator.
6. Upon successful creation the account is created in an **inactive** state (see SR-033 for the activation flow); the new user cannot log in until activation is complete.
7. The creating user's identity, the new account's identifier, and the creation timestamp are recorded in the audit log (per SR-023). The account record gives the type; the log does not contain the email address.
8. On an installation with no system administrator account, the deployment operator can create the first one with a documented command run on the deployment host, which is not reachable through the application's network interfaces. The operator supplies the fields of criterion 2 and a password at run time; the command rejects a password that does not meet SR-025, creates the account in an active state (the exception to criterion 6), and records the creation in the audit log without an acting user (the exception to the creating user's identity in criterion 7). If a system administrator account already exists, whatever its state, the command changes nothing and reports an error. No default or built-in password exists.

## Origin Requirement

Derived from: User Need UN-012 "User account creation and lifecycle management by authorized personnel" and User Need UN-003 "Differentiated access by user type".

## Risk Analysis

### Rationale

Controlled account creation is the first gate in preventing unauthorized access to PHI. Restricting creation to authorized roles and capturing minimum identifying information ensures accountability and reduces the risk of phantom or unauthorized accounts.

### Potential Risks

- **Security:** If any authenticated user could create accounts, an attacker with a low-privilege account could create additional accounts to maintain persistence.
- **Privilege escalation:** If administrative personnel could create system administrator accounts, they could grant themselves or others elevated access beyond their authorization.
- **Data integrity:** Duplicate email addresses would make authentication and communication unreliable.

### Control Measures

- The account creation endpoint enforces the creator's role server-side; the permitted account types are not solely controlled by the client UI.
- Uniqueness of email (criterion 3) is enforced at the database level with a unique constraint in addition to application-layer validation.
- Audit logging (criterion 7) provides a traceable record of every account creation event for security review and compliance.

## Version history

- 1.1 (2026-10-31) — Added `mitigates` link to RISK-001. Traceability only: the requirement content is unchanged, so the
  existing approval stands (CR-004 Q-7, approved by the human at the plan gate).
- 1.2 (2026-12-11) — Content change, so the approval is cleared and the record returns to review (GitHub sancharly/medhub#30, Phase 9). Added AC 8, creation of the first system administrator by the deployment operator. Reason: criteria 1 and 5 require an existing administrator to create any account, so a new installation had no specified way to obtain the first one (TASK-115).
- 1.3 (2026-12-11) — Content change, so the approval is cleared and the record returns to review (CR-012 Plan gate decision, GitHub sancharly/medhub#30). AC 7: the log records the new account's identifier instead of its email address and type. Reason: an e-mail address in the append-only audit log could not be removed on erasure (SR-024) and breaks SR-023, under which the log holds identifiers only.
