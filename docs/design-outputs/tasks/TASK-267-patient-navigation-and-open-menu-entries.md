---
id: "TASK-267"
type: task
title: "Give the patient a menu entry for their records and uncover the first menu entry"
status: approved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
links:
  - target: "SR-007"
    relation: implements
  - target: "SR-027"
    relation: implements
  - target: "SR-020"
    relation: implements
  - target: "RISK-007"
    relation: mitigates
  - target: "PRB-119"
    relation: relates_to
  - target: "PRB-121"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-119", "prb:PRB-121", "frontend", "control:design"]
---

# TASK-267 — Give the patient a menu entry for their records and uncover the first menu entry

- **Software item / unit:** web app shell (SI-FE-SHELL, ADD-018): `navConfig`, `routeRoles`, `AppNavigation`, `AppLayout`; clinical entries route (SI-FE-CORE, ADD-020)
- **Implements:** SR-007 AC 2 (PRB-119); SR-027 AC 1, AC 4 (PRB-119); SR-020 AC 3 (PRB-121)
- **Mitigates:** RISK-007 (the patient cannot reach their own entries and files)
- **Resolves:** PRB-119 and PRB-121, through CR-012
- **Depends on:** TASK-111 approved
- **Size:** S
- **Grouping:** both defects are in the navigation (`navConfig.ts`, `AppNavigation.tsx`), so one task and one review.

## Objective

A signed-in patient opens their own clinical entries and files from the menu. On a phone and a tablet every entry of the open menu, the first included, can be pressed.

## Defects

- **PRB-119:** `navConfig.ts` has no entry for the patient's clinical entries; `/patients/{id}/clinical-entries` allows PATIENT but nothing links to it.
- **PRB-121:** the `AppBar` is above the temporary drawer (`zIndex: drawer + 1`, `AppLayout.tsx`) and the temporary drawer starts at the top of the viewport (`AppNavigation.tsx`; the permanent one has `top: 64px`), so the header and the menu button cover the first entry at 375 and 768 px.

## Implementation detail

- PRB-119 (Architect's choice): a static PATIENT-only route, `/my-records`, that renders the existing clinical entries view for the signed-in account's id (from the session query), and a nav entry "My records" for it. The nav stays a static table of paths (no per-user path in `navConfig`), and the client route guard (`routeRoles`) covers the new path. Alternative: a path function in `NavEntry`; rejected as a wider change to the shell contract.
- PRB-121: the temporary drawer's paper gets the same offset as the permanent one (a `Toolbar` spacer at its top, or `top` equal to the app bar's height per breakpoint), and the fixed menu button does not overlap the list. The header keeps its z-order.
- No SR change in this task. SR-020 AC 3 now states the minimum target size (24 by 24 CSS px, or the spacing exception of WCAG 2.2 SC 2.5.8) and "not clipped or covered" per breakpoint (SR-020 1.2, CR-012 D-16, `in_review`); this task verifies against that wording once the human re-approves it.

## Files likely touched

- `frontend/src/core/nav/navConfig.ts`, `routeRoles.ts`, the router file, `AppNavigation.tsx` (and `AppLayout.tsx` if needed)
- `frontend/src/core/nav/*.test.tsx`, the clinical entries view test
- `frontend/tests/e2e/clinical.pw.ts`, `frontend/tests/e2e/responsive.pw.ts` (remove the two `test.fail`)

## Acceptance criteria

- [x] AC 1 — Reproduction first: a web test renders the navigation for a PATIENT session and asserts an entry that opens their own clinical entries (fails before the fix: no such entry); the e2e spec "a patient reaches the clinical entries from the navigation (PRB-119)" in `clinical.pw.ts` loses its `test.fail` and passes on three engines, including opening an attached file.
- [x] AC 2 — `/my-records` is reachable by PATIENT only (client guard test for DOCTOR, ADMIN, SYSADMIN); the server still decides access (no API change).
- [x] AC 3 — In `responsive.pw.ts` the `test.fail` of "the open menu offers every entry (PRB-121)" is removed; at 375 and 768 px every entry of the open menu, the first included, is pressed and navigates, on three engines; the desktop layout is unchanged (existing responsive cases pass).

## Verification

```
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/nav src/core/clinical
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts clinical.pw.ts responsive.pw.ts   # Node 20, started stack
```

Then every CI test set on Node 20 (`frontend-quality`, `frontend-tests`, `backend-quality`, `backend-tests`, `openapi-lint` (no change expected), `image-pins`) and the five workflow specs on three engines. `traceability-check` on TASK-267, PRB-119, PRB-121, CR-012, TS-002, TS-012, RISK-007, SR-007, SR-020, SR-027: 0 errors.

## Record updates in this task

- **TS-012:** TC-012.7 lists the two specs as passing, not as `test.fail`. **TS-002:** the SR-007 AC 2 case names the navigation path. QA re-approves.
- **RISK-007:** control row "The patient reaches their own entries and files from the menu (CR-012, PRB-119)" — Design — SR-007 AC 2; TASK-267 — TS-002, TS-012 TC-012.7. The human re-approves.
- **ADD-018:** the nav entry and the drawer offset.
- **PRB-119, PRB-121:** Resolution filled; `investigating → resolved` when QA approves.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-119 and PRB-121, CR-012 plan row 10e, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16), with the architect's choice: a patient "My records" route. SR-020 AC 3 size decided (D-16). `draft`.
- 1.2 (2026-12-14) — Implemented (Software Developer role). `in_review` for QA.
- 1.3 (2026-12-14) — QA review round 1: CHANGES REQUESTED (H-1, L-1). `draft`.
- 1.4 (2026-12-14) — QA round 1 findings H-1 and L-1 addressed (Software Developer role). `in_review`.
- 1.4 (2026-12-14) — QA review round 2: APPROVED (H-1, L-1 verified; L-2 noted). `approved`.

## Developer notes (1.2)

**Changed.** `frontend/src/core/nav/routeRoles.ts` (`/my-records`: PATIENT), `navConfig.ts` ("My records", between Appointments and Consent), `AppNavigation.tsx` (a `Toolbar` spacer at the top of the temporary drawer), `frontend/src/core/clinical/MyRecordsPage.tsx` (new: `useMe` id into the existing view), `ClinicalEntriesPage.tsx` (optional `patientId` prop, the route param when absent), `index.ts`, `frontend/src/app/App.tsx` (lazy route, `guarded("/my-records", ...)`). No backend, schema or OpenAPI change (export identical to the committed file). Tests: `AppNavigation.test.tsx`, `MyRecordsPage.test.tsx` (new), `App.test.tsx` (matrix and mock); e2e `clinical.pw.ts`, `responsive.pw.ts` (both `test.fail` removed), `profile.pw.ts` (patient menu lists "My records"). Records: TS-002 1.13, TS-012 1.9, RISK-007 1.24, ADD-018 1.6 (all `in_review`, approval cleared); PRB-119 and PRB-121 1.3 (Resolution filled, still `investigating`).

**AC 1.** Reproduction first (Node 20): `AppNavigation.test.tsx` 3 new cases failed (no "My records" button, no keyboard target, no spacer), `App.test.tsx` 2 failed (matrix without `/my-records`, no page mounted), `MyRecordsPage.test.tsx` failed to resolve the unit; on a started stack on the old code (Chromium) the PRB-119 spec and the open-menu spec at 375 and 768 px failed ("menu open: covered by another element: div \"Profile\""). After: all pass. The spec opens the entries from the menu, checks download (200) and opens the viewer ("rendered") on Chromium, Firefox, WebKit. Keyboard: the entry is a `ListItemButton` (role button, tab stop), reached with Tab and opened with Enter in a unit test.

**AC 2.** `routeRoles` equals the hand-written matrix (9 routes x 4 roles = 36 deep-link cases in `App.test.tsx`): DOCTOR, ADMIN, SYSADMIN are sent to `/profile` and the page is not mounted; `routeRoles.test.ts` (every `<Route>` guarded with its own path) passes unchanged. The server still decides access.

**AC 3.** The open-menu spec at 375 and 768 px: `inspect` of the drawer (no horizontal scroll, nothing covered or outside the viewport, no target under 24 px next to another), then every entry (Profile, Appointments, My records, Consent) is pressed within 3 s and its URL checked, on three engines (6 of 6). Desktop unchanged (3 skipped, the existing responsive cases pass). Built to the wording of SR-020 1.2 (AC 3: 24 by 24 CSS px, not clipped or covered), which is `in_review` awaiting the human's re-approval.

**Verification (Node 20.19.0 for the web).** `npm run lint`, `typecheck` clean; vitest 915 passed, 24 skipped (66 files); backend `pytest --cov=app --cov-fail-under=85` 1980 passed, 13 skipped, 96.04%; `modules/dicom_viewer/tests` 91 passed; `infra/tests` 189 OK; `check_image_pins.py` 0; `uv lock --check`, `ruff check`, `black --check` (325 unchanged), `mypy app` clean; OpenAPI export identical. Five specs on a freshly reset stack (own project, `caffeinate -dimsu`, `down -v` after): Chromium, Firefox, WebKit and `prb113`, 142 passed, 3 skipped (the desktop width of the menu case), 0 failed (the remaining `test.fail` are PRB-115, PRB-116, PRB-117, PRB-120, not this task). Prettier clean on the changed hunks.

**For QA / the human.** (1) `traceability-check` not run by the developer; run it on the ten records. (2) RISK-007, ADD-018, TS-002, TS-012 are `in_review`: QA re-approves the TS, the human the RISK and ADD. (3) The header keeps the menu button over its title (existing layout, not a control); not changed. (4) The temporary drawer spacer uses MUI `Toolbar`, which follows the app bar height per breakpoint (56 px phone, 64 px from 600 px); `main` still uses a fixed 64 px top margin (existing).

## QA review — round 1 (2026-12-14): CHANGES REQUESTED

The product change is correct: the route, the guard, the read-only view, the signed-in account's id and the drawer spacer. The blocker is the new end-to-end assertion for AC 1. It is not deterministic.

- **H-1 (HIGH) The PRB-119 spec reads the navigation before it has rendered.**
  - Location: `frontend/tests/e2e/clinical.pw.ts:111`, `expect(await navigationEntries(page)).toContain("My records")`, called straight after `signInThroughPage`.
  - Cause: `signInThroughPage` waits only until the URL leaves `/login`. `navigationEntries` (`helpers.ts:127`) is a one-shot `allInnerTexts()` that does not wait.
  - Evidence: on a freshly reset stack (five specs, four projects), Firefox failed after 477 ms with `Received array: []`. The failure's page snapshot shows "Profile, Appointments, My records, Consent" a moment later, so the product was right and the test read too early. The result was 141 expected and 1 unexpected, not the 142 of the developer notes.
  - Why it was not seen before: `profile.pw.ts:59-62` avoids the race by waiting for the landing heading first. The removed `test.fail` hid the same race in the old assertion.
  - Effect: AC 1 ("passes on three engines") is not reproducible.
  - Fix: wait for the entry before reading the list, for example `await expect(page.getByRole("navigation", { name: "navigation" }).getByRole("button", { name: "My records" })).toBeVisible();`, or wait for the landing heading as `profile.pw.ts` does. Then show stability with `--repeat-each` (for example 5) on the three engines for this test.
- **L-1 (LOW) TS-012 TC-012.7 contradicts itself.**
  - Location: `docs/design-outputs/tests-specifications/TS-012-usability-responsiveness-and-theming.md`, TC-012.7 procedure cell (a row edited by this task).
  - Issue: the cell still says "assumption, stated for the human: SR-020 AC 3 gives no size; ... an open question for an SR-020 change". The same cell now cites SR-020 1.2 and its 24 by 24 CSS px.
  - Fix: replace the assumption with a reference to SR-020 1.2 AC 3, `in_review`.

**Verified and not blocking (QA's own runs):**
- **Test-first on a HEAD copy** (`git archive`): the new web tests gave 5 failed and 54 passed. The new specs against the HEAD build on a fresh stack failed only on the two PRB cases: PRB-119 on 3 of 3 engines ("My records" absent), and the open menu on 6 of 6 ("menu open: covered by another element: div "Profile""). All other cases were as expected.
- **Authorization: direct API probe on the stack** with the patient's session.
  - The patient's own entries answered 200. Three other patients, the doctor's id and a random UUID answered 403.
  - `POST` of an entry and of an attachment on the patient's own record answered 403, and no entry was created. The doctor control answered 200.
  - `MyRecordsPage` takes the id only from `useMe` (the server's `/me`). There is no route parameter, query or state input.
  - `ClinicalEntriesPage` without the prop behaves as before: the doctor's tests and the route matrix pass.
- **Mutants: 10 of 11 killed.** The killed mutants are:
  - route open to DOCTOR
  - route param in place of `useMe`
  - spacer removed
  - nav entry missing
  - entry shown to DOCTOR
  - view as DOCTOR (write forms)
  - given id ignored
  - route unguarded
  - route guarded with the clinical-entries roles
  - label changed

  Survived: `patientId={me?.id}` without the null wait. It is equivalent in practice, because `RequireAuth` has already loaded `/me`.
- **PRB-121 geometry**: stubbed-API probe on the built dist, Chromium, Firefox and WebKit, at 375x812, 667x375, 812x375, 768x1024, 1024x768 and 1280x900.
  - The header is 57 px on the phone and 65 px from 600 px. The spacer is 56 or 64 px, and the first entry starts at 64 or 72 px.
  - `elementFromPoint` at the first entry's top hits "Profile" in every case.
  - Desktop is unchanged: the permanent drawer is at `top: 64`.
- **Developer observations, judged against SR-020 1.2 AC 3:**
  - (3) The menu button (8..52 px) lies over the "MedHub" title (16 px). The title is not an interactive control, so AC 3 is not broken. This is pre-existing.
  - (4) `main` has a fixed `mt: 64px`. On the phone it starts 7 px below the 57 px header. From 600 px it overlaps the 65 px header's last 1 px, which holds no control because of the 24 px padding. AC 3 is not broken.
- **Five specs on a fresh throwaway stack** (`caffeinate -dimsu`, own compose project, `down -v` after): 141 expected, 3 skipped, 1 unexpected (H-1). The other expected failures are only PRB-115, PRB-116, PRB-117 and PRB-120.
- **CI sets: all clean.**
  - Backend: `uv lock --check`, `ruff check`, `black --check` (325 unchanged) and `mypy app` all clean. The OpenAPI export is identical to the committed file. `pytest --cov=app --cov-fail-under=85`: 1980 passed, 13 skipped, 96.04%. `modules/dicom_viewer/tests`: 91 passed.
  - Infra: `infra/tests`: 189 OK. `check_image_pins.py`: 0.
  - Frontend (Node 20.19.0): lint 0, typecheck 0, vitest 915 passed and 24 skipped. Prettier is clean on the changed hunks; the two warnings, `AppNavigation.tsx:86` and `AppNavigation.test.tsx:46`, are on untouched HEAD lines.
- **`traceability-check`** (TASK-267, PRB-119, PRB-121, CR-012, TS-002, TS-012, RISK-007, ADD-018, SR-007, SR-020, SR-027): 0 errors, 150 warnings (W5 and W6 on records under review or obsolete).

**Records:**
- TS-002 1.13 is correct (TC-002.6, and TC-002.9 with 9 routes and 36 cases). It stays `in_review` until round 2.
- TS-012 1.9 stays `in_review` (L-1).
- RISK-007 1.24: the row is correct. Its "Verified by" cell is to be completed with passing TC-012.7 evidence at round 2. It stays `in_review` for the human.
- ADD-018 1.6 is correct and stays `in_review`.
- PRB-119 and PRB-121 1.3: the Resolutions are correct. Both stay `investigating` until approval.

## Developer notes (1.4, round 2)

- **H-1 fixed at the root.** `navigationEntries` (`frontend/tests/e2e/helpers.ts`) now waits for the first entry of the navigation landmark to be visible before reading the list, so every caller is safe. Its only other caller, `profile.pw.ts`, already waited for the heading and is unaffected (all four roles still equal their lists). `clinical.pw.ts` also waits explicitly for the "My records" button to be visible before the list check. Stability: the PRB-119 test with `--repeat-each 5` on Chromium, Firefox and WebKit on a freshly reset stack: 15 of 15 passed. The five specs on another freshly reset stack (own project, `caffeinate -dimsu`, `down -v` after): Chromium, Firefox, WebKit and `prb113`, 142 passed, 3 skipped, 0 failed.
- **L-1 fixed.** TS-012 TC-012.7: the "SR-020 AC 3 gives no size ... open question" assumption is replaced by a reference to SR-020 1.2 AC 3 (24 by 24 CSS px, `in_review`); history line added to TS-012 1.9 (still `in_review`).
- Rerun: `npm run lint`, `typecheck` clean; vitest all passed; Prettier clean on the changed files. No product code changed in this round.

## QA review — round 2 (2026-12-14): APPROVED

- **H-1 verified.** `navigationEntries` (`helpers.ts:127`) now waits for the first entry of the navigation landmark, and the PRB-119 spec waits for "My records" before it reads the list.
  - Deterministic check from a scratch copy of the specs: `/me` was held back 1.5 s after sign-in. With the new helper, every role got its full list: 12 of 12 across Chromium, Firefox and WebKit. With the previous helper, every role got `[]`: 12 of 12 failed.
  - The PRB-119 spec with `--repeat-each 5` on the three engines, on a freshly reset stack: 15 of 15 passed.
- **Is "first entry visible" enough?** For today's menus, yes.
  - The static entries are rendered together in one commit, once `me` is known: `AppNavigation` mounts only with `me`, and `useNavItems` filters `navConfig` synchronously. So when the first entry is visible, every static entry is there.
  - `profile.pw.ts` keeps its exact-list `toEqual(role.pages)`. A missing or extra entry still fails it, so the assertion keeps its meaning.
- **L-1 verified.** TS-012 TC-012.7 cites SR-020 1.2 AC 3 (`in_review`). The "gives no size" assumption is gone.
- **L-2 (LOW, not blocking).** Entries from a module `navItem` render later (after `useMyModules`, `AppNavigation.tsx:60`). No module declares one today.
  - Risk: if one is added, waiting for the first entry no longer means the list is complete. An absence check such as `not.toContain` could then pass on a partial list.
  - Fix: when a module `navItem` is first added, make the helper wait for the module query, or assert presence with a waiting locator.
- **Five specs on a freshly reset stack** (own compose project, `caffeinate -dimsu`, `down -v` after): Chromium, Firefox, WebKit and `prb113` gave 142 expected, 3 skipped, 0 unexpected. The only expected failures are PRB-115, PRB-116, PRB-117 and PRB-120.
- **Frontend (Node 20.19.0):** lint 0, typecheck 0 (covers `tests/`), vitest 915 passed and 24 skipped. Prettier passes on `helpers.ts` and `clinical.pw.ts`.
- **Product code:** unchanged since round 1 (identical to the round 1 mutation copy). The round 1 verification of the product change still stands.
- **`traceability-check`** (TASK-267, TS-012, PRB-119, PRB-121, RISK-007, 0 errors, 129 warnings. With TS-002, ADD-018, CR-012, SR-007, SR-020 and SR-027 added, 0 errors, 148 warnings. The warnings are W5 and W6, all on records under review or obsolete. The new W5s come from the approval itself: TASK-267 and TS-012 are approved while they link to SR-020 and RISK-007, which are `in_review`.
- **Record fix:** QA moved the 1.4 history line from the end of the file into the Version history. No wording was changed.

**Records:**
- TS-002 1.13 and TS-012 1.9: `approved`.
- PRB-119 and PRB-121 1.4: `resolved`, with QA's evidence in the Resolution.
- RISK-007 1.24: QA filled the "Verified by" cell. It stays `in_review` for the human.
- ADD-018 1.6 stays `in_review` for the human.
