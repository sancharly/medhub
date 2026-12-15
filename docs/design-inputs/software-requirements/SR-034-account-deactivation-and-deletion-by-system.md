---
id: SR-034
type: software-requirement
title: Account deactivation and deletion by system administrator
status: approved
version: "1.6"
author: Carlos Santiago Liceras
created: "2026-07-07"
updated: "2026-12-15"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-15"
approved_digest: 93c564c175ee80c5e995d2243763ace11a75907804c9e882e1df8a1ca14f65f7
approval_note: self-approved
links:
  - target: RR-002
    relation: satisfies
  - target: UN-012
    relation: derives_from
  - target: NFR-004
    relation: derives_from
  - target: NFR-007
    relation: derives_from
  - target: RISK-001
    relation: mitigates
  - target: RISK-005
    relation: mitigates
  - target: RISK-008
    relation: mitigates
tags: []
---

## Summary

The system shall allow system administrators to deactivate a user account (blocking access while retaining data) or permanently delete it (removing the user record), with immediate effect on any active sessions.

## Description

Access revocation is as critical as access provisioning. When a user leaves an organization or role, their account must be disabled promptly to prevent further access to PHI. This requirement provides two distinct operations: **deactivation**, which suspends access without destroying data (appropriate for temporary suspension, role change, or pending investigation), and **deletion**, which permanently removes the user record (appropriate for permanent offboarding or a GDPR erasure request). Only system administrators have this authority. Any active sessions belonging to the affected account are terminated immediately when either operation is applied.

## Acceptance Criteria

1. A system administrator can deactivate any user account regardless of type (including other system administrators), except their own account. Only an active account can be deactivated: for an account in any other state the system refuses, changes nothing and records the refusal as a failure.
2. A deactivated account cannot authenticate; any active sessions belonging to the account are invalidated within **30 seconds** of deactivation.
3. A deactivated account's data (profile, clinical records, audit log entries) is retained and remains accessible to authorized users and administrators.
4. A system administrator can reactivate a deactivated account. The reactivated account can log in immediately with its existing credentials; no new activation email is sent. For an account in any other state the system refuses, changes nothing and records the refusal as a failure.
5. A system administrator can permanently delete a user account. Deletion removes the user's authentication credentials and personal identifying information. Clinical records authored by or associated with that user are anonymized or handled per the data retention policy defined under SR-024, not silently erased.
6. Before permanent deletion the system presents a confirmation step that displays the account's email address and type and requires explicit confirmation; deletion cannot be undone.
7. A deleted account's email address is released and can be registered to a new account.
8. Deactivation, reactivation, and deletion events are recorded in the audit log (per SR-023) with: acting administrator's identity, affected account's identifier, operation performed, and timestamp. The account record gives the type, also after deletion; the log does not contain the email address.
9. The system refuses to deactivate or delete a system administrator account when no other system administrator account is active, whoever requests it (another system administrator or the account itself). The refusal changes nothing and is recorded in the audit log as a failure (SR-023). Two concurrent requests cannot together leave no active system administrator.

## Origin Requirement

Derived from: User Need UN-012 "User account creation and lifecycle management by authorized personnel", Non-Functional Requirement NFR-004 "GDPR compliance", and Non-Functional Requirement NFR-007 "Cybersecurity".

## Risk Analysis

### Rationale

Failure to revoke access promptly when a user leaves is a leading cause of unauthorized PHI exposure. GDPR Article 17 (right to erasure) also requires that personal data be deleted on request under certain conditions. Providing deactivation as a lighter-weight alternative to deletion allows organizations to suspend access quickly (e.g., during an HR investigation) without destroying data that may be needed for audit or clinical purposes.

### Potential Risks

- **Security:** Accounts that are not deactivated when a user leaves remain active credentials that can be exploited, particularly if the user retains their password.
- **Compliance (GDPR):** Inability to permanently delete a user's personal data prevents satisfaction of lawful erasure requests under GDPR Article 17.
- **Safety:** Immediate session termination (criterion 2) is critical — a deactivated but still-authenticated session could be used to access PHI in the window before the session expires naturally.
- **Data integrity:** Deletion of clinical records (as opposed to anonymization) could destroy information needed for ongoing patient care.

### Control Measures

- Immediate session invalidation (criterion 2) closes the window between deactivation decision and access revocation; the 30-second bound accommodates distributed session stores with propagation delay.
- Self-deactivation is blocked (criterion 1) to prevent administrators from accidentally locking themselves out or being socially engineered into doing so.
- Permanent deletion anonymizes rather than erases clinical records (criterion 5), preserving clinical integrity while removing personal identifying information as required by GDPR.
- Reactivation only of a deactivated account (criterion 4): an erased (deleted) account cannot be made active again, so the erasure protections of SR-024 that depend on the deleted state keep their effect, and a never-activated account keeps its activation path (RISK-008; PRB-115). Deactivation only of an active account (criterion 1) closes the other route: otherwise an erased or never-activated account could be deactivated and then reactivated.
- Explicit confirmation step (criterion 6) prevents accidental irreversible deletions.
- At least one active system administrator always remains (criterion 9): once the last one is deactivated or deleted, no one can manage accounts, and the first-administrator command (SR-032 AC 8) refuses because an administrator account still exists.
- Audit logging (criterion 8) provides a complete chain of custody for all lifecycle events, supporting both security forensics and regulatory audit.

## Version history

- 1.1 (2026-09-17) — Added `satisfies` link to RR-002 (regulatory requirements
  extracted from the NFRs with clause citations). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-31) — Added `mitigates` links to RISK-001 and RISK-005. Traceability only: the requirement content is unchanged, so the
  existing approval stands (CR-004 Q-7, approved by the human at the plan gate).
- 1.3 (2026-12-11) — Content change, so the approval is cleared and the record returns to review (CR-012 Plan gate decision, GitHub sancharly/medhub#30). AC 8: the log records the affected account's identifier instead of its email address and type. Reason: an e-mail address in the append-only audit log could not be removed on erasure (SR-024) and breaks SR-023, under which the log holds identifiers only.
- 1.4 (2026-12-13) — Content change, so the approval is cleared and the record returns to review (CR-012 D-13, GitHub sancharly/medhub#30). AC 9 added: the last active system administrator cannot be deactivated or deleted. Reason: found in the TASK-115 review; any account can delete itself, and the first-administrator command refuses while any administrator account exists, so the installation could be locked out for good.
- 1.5 (2026-12-14) — Content change, so the approval is cleared and the record returns to review (CR-012 D-16, GitHub sancharly/medhub#30). AC 4: for an account in any state other than deactivated, reactivation is refused, changes nothing and the refusal is recorded as a failure. `mitigates` link to RISK-008 added. Reason: PRB-115, reactivation set any account active, including an erased one.
- 1.6 (2026-12-15) — Content change, so the approval is cleared and the record returns to review (CR-012 D-17, GitHub sancharly/medhub#30). AC 1: only an active account can be deactivated; any other state is refused, changes nothing and the refusal is recorded as a failure. Reason: TASK-264 review; an erased or never-activated account could be deactivated and then reactivated (PRB-115).
