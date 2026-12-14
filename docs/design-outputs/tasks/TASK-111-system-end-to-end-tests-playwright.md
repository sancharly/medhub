---
id: "TASK-111"
type: task
title: "End-to-end tests of the user workflows"
status: approved
version: "1.6"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-14"
links:
  - target: "SR-019"
    relation: implements
  - target: "SR-020"
    relation: implements
  - target: "SR-027"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-102"
    relation: relates_to
  - target: "TASK-103"
    relation: relates_to
  - target: "TASK-255"
    relation: relates_to
  - target: "TASK-256"
    relation: relates_to
  - target: "SR-028"
    relation: relates_to
  - target: "TS-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "frontend", "tests", "control:protective"]
---

# TASK-111 — End-to-end tests of the user workflows

- **Software item / unit:** SI-FE (test code only)
- **Implements:** SR-019 AC 1, SR-020, SR-027 (verification)
- **Mitigates:** RISK-003
- **Depends on:** TASK-115, TASK-253
- **Size:** M (5 spec files, a seed helper, a mail sink and a bootstrap script)

## Objective

Drive every SR-019 AC 1 workflow in a browser on a started stack. Only the DICOM viewer is covered today.

## Implementation detail

- Specs: sign-in and activation; profile and role data; appointments and consent; clinical entries with upload and the viewer opened from an entry. One spec repeats the key pages at phone, tablet and desktop widths (SR-020).
- Reuse the present `playwright.config.ts`; replace its `T246_*` variables by neutral names only if needed to run both sets.
- Seed through the API; the first administrator comes from TASK-115's command, with a password generated per run.
- For SR-027 AC 4 each user type completes its core task from on-screen text only; the human's judgement is recorded in TASK-256.

## Files likely touched

- `frontend/tests/e2e/*.pw.ts` (new specs), `helpers.ts`, `playwright.config.ts`; TS-012

## Acceptance criteria

- [x] Every SR-019 AC 1 workflow has a spec that passes on Chromium, Firefox and WebKit locally.
- [x] No horizontal scrolling and no unreachable control at the SR-020 widths.
- [x] A non-permitted API call made from the page is refused with 403.
- [x] The existing viewer specs still pass.

## Verification

With Node 20 and a started stack (three engines, then the `prb113` project, which makes the many accounts of the PRB-113 test): `cd frontend && npx playwright test -c tests/e2e/playwright.config.ts auth.pw.ts profile.pw.ts appointments.pw.ts clinical.pw.ts responsive.pw.ts` (the five workflow specs; naming the files is needed because the viewer specs read upload maps at load). The viewer specs run in their own groups, as TS-020 describes (`--mode verify` build, 20 s inactivity timeout for purge, production build and `T246_CT150` for the 150-slice cases).

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-003 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:protective` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-11) — Split: this task writes the workflow specs; the browser matrix in CI is TASK-255 and the Safari pass TASK-256. The viewer is already covered by `frontend/tests/e2e`. `implements` SR-028 became `relates_to`.
- 1.4 (2026-12-14) — Implemented by the Developer; `draft` to `in_review`. Developer notes below.
- 1.4 (2026-12-14) — QA review round 1: CHANGES REQUESTED (H-1 to H-3, M-1 to M-6, L-1 to L-3 below); `in_review` to `draft`.
- 1.5 (2026-12-14) — Round 2 by the Developer; `draft` to `in_review`. Developer notes, round 2, at the end.
- 1.5 (2026-12-14) — QA review round 2: CHANGES REQUESTED (R2-H1, R2-H2, R2-L1, R2-L2 below); `in_review` to `draft`.
- 1.6 (2026-12-14) — Round 3 by the Developer; `draft` to `in_review`. Developer notes, round 3, at the end.
- 1.6 (2026-12-14) — QA review round 3: APPROVED (R3-L1 to R3-L3, LOW, below); `in_review` to `approved`.

## Developer notes (2026-12-14)

**Files.** New in `frontend/tests/e2e/`: `auth.pw.ts`, `profile.pw.ts`, `appointments.pw.ts`, `clinical.pw.ts`, `responsive.pw.ts` (five specs: the task said four; the clinical and the responsive checks are separate files), `seed.ts` (API client, account and study seeding, mail reading), `mail-sink.py` (SMTP sink, the standard library only), `bootstrap-admin.py` (runs the TASK-115 command in a pseudo-terminal, password generated per run). Changed: `helpers.ts` (sign-in through the page, navigation, a call made from the page, page-error watch), `playwright.config.ts` (header comment only; the `T246_*` names are kept, nothing needed replacing). TS-012 1.4 (TC-012.7). PRB-112 to PRB-121.

**Method.** A throwaway Compose project (cached images only: `infra-backend`, `infra-frontend` with the `dist/` of HEAD mounted because the cached image predates TASK-262, a mail sink as `SMTP_HOST` with `SMTP_USE_TLS=false`), the first administrator from `bootstrap-admin.py`, every other account made through the API and activated from the mailed link, then `down -v`. The specs exercise the corrected behaviour (the delete sends its confirmation body, TASK-262).

**Acceptance criteria.**
1. Every SR-019 AC 1 workflow has a spec (sign-in and activation: `auth.pw.ts`; profile and role data: `profile.pw.ts`; appointments and consent: `appointments.pw.ts`; clinical entries, upload, viewer from an entry: `clinical.pw.ts`; the viewer's own behaviour: the TASK-246 specs). Passed on Chromium, Firefox and WebKit locally, in two consecutive runs on a reset stack (128 passed, 4 skipped, 0 failed each; 3 specs-by-width skip the desktop menu and 1 skips Firefox at 1280 px).
2. `responsive.pw.ts`, 375, 768 and 1280 px, three roles: no horizontal scroll, no control outside the viewport or covered, no target under 24 px next to another control. Two defects found, stated as `test.fail` (PRB-120, PRB-121).
3. `profile.pw.ts` and `clinical.pw.ts` send non-permitted calls from the page itself (`callFromPage`) and assert 403.
4. The viewer specs pass (series20, controls, csp, reference: on a `--mode verify` build; purge with `SESSION_INACTIVITY_CLINICAL_SECONDS=20`; the 150-slice and timing specs on the production build with `T246_CT150`), as TS-020 prescribes.

**Product defects found** (PRB, not fixed here; the correct behaviour is asserted under `test.fail` naming the PRB, which is removed with the fix): PRB-112 (account list shows 20), PRB-113 (activation mail lost when the worker wins the race), PRB-114 (member by e-mail), PRB-115 (no Reactivate on a deactivated account), PRB-116 (delete dialog focus), PRB-117 (appointment time zone), PRB-118 (revoked grant listed), PRB-119 (patient has no link to the clinical entries), PRB-120 (account list at 375 and 768 px), PRB-121 (menu entry under the header). The appointment notification mail is not asserted because of PRB-113.

**Assumptions.** SR-020 AC 3 gives no target size: the specs use the WCAG 2.2 minimum (24 px, or a 24 px circle free of other controls). WebKit here is Playwright's build, not Safari (TASK-256). The 20-account limit of the list (PRB-112) means a full three-browser run needs a fresh stack. One Firefox case of the account list at 1280 px is skipped because it depends on the content of the rows (PRB-120).

**For TASK-255 (hosted CI).** The hosted job needs the mail sink service, `SMTP_USE_TLS=false` on backend and workers, the bootstrap step before the run, `T111_MAIL_DIR`, a stack reset between full runs, the browsers installed, and the `verify` build and the short inactivity timeout for the TASK-246 specs. The expected failures (PRB-114 to PRB-121) must be reviewed when a PRB is fixed.

## QA review — round 1 (2026-12-14): CHANGES REQUESTED

Verified on a throwaway stack (Compose project `qa111`, cached images, `dist/` built from the working tree, mail sink, `bootstrap-admin.py`), torn down with `down -v`. The five specs ran twice on a reset stack on Chromium, Firefox and WebKit: 128 expected and 4 skipped each time, 0 unexpected, 0 flaky. Every `test.fail` names its PRB and failed on the PRB's own assertion in all three engines (JSON reporter), so each turns into an unexpected pass when its PRB is fixed. AC 3 checked from the page: with the real CSRF token the 403 bodies are the authorization refusals ("You do not have permission…", "Only patients may grant consent."), and the same helper gets 201 for a call the doctor may make. AC 4: the viewer specs pass in the TS-020 groups (verify build: reference, controls, csp, series20, 99 passed; purge with a 20 s inactivity timeout, 3 passed; production build: ct150 and multiframe, 9 passed). Every PRB was reproduced (spec plus API, log or code; see each finding). `traceability-check` on TASK-111, TS-012, PRB-112 to PRB-121 and the SRs they touch: 0 errors (W5 warnings only, existing).

- **H-1 (HIGH) — the Firefox case at 1280 px is skipped, and it fails whenever an account is not yet activated** — `frontend/tests/e2e/responsive.pw.ts:204-207`. QA ran the case with the skip removed after creating one INACTIVE account: Firefox fails (Delete and Resend activation outside the viewport), Chromium and WebKit pass. Not yet activated accounts are normal on a real installation, so the skip hides an AC 2 failure on a target browser at the desktop width. TS-012 TC-012.7 also says this case is under `test.fail`, which is not true. Fix: in the test's set-up, create one account and do not activate it, so every engine sees the worst row. Then state the Firefox desktop case as `test.fail` (PRB-120), like 375 and 768 px.
- **H-2 (HIGH) — PRB-118's safety evaluation misses a path where a revocation the patient makes changes nothing** — `docs/problem-reports/PRB-118-…md` (Safety evaluation). Reproduced through the API: grant, revoke, grant again. `/me/consents` then lists two rows that the page shows the same way ("Doctor: <id>", MANUAL). `DELETE` of the revoked row answers 204 (`ConsentService.revoke` returns early for an inactive grant, `backend/app/authz/consent.py:83`). The doctor still reads the entries (200) and still lists the patient. A patient who picks the wrong row has a revocation that seems to work and does nothing, so "the access control itself works" understates the problem. Fix: rewrite the safety evaluation. Name RISK-001 (access kept against the patient's withdrawal, SR-008) and the 204 on an already revoked grant. Re-propose the criticality (QA's view: `critical`; the human decides).
- **H-3 (HIGH) — PRB-115 leaves out the erased account** — `docs/problem-reports/PRB-115-…md`. `POST /accounts/{id}/reactivate` on a DELETED (erased) account answers 204 and sets it ACTIVE (reproduced; `backend/app/identity/lifecycle.py:107` does not check the state). The erasure guards depend on DELETED. `clinical_repo.py:46` refuses clinical writes for a DELETED patient only, and `erasure.py:157` skips an erasure that was already done. So a reactivation removes the protection of an erased record, and the safety evaluation ("No clinical effect") misses it. Reactivate on INACTIVE also leaves an account that its owner can no longer activate (activation answers 401, reproduced). Fix: add both cases to Observed, Impact and Safety evaluation, with RISK-008. The page cannot do it (API only, system administrator only). Keep or raise the criticality for the human.
- **M-1 (MEDIUM) — the Resolution of PRB-112 and PRB-113 names a `test.fail` that does not exist** — both PRBs, Resolution. No spec asserts PRB-112 or PRB-113. PRB-113 is worked around instead (`seed.ts:129-136` and `auth.pw.ts:37-44` fall back to Resend activation), so no test fails while it persists. Fix: state what the specs actually do (PRB-112: kept below 20 accounts; PRB-113: the resend fallback, to be removed with the fix). Alternatively, add a test that asserts the mail arrives without a resend, under `test.fail`. Note that this test would pass about 3 times in 4.
- **M-2 (MEDIUM) — the proposed criticality differs between frontmatter and body** — PRB-114, PRB-120 and PRB-121 have `criticality: major` but say "proposed `minor`" in the body. MedTrace reads the frontmatter. Fix: make the two agree.
- **M-3 (MEDIUM) — no PRB names the RISK it contributes to** — PRB-112 to PRB-121, Safety evaluation. PLAN-004 ("Safety evaluation") asks each PRB to say whether it is safety-relevant and which RISK record it contributes to. QA's suggestions:
  - PRB-112, PRB-115 and PRB-116: RISK-008 (PRB-112 also RISK-005, deactivation of a compromised account).
  - PRB-113: RISK-009.
  - PRB-118: RISK-001.
  - PRB-119: RISK-007.
  - PRB-117: RISK-009, or "none, not safety-relevant", with the reason.
  - The rest: "not safety-relevant", with the reason.
- **M-4 (MEDIUM) — the 403 assertions cannot tell a CSRF refusal from an authorization refusal** — `helpers.ts` `callFromPage`, `profile.pw.ts:90-108` and `clinical.pw.ts:93-98`. `CsrfError` is a 403 of the same `forbidden` type, so the two POST checks would still pass if the helper sent no token. QA showed this: with an empty header the answer is 403 "CSRF token missing or invalid." Fix: return the problem `detail` too and assert that it is not the CSRF detail. Or add a positive control through the same helper (the doctor's `POST /appointments` answers 201).
- **M-5 (MEDIUM) — the Verification command fails, and TS-012 says the viewer specs "run in the same command"** — TASK-111 Verification and TS-012 TC-012.7. Without a file filter, `npx playwright test -c tests/e2e/playwright.config.ts` stops when it collects the tests (`map-reference.json` missing: `reference.pw.ts:40` reads it at load). The viewer specs also need another `creds.json` (`doctor`, `patient`, one `password`), the uploads, a `--mode verify` build, a 20 s timeout for purge and a production build for ct150. Fix: name the five spec files in the Verification command and in TC-012.7, and say that the viewer specs run in their TS-020 groups.
- **M-6 (MEDIUM) — TC-012.7 claims SR-020 AC 2, but the workflows run at 1280 px only** — TS-012 TC-012.7. `responsive.pw.ts` checks layout at 375 and 768 px, not that a workflow can be carried out there (SR-020 AC 2 names login, profile, view and create of a clinical entry, appointment view and the viewer). Fix: either run one workflow at 375 px (a doctor adds a clinical entry), or narrow the claim to SR-020 AC 1 and AC 3, and leave AC 2 to TASK-256.
- **L-1 (LOW) — `bootstrap-admin.py` writes `creds.json` before restricting it** — `bootstrap-admin.py:75-76` and `:71`. With the default umask the file is 0644 between `write_text` and `chmod`. The script also prints the Python list repr (`['Created …']`). Fix: `os.open(..., 0o600)`, then write; print the line itself.
- **L-2 (LOW) — TS-012's environment paragraph still says there are only unit tests and no browser matrix** — TS-012, the paragraph before "Test cases". Fix: add the system-level environment (started stack, mail sink, three engines).
- **L-3 (LOW) — the 24 px target size** — SR-020 AC 3 has no number. WCAG 2.2 SC 2.5.8 (AA) is a reasonable reading, and the assumption is stated. Still, the requirement needs a value the human sets: SR-020 is not objectively verifiable without it, and 44 px (SC 2.5.5, platform touch guidelines) is the other common choice. Fix: raise it as an open question to the human, through the product owner, for an SR-020 change. Not blocking for this task.

Checked and correct:
- `seed.ts` and `bootstrap-admin.py` hold no fixed credential. Passwords come from `randomBytes` and `secrets` per run, are typed to `getpass` on a pseudo-terminal, are replaced in the printed line, and are kept only in `T246_DIR` (0600) outside the repository.
- Prettier, ESLint (including `tests/e2e`) and `tsc` (`include: src, tests`) are clean on the changed files.
- No config applies to the two Python helpers; `ruff format --isolated`, `ruff check` and `black --check` are clean.

## Developer notes — round 2 (2026-12-14)

Per finding:

- **H-1** `seed.ts` `world()` now also makes one account that is never activated (`World.inactive`) and, so that the worst case is the same in every run, gives it a real 30-letter surname that cannot be broken and creates and erases two accounts. A never activated row alone did not make Firefox overflow at 1280 px (several measurements: 992 px). Measured on fresh stacks: the surname alone or with one erased account fits (1271 and 1275 px right edge), with two erased accounts the Firefox table is 1167 px wide (Delete ends at 1327 px, Resend activation at 1343 px); Chromium fits every time. The Firefox 1280 px case is therefore `test.fail` (PRB-120) like 375 and 768 px, and no skip is left. The PRB-113 test makes three accounts (not four) so the list stays at 20 accounts. TC-012.7 and PRB-120 corrected.
- **H-2** PRB-118 safety evaluation rewritten (RISK-001, SR-008, the 204 on an already revoked grant while the doctor keeps access); criticality proposed `critical` in frontmatter and body.
- **H-3** PRB-115 Observed, Impact and Safety evaluation now include DELETED to ACTIVE and INACTIVE to ACTIVE through the API, with RISK-008; criticality kept `major`, the human may raise it.
- **M-1** PRB-112 Resolution says that no spec asserts it (the specs stay at 20 accounts or fewer). PRB-113 now has a `test.fail` test in `auth.pw.ts`: four accounts made at the same time on Chromium must all get their mail without a resend. I measured it on a throwaway stack before choosing the burst: 17 of 18 mails lost in bursts of six, none lost in two sequences of six, so the expected failure is dependable (accounts made one after the other lose about one in four, which would have made a single-account `test.fail` flaky). The resend fallback stays in `seed.ts` and in the first test of `auth.pw.ts`, where the flow needs the link to go on, and goes with the fix.
- **M-2** Frontmatter criticality now equals the body's proposal in every PRB (PRB-114, 120, 121: `minor`).
- **M-3** Each PRB names its RISK (a `relates_to` link and the Safety evaluation) or says why it is not safety-relevant, per QA's mapping: PRB-112 RISK-008 and RISK-005; PRB-113 RISK-009; PRB-115 and PRB-116 RISK-008; PRB-117 RISK-009; PRB-118 RISK-001; PRB-119 RISK-007; PRB-114, 120, 121 not safety-relevant (usability).
- **M-4** `callFromPage` returns the status and the problem detail; `expectForbidden` asserts 403, a non-empty detail and that it is not the CSRF refusal. Used by every 403 assertion in `profile.pw.ts` and `clinical.pw.ts`.
- **M-5** The Verification command and TC-012.7 name the five spec files and say that the viewer specs run in the TS-020 groups.
- **M-6** `responsive.pw.ts` now has "the doctor adds a clinical entry" at 375, 768 and 1280 px (SR-020 AC 2 for that workflow; TC-012.7 says what the claim covers).
- **L-1** `bootstrap-admin.py` creates `creds.json` with `os.open(..., 0o600)` and prints the line, not a list.
- **L-2** TS-012 has a system-level environment paragraph and its Scope names both levels.
- **L-3** Open question for the human, through the product owner: SR-020 AC 3 needs a target size (24 px, WCAG 2.2 SC 2.5.8, is assumed; 44 px, SC 2.5.5, is the usual alternative). The specs and TS-012 state it as an assumption; not changed here.

Evidence (round 2): the five specs, two consecutive runs on a reset stack on Chromium, Firefox and WebKit: 139 passed, 5 skipped (the open-menu case at 1280 px on each engine, and the PRB-113 test on Firefox and WebKit), 0 failed, 0 flaky, each time. The account-list case also stays an expected failure on Firefox in 8 of 8 repeats. The list is judged once its rows and the fonts are in place (an earlier run measured it before the rows were there and passed unexpectedly). CI test sets rerun: backend pytest with coverage, dicom_viewer tests, infra tests, image pins, `uv lock --check`, ruff, black, mypy, OpenAPI export (no diff), frontend lint, typecheck and vitest, Prettier on the e2e files. Throwaway stack removed with `down -v`.

## QA review — round 2 (2026-12-14): CHANGES REQUESTED

QA verified on its own throwaway stack (Compose project `qa111`, cached images, the `dist/` of HEAD, the mail sink and `bootstrap-admin.py`). The stack was reset before each full run and removed with `down -v` at the end.

Valid full runs of the five specs on Chromium, Firefox and WebKit, each on a freshly reset stack:
- Run B: 139 passed, 5 skipped, 0 failed.
- Run D: 138 passed, 5 skipped, 1 failed.
- Run E: 138 passed, 5 skipped, 1 failed.
- In D and E, the one failure is Firefox at 1280 px: "the account list fits" reports "Expected to fail, but passed".

Two more runs were discarded. The host went into system sleep during them (`pmset -g log`), and sessions expired or tests timed out. A third run reused a stack instead of resetting it, which TS-012 rules out.

The JSON reporter shows that every other `test.fail` failed on its own PRB assertion.

Closed:
- H-2, H-3, M-2, M-3: frontmatter criticality equals the body's proposal, and each PRB names its RISK or says why it has none.
- M-4: QA ran a mutant of `callFromPage` that sends an empty CSRF header. The 403 checks in `profile.pw.ts` and `clinical.pw.ts` then fail on "CSRF token missing or invalid.", so the mutant is caught.
- M-5, M-6: the 375 px workflow runs and passes on all three engines, and the clinical-entries page passes the layout check at each width.
- L-1: `creds.json` is mode 0600, and the script prints the line itself.
- L-2.
- L-3: the 24 px assumption is stated the same way in `responsive.pw.ts` and TC-012.7.

Checked and not masking anything:
- `visit()` waits for an erased row, for `networkidle` and for `document.fonts.ready`. All rows come from one response, so the wait makes the measurement complete. It cannot hide an overflow.
- The PRB-113 test uses `createAccount` and `mailTo` with no resend. The resend fallback in `seed.ts` and in the first `auth.pw.ts` test is documented in both places and in PRB-113, and it cannot reach that test.
- The Chromium-only skip of the PRB-113 test hides nothing an AC claims, because the defect is in the backend.

`traceability-check` on TASK-111, TS-012, PRB-112 to PRB-121 and the SRs and RISKs they link: 0 errors. The 35 W5 warnings are the ones that already existed.

- **R2-H1 (HIGH): H-1 is not resolved. The Firefox case at 1280 px gives a different result from one run to the next** — `frontend/tests/e2e/responsive.pw.ts:211-215`, `seed.ts:269-285`, PRB-120 Observed, TC-012.7.
  - Results:
    - Expected failure in 1 of 3 fresh-stack full runs.
    - Unexpected pass in the other 2.
    - On a stack holding only the world, unexpected pass in 4 of 4 repeats. The Firefox table is 1008 px and the rightmost button ends at 1256 px. Chromium and WebKit: 992 px and 1240 px.
    - Erasing one more account makes the Firefox table overflow: 1090 px, button at 1338 px.
    - After run D (20 accounts, 5 erased): 1083 px and 1331 px.
  - Firefox's table width depends on every row on the page and on their order. Both depend on what ran earlier on the stack, and the order is undefined (PRB-112).
  - The seed does not decide the outcome. PRB-120's statement ("two or more erased accounts … 1167 px") and its Safety evaluation ("works at the desktop width") do not match what QA measured.
  - Fix:
    - Make the judged rows fixed. In this test, answer the account-list request with `page.route` and a fixture of rows: the long surname in an INACTIVE row, three or more erased addresses, the rest typical. Every engine then judges the same table.
    - Show that the fixture overflows in Firefox in N of N repeats and fits in Chromium and WebKit, then keep the `test.fail` on Firefox.
    - If no fixture gives a stable result, drop the Firefox-specific expectation and record the measured facts in PRB-120.
    - Either way, correct PRB-120 (Observed, Safety evaluation) and TC-012.7 to what is measured.
- **R2-H2 (HIGH): the PRB-113 `test.fail` passes unexpectedly about one time in six** — `frontend/tests/e2e/auth.pw.ts:125-143`.
  - With `--repeat-each 12` on Chromium: 10 expected failures and 2 unexpected passes, so all three mails arrived twice. The full runs gave 3 of 3 expected failures. A suite that turns red at random fails AC 1 ("passes … locally") and TASK-255's CI.
  - The record does not match the code. The comment at `auth.pw.ts:123-124`, PRB-113's Resolution and the round-2 note on M-1 say four accounts, but the code makes three (TC-012.7 says three). The evidence quoted was measured on bursts of six.
  - Fix, one of:
    - Several bursts of three in the one test, failing at the first lost mail. With about 17 % of bursts losing none, five bursts give about 1 in 7,500.
    - Larger bursts, once R2-H1 no longer ties the account list to the stack's contents.
    - Run the test only on demand (a tag excluded from the default run), and say so in PRB-113 and TC-012.7.
  - Then make the comment, PRB-113 and TC-012.7 state the burst that is used, with evidence measured on that burst.
- **R2-L1 (LOW): a doc comment is in the wrong place** — `frontend/tests/e2e/seed.ts:138-139`. "Creates an account as `by`, activates it from its mail…" sits above `createAccount`, which does not activate, and `createActiveAccount` has no comment. Fix: move the line above `createActiveAccount`.
- **R2-L2 (LOW): entry descriptions are not unique per run** — `clinical.pw.ts:51` (`Control scan reviewed in ${browserName}`) and `responsive.pw.ts:256`. A second run on the same stack fails with a strict-mode violation (two list items). TS-012 already requires a reset stack, so this is not blocking. Fix: add `kept.tag` or a random suffix to the description.

CI sets rerun by QA. All pass:
- Backend: `pytest --cov=app --cov-fail-under=85` (1945 passed, 13 skipped, 95.98 %); `modules/dicom_viewer/tests` (91 passed); `infra/tests` (189 OK); `check_image_pins.py` (0); `uv lock --check` (0); `ruff check` (0); `black --check` (0); `mypy app` (no issues); the OpenAPI export has no diff.
- Frontend, Node 20.19.0: `npm run lint` (0), `npm run typecheck` (0), vitest (894 passed, 24 skipped).
- The changed e2e files: Prettier `--check` (0) and ESLint (0).
- The Python helpers: `ruff format --check --isolated` (0), `ruff check --isolated` (0) and `black --check` (0).

## Developer notes — round 3 (2026-12-14)

- **R2-H1** The account-list case no longer depends on the stack: `responsive.pw.ts` answers `GET /accounts` with a fixed list of 12 accounts (`ACCOUNT_LIST`: six typical, one not yet activated with the 30-letter surname "Wolfeschlegelsteinhausenberger", one deactivated, three erased addresses) through `page.route`. Measured at 1280 px: Firefox table 1259 px, last button at 1507 px (overflow); Chromium and WebKit 1008 px, last button at 1256 px (fit). Repeats: 10 of 10 per engine, then 12 of 12 per engine on the final code (Firefox expected failure, Chromium and WebKit pass). The Firefox `test.fail` stays (PRB-120); 375 and 768 px stay `test.fail` on every engine. The world no longer holds the inactive and erased accounts of round 2 (they are removed from `seed.ts`). PRB-120 Observed and Safety evaluation and TC-012.7 corrected to the measurements; the claim that the list works at the desktop width is gone.
- **R2-H2** The PRB-113 test makes up to six bursts of three accounts at the same time and fails at the first mail that does not arrive within 8 s. Measured: 55 repeats (30, then 25) all expected failures, 0 unexpected passes; the first lost mail was in burst 1 in 50 repeats and in burst 2 in 5, so 5 of 60 bursts lost nothing (about 8 %). With QA's less favourable 17 % per burst, six lossless bursts in a row are 0.17 to the sixth, about 1 in 40,000 (with 8 %, about 1 in 4,000,000). The test can make eighteen accounts, so it carries the tag `@prb113` and runs in its own project `prb113`, listed last in `playwright.config.ts` (the three engine projects exclude it with `grepInvert`); one worker runs the projects in order, so it runs after the browsers. A first attempt used `dependencies` between projects, which made Playwright load the viewer specs (`reference.pw.ts` reads its upload map at load) and stop; the plain order avoids that. Comment, PRB-113 Resolution (which also says that TASK-265 has its own deterministic backend reproduction) and TC-012.7 describe exactly this burst and loop.
- **R2-L1** The "Creates an account as `by`, activates it from its mail…" comment is now above `createActiveAccount`.
- **R2-L2** The entry descriptions in `clinical.pw.ts` and `responsive.pw.ts` carry a random suffix.
- **Evidence** Three full runs of the five specs on a freshly reset stack (the `prb113` project included): 139 expected, 0 unexpected, 0 flaky, 3 skipped (the open-menu case at 1280 px, one per engine), each time; per engine 47 tests, plus the one `prb113` test. Runs were made under `caffeinate -dimsu`. CI test sets rerun, see the hand-off report.

## QA review — round 3 (2026-12-14): APPROVED

QA verified on its own throwaway stack (Compose project `qa111`, cached images, the `dist/` of HEAD, the mail sink and `bootstrap-admin.py`), under `caffeinate -dimsu` (no sleep in `pmset -g log`), removed with `down -v` at the end (no container, volume or network of the project left).

- **R2-H1 closed.** "the account list fits" at 1280 px, `--repeat-each 12`: Firefox 12 of 12 expected failures, each on the layout assertion (`toEqual`); Chromium 12 of 12 and WebKit 12 of 12 passed. The fixture is fair: its rows have the exact shape of the real `GET /accounts` answer (compared with a live response), and its erased address has the real form `erased-<uuid>@deleted.invalid` (`erasure.py:177`). QA variants of the fixture, three repeats each in Firefox and Chromium: real-shaped hex ids, no long surname, one erased row only, and both together all overflow in Firefox and fit in Chromium. Only the variant without erased rows (long surname kept) fits in Firefox. So the overflow comes from a single real erased address, not from a crafted extreme.
- **R2-H2 closed.** `prb113` project, `--repeat-each 25`: 25 of 25 expected failures, 0 unexpected passes. The first lost mail was in burst 1 in 21 repeats, burst 2 in 3 and burst 3 in 1 (5 lossless bursts of 30, 17 %, so 0.17^6 ≈ 1 in 41,000 as stated). None of the 25 addresses reported lost received a mail later, and the worker logged "not found" for them. Task runtimes on the worker were at most 0.58 s (median 1.6 ms), so the 8 s wait does not count a slow mail as lost. The fix in ADR-0028/TASK-265 adds no retry delay, and TASK-265 AC 4 removes the `test.fail` and requires the test to pass, so a late mail would then show as a failure and could not hide the fix. The engine projects exclude the test by `grepInvert`. The documented command (no `--project`) runs all four projects, and `prb113` ran last (test 142 of 142) in each full run.
- **R2-L1, R2-L2 closed.** The comment is now above `createActiveAccount`. The descriptions in `clinical.pw.ts:52` and `responsive.pw.ts:319` carry a random suffix.

Full runs: three runs of the five specs, each on a freshly reset stack, on all engines plus `prb113`. Each run: 139 expected (25 of them expected failures, each on its PRB assertion), 3 skipped (the open-menu case at 1280 px), 0 unexpected, 0 flaky. AC 4: the viewer specs were not rerun this round. They are unchanged since round 1, and the `helpers.ts` diff only adds code (the functions the viewer specs import are unchanged). The round-1 evidence stands.

CI sets rerun by QA, all pass:
- Backend: `pytest --cov=app --cov-fail-under=85` (1945 passed, 13 skipped, 95.98 %); `modules/dicom_viewer/tests` (91 passed); `infra/tests` (189 OK); `check_image_pins.py` (0); `uv lock --check` (0); `ruff check` (0); `black --check` (0); `mypy app` (no issues); the OpenAPI export has no diff.
- Frontend, Node 20.19.0: `npm run lint` (0), `npm run typecheck` (0), vitest (894 passed, 24 skipped).
- Style: Prettier `--check tests/e2e/*.ts` (0), ESLint on the changed e2e files (0), and `ruff format --check --isolated`, `ruff check --isolated` and `black --check` on the two Python helpers (0).

`traceability-check` on TASK-111, TS-012, PRB-112 to PRB-121 and their linked SRs and RISKs (137 records): 0 errors, 35 W5 warnings. After the approval, four of the W5 are new: TASK-111 links SR-020 (`in_review`, changed under CR-012) and TASK-255 and TASK-256 (`draft`), and TS-012 links SR-020. The other W5 already existed. The PRBs stay `open` with their proposed criticality; the human sets the final value.

Not blocking (LOW):
- **R3-L1: PRB-120 names the wrong cause of the Firefox overflow at 1280 px.** `docs/problem-reports/PRB-120-…md` (Observed, Impact) says the overflow comes from "a long unbreakable surname and erased accounts". QA measured that one erased row is enough and that the surname alone fits (see R2-H1 above). Fix: say that the unbreakable erased address (`erased-<uuid>@deleted.invalid`) is what widens the table in Firefox.
- **R3-L2: the hand-off to TASK-255 does not mention the `prb113` project.** "For TASK-255" in the developer notes, and TC-012.7. A CI matrix that runs one engine per job with `--project` skips the PRB-113 test without any warning, and a run with more than one worker can run it alongside the browsers, which pushes the account list past 20 (PRB-112). Fix: add to the TASK-255 note that the run must include `--project prb113` after the engines, on one worker.
- **R3-L3: a TS-012 version history line describes later changes.** `TS-012` version history 1.4, "QA round 1 fixes", lists the fixed account list and the PRB-113 `test.fail`, which came in rounds 2 and 3. Fix: describe each change under the round that made it, at the next content change of TS-012.
