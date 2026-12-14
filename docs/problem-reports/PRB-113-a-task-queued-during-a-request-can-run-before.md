---
id: "PRB-113"
type: problem-report
title: "A task queued during a request can run before the request commits, and the e-mail is dropped"
status: investigating
version: "1.3"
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

Not fixed here: TASK-111 writes tests only. `auth.pw.ts` asserts the correct behaviour in `every activation mail arrives without a resend when accounts are made together (PRB-113)`, tagged `@prb113` and run in its own project listed last (`playwright.config.ts`), under `test.fail`; it goes with the fix. The test makes up to six bursts of three accounts at the same time (API only, Chromium's device profile, no page) and fails at the first activation mail that does not come within 8 s. Measured on throwaway stacks, 55 repeats (30, then 25 on the final code): 55 expected failures, 0 unexpected passes; the first lost mail was in burst 1 in 50 repeats and in burst 2 in 5, so 5 of 60 bursts lost nothing (about 8 %). Taking the less favourable 17 % that QA measured, six lossless bursts in a row happen about 1 time in 40,000 (0.17 to the sixth). Earlier, on bursts of six accounts, 17 of 18 mails were lost and none in two sequences of six. A fix that is correct passes at once and makes eighteen accounts. The other flows still fall back to "Resend activation" when the first mail does not come (`seed.ts` `activationTokenOf`, the first test of `auth.pw.ts`), because they need the link to go on; that fallback is removed with the fix. The appointment notification mail is not asserted. TASK-265 (the fix, queueing after the commit) has its own deterministic backend reproduction, so this browser-side test is not what proves the fix.

Planned resolution: Corrected by TASK-265 in CR-012 (plan row 10c, D-14). The queueing after the commit follows ADR-0028.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — TASK-111 QA round 2: the test describes the burst and the loop it really uses, with the loss rate measured on them; TASK-265's own reproduction noted.
- 1.3 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10c): `open` to `investigating`; Resolution names the planned correction (TASK-265). Criticality unchanged, for the human.
