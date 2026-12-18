---
id: TS-012
type: test-specification
title: Usability, responsiveness and theming verification
status: approved
version: "1.19"
author: Carlos Santiago Liceras
created: "2026-09-17"
updated: "2026-12-18"
links:
  - target: SR-019
    relation: verifies
  - target: SR-020
    relation: verifies
  - target: SR-027
    relation: verifies
  - target: SR-037
    relation: verifies
  - target: SR-038
    relation: verifies
  - target: SR-039
    relation: verifies
tags:
  - level:unit
  - level:system
  - class:B
---

# TS-012 — Usability, responsiveness and theming verification

## Scope

Software requirements covered: SR-019, SR-020, SR-027, SR-037, SR-038, SR-039.
Software items under test: SI-FE-SHELL, SI-FE-CORE.
Levels: unit (TC-012.1 to TC-012.6) and system (TC-012.7, TASK-111).

## Preconditions and environment

Build: branch `doc/agentic-os-migration`, commit `40401a1`. Backend Python 3.12 with the
dependencies locked in `backend/uv.lock`; frontend Node 24 LTS (build stage node:24.22.2-trixie-slim; CI node-version 24) with `frontend/package-lock.json`.
Unit and service tests run with no external services (jsdom; no browser matrix). Tests marked *real DB* require a
PostgreSQL 16 container through testcontainers and therefore a working Docker daemon.
Exact SOUP versions: the `soup` records in [`../../soup/`](../../soup/).

System level (TC-012.7, TASK-111): a started stack (a Compose project of the backend, workers, PostgreSQL, Redis, object store, the frontend image or its `dist/` and the TLS reverse proxy; `CLINIC_TIME_ZONE=Europe/Madrid` in its environment, TASK-268), with a mail sink (`frontend/tests/e2e/mail-sink.py`) as the SMTP server (`SMTP_USE_TLS=false`) so the specs read the activation link, a first system administrator made by `frontend/tests/e2e/bootstrap-admin.py` (the TASK-115 command, password generated per run, `creds.json` mode 0600), and the Playwright 1.65.1 engines Chromium, Firefox and WebKit (Playwright's own builds; Safari is TASK-256) run from Node 20 or later. Hosted CI (TASK-255) adds the Chrome and Edge channels, the browsers of the vendors installed on the runner, whose versions cannot be pinned and are recorded with each run. The account list pages every account (TASK-266, PRB-112), so a full run needs no reset of the stack.

## Test cases

| ID | Verifies | Automated test reference | Expected result | Pass criteria |
|---|---|---|---|---|
| TC-012.1 | SR-020, SR-027 | `frontend/src/core/layout/AppLayout.test.tsx`, `frontend/src/core/nav/AppNavigation.test.tsx`, `frontend/src/core/nav/useNavItems.test.ts` | Layout and navigation adapt and stay consistent per role | Breakpoint and role variants asserted |
| TC-012.2 | SR-027 | `frontend/src/core/confirm/ConfirmDialog.test.tsx`, `frontend/src/core/error/AppErrorBoundary.test.tsx` | Destructive actions are confirmed and errors are surfaced clearly | Confirm and cancel paths asserted |
| TC-012.3 | SR-037, SR-038 | `frontend/src/core/theme/theme.test.ts`, `frontend/src/core/theme/StatusPill.test.tsx` | Tokens resolve in both modes and meet the contrast targets | Contrast computed per token pair |
| TC-012.4 | SR-039 | `frontend/src/core/theme/ModeToggle.test.tsx` | The mode toggle follows the system default and persists the choice | System, light and dark asserted |
| TC-012.5 | SR-027 | `frontend/src/core/profile/ProfilePage.test.tsx`, `frontend/src/core/layout/SignOutButton.test.tsx` | Profile and sign-out behave consistently | Rendering and action asserted |
| TC-012.6 | SR-027 AC 3 (TASK-145) | `frontend/src/core/error/RouteChunkBoundary.test.tsx`: `lazy route renders after its chunk loads`, `failed chunk shows the retry message, retry recovers`, `a retry that fails again offers a page reload` (the "application may have been updated" message and a Reload button calling `window.location.reload()`, mocked), `navigating to a failing route imports its chunk once`, `moving to another route clears the failure`, `an error thrown by the page itself is left to the app boundary`; `frontend/src/core/layout/AppLayout.test.tsx`: `shows an accessible progress indicator while a lazy page loads, shell intact`, `shows the retry message when a lazy page fails to load, shell intact`. Negative control: the retry without `reloadFailedChunks()` | A lazy route waits behind an accessible progress indicator and renders when its chunk arrives; a chunk that fails to import shows "This page could not be loaded." with a Retry that imports it again (the import runs a second time and the page renders); a failed retry offers a page reload (a deployment can remove the old chunks); a failing route met by navigation is imported once; leaving the route clears it; a page's own render error is not reported as a loading failure; the navigation and header stay on screen throughout | All listed tests pass; without the rebuild on retry the recovery test fails (page never loads) and the second test sees one import instead of two |
| TC-012.7 | SR-019 AC 1, SR-020 AC 1 to AC 3, SR-027 (TASK-111, system level) | `frontend/tests/e2e/auth.pw.ts`, `profile.pw.ts`, `appointments.pw.ts`, `clinical.pw.ts`, `responsive.pw.ts` (support: `helpers.ts`, `seed.ts`, `mail-sink.py`, `bootstrap-admin.py`). Run only these five files (the Playwright projects are the three engines and `prb113`, which is listed last and so runs after them): `cd frontend && T246_DIR=<dir> T111_MAIL_DIR=<dir> npx playwright test -c tests/e2e/playwright.config.ts auth.pw.ts profile.pw.ts appointments.pw.ts clinical.pw.ts responsive.pw.ts` on Chromium, Firefox and WebKit. The viewer specs (`series`, `controls`, `csp`, `purge`, `reference`: TC-020.11 to TC-020.13, TC-021.6, TC-021.7) are not part of this command: they run in their own groups as TS-020 describes (a `--mode verify` build, a 20 s clinical inactivity timeout for purge, the production build and `T246_CT150` for the 150-slice cases, uploads by `dicom-reference/upload.py` and another `creds.json`). Hosted CI (TASK-255): the job `e2e` of `.github/workflows/ci.yml` runs `frontend/tests/e2e/run-ci.sh` (the same script runs by hand), which starts a stack for each group with secrets generated for the run (`CLINIC_TIME_ZONE=Europe/Madrid`, the mail sink of `infra/compose.ci-e2e.yml`, the first administrator of `bootstrap-admin.py`) and runs the specs on the projects `chrome` and `msedge` (the real Chrome and Edge channels), `firefox` and `webkit` (an early check only: it never counts as Safari, TASK-256). Groups: `production` (the production build: the five files named above, then `prb113` alone on one worker, then `controls`, `csp` and the 150-slice cases with the reference objects, the 20-slice series and the 150-slice set uploaded), `verify` (a `--mode verify` build: `reference` and the 20-slice case of `series`) and `purge` (a `--mode verify` build and a clinical inactivity timeout of 20 s: `purge`). The 150-slice cases of `series.pw.ts` (`ct150: five cold runs, click to first image`, `multiframe: five cold runs, click to first image`, `ct150 uploaded shuffled: order, per-slice markers and identity on all 150 slices`; TC-020.12 and the 150-slice part of TC-021.6) run in the `production` group: the script makes their images from the repository (`generate.py series <dir> 150 512 --multiframe`, seeded) and uploads them; the `verify` group runs the 20-slice case only. The channel projects `chrome` and `msedge` exist only when `E2E_CHANNELS=1` (the script sets it), so the command above on a machine without them runs the three engines and `prb113` as before. Firefox is started with the preferences of `frontend/tests/e2e/firefox-prefs.json` (software WebGL): on a Linux runner with no GPU it blocks WebGL 2 and the viewer, which refuses a browser without it, drew no image in any Firefox test (hosted run 50345430157); the specs and the viewer's check are unchanged. In that run the two narrow-window #757 reference cases differed on WebKit for Linux by up to 3 grey levels (tolerance 1; PRB-124): CI skips exactly those two cases on WebKit for Linux (CR-012 D-20) and nowhere else, and the tolerance is not loosened. On Linux, `xvfb-run` and `LIBGL_ALWAYS_SOFTWARE=1` (Mesa software GL) wrap the whole Playwright run for every engine; Firefox runs headed on that display so its WebGL 2 is allowed, and the headless engines ignore both; the viewer's check is unchanged. The run uploads the HTML report and the traces of failed tests, and records each browser version in the job summary | Sign-in and activation: a system administrator creates an account on the page, the owner opens the mailed link, a weak password and a mismatch are refused, activation, a reused link is refused, sign-in, change of password, sign-out; wrong password and unknown address give the same message; an unauthenticated visit goes to the sign-in page. Profile and role data: each role lands on its page, sees only its navigation, and a page of another role redirects; a system administrator creates a group, adds a member by account id and by e-mail address, switches a module, deactivates and deletes an account (the Delete Account dialog opens with the focus on Cancel, SR-027 AC 5, PRB-116, TASK-269; the delete sends its confirmation, TASK-262; Cancel sends nothing). Appointments and consent: a doctor in a browser set to America/New_York types 09:30 and the list shows Friday 16 May 2031 at 09:30 (Europe/Madrid), the clinic's zone of the stack (`CLINIC_TIME_ZONE`), and the mail to the patient states 09:30 (Europe/Madrid) (PRB-117, TASK-268); a doctor schedules, the patient confirms and declines (behind a dialog with Cancel focused), grants and revokes consent, and the doctor is let in and refused accordingly; the Consent page lists only active grants, and grant, revoke, grant again (and a repeated grant) leaves one row, the revoke of which ends the access (PRB-118, TASK-263). Clinical entries: the patient opens their own entries from the menu entry "My records" and an attached file in the viewer, with no address typed (PRB-119, TASK-267); the doctor opens a patient, adds an entry, attaches a DICOM file, downloads it unchanged and opens the viewer from the entry (rendered, no CSP violation); the patient reads the same entry and cannot write. A call the page itself sends that the role may not make (patient: `GET /accounts`, `POST /appointments`, `GET /clinical-entries/patients`, `POST` of a clinical entry; doctor: `GET /groups`, `GET /me/consents`, `POST /consents`) is answered 403 with a permission detail, not the CSRF refusal (the helper returns the problem detail and the spec rejects a CSRF one). Responsive: at 375, 768 and 1280 px every key page of each role has no horizontal scroll, no control outside the viewport or covered by another, and no target under 24 px next to another control. The account-list case is judged on a fixed list of 12 accounts served to the page (an unbreakable 30-letter surname, three erased addresses, whose address `erased-<uuid>@deleted.invalid` cannot be broken and is what widened the table in Firefox at 1280 px), so the stack's contents do not decide it; it fits at 375, 768 and 1280 px on every engine with every row button inside the viewport, and the Delete button of the row with the long surname is pressed and opens its confirmation, and Cancel closes it with no DELETE request sent (PRB-120, TASK-269); AC 2's "is pressed" is met by that press plus the position and cover checks (`elementFromPoint`) of every other row action (the target size is that of SR-020 1.2 AC 3: 24 by 24 CSS px or the spacing exception of WCAG 2.2 SC 2.5.8, not clipped or covered per breakpoint; SR-020 1.2 is approved); at 375 and 768 px the open menu shows every entry below the header (none covered, none smaller than 24 px next to another control) and each entry, the first included, is pressed and opens its page (PRB-121, TASK-267; SR-020 AC 3 as worded in SR-020 1.2: not clipped or covered per breakpoint, 24 by 24 CSS px); and at each width a doctor opens a patient and adds a clinical entry (SR-020 AC 2 for that workflow; the others of AC 2 are checked at 1280 px by the specs above and by TASK-256) | All five specs pass on the three browsers, and the `prb113` project passes: up to six bursts of three accounts made at the same time, each activation mail within 8 s with no resend (PRB-113, corrected by TASK-265; the first test of `auth.pw.ts` and the seed no longer fall back to a resend). No `test.fail` remains in the five specs: a known product defect is stated as correct behaviour under `test.fail` naming the PRB, and the annotation goes when the PRB is fixed (PRB-115, PRB-116, PRB-117 and PRB-120 are corrected and their `test.fail` removed) |

## Acceptance criteria (class B unit level, §5.5.3)

- Boundary: the smallest supported viewport renders without horizontal scroll.
- Usability: the safe choice is the default in destructive dialogs (currently PRB-031).

## Notes

SR-019 cross-browser support cannot be verified in jsdom; TC-012.7 (TASK-111) runs the workflows on Chromium, Firefox and WebKit locally. The matrix in hosted CI is TASK-255 (job `e2e`: Chrome and Edge channels, Firefox, and WebKit as an early check that never counts as Safari) and Safari is TASK-256, so the TR reports SR-019 as verified locally only until a hosted run has passed (TASK-255 records its URL and the browser versions) and the Safari pass is done.

## Version history

- 1.1 (2026-10-30): approved.
- 1.2 (2026-11-14): TASK-145. Added TC-012.6 (route chunk failure with a working retry, SR-027 AC 3). Content change, so the approval record is removed. `in_review`.
- 1.2 (2026-11-14): QA review of TASK-145 (round 1): `approved` (status only; content unchanged).
- 1.3 (2026-11-14): TASK-145 QA round 1 fixes. TC-012.6: a failed retry offers a reload; a failing route met by navigation is imported once. Content change, so the approval record is removed. `in_review`.
- 1.3 (2026-11-14): QA review of TASK-145 (round 2): `approved` (status only; content unchanged).
- 1.4 (2026-12-14): TASK-111. Added TC-012.7 (system level: the end-to-end workflow specs on three browsers, the 403 check and the responsive check) and the `level:system` tag; the Notes line on SR-019 now points to it. Content change, so the approval record is removed. `in_review`.
- 1.4 (2026-12-14): TASK-111 QA round 1 fixes. TC-012.7 names the five spec files and says the viewer specs run in the TS-020 groups; a clinical entry is added at each width; the 403 checks reject a CSRF refusal; the environment paragraph and the target-size assumption are stated.
- 1.5 (2026-12-14): TASK-111 QA round 2 fixes. The account-list case is judged on a fixed list served to the page, so Firefox at 1280 px is a stable expected failure (PRB-120); the PRB-113 test runs several bursts in its own project and states its measured loss rate, and is stated under `test.fail`. Content change. `in_review`.
- 1.5 (2026-12-14): QA review of TASK-111 (round 3): `approved` (status only; content unchanged).
- 1.6 (2026-12-14): TASK-263 (CR-012 plan row 10a). TC-012.7: PRB-118 leaves the `test.fail` list (its `test.fail` is removed) and the appointments spec gains the grant, revoke, grant step. The 1.4 history line no longer lists the changes of rounds 2 and 3 (TASK-111 QA R3-L3). Content change on an approved record: approval cleared, `in_review`.
- 1.6 (2026-12-14) — QA review of TASK-263 (round 2): `approved` (status only; content unchanged).
- 1.7 (2026-12-14) — TASK-265 (CR-012 plan row 10c, PRB-113). TC-012.7: PRB-113 leaves the expected-failure list (its `test.fail` is removed; the `prb113` project must pass) and the resend fallback of the seed and of the first test goes. Content change on an approved record: `in_review`.
- 1.7 (2026-12-14) — QA review of TASK-265 (round 1): `approved` (status only; content unchanged).
- 1.8 (2026-12-14) — TASK-270 (CR-012 plan row 10h, PRB-114). TC-012.7: PRB-114 leaves the expected-failure list (its `test.fail` is removed) and the profile spec adds a member by e-mail address. Content change on an approved record: approval cleared, `in_review`.
- 1.8 (2026-12-14) — QA review of TASK-270 (round 1): `approved` (status only; content unchanged).
- 1.9 (2026-12-14) — TASK-267 (CR-012 plan row 10e, PRB-119, PRB-121). TC-012.7: PRB-119 and PRB-121 leave the expected-failure list (both `test.fail` removed); the clinical spec opens the patient's entries and a file from the menu, the responsive spec presses every entry of the open menu, and the profile spec expects "My records" in the patient's navigation. Content change on an approved record: approval cleared, `in_review`.
- 1.9 (2026-12-14) — TASK-267 QA round 1 (L-1): the target-size assumption in TC-012.7 is replaced by a reference to SR-020 1.2 AC 3 (`in_review`). Same version, `in_review`.
- 1.9 (2026-12-14) — QA review of TASK-267 (round 2): `approved` (status only; content unchanged).
- 1.10 (2026-12-15) — TASK-266 (CR-012 plan row 10d, PRB-112): the precondition no longer says that a full run needs a freshly reset stack. Content change on an approved record: `in_review`.
- 1.10 (2026-12-15) — QA review of TASK-266: `approved` (status only; content unchanged).
- 1.11 (2026-12-15) — TASK-269 (CR-012 plan row 10g, PRB-116, PRB-120). TC-012.7: PRB-116 and PRB-120 leave the expected-failure list (both `test.fail` removed; the list also drops PRB-115, corrected by TASK-264), the profile spec checks the focus on Cancel, the account-list case presses Delete of the long-surname row and names the unbreakable erased address as the cause in Firefox (TASK-111 QA R3-L1). Content change on an approved record: `in_review`.
- 1.11 (2026-12-15) — QA review of TASK-269: `approved` (status only; content unchanged).
- 1.12 (2026-12-15) — TASK-269 follow-up (QA L-1, L-2). TC-012.7: the account-list case records DELETE requests and expects none after Cancel, and says how "is pressed" is met. Content change on an approved record: `in_review`.
- 1.12 (2026-12-15) — QA check of the TASK-269 follow-up: `approved` (status only; content unchanged).
- 1.13 (2026-12-15) — TASK-268 (CR-012 plan row 10f, PRB-117). TC-012.7: PRB-117 leaves the expected-failure list (its `test.fail` is removed; none remains in the five specs); the appointments spec types a time in a browser set to America/New_York and checks the list and the mail against the clinic's zone (`CLINIC_TIME_ZONE=Europe/Madrid` on the stack). The sentences that called SR-020 1.2 `in_review` are corrected (it is approved). Content change on an approved record: `in_review`.
- 1.13 (2026-12-15) — QA review of TASK-268 (round 1): `approved` (status only; content unchanged).
- 1.14 (2026-12-15) — TASK-268 follow-up (CR-012 D-18, QA M-3). TC-012.7: the appointments spec expects the list text in the mail's form (`Friday 16 May 2031 at 09:30 (Europe/Madrid)`) and finds the appointments by `14 May 2031` and `15 May 2031`. Content change on an approved record: approval cleared, `in_review`.
- 1.14 (2026-12-15) — QA check of the TASK-268 follow-up (round 2): `approved` (status only; content unchanged).
- 1.15 (2026-12-15) — TASK-255 (CR-012 plan row 11). TC-012.7 and the environment: the hosted CI job `e2e` runs the five specs, `prb113` and the viewer groups on the Chrome and Edge channels, Firefox and WebKit, and the 150-slice cases of `series.pw.ts` are left out by name; the Note on SR-019 states what is still open. Content change on an approved record: `in_review`.
- 1.16 (2026-12-18) — TASK-255 QA round 1 (H-1, M-1, M-2 and CR-012 D-19). TC-012.7: the 150-slice cases run in CI on the production build from images the script generates; the channel projects exist only when `E2E_CHANNELS=1`; the specs wait for the page's requests to finish before navigating by address (PRB-123). Content change on an approved record: approval cleared, `in_review`.
- 1.16 (2026-12-18) — QA review of TASK-255 (round 2): `approved` (status only; content unchanged).
- 1.17 (2026-12-18) — TASK-255 after hosted run 50345430157. TC-012.7: Firefox preferences for software WebGL on a runner without a GPU; the WebGL support of each browser is recorded with its version; the WebKit-for-Linux grey-level difference of two #757 cases is stated (PRB-124). Content change on an approved record: approval cleared, `in_review`.
- 1.17 (2026-12-18) — QA review of TASK-255 (round 5): `approved` (status only; content unchanged).
- 1.18 (2026-12-18) — TASK-255 round 6: TC-012.7 states the WebKit-for-Linux skip of CR-012 D-20 and the Firefox software GL and display. Content change to an approved record, so `in_review`.
- 1.18 (2026-12-18) — QA review of TASK-255 (round 6): `approved` (status only; content unchanged).
- 1.19 (2026-12-18) — TASK-255 QA round 6 (L-1): TC-012.7 says `xvfb-run` and `LIBGL_ALWAYS_SOFTWARE=1` wrap the whole run for every engine on Linux. Wording change to an approved record: `in_review`.
- 1.19 (2026-12-18) — QA check of the TASK-255 round-6 L-1 wording: `approved` (status only; content unchanged).
