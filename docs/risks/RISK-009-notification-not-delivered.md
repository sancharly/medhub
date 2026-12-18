---
id: RISK-009
type: risk
title: Appointment or activation notification not delivered
status: approved
version: "1.10"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-18"
hazard: A patient never learns about an appointment, or cannot activate their account, because a notification was not delivered.
cause: A dead broker, a swallowed enqueue exception, an email provider rejection, or an expired activation token with no resend → no notification reaches the patient → they miss the appointment or cannot access their data. The e-mailed activation link does not reach the activation page (PRB-070). The API process dispatches tasks to the wrong broker, so no e-mail is sent (PRB-071). A task queued before the request commits is read by a worker that finds no row, and the mail is dropped (PRB-113). The appointment time typed on the page is stored as UTC and shown in the browser's zone, so the patient is given a time that is not the one the doctor typed (PRB-117).
harm: Missed or delayed care; frustration and extra administrative work. No direct physical harm.
severity_initial: 2
probability_initial: 3
severity_residual: 2
probability_residual: 2
acceptability: acceptable
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-18"
approved_digest: 6936f852e9b0debb3c7a30831783e63791a37b005d4307388c5f43722d0fdb7a
approval_note: self-approved
links:
  - target: SOUP-014
    relation: relates_to
  - target: SOUP-021
    relation: relates_to
tags:
  - hazard:denial-of-care
  - class:B
---

# RISK-009 — Appointment or activation notification not delivered

## Hazard

A patient never learns about an appointment, or cannot activate their account, because a notification was not delivered.

## Sequence of events

A dead broker, a swallowed enqueue exception, an email provider rejection, or an expired activation token with no resend → no notification reaches the patient → they miss the appointment or cannot access their data.

## Hazardous situation

A patient is unaware of a scheduled appointment or is locked out of their own records.

## Harm

Missed or delayed care; frustration and extra administrative work. No direct physical harm.

## Software items involved

SI-WORKER (`U-WRK-Email`), SI-APPT, SI-IDENTITY (activation).

## Initial risk

Severity 2 — Minor (missed appointment, delay) — × probability 3 (Occasional) → **alarp** per `risk_matrix` in
`docs/medtrace.yml` ([PLAN-005](../plans/PLAN-005-risk-management-plan.md)). Following the plan's software
convention, P1 — the probability of the software fault itself — is taken as 1 (the fault is assumed to
occur); the score is severity × P2, the probability that the hazardous situation leads to the harm.

## Risk control measures

| Measure | Type | Implemented by | Verified by |
|---|---|---|---|
| Dual-channel notification: in-app plus email | Design | SR-035 | TR-001, TS-006 |
| Celery retries with backoff, and enqueue failures logged rather than swallowed | Protective | TASK-141; enqueue logging at all three sites by TASK-207 (CR-004) | Logging: TS-017 TC-017.6, TS-003 TC-003.7 (session-kill and appointment sites); the erasure site's log-capture test: TS-017 TC-017.7 `backend/tests/identity/test_erasure.py::test_erasure_enqueue_failure_logs_warning_without_personal_data` (TASK-141); the e-mail task's retry budget after the commit check: TS-004 TC-004.6 `test_smtp_retry_budget_unchanged_after_commit_checks` (TASK-228); all passed 2026-11-15 on the branch head in the TASK-226 regression (backend 1743 passed, 10 skipped). CR-006 keeps activation and appointment best effort (D-5) |
| Administrator-initiated resend of activation | Protective | SR-033 | TR-001, TS-003 |
| Activation link built in the route's form (`/activation/<token>`) and tied to the SPA route by a test (CR-004, PRB-070) | Design | SR-033; TASK-206 | TS-003 TC-003.3 |
| The API process sets the configured Celery app as the process default at start-up, so every `.delay()` goes to the Redis broker; a test starts the lifespan and checks the broker from a worker thread (CR-004, PRB-071) | Design | SR-033, SR-034 AC 2; TASK-206 | TS-003 TC-003.3 |
| Appointment visible in the patient's own view regardless of email | Design | SR-011, SR-035 | TR-001, TS-002, TS-006 |
| Best-effort mail queued only after the commit; a rolled-back request sends nothing (CR-012, PRB-113, ADR-0028) | Design | SR-033 AC 1, SR-035 AC 2; TASK-265 | TS-003 TC-003.11, TS-006 TC-006.6, TS-017 TC-017.12. All passed 2026-12-14 in the TASK-265 QA review. `test_mail_after_commit.py` failed 9 of 9 before the fix and passes 9 of 9 with it; 12 of 12 mutants were caught; the backend suite gave 1968 passed. On a started stack (TS-012 TC-012.7), 20 repeats of the `prb113` burst test passed, with 364 activation tasks run and 0 "not found" in the worker log. QA follow-up (same day): the hook acts only for the outermost transaction; 2 savepoint tests on real PostgreSQL, 17 of 17 mutants caught including the savepoint guards |
| Appointment time stored as an unambiguous instant and shown with its zone in the page, the notification and the mail (CR-012, PRB-117) | Design | SR-010 AC 1, SR-035 AC 2; TASK-268 | TS-006 TC-006.7, TC-006.8, TC-006.9; TS-012 TC-012.7 |

## Residual risk

Severity 2 (unchanged — controls reduce probability, not severity) × probability 2
(Remote) → **acceptable**, derived from `risk_matrix`. Delivery is best effort by design (no proof of delivery at MVP — arc42 §11); the in-app channel is what keeps the residual acceptable.

**Verification and proposed residual (CR-004 Checkpoint F, TASK-202, 2026-11-08).** Checkpoint F evidence (TASK-202, 2026-11-08, HEAD 579aaaa plus TASK-202's small edits): backend 1547 passed, 6 skipped, coverage 94.51% (floor 85%); DICOM module 25 passed; frontend 315 passed; infra 110 passed; started stack (project `task202`, empty template, generated secrets): `infra/smoke-test.sh` 78 passed, 0 failed; `infra/log-secrets-check.sh` 38 passed, 0 failed. On the started stack the real activation e-mail flow ran: an administrator created a patient account, the Celery worker sent one message through an SMTP sink, the message was addressed to the new account and held the link in the route's form (`/activation/<token>`), the token opened the activation, the account signed in, and a second use of the token answered 401. TC-003.3 and TC-003.7 pass. **Proposed residual: severity 2 × probability 2 → acceptable** (derived from `risk_matrix`; unchanged). PRB-013 (enqueue failures swallowed) is still `open` for the paths CR-004 did not touch.

**Change analysis (CR-006, Risk stage, 2026-11-13).** PRB-013 is narrowed to a policy (CR-006
D-1, D-5): every enqueue site now logs a WARNING (TASK-207); activation and appointment
notifications stay best effort, because the in-app channel (SR-035 AC 3) and the administrator
resend (SR-033) cover a lost e-mail; only the erasure request fails when its code e-mail cannot be
queued, which is a RISK-008 control (that record). No control of this record is weakened.
**Expected residual: 2 × 2 → acceptable, unchanged.** Re-scored from the evidence at the CR-006
verification checkpoint (TASK-226, 2026-11-15): the three enqueue sites log a WARNING and the retry budget is unchanged in the executed tests, delivery stays best effort and the in-app channel is untouched; **2 × 2 → acceptable, unchanged**.

**Change analysis (CR-012, TASK-265, 2026-12-14).** PRB-113 was a cause the 2 × 2 residual did not reflect: a task queued before the request commits could be read by a worker that found no row, and the activation or appointment mail was dropped (about one account in four made in sequence, almost all made together). Control: the three best-effort mail tasks are queued only after the outermost transaction commits and a rollback sends nothing (ADR-0028; TS-003 TC-003.11, TS-006 TC-006.6, TS-017 TC-017.12). Delivery stays best effort (a crash or a broker outage at the commit still loses the mail; WARNING and resend remain). **Scores unchanged: severity 2 × probability 2 → acceptable.**

**Change analysis (CR-012, TASK-268, 2026-12-15).** PRB-117 was a cause the 2 × 2 residual did not reflect: the page sent the time typed without a zone, the API read it as UTC, and the list and the mail showed another clock time (the mail said "UTC"), so a patient could be given a time two hours off in a clinic in Madrid. Control: the time is typed as clock time in the clinic's zone (`CLINIC_TIME_ZONE`, required, validated at start-up) and sent with its offset, the API refuses a date-time without an offset, and the page, the in-app notification and the mail show the same clock time with the zone named (SR-010 AC 1, SR-035 AC 2; TS-006 TC-006.7 to TC-006.9). **Scores unchanged: severity 2 × probability 2 → acceptable.** Appointments made on the page before the upgrade may still give the patient a time one or two hours off (they were stored as UTC clock time and the correction moves none of them); the control is the review in `infra/DEPLOY.md` (CR-012 D-18 b), which ends only when the patient declines the old appointment, for the owner's acceptance.

**Decided by:** pending — the owner's acceptance is the approval of this record.

## Risks introduced by controls

None identified.

CR-012 (TASK-268): none identified. A clinic whose zone setting is later changed sees every existing appointment at another clock time (the stored instants do not move); `infra/DEPLOY.md` says so. A wrong but valid zone shows a consistent wrong clock time with its name in every place, which the label lets the user notice.

CR-012 (TASK-265): none. A savepoint inside the request, released or rolled back, neither sends early nor drops the send (QA follow-up, fixed and tested).

CR-006 (2026-11-13): none for this record. The erasure-request failure (D-5) is an availability
effect recorded in RISK-007 and RISK-008.

## Version history

- 1.2 (2026-11-07) — TASK-206 (PRB-070): new cause, the e-mailed link does not reach the activation page; one control row. Approval cleared (`in_review`). Residual unchanged. 
- 1.3 (2026-11-07) — TASK-206 (PRB-071, CR-004 D-17): cause "the API process dispatches tasks to the wrong broker" and its control row. Still `in_review`. Residual unchanged.
- 1.4 (2026-11-08) — CR-004 Checkpoint F (TASK-202): started-stack activation e-mail flow recorded; residual proposed from the evidence, 2 × 2 → acceptable, unchanged. Still `in_review`.
- 1.5 (2026-11-13) — CR-006 Risk stage, §7.4 change analysis (Software Architect role): the retries-and-logging row records the TASK-207 logging and its tests and what remains unverified; the D-5 policy recorded (best effort kept for activation and appointment). Scores unchanged (2 × 2 → acceptable). Content change, so the approval record (approved 2026-11-10 in chat) is cleared and the record returns to review.
- 1.6 (2026-11-13) — CR-006 Plan gate (D-23): the retries-and-logging row plans the erasure-site log-capture test in TS-004 (TASK-141), not TS-006. Scores unchanged. Content change, so the approval record is cleared and the record returns to review.
- 1.7 (2026-11-15) — TASK-226 (CR-006 verification): the retries-and-logging row ("none yet") replaced by the executed tests (TS-017 TC-017.7, TS-004 TC-004.6) and their date; re-scored from that evidence, 2 × 2 → acceptable, unchanged. Content change on an approved record, so the approval record is cleared and the record returns to review for the owner's acceptance.
- 1.8 (2026-12-14) — TASK-265 (CR-012 plan row 10c, PRB-113, ADR-0028): cause "a task queued before the commit" and its control row (the activation, resend and appointment mail are queued after the commit). Scores unchanged (2 x 2, acceptable); the new control only removes a race that dropped mail. Content change on an approved record: approval cleared, `in_review`, for the owner's acceptance.
- 1.9 (2026-12-15) — TASK-268 (CR-012 plan row 10f, PRB-117, D-15): cause "the time typed is stored as UTC and shown shifted" and its control row (the time is stored as an instant and shown with its zone in the page, the notification and the mail). Scores unchanged (2 × 2, acceptable). Content change on an approved record: approval cleared, `in_review`, for the owner's acceptance.
- 1.10 (2026-12-15) — TASK-268 follow-up (QA L-4): the change analysis states the residual for appointments made before the upgrade and its control (the DEPLOY.md review, D-18 b). Scores unchanged. `in_review`.
