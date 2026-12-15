---
id: ADD-007
type: architecture-doc
title: Authorization & Consent (SI-AUTHZ)
status: approved
version: "1.3"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-15"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-15"
approved_digest: 9eed197cf81ce478ae82beeda020020099ecc033a93988826562dd0e3f73e017
approval_note: self-approved
links:
  - target: SR-004
    relation: implements
  - target: SR-005
    relation: implements
  - target: SR-006
    relation: implements
  - target: SR-007
    relation: implements
  - target: SR-008
    relation: implements
  - target: SR-009
    relation: implements
  - target: SR-011
    relation: implements
  - target: SR-015
    relation: implements
  - target: SR-036
    relation: implements
  - target: RISK-001
    relation: relates_to
  - target: RISK-004
    relation: relates_to
  - target: SR-023
    relation: implements
  - target: SR-032
    relation: implements
  - target: SR-034
    relation: implements
  - target: RISK-006
    relation: relates_to
tags:
  - software-item:SI-AUTHZ
  - class:B
  - layer:backend
---

# ADD-007 — Authorization & Consent (SI-AUTHZ)

## Responsibility

Deny-by-default decisions; per-source consent grants; module access guard

## Software units (IEC 62304 §5.4.1)

- `U-AUTHZ-Policy` — deny-by-default decision engine (user type + relationship + consent +
  module) (SR-005), and **the only place an access decision is taken**
  ([ADR-0006](../../design/adr/0006-authz-consent-model.md)). `decide()` returns a `Decision`
  (allow plus a basis) and audits it with actor, action, target, outcome and source address
  (SR-023 AC 7). It decides:
  - appointment list scope and single-appointment visibility (`appointment_scope`,
    `_eval_appointment_read`; formerly `AppointmentService` and `U-AUTHZ-ApptVisibility`, PRB-026);
  - module access, with `U-AUTHZ-ModuleGuard`'s result as an input (`module:access`);
  - account actions `account:create`, `account:deactivate`, `account:reactivate`,
    `account:delete` and `activation:resend` (SR-032 AC 1, AC 4, AC 5; SR-034 AC 1). `account:create`
    is denied unless the requested user type is stated; a denial's basis says why (`ROLE`,
    `TARGET`, `TARGET_UNSET`, `SELF`);
  - the role-only router actions `account:unlock` (SYSADMIN), `module:list` (SYSADMIN),
    `consent:grant`/`consent:revoke`/`consent:list` (PATIENT) and `patient_roster:list` (DOCTOR)
    that routers compared themselves (PRB-027).
  A refusal that the contract answers with 404 (SR-011 AC 4) is still audited as `AUTHZ_DENIED`.
- `U-AUTHZ-Consent` — `ConsentGrant` create/revoke, per-source union evaluation (SR-008, SR-036). `GET /me/consents` lists the active grants only; a revoke by id of a grant that is no longer active is refused with 409 `consent-grant-not-active` and changes nothing; a second MANUAL grant for the same doctor returns the active one (partial unique index `uq_consent_grant_active_manual`, migration 0015); appointment grants are per appointment (CR-012, PRB-118, TASK-263).
- `U-AUTHZ-AdminProjection` — non-clinical field projection for admin personnel (SR-009);
  `requires_admin_projection(actor)` is what the account routers ask.
- `U-AUTHZ-ModuleGuard` — module-enabled-for-group check (SR-015); an input to
  `U-AUTHZ-Policy`, not called by services or dependencies to decide on its own.
- `U-AUTHZ-ApptVisibility` no longer exists: its module was deleted (TASK-187) and the rule is
  `AuthorizationService._eval_appointment_read`.
- A static test fails when a `user_type` comparison that decides access appears outside
  `backend/app/authz/` (allow-list of the non-decision comparisons in PRB-027's Investigation). It
  does not see `getattr` dispatch on a role or `self.<attr>` aliases (stated limit, PRB-027).

Class B requires decomposition down to software units, not per-unit detailed design
(§5.4.2–5.4.4 are class C). Each unit above is independently unit-testable and is the granularity
at which unit verification records (TS) are written.

## Requirements implemented

Software requirements: SR-004, SR-005, SR-006, SR-007, SR-008, SR-009, SR-011, SR-015, SR-036; CR-004 adds SR-023 (AC 7), SR-032, SR-034.
Non-functional requirements constraining this item: —.

## Interfaces

Provided and consumed interfaces are specified in
[12-interfaces.md](../../design/12-interfaces.md); the runtime interactions this item takes part in
are in [06-runtime-views.md](../../design/06-runtime-views.md) and the sequence diagrams under
[`../../specifications/`](../../specifications/).

## Architecture narrative

This record is a summary and traceability anchor, not the narrative. The design itself is in the
arc42 sections — [05 building blocks](../../design/05-building-blocks.md) for the decomposition,
[04 solution strategy](../../design/04-solution-strategy.md),
[08 cross-cutting concepts](../../design/08-cross-cutting-concepts.md) and, for deployment,
[07 deployment view](../../design/07-deployment-view.md). Governing decisions: [ADR-0005](../../design/adr/), [ADR-0006](../../design/adr/), [ADR-0011](../../design/adr/), [ADR-0006](../../design/adr/0006-authz-consent-model.md).

## Risk relevance

Participates in RISK-001, RISK-004 (see `docs/risks/`); the control measures are carried by the SRs and TASKs listed there.

## Version history

- 1.1 (2026-10-31) — CR-004 Plan stage (Software Architect role): unit changes for the planned design added (marked "CR-004"), links added. Content change, so the approval record is cleared and the record returns to review. The implementing tasks confirm the unit text when they land.
- 1.2 (2026-11-08) — TASK-201 (CR-004): unit text replaced with the unit as built. `U-AUTHZ-ApptVisibility` removed; the new actions (account create/deactivate/reactivate/delete, activation resend, unlock, module list, consent grant/revoke/list, patient roster list) and the decision basis listed; the static test's limits stated. Arc42 sections 05 and 08 updated. Content change, so the 1.1 approval record is cleared and the record returns to review.
- 1.3 (2026-12-14) — TASK-263 (CR-012 plan row 10a, PRB-118): one line on the list and revoke rules of `U-AUTHZ-Consent`. Content change on an approved record: approval record cleared, `in_review`.
