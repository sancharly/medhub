---
id: "PRB-113"
type: problem-report
title: "A task queued during a request can run before the request commits, and the e-mail is dropped"
status: resolved
version: "1.5"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
criticality: major
links:
  - target: "SR-033"
    relation: relates_to
  - target: "SR-035"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
  - target: "RISK-009"
    relation: relates_to
tags: ["workers", "email", "reliability", "found-in:TASK-111"]
---

# PRB-113 — A task queued during a request can run before the request commits, and the e-mail is dropped

## Observed

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). While seeding accounts for the TASK-111 specs, one new account in four got no activation e-mail. The worker log showed `send_activation_email: account <id> not found` (WARNING) and the task finished with success, so nothing was retried.

## Impact

An administrator who creates an account may find that no activation mail is sent although the page reports success; the resend (SR-033 AC 7) is the remedy, and on the page it is offered to system administrators only, not to administrators. `send_appointment_notification` has the same shape.

## Investigation

`backend/app/identity/account_service.py` `create` calls `send_activation_email.delay(...)` before the request's transaction commits (`get_db` commits after the endpoint returns). A worker that reads first finds no row; `backend/app/workers/email_tasks.py` `send_activation_email` logs a warning and returns without a retry (`send_appointment_notification` likewise). The erasure code mail already re-checks that the erasure committed (TASK-228); these two do not.

## Safety evaluation

Safety-relevant through RISK-009 (activation or appointment notification not delivered): the new user never gets the link, nothing is logged above a warning and nothing is retried. No data integrity or clinical decision is affected; the resend (SR-033 AC 7) is the remedy. Criticality proposed `major` because the first-use path fails silently, on about one account in four made one after the other and on almost every one made at the same time. The human sets the final value.

## Resolution

Corrected by TASK-265 in CR-012 (plan row 10c, D-14), following ADR-0028. `AccountService.create`, the activation resend (`ActivationService.resend_activation`) and `AppointmentService.create` no longer call `.delay()` inside the request. They call `enqueue_after_commit(session, task, ...)` (`backend/app/workers/dispatch.py`), which sends from the request session's `after_commit` event, so the task is queued only once the data it reads is committed; a rollback drops it (a rolled-back resend no longer mails a token that was never stored). A broker failure inside the hook is logged as a WARNING with the identifier only and the committed request keeps its 2xx. The erasure code mail (queued before the commit on purpose, SR-024 AC 6) and the session-kill propagation are unchanged; the workers' "not found" branch is unchanged and now means a row deleted after the commit.

Reproduction (test first): `backend/tests/api/test_mail_after_commit.py` (real PostgreSQL, the application through HTTP) replaces the task's `delay` by a function that reads the account or appointment on its own connection, as a worker does. Before the fix the three worker-view tests, the three rollback tests and the three broker-failure tests failed (9 of 9); with the fix all 9 pass. Browser side: the `test.fail` of the `@prb113` test of `frontend/tests/e2e/auth.pw.ts` is removed and the test passes (project `prb113`); the resend fallback of `seed.ts` and of the first test of `auth.pw.ts` is removed.

Not fixed by this correction, by design (ADR-0028): if the process dies between the commit and the send, or the broker is down at that moment, the mail is lost as before; the WARNING in the log and the administrator's resend (SR-033 AC 7) remain the remedy. No delivery guarantee is added.

QA verification (TASK-265 round 1, 2026-12-14): the reproduction fails 9 of 9 on HEAD 432da79 and passes with the fix. All 12 mutants are caught. On fresh throwaway stacks the five workflow specs pass on Chromium, Firefox, WebKit and prb113 (142 expected, 0 unexpected). prb113 alone passes 20 of 20 repeats, with 364 activation tasks run and 0 "not found" in the worker log. QA follow-up (same day): the hook now acts only for the outermost transaction, so a savepoint in the request neither sends early nor drops the send. Two tests on real PostgreSQL cover this, and the guard mutants are caught.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — TASK-111 QA round 2: the test describes the burst and the loop it really uses, with the loss rate measured on them; TASK-265's own reproduction noted.
- 1.3 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10c): `open` to `investigating`; Resolution names the planned correction (TASK-265). Criticality unchanged, for the human.
- 1.4 (2026-12-14) — TASK-265 (CR-012 plan row 10c): Resolution filled (queued after the commit, ADR-0028; reproduction and what is not guaranteed). Status unchanged (`investigating`); QA resolves it when TASK-265 is approved.
- 1.5 (2026-12-14) — QA approved TASK-265: reproduction, mutants and e2e evidence recorded. Status: `investigating` to `resolved` (CR-012 `resolves` it). Criticality unchanged, for the human; the human closes the PRB in MedTrace.
- 1.5 (2026-12-14) — QA follow-up of TASK-265: Resolution updated for the savepoint fix (status unchanged, `resolved`).
