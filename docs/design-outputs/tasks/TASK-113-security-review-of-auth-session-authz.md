---
id: "TASK-113"
type: task
title: "Retrospective security review of the authentication and session code"
status: in_review
version: "1.7"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-21"
links:
  - target: "SR-031"
    relation: implements
  - target: "SR-023"
    relation: implements
  - target: "RISK-001"
    relation: mitigates
  - target: "RISK-004"
    relation: mitigates
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-006"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "NFR-007"
    relation: relates_to
  - target: "PRB-103"
    relation: relates_to
  - target: "TASK-028"
    relation: relates_to
  - target: "TASK-060"
    relation: relates_to
  - target: "TASK-069"
    relation: relates_to
  - target: "SR-025"
    relation: relates_to
  - target: "SR-029"
    relation: relates_to
  - target: "SR-030"
    relation: relates_to
  - target: "TS-011"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "security", "control:protective"]
---

# TASK-113 — Retrospective security review of the authentication and session code

- **Software item / unit:** SI-AUTH, SI-AUTHZ, SI-IDENTITY, SI-AUDIT
- **Implements:** SR-031 AC 6, SR-023 (verification); NFR-007
- **Mitigates:** RISK-001, RISK-004, RISK-005, RISK-006
- **Resolves:** PRB-103, through CR-012
- **Depends on:** TASK-110 and TASK-112, so the reviewed code is final
- **Size:** S (review)
- **Needs:** the human's signature

## Objective

Review the authentication, session, authorization and erasure code on the release candidate, against SR-031 and SR-023, and have the human sign it.

## Implementation detail

- Write `docs/security/security-review-mvp.md`: commit, checklist with code and test reference per criterion of SR-001, SR-002, SR-022, SR-023, SR-025, SR-029 to SR-031, SR-040 to SR-043, findings, and an empty signature line.
- Include the code new in CR-012, and `pip-audit` and `npm audit` results.
- Compare SR-033 AC 9 and SR-034 AC 8 (audit "with account email") with SR-023 AC 9's closed audit fields; the code stores the account id. Record the gap for the human.
- Every finding becomes a PRB. A later change to this code needs the review repeated.

## Files likely touched

- `docs/security/security-review-mvp.md` (new)

## Acceptance criteria

- [x] Every listed criterion has a reference and a verdict.
- [ ] Every finding has a PRB; no critical one is unresolved.
- [ ] The human has signed, naming the commit.

## Verification

QA checks a sample of the references; the signature is the human's.

## QA review — round 1 (2026-12-21, commit 1618db3 plus the uncommitted records)

**Verdict: CHANGES REQUESTED.** Sample of 20 checklist rows across all 12 SRs (SR-001 AC 2; SR-002 AC 2, AC 4; SR-022 AC 2, AC 3; SR-023 AC 5, AC 7, AC 10; SR-025 AC 1, AC 4, AC 7; SR-029 AC 1, AC 5; SR-030 AC 3, AC 6, AC 7; SR-031 AC 3, AC 5; SR-040 AC 1; SR-041 AC 1; SR-042 AC 3, AC 4; SR-043 AC 4; SR-033 AC 9): every cited file:line and test exists and says what the row claims, except where a finding below says otherwise. The eight findings were confirmed in the code. QA got the same audit results (`npm audit --omit=dev` 19 = 11 moderate + 8 high; full 40 with 5 critical dev tools; `pip-audit` runtime: no known vulnerabilities). The test count matched (287 passed). The records are valid and the links resolve.

1. **HIGH: PRB-126 understates the impact.** The safety evaluation says "Data integrity and clinical results are not affected directly". That is wrong. A session is a JSON record in Redis (`backend/app/auth/session.py:1-8`, `resolve` `:167-215`), and the CSRF check is a double-submit cookie (`core/security_middleware.py:93-114`). So a process on the `medhub` network can write `session:<x>` for any active account id, including a doctor's or a system administrator's, and act as that account: create clinical entries, grant consent, erase accounts. Account ids can be read from the existing `account_sessions:*` keys. This is the harm in PRB-126's own linked RISK-005 ("falsified clinical records"), and it is also RISK-002. The same reachability ("needs a foothold on the internal network", no host port) was rated `critical` by the human for PRB-043. **Fix:** rewrite the safety evaluation of PRB-126: name the integrity and clinical-decision impact, compare it with PRB-043 and PRB-074, and put `critical` to the human as an explicit option. Correct section 4 of `docs/security/security-review-mvp.md` ("Nothing found looks critical: none ... corrupts data"). AC 2 is unticked until the human has set the criticality.
2. **MEDIUM: PRB-130 misses the approved requirement it breaks and the false verification.** SR-026 AC 6 says "validating an activation token reads at most one account row". TC-018.6 (`backend/tests/identity/test_activation_one_row.py:92,100`) tests only `ActivationService.activate`, not `GET /activation/{token}` (`api/routers/activation.py:43`). So SR-026 AC 6 is not met while TS-018 reports it verified. **Fix:** in PRB-130, link SR-026 and TS-018, state that SR-026 AC 6 is not met and that TC-018.6 does not cover the GET route, and list SR-026 AC 6 in the review (section 4 and the decisions for the human).
3. **MEDIUM: the SR-022 AC 2 row and PRB-131 are wrong on what is encrypted, and leave out some data.** A second column is also field-encrypted: `anonymized_dataset.clinical_entries` (`db/models/anonymized_dataset.py:22`, `EncryptedString`). Health data is stored as plain text and the PRB does not list it: `attachment.filename` and `attachment.dicom_metadata` (DICOM PatientID, modality, study date; `attachments/dicom_validation.py:33-37`), `notification.message`, and appointments. PRB-131's summary "Clinical entry text and attachments are encrypted; account identity data is not" leaves out the plaintext health metadata. **Fix:** correct the row, the PRB's Observed and Safety evaluation sections, and section 7 item 2 of the review.
4. **MEDIUM: rate limiting is missing from the review.** `POST /auth/login` has no per-client limit. The lockout is per account, so password spraying across accounts is unbounded. Every attempt also runs one Argon2id verification (`auth/login.py:80-96`, default parameters) for an unauthenticated caller. `docs/design/11-risks-and-technical-debt.md:43` calls login rate limiting "still open", and RISK-006 and ADR-0016 say the same, but no open PRB tracks it (PRB-058 is resolved). **Fix:** add it as a finding with a PRB (SR-031, NFR-007, RISK-005, RISK-007), or cite an open record that already tracks it.
5. **MEDIUM: SR-031 AC 5 is marked "met" but conflicts with the SR-025 AC 6 row.** SR-031 AC 5 says no client-side-only gate may be the sole control. The SR-025 AC 6 and AC 7 rows say the forced change after a temporary or expired password is enforced only in the frontend (`ForcedPasswordGate.tsx`), and the server serves such a session everything. **Fix:** set SR-031 AC 5 to partly (PRB-109) and update the counts (65 met, 8 partly, 1 not met).
6. **LOW: SR-022 AC 3 cites the wrong code.** It cites `docker-compose.yml:228-242`, which is the object-store preflight. The `:?` guards of the services that use the key are at `:74`, `:188`, `:319` and `:364`. **Fix:** cite those lines.

Pre-existing (not blocking): `tests/audit/test_authz_decision_audit.py::test_allowed_deletion_of_own_account_writes_one_row` gets 503 instead of 200 when `tests/identity/test_activation.py` runs before it in the same session. It passes alone and in the review's order, so it is a test isolation defect (probably the Celery app, as in TASK-249). It needs a PRB.

## QA review — round 2 (2026-12-21, commit 1618db3 plus the uncommitted records)

**Verdict: APPROVED.** The task stays `in_review` for the human. AC 2 waits for the human to set PRB-126's criticality; AC 3 waits for the signature. Each round 1 finding was checked against the code and the records:

1. PRB-126 now names the integrity and clinical impact: forged doctor or administrator sessions, RISK-002, RISK-005, RISK-006. It compares the case with PRB-043 and PRB-074, links both, and proposes `critical` with `major` as the alternative. Section 4 of the review no longer says that nothing is critical. Fixed.
2. PRB-130 links SR-026 and TS-018 and says that SR-026 AC 6 is not met for `GET /activation/{token}` and that TC-018.6 covers only `ActivationService.activate`. Review sections 4 and 7 say the same. Fixed.
3. The SR-022 AC 2 row and PRB-131 list both field-encrypted columns and the plain-text health data (`attachment.filename`, `attachment.dicom_metadata`, `notification.message`, appointments). Fixed.
4. PRB-134 is new: login has no per-client limit. It is valid and its safety evaluation covers RISK-005, RISK-001, RISK-002 and RISK-007, with `major` proposed and justified. Fixed.
5. SR-031 AC 5 is now partly (PRB-109). The counts are 65 met, 8 partly, 1 not met (74), and a count of the table rows gives the same numbers. Fixed.
6. SR-022 AC 3 cites `docker-compose.yml:74,188,319,364`. Fixed.

PRB-135 is new (test-order dependency, `minor`). QA ran its reproduction command and got the same result: 1 failed, 33 passed. The 10 records PRB-126 to PRB-135 and this task all pass the records check: field order, statuses, criticality values, the Investigation, Safety evaluation and Resolution sections, and links that all resolve. 0 errors, IDs are unique. `.editorconfig`: clean.

LOW (not blocking, for the next edit of these PRBs):

- PRB-126's Safety evaluation says an open `critical` PRB blocks the release gate "until it is resolved or rejected". Under `iec62304-sdlc` only `closed` and `rejected` end the block; PRB-043 is the example. Write "closed or rejected".
- The title of PRB-131 ("other than the clinical entry description") and its Impact paragraph (names, dates of birth and e-mail addresses only) are still narrower than its corrected Observed section. Align them.

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-001, RISK-004, RISK-006 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:protective` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-11) — CR-012 D-6: SR-031 AC 6 (signed review before merge) was missed, so the review is made on the release candidate and PRB-103 records the deviation. Tests that already exist are no longer planned here.
- 1.4 (2026-12-21) — Review written for commit 1618db3: `docs/security/security-review-mvp.md` (74 criteria: 66 met, 7 partly, 1 not met; 8 findings raised as PRB-126 to PRB-133, none critical; `pip-audit` and `npm audit` results recorded). AC 1 and AC 2 ticked on that evidence; AC 3 (the human's signature) stays open. `draft → in_review`.
- 1.5 (2026-12-21) — QA round 1: CHANGES REQUESTED (1 HIGH, 4 MEDIUM, 1 LOW; see QA review). AC 2 unticked until the human sets PRB-126's criticality. `in_review → draft`.
- 1.6 (2026-12-21) — QA round 1 addressed in `docs/security/security-review-mvp.md` and the PRBs: PRB-126 rewritten with the integrity and clinical impact and proposed `critical` (compared with PRB-043 and PRB-074); PRB-130 linked to SR-026 and TS-018 (SR-026 AC 6 not met for the GET route); SR-022 AC 2 row and PRB-131 corrected and extended; PRB-134 (login rate limit) and PRB-135 (test order dependency) raised; SR-031 AC 5 set to partly (65 met, 8 partly, 1 not met); SR-022 AC 3 citation fixed. 10 findings, PRB-126 to PRB-135. AC 2 stays unticked until the human sets PRB-126's criticality. `draft → in_review`.
- 1.7 (2026-12-21) — QA round 2: APPROVED (2 LOWs). Stays `in_review`: AC 2 waits for the human to set PRB-126's criticality, AC 3 for the signature.
