---
id: ADD-008
type: architecture-doc
title: Identity & Account Lifecycle (SI-IDENTITY)
status: approved
version: "1.12"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-15"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-15"
approved_digest: 085b4a34e7bfd0baf79adc5ed2f5c1c1401a4606c8f91250536abd65f11b7c7b
approval_note: self-approved
links:
  - target: SR-003
    relation: implements
  - target: SR-004
    relation: implements
  - target: SR-024
    relation: implements
  - target: SR-032
    relation: implements
  - target: SR-033
    relation: implements
  - target: SR-034
    relation: implements
  - target: RISK-002
    relation: relates_to
  - target: RISK-008
    relation: relates_to
  - target: SOUP-014
    relation: relates_to
tags:
  - software-item:SI-IDENTITY
  - class:B
  - layer:backend
---

# ADD-008 — Identity & Account Lifecycle (SI-IDENTITY)

## Responsibility

Account CRUD, role-constrained creation, first system administrator, activation, deactivate/reactivate/delete, erasure

## Software units (IEC 62304 §5.4.1)

- `U-ID-AccountCrud` — create (role-constrained, min fields, unique email), read (SR-003, SR-004, SR-032). Whether the actor may create the requested type is a decision of `U-AUTHZ-Policy` (`account:create`, ADD-007); the service holds no role comparison.
- `U-ID-Bootstrap` — the host command `python -m app.identity.bootstrap_sysadmin` that creates the first system administrator (SR-032 AC 8, SR-025, CR-012 D-3; TASK-115). It is run with `docker compose run --rm backend`, which is the only way in: there is no HTTP route and no published port. It connects as the runtime role (`DATABASE_URL`, ADR-0017); it needs INSERT only. The operator types the first name, surname and e-mail address and the password twice with `getpass`, on a terminal; it takes no arguments, and the password comes from no argument, variable or file. It prints identifiers and rule names, never the password, a hash or the e-mail address. `AccountService.create` needs an acting user and creates the account INACTIVE, so the unit uses `PasswordService`, `AccountRepository`, `PasswordHistoryRepository`, `GroupRepository` (`sync_automatic_membership`) and `AuditService` directly. In one transaction: `pg_advisory_xact_lock` (two simultaneous runs queue), refuse if an account of type SYSADMIN exists in any state (a DELETED one included, so a system administrator erased by direct database work leaves the command refusing for good; the rule is deliberate. The application itself refuses to deactivate or erase the last active system administrator (SR-034 AC 9, below), and the deployment guide still tells the operator to keep two, for a lost password with no reset (a lockout ends by itself after 30 minutes)), refuse a registered e-mail address, create the account ACTIVE with `password_changed_at`, its password history and its automatic memberships, and audit `ACCOUNT_CREATED` with no actor and no address (SR-023 AC 6). A refusal changes nothing. Exit codes: 0 created, 1 refused, 2 no terminal or interrupted. The deployment guide (`infra/DEPLOY.md`, "First system administrator and first login") describes the procedure.
- `U-ID-Activation` — single-use 72h token, password-set, activate, resend (SR-033). The e-mailed link is `/activation/<token>`, the SPA route; resend is a decision of `U-AUTHZ-Policy` (`activation:resend`). The token is hashed at rest and never logged (SR-043 AC 4).
- `U-ID-Lifecycle` — deactivate/reactivate (session kill ≤30s), delete+confirm, email release (SR-034). Each action is a decision of `U-AUTHZ-Policy` (`account:deactivate`, `account:reactivate`, `account:delete`). A failed enqueue of the session-kill task logs a WARNING with the account id (PRB-013 stays open).
  **CR-012 (TASK-261, D-13, SR-034 AC 9):** deactivation and erasure share one rule, in `app/identity/sysadmin_guard.py`: when the target is a SYSADMIN and the set of ACTIVE system administrators is exactly that target, the change is refused (an INACTIVE/pending, DEACTIVATED or DELETED target is not in the set, so removing it is allowed). The check runs after `pg_advisory_xact_lock` on a key of its own (`0x4D485341`, apart from the bootstrap command's `0x4D485359`), taken only for a SYSADMIN target, before any change and, for erasure, before the account-row `FOR UPDATE`; the lock is released with the transaction, so a second removal waits, then reads what the first committed. Nothing waits for the advisory lock while holding a row lock, so it cannot deadlock with the erasure's lock. The refusal raises `LastActiveSystemAdministratorProblem` (409, type `last-active-system-administrator`, rule of the same name; an additive response of `POST /accounts/{id}/deactivate` and `DELETE /accounts/{id}`), writes one FAILURE audit row (`ACCOUNT_DELETED` or `ACCOUNT_DEACTIVATED`, actor and target account id only, independent per ADR-0016), and the request's rollback leaves everything as it was: no dataset, e-mail, pending deletion or ended session. Other account types take no lock. The web app shows the problem's `detail` beside the row (`LifecycleActions`).
  **CR-012 (TASK-264, D-16, D-17, SR-034 AC 1, AC 4, PRB-115):** the account state machine has two guarded transitions: deactivation is ACTIVE to DEACTIVATED and reactivation is DEACTIVATED to ACTIVE, and neither runs from any other state, so an erased (DELETED) or never-activated (INACTIVE) account cannot reach ACTIVE through them. `LifecycleService.deactivate` first applies the last-administrator rule (advisory lock, before any row lock, as the erasure does), then reads the account `FOR UPDATE` and refuses a non-ACTIVE one with `AccountNotActiveProblem` (409, type `account-not-active`, an additive response of `POST /accounts/{id}/deactivate`), no change and one FAILURE `ACCOUNT_DEACTIVATED` audit row with the account id only. Reactivation: `LifecycleService.reactivate` reads the account `FOR UPDATE` (`AccountRepository.get_by_id_for_update`), so a reactivation racing an erasure waits for it and then sees DELETED. From INACTIVE, ACTIVE or DELETED it raises `AccountNotDeactivatedProblem` (409, type `account-not-deactivated`, an additive response of `POST /accounts/{id}/reactivate`), changes nothing and writes one FAILURE audit row (`ACCOUNT_REACTIVATED`, actor and target account id only, independent per ADR-0016); a DELETED account is answered like any other state, because the list shows the erased row. The web app offers Reactivate on DEACTIVATED rows only and shows the problem's `detail` (`LifecycleActions`).
- `U-ID-Erasure` — deletion as anonymization into a retained anonymized dataset; generates the user-held anonymization code, stores only its salted KDF hash, sets the 5-year retention deadline, and authorizes code-based retrieval (SR-024, ADR-0013).
  **CR-006 (TASK-141, D-5, D-11):** the retrieval-code e-mail is enqueued before the sessions
  are invalidated, inside the request's transaction; if it cannot be enqueued the erasure logs one WARNING
  (dataset id only) and raises `ErasureNotificationUnavailableProblem` (503, `Retry-After`, type
  `erasure-notification-unavailable`, `app/api/errors.py`; an additive response of `DELETE /accounts/{id}`, D-21), so the severance, the dataset and the audit rows are rolled
  back and the account and its sessions stay as they were (SR-024 AC 6). Activation and appointment
  enqueues stay best effort with the WARNING log (D-5).
  **CR-006 (TASK-228, D-30):** the enqueue passes the dataset id (`.delay(email, code, str(dataset.id))`); the
  task sends the e-mail only after reading the `anonymized_dataset` row with that id, which is visible to its
  own session only once the erasure's transaction has committed, and drops the code if the row never appears
  (ADD-017; SR-024 AC 6, PRB-083). The enqueue itself stays before `invalidate_all`, inside the transaction.
  **CR-012 (TASK-116, D-1, D-2, ADR-0027):** for a PATIENT the erasure also re-keys the clinical data, in the same
  transaction and in this order: lock the account row (`FOR UPDATE`; a second erasure then finds the account
  erased, and no entry can be added meanwhile); read the entries by `occurred_at`; add the dataset with the
  entries in its encrypted column `clinical_entries` (JSON: per entry the UTC month, the full text, and per file
  only content type, size and `removed: true`); record every storage key in `pending_object_deletion`; delete
  the attachment rows, then the entries; then, for every account type, delete the `in_app_notification` rows of
  the appointments where the account is patient or doctor and its `password_history` rows; then enqueue the
  e-mail, audit, and end the sessions last (Redis cannot be rolled back: a failure of that step, or of the commit, leaves every database row as it was but logs the user out). Any failure raises and `get_db`
  rolls the transaction back, so nothing changes (SR-024 AC 7 to AC 9, SR-022 AC 2, SR-034 AC 5). A doctor's
  authored entries belong to their patients and stay; appointment, consent and audit rows that still point at
  the renamed account are left (D-2). The files are deleted after the commit by `U-ID-ObjectDeletion`. Retrieval adds
  `clinical_entries` to the returned payload (`retrieval_payload`); the API schema is unchanged. Rows come
  from `ErasureRepository`. Only the media type of a file's content type is kept (parameters of the client's header are dropped, anything that is not `type/subtype` becomes `application/octet-stream`), and `account.fhir_extensions` is cleared with the other personal fields.
- `U-ID-ObjectDeletion` — deletes the files named in `pending_object_deletion` after the erasure committed (SR-024 AC 9, ADR-0027; TASK-253). It runs in the backend process, never in the worker (SR-040 AC 3): in a loop the application lifespan starts (at start-up, every 10 minutes and when the erasure response wakes it; stopped at shutdown), so a request thread does none of it. Each row is claimed `FOR UPDATE SKIP LOCKED`, fewest failed attempts first, its object deleted (a missing object counts as deleted; the store client has short timeouts) and the row removed in the same transaction, so two processes delete an object once; a failure raises the row's `attempts` (migration 0014) and leaves it for a later pass behind the files that have not failed. It uses the independent connection pool (ADR-0016), not the request pool, and logs row ids and counts only, never a storage key. The refusal of new entries, uploads and notifications for an erased patient is in `U-CLIN-EntryCrud` and `U-ATT-Upload` (ADD-011, ADD-012) and `U-WK-Email` (ADD-017; its notification commits before the send); arc42 section 6.7 and 5 describe it.

Class B requires decomposition down to software units, not per-unit detailed design
(§5.4.2–5.4.4 are class C). Each unit above is independently unit-testable and is the granularity
at which unit verification records (TS) are written.

## Requirements implemented

Software requirements: SR-003, SR-004, SR-024, SR-032, SR-033, SR-034.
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
[07 deployment view](../../design/07-deployment-view.md). Governing decisions: [ADR-0002](../../design/adr/), [ADR-0004](../../design/adr/), [ADR-0006](../../design/adr/), [ADR-0009](../../design/adr/), [ADR-0011](../../design/adr/), [ADR-0012](../../design/adr/), [ADR-0013](../../design/adr/).

## Risk relevance

Participates in RISK-002, RISK-008 (see `docs/risks/`); the control measures are carried by the SRs and TASKs listed there.
- 1.1 (2026-11-08) — TASK-201 (CR-004): the lifecycle, activation and creation decisions now point to `U-AUTHZ-Policy` (ADD-007); activation link route and enqueue-failure note added. Content change, so the 1.0 approval record is cleared and the record returns to review.
- 1.2 (2026-11-13) — CR-006 Plan stage (Software Architect role): `U-ID-Erasure` fails and rolls back when its code e-mail cannot be enqueued (SR-024 AC 6), marked "CR-006 (planned)". Content change, so the 1.1 approval record is cleared and the record returns to review.
- 1.3 (2026-11-14) — TASK-141 (CR-006): the "planned" marker of `U-ID-Erasure` removed; the erasure enqueue, the 503 problem and its log are implemented (SR-024 AC 6). Approval record cleared; `in_review`.
- 1.4 (2026-11-14) — TASK-228 (CR-006 D-30, PRB-083): `U-ID-Erasure` passes the dataset id to the e-mail task, which sends only for a committed erasure. Approval record cleared; `in_review`.
- 1.5 (2026-12-11) — TASK-116 (CR-012 D-1, D-2, ADR-0027): `U-ID-Erasure` re-keys a patient's clinical entries into the dataset and deletes the originals, and deletes notifications and password history of every erased account. Approval record cleared; `in_review`.
- 1.6 (2026-12-12) — TASK-116 QA round 1 (M-2, L-2, L-5): content type reduced to its media type, `fhir_extensions` cleared, session behaviour on a failed commit stated. `in_review`.
- 1.7 (2026-12-12) — TASK-253 (CR-012 D-1, ADR-0027): new unit `U-ID-ObjectDeletion` (the deletion of an erased patient's files after the commit, SR-024 AC 9). Content change on an approved record: approval fields cleared, `in_review`.
- 1.8 (2026-12-12) — TASK-253 QA round 1 (M-1, M-2, M-3): the deletion runs only in the lifespan loop, a failed row goes to the back by `attempts`, the store client is bounded. Still `in_review`, no approval.
- 1.9 (2026-12-12) — TASK-115 (CR-012 D-3, SR-032 AC 8): new unit `U-ID-Bootstrap` (the first system administrator command). Content change: still `in_review`, no approval.
- 1.10 (2026-12-13) — TASK-261 (CR-012 D-13, SR-034 AC 9): `U-ID-Lifecycle` and `U-ID-Erasure` refuse to remove the last active system administrator, serialised by an advisory lock. Content change on an approved record: approval fields cleared, `in_review`. QA round 1 (M-1): the `U-ID-Bootstrap` text no longer says the last administrator can be erased.
- 1.11 (2026-12-15) — TASK-264 (CR-012 D-16, SR-034 AC 4, PRB-115): `U-ID-Lifecycle` reactivates only a DEACTIVATED account, under a row lock, and refuses any other state with a 409 and a FAILURE audit row. Content change on an approved record: approval fields cleared, `in_review`.
- 1.12 (2026-12-15) — TASK-264 round 2 (CR-012 D-17, SR-034 AC 1): `U-ID-Lifecycle` deactivates only an ACTIVE account, under a row lock, and refuses any other state with a 409 and a FAILURE audit row. Content change; still `in_review`.
