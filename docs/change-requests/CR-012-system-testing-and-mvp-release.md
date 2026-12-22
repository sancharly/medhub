---
id: CR-012
type: change-request
title: "Phase 9: correct the release defects, complete patient erasure and release the MVP"
status: in_progress
version: "1.19"
author: Carlos Santiago Liceras
created: "2026-12-11"
updated: "2026-12-21"
branch: enabler/phase-9-system-testing
risk_impact: affects_controls
links:
  - target: PRB-057
    relation: resolves
  - target: PRB-074
    relation: resolves
  - target: PRB-058
    relation: resolves
  - target: PRB-060
    relation: resolves
  - target: PRB-054
    relation: resolves
  - target: PRB-085
    relation: resolves
  - target: PRB-088
    relation: resolves
  - target: PRB-103
    relation: resolves
  - target: PRB-106
    relation: resolves
  - target: PRB-105
    relation: resolves
  - target: PRB-111
    relation: resolves
  - target: PRB-118
    relation: resolves
  - target: PRB-115
    relation: resolves
  - target: PRB-113
    relation: resolves
  - target: PRB-112
    relation: resolves
  - target: PRB-119
    relation: resolves
  - target: PRB-117
    relation: resolves
  - target: PRB-116
    relation: resolves
  - target: PRB-120
    relation: resolves
  - target: PRB-114
    relation: resolves
  - target: PRB-121
    relation: resolves
  - target: PRB-123
    relation: resolves
  - target: PRB-125
    relation: resolves
  - target: PRB-126
    relation: resolves
  - target: PRB-130
    relation: resolves
  - target: PRB-131
    relation: resolves
  - target: PRB-132
    relation: resolves
  - target: PRB-134
    relation: resolves
  - target: SR-024
    relation: relates_to
  - target: SR-026
    relation: relates_to
  - target: SR-032
    relation: relates_to
  - target: SR-033
    relation: relates_to
  - target: SR-034
    relation: relates_to
  - target: SR-019
    relation: relates_to
  - target: SR-010
    relation: relates_to
  - target: SR-035
    relation: relates_to
  - target: SR-020
    relation: relates_to
  - target: SR-031
    relation: relates_to
  - target: SR-022
    relation: relates_to
  - target: SR-041
    relation: relates_to
  - target: SR-042
    relation: relates_to
  - target: RISK-001
    relation: relates_to
  - target: RISK-002
    relation: relates_to
  - target: RISK-005
    relation: relates_to
  - target: RISK-006
    relation: relates_to
  - target: RISK-007
    relation: relates_to
  - target: RISK-008
    relation: relates_to
  - target: RISK-009
    relation: relates_to
  - target: TASK-249
    relation: relates_to
  - target: TASK-250
    relation: relates_to
  - target: TASK-260
    relation: relates_to
  - target: TASK-261
    relation: relates_to
  - target: TASK-262
    relation: relates_to
  - target: TASK-263
    relation: relates_to
  - target: TASK-264
    relation: relates_to
  - target: TASK-265
    relation: relates_to
  - target: TASK-266
    relation: relates_to
  - target: TASK-267
    relation: relates_to
  - target: TASK-268
    relation: relates_to
  - target: TASK-269
    relation: relates_to
  - target: TASK-270
    relation: relates_to
  - target: TASK-251
    relation: relates_to
  - target: TASK-252
    relation: relates_to
  - target: TASK-116
    relation: relates_to
  - target: TASK-253
    relation: relates_to
  - target: TASK-115
    relation: relates_to
  - target: TASK-254
    relation: relates_to
  - target: TASK-110
    relation: relates_to
  - target: TASK-111
    relation: relates_to
  - target: TASK-255
    relation: relates_to
  - target: TASK-112
    relation: relates_to
  - target: TASK-271
    relation: relates_to
  - target: TASK-272
    relation: relates_to
  - target: TASK-273
    relation: relates_to
  - target: TASK-274
    relation: relates_to
  - target: TASK-275
    relation: relates_to
  - target: TASK-276
    relation: relates_to
  - target: TASK-277
    relation: relates_to
  - target: TASK-113
    relation: relates_to
  - target: TASK-256
    relation: relates_to
  - target: TASK-257
    relation: relates_to
  - target: TASK-258
    relation: relates_to
  - target: TASK-259
    relation: relates_to
tags:
  - phase:9-integration-system-testing-compliance
  - issue:30
  - github:sancharly/medhub#30
---

# CR-012 — Phase 9: correct the release defects, complete patient erasure and release the MVP

## Reason

MedHub has no release. Before the first one, seven open problems have to be corrected, the erasure of a patient has to do what SR-024 requires, a new installation needs a way to create its first administrator, and every software requirement has to be verified on the version that is released.

## Decisions (human, 2026-12-11)

| # | Decision |
|---|---|
| D-1 | Erasing a patient deletes the attached files. The dataset keeps only each file's content type, size and a removed marker. Supersedes the earlier TASK-116. |
| D-2 | Originals are deleted irreversibly. The release is declared not for real patient data until a legal review of clinical-record retention. Appointment, consent and audit rows that still point at the renamed account are proposed as a residual. |
| D-3 | The operator types the first administrator's password at run time, in a host command; the account starts active. |
| D-4 | Corrected now: PRB-057, 074, 058, 060, 054, 085 (and 088, D-11). Residual anomalies: PRB-051, 053, 073, 075, 079, 081, 082, 086, 101, 102. |
| D-5 | SR-019: Chrome and Edge in CI, Playwright Firefox (WebKit as an early check only), and a human pass in real Safari over every AC 1 workflow. |
| D-6 | SR-031 AC 6 was missed: the release candidate is reviewed retrospectively, the human signs, and PRB-103 records the deviation. |
| D-7 | Plan gate: the plan and ADR-0027 (file deletion through a database outbox) are accepted. |
| D-8 | Plan gate: the ADR-0016 amendment (audit rows on their own pool) is accepted. |
| D-9 | Plan gate: RISK-008 at 3 × 2, ALARP, is accepted. The record itself is approved in MedTrace. |
| D-10 | Plan gate: SR-032 AC 7, SR-033 AC 9 and SR-034 AC 8 name the account identifier instead of the e-mail address; the three are re-approved in MedTrace. |
| D-11 | Plan gate: PRB-088 is corrected now (TASK-260), reversing D-4 for it. No attempt limit. |
| D-12 | 2026-12-12, TASK-116: erasing an account that is already erased is refused (not found) once its row is locked, so a concurrent second request creates no empty dataset and sends no e-mail. |
| D-13 | 2026-12-13, TASK-115 review: the last active system administrator can be neither deactivated nor deleted, by anyone including itself (SR-034 AC 9, re-approved in MedTrace; TASK-261). The first-administrator rule of SR-032 AC 8 is unchanged. |
| D-14 | 2026-12-14, TASK-111 findings: the ten defects found by the end-to-end specs, PRB-112 to PRB-121, are corrected in this CR before Checkpoint D (TASK-263 to TASK-270). |
| D-15 | 2026-12-14, plan gate, PRB-117: **option A**. Appointment times use the clinic's time zone, from a new required setting `CLINIC_TIME_ZONE`, in the form, the page and the e-mail, always labelled with the zone; the API rejects a time with no zone. SR-010 AC 1 and SR-035 AC 2 amended (SR-010 1.1, SR-035 1.3, `in_review`); the human re-approves them in MedTrace before TASK-268 is built. |
| D-16 | 2026-12-14, plan gate: (a) SR-034 AC 4 gains "For an account in any other state the system refuses, changes nothing and records the refusal as a failure." (SR-034 1.5, `in_review`; TASK-264 waits for its re-approval). (b) SR-020 AC 3 states the minimum target size objectively: 24 by 24 CSS px, or the spacing exception of WCAG 2.2 SC 2.5.8 (SR-020 1.2, `in_review`). (c) The plan of TASK-263 to TASK-270 is approved, with the architect's choices: only active grants in `/me/consents` and 409 on revoking an inactive grant (TASK-263); accounts sorted by name and paged (TASK-266); group members added by e-mail address (TASK-270); a patient "My records" route (TASK-267). (d) ADR-0028 is accepted. |
| D-17 | 2026-12-15, TASK-264 review (round 1): an erased or never-activated account could still be deactivated and then reactivated. Fixed in TASK-264: deactivation accepts only an ACTIVE account, reads the row `FOR UPDATE`, and refuses any other state with 409, no change and a FAILURE audit row. SR-034 AC 1 gains "Only an active account can be deactivated: for an account in any other state the system refuses, changes nothing and records the refusal as a failure." (SR-034 1.6, `in_review`; TASK-264 is committed only after its re-approval). |
| D-18 | 2026-12-15, TASK-268 review: (a) a clinic time that happens twice when the clocks go back is refused on the page with an explanation, like a time the clocks skip (no SR change: SR-010 AC 1 already asks for an unambiguous instant). (b) Appointments made on the page before the upgrade were stored as UTC clock time and now show shifted by the clinic offset; no data fix: DEPLOY.md tells the operator to review upcoming appointments made before the upgrade, and the PRB-117 safety evaluation records this. (c) A date-time without an offset is refused with the API's 400 `validation-error`, not the 422 that D-15 and TASK-268 AC 1 named. Done in a TASK-268 follow-up with the QA findings M-3, L-2 and the two surviving mutants. |
| D-19 | 2026-12-18, TASK-255 review (round 1): PRB-123 (WebKit reports a page error when a spec navigates while a request is still loading; a test artifact, not a product defect) is resolved in CR-012, in TASK-255. The specs wait for the page's requests to finish before navigating; the WebKit message is not filtered, so no real failed request is hidden. |
| D-20 | 2026-12-18, TASK-255 hosted runs 50345430157 and 50378429377: WebKit on Linux (not a browser SR-019 names) draws the two narrow-window reference cases (`s757-narrow-declared-sv1`, `s757-narrow-nowindow-sv1`) up to 3 grey levels off, tolerance 1; cause unknown (PRB-124). CI skips only these two cases on WebKit on Linux, with the reason in TS-020; every other engine and case is unchanged. The Safari pass (TASK-256, macOS and iOS) decides whether the viewer needs a fix; PRB-124 stays open until then. |
| D-21 | 2026-12-19, TASK-112 findings: PRB-125 (the clinical entries page of a patient with 500 entries shows its entries in 0.4 s but its attachment links only after 6.1 s p95 under SR-026 AC 9 load, over the 3 s budget) is fixed in this CR by a new task, and TASK-112 is rerun after it. The budget is not changed. Criticality set to `minor` by the human. |
| D-22 | 2026-12-19, TASK-271 plan gate: the human approved TASK-271 with one `ATTACHMENT_ACCESS` audit row per call of the patient attachment list (target `patient`, a new closed-set target type), not one per entry, a deliberate change to the audit trail; the per-entry list and the per-attachment download rows are unchanged. Records ADD-012 1.11 and RISK-006 1.10 (`in_review`) re-approved in MedTrace before TASK-271 is committed. No SR change (SR-023 AC 2, AC 7 and AC 9 are met by the per-call row). |
| D-23 | 2026-12-21, TASK-113 security review (`docs/security/security-review-mvp.md`, PRB-126 to PRB-135): (a) criticality: PRB-126 `critical`; PRB-130, PRB-131, PRB-134 `major`; PRB-127, PRB-128, PRB-129, PRB-132, PRB-133, PRB-135 `minor`. (b) Fixed in this CR before the release: PRB-126 (Redis password, Redis off the proxy and frontend network; TASK-272), PRB-130 (activation-link check reads at most one account row, SR-026 AC 6, TC-018.6 extended to the GET route; TASK-273), PRB-134 (per-client sign-in limit; TASK-274), PRB-132 (react-router-dom and the other production npm packages with advisory fixes, under SOUP management; TASK-275). (c) PRB-131: disk or volume encryption is a required deployment prerequisite, documented in DEPLOY.md with the design text corrected; fixed in this CR as a documentation change (TASK-276). (d) PRB-127, PRB-128, PRB-129, PRB-133, PRB-135 are not fixed now; REL-001 lists them as known residual anomalies. (e) TASK-113's signature waits for TASK-272 to TASK-276 and the review's update for the changed code. Records drafted for re-approval in MedTrace: SR-022 1.6, SR-041 1.1, SR-042 1.1 (the limit of 20 failures per 900 s is the architect's proposal), ADD-006 1.6, ADD-026 1.12, RISK-001 1.11, RISK-005 1.14, RISK-007 1.25. |
| D-24 | 2026-12-21, plan gate for TASK-272 to TASK-276: the human approved all five. TASK-274's limit is 20 failed sign-ins per client address per 900 s, with only the first refusal per address and window audited (a deliberate narrowing of SR-023 AC 1 for refused attempts). TASK-275 is traced to SR-019, not SR-031. |
| D-25 | 2026-12-21, TASK-275 review: the remaining high production advisory (adm-zip 0.5.17, through dcmjs under @cornerstonejs/metadata and utils) has a fix within major 5: Cornerstone 5.27 and later no longer depend on dcmjs (5.29.8 uses @dcmjs-org/core and @dcmjs-org/legacy). The human chose to take Cornerstone 5.29.x before the release in its own task, with the viewer verification (TS-020) rerun. TASK-275 is finished as planned (react-router and lock refresh); its AC 1 is reworded accordingly. |

## Scope

**In scope**

- Corrections: PRB-085 (TASK-249), PRB-058 and PRB-060 (TASK-250), PRB-088 (TASK-260), PRB-074 (TASK-251), PRB-054 (TASK-252), PRB-057 (TASK-254), PRB-103 (TASK-113), PRB-105 (TASK-251, the step-5 fix of `infra/log-secrets-check.sh`), PRB-111 (TASK-262: the web app sends the delete confirmation; the records that claimed the delete flow from mocked web tests are corrected).
- Corrections of the defects found by TASK-111 (D-14): PRB-118 (TASK-263), PRB-115 (TASK-264), PRB-113 (TASK-265, ADR-0028), PRB-112 (TASK-266), PRB-119 and PRB-121 (TASK-267), PRB-117 (TASK-268, after D-15), PRB-116 and PRB-120 (TASK-269), PRB-114 (TASK-270). Each removes the matching `test.fail` from `frontend/tests/e2e`.
- SR-024 AC 7 to AC 9 (TASK-116, TASK-253), SR-032 AC 8 (TASK-115) and SR-034 AC 9 (TASK-261).
- Verification and release records (the other tasks below).

**Out of scope**

- The residual anomalies of D-4 and of D-23 (d), automated backups, and SOUP upgrades other than those of TASK-275. A support problem found by TASK-257 gets a PRB. (Login rate limiting was out of scope until D-23 brought it in.)
- New runtime dependencies: none are added. New load tools (k6, locust): not needed, `backend/scripts/load_test.py` suffices.

## Risk analysis (§7.4)

| Change | New or changed hazard | Effect on controls | Record |
|---|---|---|---|
| Patient erasure deletes the originals (TASK-116, TASK-253) | A mistaken or unlawful erasure is now a permanent loss of clinical history and files | Completes the re-keying control; the deletion is all-or-nothing and the failure is retried | RISK-008 (severity raised, for the human), RISK-002 |
| Dataset text encrypted, files not copied | None new: clinical text never sits in plain JSON | Extends SR-022 | RISK-008 |
| Independent audit rows on their own pool (TASK-250) | Ten more database connections per API process at most; a busy audit pool fails the request | Removes a cause of lost audit evidence | RISK-006 |
| Failed current-password checks audited (TASK-260) | None | Closes a gap in the audit trail | RISK-005, RISK-006 |
| Encrypted task arguments (TASK-251) | A wrong key prevents an activation or retrieval e-mail; logged, resend exists for activation only | Removes plain credentials and addresses from Redis | RISK-005, RISK-008 |
| Seeder removed from the image (TASK-252) | None | Removes known-password accounts | RISK-005 |
| First-administrator command (TASK-115) | An operator with host access can create one administrator; only while none exists | No network route; audited; no default password | RISK-005 |
| Last administrator protected (TASK-261) | None new: a refusal where an action used to succeed | Prevents a permanent loss of account management | RISK-005, RISK-007 |
| Web delete sends its confirmation (TASK-262, PRB-111) | None new: erasure becomes reachable from the screen again, behind the same confirmation and the same API checks | Restores the web side of the "explicit confirmation before deletion" control; a test now checks the body | RISK-008 |
| Consent list shows active grants only; revoke of an inactive grant refused (409); one active manual grant per doctor (TASK-263, PRB-118) | None new; removes a path where a withdrawal seemed to succeed and the doctor kept access | Restores the SR-008 AC 4 control as the patient sees it | RISK-001 |
| Reactivation only from DEACTIVATED, under a row lock (TASK-264, PRB-115) | None new: a refusal where an action used to succeed | Restores the erasure guards that key on DELETED; an erased record cannot be reopened | RISK-008 |
| Best-effort mail queued after the commit (TASK-265, ADR-0028, PRB-113) | A broker outage at the moment of the commit still loses the mail (as today; logged, resend exists) | Removes the race that dropped activation and appointment mail | RISK-009 |
| Account list ordered and paged on the page (TASK-266, PRB-112) | None | Every account can be reached for deactivation or erasure | RISK-008, RISK-005 |
| Patient menu entry for own records; open menu not covered (TASK-267, PRB-119, PRB-121) | None | Restores the patient's access to their own entries and files | RISK-007 |
| Appointment time stored as an instant and shown with its zone (TASK-268, PRB-117, D-15 option A) | A new required setting `CLINIC_TIME_ZONE`: a wrong zone shifts every time shown, the same way for everyone; start-up refuses a missing or unknown zone | Removes a wrong time communicated to the patient | RISK-009 |
| Delete dialog focus on Cancel; account list fits narrow screens (TASK-269, PRB-116, PRB-120) | None | Restores the safe default of the erasure confirmation (SR-027 AC 5) | RISK-008 |
| Group member added by e-mail address, with an error message (TASK-270, PRB-114) | None: an address is resolved to an account under the same authorization; the audit keeps the id only | None (not safety-relevant) | — |
| Attachments of a patient's entries listed in one request (TASK-271, PRB-125, D-21, D-22) | No new hazard; the page's listing is audited once per call targeting the patient instead of once per entry, so the trail no longer names the entries (reconstructed from creation times while entries and attachments stay append-only outside erasure); one new read path to review (TASK-113) | Restores the SR-026 AC 1 budget for the 500-entry page; same `clinical:read` decision, access control unchanged; audit granularity changed by decision D-22 | RISK-007, RISK-001, RISK-006 (1.10) |
| Backup and restore procedure (TASK-254) | A restore brings erased personal data back | Reduces permanent loss | RISK-007, RISK-008 |
| Redis password and its own internal network (TASK-272, PRB-126, D-23) | None new; one more required secret: a missing or wrong value stops the stack at start-up with a message naming it | Removes the forged-session path through an unauthenticated session store | RISK-005 (1.14), RISK-001, RISK-002 |
| Activation-link check by indexed token-hash lookup, migration 0016 (TASK-273, PRB-130, D-23) | None new; answers unchanged | Restores SR-026 AC 6 for the public GET route; the API cost no longer grows with the accounts | RISK-007 (1.25) |
| Failed sign-ins limited per originating client address, 20 per 900 s, one audit row per address and window (TASK-274, PRB-134, D-23) | Users sharing one public address with an attacker can be refused for up to 15 minutes (availability); successes are not counted | Bounds password spraying and the Argon2id load; the per-account lockout is unchanged | RISK-005 (1.14), RISK-007, RISK-004 |
| react-router-dom and transitive production packages upgraded within their major versions (TASK-275, PRB-132, D-23) | A patch release can change routing behaviour; checked by the unit, route and workflow specs | Removes advisories with a fix; remaining ones recorded with reachability in the SOUP reviews | RISK-010, RISK-001 |
| Cornerstone viewer libraries 5.17.2 → 5.29.x; `dcmjs` replaced by `@dcmjs-org/core` and `@dcmjs-org/legacy`; `adm-zip` removed (TASK-277, PRB-132, D-25) | None new; every rendering, ordering, identity and purge control was verified on 5.17.2 and could change with the libraries, and the identity values are parsed by new code | Removes the last high production advisory; the controls are re-verified by the full TS-020 and TS-021 rerun on three engines, tolerance and PRB-124 skip unchanged; a difference is a PRB | RISK-003 (1.11), RISK-010, RISK-001 |
| Disk or volume encryption a stated installation prerequisite; design text corrected (TASK-276, PRB-131, D-23) | None new; the control lives with the operator, whose recorded check is the evidence per installation | Covers the plain-text data at rest that the application does not field-encrypt | RISK-001 (1.11) |
| Verification, CI and records | None | Verifies existing controls | RISK-003, RISK-010, RISK-012 |

§7.4.1: the change does not raise the software safety class. The worst harm stays that of class B; RISK-002, severity 4 with no direct causation by the software, is unchanged. Scores in the RISK records are proposals until the human approves them.

## Plan order

Dependencies are in each task. Corrections first, verification on the corrected code, release records last.

| Order | Task | Content | Size | Needs |
|---|---|---|---|---|
| 1 | TASK-249 | PRB-085 test correction | S | |
| 2 | TASK-250 | Audit pool and allowed rows | M | |
| 2a | TASK-260 | Audit failed current-password checks (PRB-088) | S | |
| 3 | TASK-251 | Encrypted task arguments | M | |
| | **Checkpoint A** | Full backend suite green; load run without 5xx | | |
| 4 | TASK-252 | Seeder out of the image | M | hosted CI |
| 5 | TASK-116 | Re-keying on erasure | M | |
| 6 | TASK-253 | File deletion and refusal of late writes | M | |
| | **Checkpoint B** | Erasure demonstrated on a started stack; human looks at the result | | |
| 7 | TASK-115 | First administrator and guide | M | |
| 8 | TASK-254 | Backup and restore | S | |
| 8a | TASK-261 | Keep one active system administrator | S | SR-034 re-approved |
| 8b | TASK-262 | Web delete sends its confirmation (PRB-111) | S | TASK-261 |
| | **Checkpoint C** | All corrections in; QA approved; first push | | push |
| 9 | TASK-110 | Integration flows | M | |
| 10 | TASK-111 | End-to-end specs | M | |
| 10a | TASK-263 | Consent: active grants only, stale revoke refused (PRB-118, critical proposed) | M | TASK-111 approved |
| 10b | TASK-264 | Reactivate only a deactivated account (PRB-115) | S | SR-034 re-approved (D-16) |
| 10c | TASK-265 | Mail queued after the commit (PRB-113) | M | ADR-0028 (accepted, D-16) |
| 10d | TASK-266 | Account list complete and ordered (PRB-112) | M | TASK-264 |
| 10e | TASK-267 | Patient menu entry; open menu uncovered (PRB-119, PRB-121) | S | |
| 10f | TASK-268 | Appointment time zone (PRB-117, option A) | M | SR-010, SR-035 re-approved (D-15); TASK-265 |
| 10g | TASK-269 | Delete dialog focus; account list on narrow screens (PRB-116, PRB-120) | S | TASK-266 |
| 10h | TASK-270 | Group member by e-mail address (PRB-114) | M | parallel possible |
| | **Checkpoint C2** | All ten PRBs resolved and QA approved; the five workflow specs pass twice on three engines with no `test.fail` left; full CI test sets green | | |
| 11 | TASK-255 | Browsers in CI | M | push, hosted CI |
| | **Checkpoint D** | CI green on the whole matrix | | hosted CI |
| 12 | TASK-112 | Performance | S | |
| 12a | TASK-271 | Patient's attachments in one request (PRB-125, D-21, D-22); then TASK-112 rerun | M | Plan approved (D-22); ADD-012 1.11 and RISK-006 1.10 re-approved before the commit |
| 13 | TASK-113 | Security review | S | human signature, after 13a to 13e and the review's update for their code |
| 13a | TASK-272 | Redis password and own network (PRB-126, critical) | M | SR-041 1.1, ADD-026 1.12 re-approved |
| 13b | TASK-273 | Activation-link check by token hash (PRB-130) | S | parallel possible |
| 13c | TASK-274 | Per-client sign-in limit (PRB-134) | M | SR-042 1.1, ADD-006 1.6 re-approved; TASK-272 |
| 13d | TASK-275 | Production npm upgrades with SOUP records (PRB-132) | M | parallel possible |
| 13f | TASK-277 | Cornerstone 5.17.2 → 5.29.x, dcmjs and adm-zip removed; full viewer verification rerun (PRB-132, D-25) | M | TASK-275 committed; RISK-003 1.11 re-approved |
| 13e | TASK-276 | Disk-encryption prerequisite and design text (PRB-131) | S | SR-022 1.6 re-approved; TASK-272 (same files) |
| | **Checkpoint D3** | 13a to 13f QA approved; the five workflow specs on three engines and the hosted end-to-end run green; `docs/security/security-review-mvp.md` updated for the changed code; then the human signs TASK-113 | | human |
| 14 | TASK-256 | Safari pass | S | human; after 13c, 13d and 13f (login page, router and viewer upgrade) |
| | **Checkpoint E** | Code frozen; any later code change repeats 12 to 14 as affected | | |
| 15 | TASK-257 | SOUP and support review | M | web access |
| 16 | TASK-258 | TP-002, TR-003, risk re-scoring | M | human approval |
| 17 | TASK-259 | REL-001 and gate | S | human: closures, merge, tag |

## Plan risks

| Risk | Mitigation |
|---|---|
| Critical PRB-043, PRB-071 and PRB-099 are `resolved`, not `closed`, which fails the gate | The human closes them in MedTrace before TASK-259 |
| SR-026 AC 3 allows no slow opening, on a single Docker host that also runs the browser | TASK-112 runs before the records; a miss is a PRB and a human decision |
| Committing `AUTHZ_ALLOWED` rows breaks tests that count or roll back audit rows | TASK-250 is early and has a stop condition |
| The stack with browsers does not fit or is unstable on hosted CI | TASK-255 is separate and can be retried without blocking TASK-112 |
| The support review finds components ending within 12 months | Recorded as one PRB; not upgraded in this change |
| SR-010, SR-035 (D-15) or SR-034 (D-16) not re-approved in time | TASK-268 moves behind TASK-269 and TASK-270, TASK-264 behind TASK-267; TASK-266 and TASK-269 follow TASK-264; Checkpoint C2 waits for all |
| ADR-0028 changes when tasks are sent; tests that patch `.delay` without committing stop seeing the call | TASK-265 reviews every test of the three sites; a reproduction test with a second connection proves the order |
| TASK-263 to TASK-270 edit the e2e specs that TASK-111 is still finishing | They start only once TASK-111 is approved |
| The sign-in limit or the Redis password breaks a CI or e2e path that signs in or talks to Redis | TASK-272 and TASK-274 run every e2e group and the smoke test on a started stack; successes are not counted |
| The npm upgrade changes behaviour after the Safari pass | TASK-256 runs after TASK-275 |
| TASK-112 is not rerun for 13a to 13e | None of the measured pages or operations changes; the session store adds one `AUTH` per pooled connection. QA of TASK-272 confirms no measurable change on the started stack, or TASK-112 is rerun |

## Verification approach

- Each task carries its own verification; QA reviews each before the next.
- A correction is shown by a test that fails without it.
- TR-003 (TASK-258) verifies every SR on the release candidate, including the key-rotation rehearsal of SR-022 AC 8.

## Version history

- 1.8 (2026-12-14) — Plan gate: D-15 decided (option A, clinic time zone) and D-16 added (SR-034 AC 4 sentence, SR-020 AC 3 minimum target size, plan of TASK-263 to TASK-270 approved with the architect's choices, ADR-0028 accepted). SR-010, SR-035 and SR-020 linked; SR-010, SR-020, SR-034 and SR-035 return to review for re-approval in MedTrace. Plan rows 10b, 10c, 10f and the plan risk updated. `in_progress`.
- 1.9 (2026-12-15) — D-17 added (SR-034 AC 1, deactivation only of an active account, fixed in TASK-264). SR-034 returns to review for re-approval in MedTrace. `in_progress`.
- 1.10 (2026-12-15) — D-18 added (TASK-268 review: repeated hour refused, upgrade note for older appointments, 400 kept). `in_progress`.
- 1.11 (2026-12-18) — D-19 added (PRB-123 resolved in TASK-255 by waiting before navigation); `resolves` PRB-123. `in_progress`.
- 1.12 (2026-12-18) — D-20 added (the two narrow-window reference cases skipped on WebKit on Linux in CI; PRB-124 open until the Safari pass). `in_progress`.
- 1.13 (2026-12-19) — D-21 added (PRB-125 fixed in this CR, TASK-112 rerun after it); `resolves` PRB-125. `in_progress`.
- 1.14 (2026-12-19) — TASK-271 planned as 12a (Software Architect role): one request for the attachments of a patient's entries, same authorization and audit rows; TASK-112 rerun after it. §7.4 row added; ADD-012 1.11 drafted (`in_review`). `in_progress`.
- 1.15 (2026-12-19) — D-22 added (TASK-271 plan approved with one audit row per call of the patient attachment list). §7.4 row and plan row 12a updated; RISK-006 1.10 drafted (`in_review`). `in_progress`.
- 1.16 (2026-12-21) — D-23 added (TASK-113 security review: criticalities, PRB-126, 130, 131, 132, 134 fixed in this CR, the others residual); `resolves` PRB-126, PRB-130, PRB-131, PRB-132, PRB-134; TASK-272 to TASK-276 planned as 13a to 13e with Checkpoint D3, TASK-113's signature after them; §7.4 rows, plan risks and out-of-scope text updated; SR-022, SR-041, SR-042, ADD-006, ADD-026, RISK-001, RISK-005, RISK-007 drafted `in_review`. `in_progress`.
- 1.7 (2026-12-14) — D-14 (human: correct PRB-112 to PRB-121 in this CR before Checkpoint D) and D-15 (pending: PRB-117 time zone) added; the ten PRBs added as resolved by this CR; TASK-263 to TASK-270 planned as 10a to 10h with Checkpoint C2; ADR-0028 proposed; §7.4 rows added; RISK-001 and RISK-009 linked. `in_progress`.
- 1.6 (2026-12-14) — PRB-111 added as resolved by this CR (human approval to plan it); TASK-262 planned as 8b, before Checkpoint C. `in_progress`.
- 1.5 (2026-12-13) — D-13 added (human decision on the TASK-115 review); TASK-261 planned before Checkpoint C. `in_progress`.
- 1.4 (2026-12-12) — D-12 added (human decision during TASK-116). `in_progress`.
- 1.3 (2026-12-11) — PRB-106 (infra test broken by TASK-251, found in TASK-252) added as resolved by this CR. `in_progress`.
- 1.2 (2026-12-11) — PRB-105 (log-secrets-check step 5, found in TASK-251) added as resolved by this CR. `in_progress`.
- 1.1 (2026-12-11) — Plan approved by the human: D-7 to D-11 added, TASK-260 planned, `in_progress`.
- 1.0 (2026-12-11) — Created (Software Architect role, GitHub sancharly/medhub#30).
- 1.17 (2026-12-21) — D-24 added (plan gate for TASK-272 to TASK-276; rate limit 20 per 900 s; TASK-275 traced to SR-019). `in_progress`.
- 1.18 (2026-12-21) — D-25 added (Cornerstone 5.29.x upgrade in its own task to remove adm-zip). `in_progress`.
- 1.19 (2026-12-21) — TASK-277 planned as 13f (Software Architect role, D-25): Cornerstone 5.29.x with the full viewer verification rerun; Checkpoint D3 covers 13a to 13f; TASK-256 after 13f; §7.4 row added; RISK-003 1.11 drafted (`in_review`). `in_progress`.
