---
id: CR-012
type: change-request
title: "Phase 9: correct the release defects, complete patient erasure and release the MVP"
status: in_progress
version: "1.6"
author: Carlos Santiago Liceras
created: "2026-12-11"
updated: "2026-12-14"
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
  - target: SR-031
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

## Scope

**In scope**

- Corrections: PRB-085 (TASK-249), PRB-058 and PRB-060 (TASK-250), PRB-088 (TASK-260), PRB-074 (TASK-251), PRB-054 (TASK-252), PRB-057 (TASK-254), PRB-103 (TASK-113), PRB-105 (TASK-251, the step-5 fix of `infra/log-secrets-check.sh`), PRB-111 (TASK-262: the web app sends the delete confirmation; the records that claimed the delete flow from mocked web tests are corrected).
- SR-024 AC 7 to AC 9 (TASK-116, TASK-253), SR-032 AC 8 (TASK-115) and SR-034 AC 9 (TASK-261).
- Verification and release records (the other tasks below).

**Out of scope**

- The residual anomalies of D-4, login rate limiting, automated backups, and SOUP upgrades. A support problem found by TASK-257 gets a PRB.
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
| Backup and restore procedure (TASK-254) | A restore brings erased personal data back | Reduces permanent loss | RISK-007, RISK-008 |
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
| 11 | TASK-255 | Browsers in CI | M | push, hosted CI |
| | **Checkpoint D** | CI green on the whole matrix | | hosted CI |
| 12 | TASK-112 | Performance | S | |
| 13 | TASK-113 | Security review | S | human signature |
| 14 | TASK-256 | Safari pass | S | human |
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

## Verification approach

- Each task carries its own verification; QA reviews each before the next.
- A correction is shown by a test that fails without it.
- TR-003 (TASK-258) verifies every SR on the release candidate, including the key-rotation rehearsal of SR-022 AC 8.

## Version history

- 1.6 (2026-12-14) — PRB-111 added as resolved by this CR (human approval to plan it); TASK-262 planned as 8b, before Checkpoint C. `in_progress`.
- 1.5 (2026-12-13) — D-13 added (human decision on the TASK-115 review); TASK-261 planned before Checkpoint C. `in_progress`.
- 1.4 (2026-12-12) — D-12 added (human decision during TASK-116). `in_progress`.
- 1.3 (2026-12-11) — PRB-106 (infra test broken by TASK-251, found in TASK-252) added as resolved by this CR. `in_progress`.
- 1.2 (2026-12-11) — PRB-105 (log-secrets-check step 5, found in TASK-251) added as resolved by this CR. `in_progress`.
- 1.1 (2026-12-11) — Plan approved by the human: D-7 to D-11 added, TASK-260 planned, `in_progress`.
- 1.0 (2026-12-11) — Created (Software Architect role, GitHub sancharly/medhub#30).
