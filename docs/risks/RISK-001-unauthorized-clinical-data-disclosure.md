---
id: RISK-001
type: risk
title: Clinical data disclosed to a user without authorization or consent
status: approved
version: "1.11"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-21"
hazard: Protected health information reaching a person who has neither a role-based right nor the patient's consent to see it.
cause: A defect or misconfiguration in the authorization or consent evaluation (a route missing the `AuthorizationService` dependency, a wrong consent union, an admin projection not applied) → the API returns clinical data or PII to the caller → the caller reads information about a patient who never granted access.
harm: "Privacy harm: loss of confidentiality of health data, loss of trust, potential social or employment consequences for the patient; a reportable GDPR breach. No direct physical injury."
severity_initial: 2
probability_initial: 4
severity_residual: 2
probability_residual: 2
acceptability: acceptable
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-21"
approved_digest: ae95ae166a1808be762e43cabf4086a1f87302b14d43facb31101720c1b90404
approval_note: self-approved
links:
  - target: SOUP-002
    relation: relates_to
  - target: SOUP-003
    relation: relates_to
tags:
  - hazard:privacy
  - class:B
---

# RISK-001 — Clinical data disclosed to a user without authorization or consent

## Hazard

Protected health information reaching a person who has neither a role-based right nor the patient's consent to see it.

## Sequence of events

A defect or misconfiguration in the authorization or consent evaluation (a route missing the `AuthorizationService` dependency, a wrong consent union, an admin projection not applied) → the API returns clinical data or PII to the caller → the caller reads information about a patient who never granted access.

## Hazardous situation

A doctor outside the patient's care relationship, or administrative personnel, sees clinical data or full account PII.

## Harm

Privacy harm: loss of confidentiality of health data, loss of trust, potential social or employment consequences for the patient; a reportable GDPR breach. No direct physical injury.

## Software items involved

SI-AUTHZ (`U-AUTHZ-Policy`, `U-AUTHZ-Consent`, `U-AUTHZ-AdminProjection`), SI-API, SI-CLINICAL, SI-ATTACH. See [ADD-005](../design-outputs/architecture/) once per-item records exist.

## Initial risk

Severity 2 — Minor (privacy harm, no physical harm) — × probability 4 (Probable) → **alarp** per `risk_matrix` in
`docs/medtrace.yml` ([PLAN-005](../plans/PLAN-005-risk-management-plan.md)). Following the plan's software
convention, P1 — the probability of the software fault itself — is taken as 1 (the fault is assumed to
occur); the score is severity × P2, the probability that the hazardous situation leads to the harm.

## Risk control measures

| Measure | Type | Implemented by | Verified by |
|---|---|---|---|
| Deny-by-default authorization on every protected endpoint | Design | SR-005, SR-009 | TR-001, TS-002 |
| Consent-scoped access for doctors and patients, revocation effective immediately | Design | SR-006, SR-007, SR-008, SR-036 | TR-001, TS-002 |
| Audit every authorization decision so a wrong disclosure is detectable | Protective | SR-023 | TS-009 |
| Negative-case tests for every role and consent combination | Protective | TASK-113 (still `draft`), TASK-142 | TS-002 TC-002.1, TC-002.7, TC-002.8 (decision tables, router rules), TC-002.9 (client route guard) |
| Object store reachable only by the backend (and its one-shot initialiser), no console, non-default credentials, so attachments cannot be read around the authorization layer (CR-002) | Design | SR-040; TASK-174 (credential preflight), TASK-177 (internal network). Also TASK-176: no console, loopback-only ports; traced to RISK-001 via SR-040 AC 1; the task mitigates RISK-012 | TS-014: TC-014.1..3 (weak or default keys stop start-up), TC-014.5 (no console or admin listener; only 8333 and 18333 off loopback), TC-014.6 (from the proxy, frontend, postgres, redis and worker the store does not resolve and its IP times out, including 18333; no host port). QA reruns in TASK-174, TASK-176, TASK-177 |
| Single decision point: every access decision on clinical data, personal data, modules and account lifecycle taken and audited by `AuthorizationService` (ADR-0006); a static check fails on a role comparison that decides access elsewhere (CR-004) | Design | SR-005, SR-023 AC 7, SR-032, SR-034; TASK-187, TASK-188, TASK-189 | TS-002 TC-002.7, TC-002.8; TS-003 TC-003.6; TS-009 TC-009.10 |
| CSRF exemptions as an exact path set with a route-inventory test (CR-004) | Design | SR-031 AC 3; TASK-139 | TS-011 TC-011.6, including the login-CSRF defence (a non-JSON login body is refused with 400 before `LoginService.login` runs; a cross-origin JSON post meets no CORS and gets 405 on the preflight) and the module-router assertion (TASK-202) |
| Route-level role guard in the client, driven by the navigation's role table: defence in depth only, the server stays the control (CR-004 Q-4) | Protective | SR-005; TASK-142 | TS-002 TC-002.9 |
| No known or placeholder credential in the deployment; no root process in an image MedHub builds; the application connects with a non-superuser runtime role (CR-004) | Design | SR-041 AC 1 to AC 4, SR-023 AC 8; TASK-197, TASK-203, TASK-198, TASK-190, TASK-191 | TS-015 TC-015.1..4; TS-009 TC-009.11 (started stack: the runtime role is refused `UPDATE audit_log`, smoke test) |
| A revoke of a grant that is no longer active is refused (409) and changes nothing; the patient's list shows only the grants that give access; one active manual grant per doctor (partial unique index), so one revoke ends the access (CR-012, PRB-118) | Design | SR-008 AC 3, AC 4; SR-036 AC 7; TASK-263 | TS-002 TC-002.12 (`backend/tests/integration/test_consent_revocation_flow.py`, `backend/tests/authz/test_consent_service.py`, `backend/tests/db/test_migration_0015_one_active_manual_grant.py`, `frontend/src/core/consent/ConsentPage.test.tsx`, `frontend/tests/e2e/appointments.pw.ts`); confirmed by QA 2026-12-14 (TASK-263 round 1): the reproduction fails on HEAD 757941f (4 of 5) and passes with the fix; 12 mutants (stale revoke 204, list of all grants, index not unique in the migration and in the model, duplicate insert, no re-read by the concurrent loser, no deduplication, newest kept, `revoked_at` not set, downgrade no-op, state checked before ownership, audit on the returned grant) all fail a test; three simultaneous grants that block on the index leave one active row and one revoke ends the access (5 of 5 runs); the PRB-118 specs pass on Chromium, Firefox and WebKit on a fresh stack |
| A consent revoke, or any write, is answered only after it is committed, so "revoked" is never reported for a grant that still exists; a failed commit is a 5xx, not a success (CR-006 D-27, PRB-080, ADR-0023) | Design | SR-008 AC 4, SR-012 AC 5; TASK-227 | none yet (planned: TS-002 new case, revoke whose commit fails gives 5xx and the grant is reported unchanged; TASK-227 test 1, response sent after the commit) |
| No clinical data outlives the client session: at the client inactivity timeout the query cache is cleared before the redirect and the server session is logged out, so going Back at an unattended workstation cannot re-render the PHI the clinician last loaded or reach the API with their session. The warning dialog ends the session the same way (it calls `handleExpired` instead of redirecting on its own, at the end of its countdown and on an extend answered 401) (CR-006 D-33, PRB-089; D-34, PRB-090) | Design | SR-030 AC 1, AC 2, AC 5; TASK-222 | TS-001 TC-001.13 (and TC-001.11), `frontend/src/auth/SessionActivityProvider.test.tsx`: "Back after a timeout shows no clinical data", "extend 401 then Back shows no clinical data", "timeout logs out, clears the cache and redirects once", "timeout still clears and redirects when logout fails with a 401" / "... with a network error", "clock jump with the warning open: one logout, an empty cache and one redirect", "Log out now logs out once, clears the cache and does not ask the server again", "a mutation's AuthError redirects once and clears the cache (the upload included)"; passed 2026-11-14, TASK-222 QA round 2. TC-001.14 (system level) pending (TASK-226) |
| Decoded DICOM pixels and parsed metadata (patient name and ID) held by Cornerstone3D outside the query cache are discarded: the viewer destroys its rendering engine and purges the image cache and `wadouri.fileManager` on unmount and on every study change, and the session-end path unmounts it (viewer phase #29, ADR-0025 decision 8); a module route not enabled for the user never mounts and so requests no study (ADR-0026 decision 3) | Design | SR-017; SR-015 AC 3; TASK-102, TASK-101 | TS-020 TC-020.6 (purge on unmount and study change, executed 2026-11-27, TASK-102 round 2); **TC-020.13 executed 2026-11-29 (TASK-246) in Chromium 159, Firefox 159 and WebKit 27.2 on a started stack:** after study A one image and one file in the Cornerstone stores, none of either after leaving A, the same counts with study B, none after the session ended by inactivity (backend timeout 20 s, sign-in path); in Chromium heap snapshots after forced collections: A's Patient ID and name occur with A open and nowhere once B is open, B's occur with B open (positive control) and nowhere after the timeout. TS-005 TC-005.7 (gate, TASK-101) |
| A `Content-Security-Policy` on every SPA response (document, assets, activation page) restricting scripts, workers, connections and framing to the MedHub origin, with `'wasm-unsafe-eval'` for the viewer codecs and no unsafe script source, so an injected or compromised script can neither load further code nor send clinical data elsewhere; set in `frontend/nginx.conf` and the proxy's SPA locations (PRB-097, CR-009, ADR-0025 decision 6). Residual: `style-src` allows inline styles (`'self' 'unsafe-inline'`), because Emotion fills its `<style>` elements at run time and neither a hash nor a nonce is possible; that permits style injection, not script execution, and the drift test pins the exact value. `font-src 'self'` stays strict: fonts are not inlined as `data:` (TASK-247) | Protective | SR-031 AC 2; TASK-247 | TS-011 TC-011.10 (`infra/tests/test_spa_csp.py` drift test and `infra/smoke-test.sh` section 15, TASK-247: exactly one policy on `/`, an asset, `/activation/x` and the over-limit refusal; executed 2026-11-28, 2026-11-29: infra tests 189 passed, smoke test 86 passed on the TASK-246 stack); the application and the viewer in Chromium, Firefox and **WebKit** (the WebKit check moved from TASK-247 to TASK-246, executed 2026-11-29) with no `securitypolicyviolation` event: sign-in, profile, patients, entries, 27 reference objects, a 20-slice series, the controls and a drag, a refusal, 150-slice and 150-frame studies (TS-020 TC-020.11, TC-020.12; TS-021 TC-021.7); the same test fails with `img-src blob` under a policy without `blob:`, so it detects a violation. `img-src` is `'self' blob:` (`data:` dropped, ADR-0025 editorial note 2026-11-29) |
| Data at rest outside the field-encrypted columns protected by disk or volume encryption, a stated installation prerequisite with the operator's check recorded; backups kept only on an encrypted location (CR-012 D-23, PRB-131) | Protective | SR-022 AC 2, AC 9; TASK-276 | planned: inspection of `infra/DEPLOY.md` against SR-022 AC 9 in the TASK-113 review; the check commands run on a Linux host with an unencrypted Docker data directory report it as unencrypted (TASK-276) |

## Residual risk

Severity 2 (unchanged — controls reduce probability, not severity) × probability 2
(Remote) → **acceptable**, derived from `risk_matrix`. Residual estimate assumes the deny-by-default control and its negative tests are in place and verified. Open items that keep the current probability higher than the residual estimate: PRB-003 (CSRF
exemptions matched by prefix), PRB-014 (no route-level role guards) and PRB-026/PRB-027
(authorization decisions taken outside `AuthorizationService`). The admin-projection finding from
the audit is closed by TASK-120.

**Change analysis (CR-004, Risk stage, 2026-10-31).** The residual above assumed the
deny-by-default control and its negative tests "in place and verified", and named PRB-003, PRB-014
and PRB-026/027 as the open items that kept the actual probability above it. CR-004 closes all
four and adds the deployment controls of SR-041 (PRB-007). **Expected residual: severity 2 ×
probability 2 → acceptable**, unchanged, but then realised instead of assumed. It is not lowered to
probability 1: a policy rule that is itself wrong is still possible, and the single decision point
makes such a rule apply everywhere at once. Confirmed at verification (TASK-202) from the TS above.
Scores are not changed now.

**Verification and proposed residual (CR-004 Checkpoint F, TASK-202, 2026-11-08).** Checkpoint F evidence (TASK-202, 2026-11-08, HEAD 579aaaa plus TASK-202's small edits): backend 1547 passed, 6 skipped, coverage 94.51% (floor 85%); DICOM module 25 passed; frontend 315 passed; infra 110 passed; started stack (project `task202`, empty template, generated secrets): `infra/smoke-test.sh` 78 passed, 0 failed; `infra/log-secrets-check.sh` 38 passed, 0 failed. Every CR-004 control row above now has a test that ran: the decision tables (TC-002.7, TC-002.8, TC-003.6) and the static role check (TC-002.8), the exact CSRF set and route inventory (TC-011.6), the client guard (TC-002.9), the secret and non-root checks (TC-015.1..4) and the runtime-role refusal (TC-009.11). The open items that kept the actual probability above the residual (PRB-003, PRB-014, PRB-026, PRB-027) are all `resolved`. **Proposed residual: severity 2 × probability 2 → acceptable** (derived from `risk_matrix`; unchanged). Not 2 × 1: a policy rule that is itself wrong is still possible, and the single decision point applies it everywhere at once. PRB-075 and PRB-072 are availability problems (RISK-007), not disclosure. TASK-113's own security review (SR-031 AC 6) is still `draft`; this proposal does not rest on it.

**Change analysis (CR-006 D-33, 2026-11-14).** PRB-089 (`major`) is a cause of this hazard that sits outside
the authorization layer. After a client timeout, `RequireAuth` finds a successful `me` in the query cache,
so going Back re-renders the clinical views the clinician last loaded. The person at the workstation sees
that PHI until a refetch answers 401, or indefinitely if the refetch fails for another reason. While the
server session is alive, they can also reach whatever it can (RISK-005). The new control clears the cache
and logs out at the timeout. **Expected residual: 2 × 2 → acceptable, unchanged.** No residual ever rested on
the client cache, and the defect predates CR-006.

**Decided by:** pending — the owner's acceptance is the approval of this record.

**Change analysis (CR-012 D-23, 2026-12-21, TASK-113 security review).** One cause is added: a copy of the database volume, a backup or a discarded disk exposes the personal and health data the application stores in plain text (names, dates of birth, e-mail addresses, appointments, notification text, the audit log, attachment file names and DICOM metadata), because only two columns are field-encrypted and the volume encryption the design assumed was never required (PRB-131, `major`). It bypasses the authorization controls of this record, but needs access to the storage, not to the application. The human chose disk or volume encryption as a required, documented prerequisite (TASK-276), not further field encryption. The prerequisite is a deployment control: its evidence is each installation's recorded check, which this record cannot verify in advance. A forged session through Redis (PRB-126) also leads here; its control is in RISK-005. **Expected residual: 2 × 2 → acceptable, unchanged**, provided the installation record shows the check.

## Risks introduced by controls

Viewer phase (#29, 2026-11-27): the SPA Content-Security-Policy (TASK-247) can break a page or the viewer if
it is too strict (availability, RISK-007, not disclosure); it is drift-tested and exercised in three engines.

Viewer phase (2026-11-28, decision of the human): the same policy keeps `style-src 'self' 'unsafe-inline'`
as a recorded deviation. An attacker who can inject markup could restyle the page (hide or overlay content,
for example to mislead a user), and CSS can leak some attribute values, but no injected style can run script
or load a script; `script-src` has no unsafe source. It is a residual of this control, not a new hazard: the
scores stay (2 x 2, acceptable) because the control still blocks script injection, the path to reading
clinical data. Pinned by `infra/tests/test_spa_csp.py` (TS-011 TC-011.10), so any wider `style-src` fails.

Deny-by-default can wrongly deny a legitimate clinician access — that is RISK-004, assessed separately.

CR-004 (2026-10-31): moving every decision into `AuthorizationService` can change a decision
while moving it. Wrongly allowed is this record's hazard; wrongly denied is RISK-004. Control: a
decision-table test of the current behaviour of every moved check (role × action × ownership)
is written **before** each move and must pass unchanged after it (TASK-187..189). The client
route guard can hide a view from a role that should see it; that is a usability effect only,
because the server decides.

CR-012 D-23 (2026-12-21): disk or volume encryption protects data at rest only while the host is off or the disk is detached; a running host with the volume unlocked serves the data to anyone with host access. Host access is outside the application's controls (ADR-0010) and stays an operator responsibility stated in the deployment guide.

## Version history

- 1.1 (2026-10-21) — Approved (self-approved, 2026-10-21).
- 1.2 (2026-10-30) — CR-002 TASK-181, §7.4 change analysis (CR-002 AC-14), by the Software
  Architect role. Content change, so the approval record is cleared and the record returns to
  review.
  - New control row: the object store is reachable only by the backend and its initialiser, with
    no console and non-default credentials (SR-040; TASK-174, TASK-177; TASK-176 traced via SR-040
    AC 1; TS-014). It closes
    a path to attachments that bypassed `AuthorizationService` (PRB-043).
  - Not re-scored: severity 2 × probability 2 → `acceptable`, derived from `risk_matrix`. The
    residual is set by the authorization and consent controls and their open PRBs, which CR-002
    does not change. Acceptance is the human's, through approval of this version.
- 1.3 (2026-10-31) — CR-004 Risk stage, §7.4 change analysis (Software Architect role). Control rows added for the CR-004 controls with their planned verification; expected residual stated in "Residual risk"; "Risks introduced by controls" extended. Scores not changed: they are re-scored from the evidence at verification (TASK-202). Content change, so the approval record is cleared and the record returns to review.
- 1.4 (2026-11-08) — CR-004 Checkpoint F (TASK-202): planned verification replaced by the tests that ran; residual proposed from the evidence, 2 × 2 → acceptable, unchanged. Content change, so `in_review` and the approval record cleared; the owner's acceptance is the approval of this version.
- 1.5 (2026-11-13) — CR-006 D-27 (PRB-080), §7.4 change analysis (Software Architect role): control row added for the request commit before the response (TASK-227), so a revoke is never acknowledged before it takes effect or when its commit fails. Scores unchanged (2 × 2 → acceptable): the window was milliseconds and a lost revoke needed a commit failure. Content change, so the approval record is cleared and the record returns to review.
- 1.6 (2026-11-14) — CR-006 D-33 (PRB-089), §7.4 change analysis (Software Architect role). Control row added: no clinical data outlives the client session (cache cleared and session logged out at the client timeout; TASK-222, verification planned). Scores unchanged (2 × 2 → acceptable). Content change, so the approval record (approved 2026-11-13) is cleared and the record returns to review.
- 1.7 (2026-11-14) — CR-006 D-34 (PRB-090, `major`): the "no clinical data outlives the client session" row names the warning dialog route, and the planned verification covers it. Same hazard as PRB-089; scores unchanged (2 × 2 → acceptable). Stays `in_review`.
- 1.7 (2026-11-14, same version, still `in_review`) — Verification cell of the "no clinical data outlives the client session" row filled with the TASK-222 tests (TS-001 TC-001.13) after QA round 2 approved them.
- 1.8 (2026-11-27) — Viewer phase (#29) Risk stage, §7.4 change analysis (Software Architect role): control row added for the viewer's own in-memory PHI (Cornerstone cache and `fileManager` purged; module route not mounted when not enabled), verification planned (TS-020 TC-020.6, TC-020.13; TS-005 TC-005.7). No new hazard; scores unchanged (2 × 2 → acceptable), re-scored from the evidence at TASK-246. Content change, so the approval record is cleared; `draft` until the Plan gate. Same version (uncommitted draft), Plan-stage decision H-4: control row added for the SPA Content-Security-Policy (PRB-097, CR-009, TASK-247), planned verification TS-011 TC-011.10; "Risks introduced by controls" extended. Scores unchanged.
- 1.8 (2026-11-28, same version, still `draft`) — TASK-247 outcome, decision of the human. The CSP control row and "Risks introduced by controls" record the residual `style-src 'self' 'unsafe-inline'` (inline styles only; style injection, not script execution; the drift test pins it) and that fonts are no longer inlined, so `font-src 'self'` stays strict. Scores, `acceptability` and `draft` unchanged.
- 1.9 (2026-11-29) — TASK-246 (Software Developer role): the verification cells of the viewer's in-memory PHI row and of the CSP row filled from the executed evidence (TS-020 TC-020.13, TS-011 TC-011.10, the three-engine run); `img-src` no longer lists `data:`. **No re-scoring proposed:** the evidence shows the controls work; the residual is set by the authorization and consent controls, which TASK-246 does not touch. Stays `draft`; the owner's acceptance is the approval.
- 1.10 (2026-12-14) — CR-012 plan row 10a (PRB-118, `critical` proposed), §7.4 change analysis (Software Developer role, TASK-263): control row added for the refused stale revoke, the list of active grants only and one active manual grant per doctor, verified by TS-002 TC-002.12. A revoke of an inactive grant answered 204 and left the doctor's access in place against the patient's withdrawal; the control closes that path. **No re-scoring proposed:** the scores stay (2 × 2, acceptable); the human re-approves. Content change on an approved record: approval record cleared, `in_review`. Same version, QA review of TASK-263 round 1: the verification cell of the new control row filled from QA's evidence (was "to be confirmed by QA"). Scores and status unchanged.
- 1.11 (2026-12-21) — CR-012 D-23, §7.4 change analysis (Software Architect role): plain-text data at rest (PRB-131) added as a cause; disk-encryption prerequisite control row with planned verification (TASK-276); "Risks introduced by controls" extended. Scores unchanged (2 × 2 → acceptable). Content change, so the approval record is cleared and the record returns to review.
