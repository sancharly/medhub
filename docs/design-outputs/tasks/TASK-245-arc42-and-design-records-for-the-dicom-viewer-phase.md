---
id: "TASK-245"
type: task
title: "arc42 and design records for the DICOM viewer phase"
status: approved
version: "1.6"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-29"
links:
  - target: "SR-016"
    relation: implements
  - target: "SR-017"
    relation: implements
  - target: "SR-018"
    relation: implements
  - target: "ADD-021"
    relation: relates_to
  - target: "ADD-022"
    relation: relates_to
  - target: "ADD-026"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "records", "document-writer"]
---

# TASK-245 — arc42 and design records for the DICOM viewer phase

- **Role:** Document Writer (`arc42` skill), after TASK-100 to TASK-103, TASK-248, TASK-242, TASK-243 and
  TASK-247 are implemented, before TASK-246.
- **Implements:** SR-016, SR-017, SR-018 (documentation of the built design; class B §5.3, §5.4.1).
- **Why a separate task:** ADD-021 and ADD-022 describe the registry and the viewer units as not built
  (PRB-091, CR-008), and §12.2 plans a contract that ADR-0026 changes; they must describe what exists, as
  TASK-201, TASK-225 and TASK-238 did for earlier changes. Doing it once after the code avoids four
  approval cycles on the same records.
- **Depends on:** TASK-100, TASK-101, TASK-102, TASK-103, TASK-248, TASK-242, TASK-243, TASK-247.
- **Size:** S (records only).

## Steps

- **ADD-021** (approved 1.5 → 1.6, approval record removed, `in_review`): `U-FEM-Registry` and
  `U-FEM-NavGate` built (files, ADR-0026); `useMyModules` consumers; `relates_to` unchanged.
- **ADD-022** (approved 1.1 → 1.2, approval record removed): units built, the ADR-0025 decisions
  summarised by reference, the identity panel and series assembly; governing decisions add ADR-0025,
  ADR-0026; links `relates_to` → SOUP-038 to SOUP-043 and SOUP-045 to SOUP-047 (and SOUP-044 if TASK-102
  created it), RISK-001.
- arc42: `docs/design/05-building-blocks.md` (SI-FE-MODREG, SI-MOD-DICOM-FE units),
  `06-runtime-views.md` (open a study: action → gate → route → module endpoint → loader → viewport;
  series progressive load), `08-cross-cutting-concepts.md` (module contract, client allow-list, cache
  purge, worker/WASM assets, the SPA Content-Security-Policy of TASK-247 and where it is set),
  `12-interfaces.md` §12.2 (contract of ADR-0026, "Planned" removed).
- **ADD-026** (approved → next version, approval record removed, `in_review`): the SPA
  Content-Security-Policy and where it is set (TASK-247, CR-009).
- `docs/design/adr/README.md`: ADR-0025 and ADR-0026 status as decided at the Plan gate.
- `infra/DEPLOY.md`: the in-app viewer shows the nine transfer syntaxes of `transferSyntaxes.ts` (the
  five frame-path syntaxes plus JPEG Lossless .4.57 and .4.70, JPEG-LS Lossless .4.80, JPEG 2000 Lossless
  .4.90); lossy and other syntaxes are refused in-app and stay downloadable (operator information,
  mirrors CR-008 P-2).

## Verification

- Review against the code on the branch head; every file path named exists.
- `traceability-check` on ADD-021, ADD-022 and the SOUP records: 0 errors, every SOUP item has an
  inbound `relates_to` from ADD-022.

## Acceptance criteria

- [x] ADD-021, ADD-022 and arc42 05, 06, 08, 12 describe the built design; no "not built" statement left
      for units that exist.
- [x] ADD-022 links every viewer SOUP item.

## QA review, round 1 (2026-11-29): CHANGES REQUESTED

Checked against the code at 691fb75 plus the working tree. Most claims match the code: the purge (engine, image
cache, file and data set caches, metadata cache), the generation counter, the refusal table, the 4-in-flight
limit, the two decode workers, the CSP string (identical in `frontend/nginx.conf` and the three proxy locations),
the nine transfer syntaxes, the four codec entries plus `dicom-parser` in `optimizeDeps.include`, the shims, the
165 kB budget, the registry checks and the descriptor. The unit grouping covers every non-test file of
`frontend/src/modules/dicom-viewer/` (only `dicom-parser.d.ts` is unassigned) and follows ADR-0025 decision 9 and
ADR-0026; class B units only. Extending the edit to the two stale specification diagrams is in scope: section
6.4 and section 5 reference them and AC 1 forbids "planned" statements for built units.

- **QA-1 HIGH. The interface definition omits two interfaces the viewer consumes.** `docs/design/12-interfaces.md:168`
  says the viewer consumes `getDicomStudy` and `listAttachments`, "no other path". `useMedHubPatient.ts:45` also
  reads `useMe()` (`GET /me`), and `useMedHubPatient.ts:64-66` calls `apiClient.listPatients()` for a doctor.
  Fix: "The viewer takes the study only from `ApiClient.getDicomStudy` (...) (SR-017 AC 11). To name the MedHub
  patient it also reads `listAttachments` of the entry, `useMe()` and, for a doctor, `listPatients`."
- **QA-2 MEDIUM. The `.wasm` MIME type is described as inferred, but it was verified.** `docs/design/08-cross-cutting-concepts.md:118`
  and `infra/DEPLOY.md:283`. TASK-102 checked `application/wasm` in the image's `mime.types` (implementation notes,
  and the QA round 1 Docker build of the frontend image). TASK-247 checked it through the proxy with curl (the
  developer's header check, "a `.wasm` asset answers `application/wasm`"; the QA round 1 scratch proxy with the
  real configs; the round 2 evidence still holds because the configs did not change). Fix: replace
  "inferred ... confirm on the started stack, TASK-246" with "verified: in the image's `mime.types` (TASK-102) and
  through the proxy with curl (TASK-247 implementation and QA rounds 1 and 2)". TASK-246 remains the
  browser check.
- **QA-3 MEDIUM. The Node version for the real-loader tests is wrong.** `08-cross-cutting-concepts.md:116` says
  they run "on Node 22.13 or later only". Every `cornerstone.real*.test.ts` has `describe.skipIf(nodeMajor < 24)`,
  so they are skipped on Node 22. Fix: "run only on Node 24 or later (the packages need 22.13; the Node 20 run skips
  them)". The ADR-0025 note (2026-11-27, QA-R2-5) has the same imprecision. Leave the ADR as it is and mention it
  in the README line or in TASK-246.
- **QA-4 LOW. `ModuleGate` is credited with filtering actions and nav items.** `08-cross-cutting-concepts.md:114`.
  `ModuleGate` wraps routes only; `AttachmentItem` and `AppNavigation` filter actions and nav items by the same
  `useMyModules()` list. Fix: "`ModuleGate` mounts a module route, and `AttachmentItem` and `AppNavigation` show an
  action or a nav item, only when ...".
- **QA-5 LOW. The Referrer-Policy and the hidden copy are not as stated.** In `ADD-026` line 110, the activation
  location sends `Referrer-Policy: no-referrer`, not the SPA value. In `08-cross-cutting-concepts.md:119` and the
  ADD-026 unit, `@upload_too_large` has no upstream, so there is no copy to hide there. Fix: name the activation
  page's `no-referrer` in ADD-026 and limit "upstream copy hidden" to `location /` and the activation location.
- **QA-6 LOW. Diagram colours do not follow the house style.** `06-runtime-views.md:48-49`, `:93` and
  `diagram-seq-dicom-view.puml:12-13`. Cornerstone3D is a third-party library (SOUP), so it should be
  `#lightgray`, not `#lightgreen`. The API is part of the system but is coloured `#lightblue`, while the
  other in-system participants have no colour. Fix: `CS #lightgray` and no colour on `API`, or
  `#lightblue` on every in-house participant as the older diagrams do. Use one convention in both diagrams.
- **QA-7 LOW. ADD-022 does not list RISK-002 among its risks.** `ADD-022` line 61 ties `U-DICOMFE-Identity` to
  RISK-002, but the risk relevance section (line 97) and the `links` do not mention it. Fix: add
  `relates_to RISK-002` and name it in "Risk relevance".
- **QA-8 LOW. The wrong risk is cited for lossy refusal.** `06-runtime-views.md:139` cites RISK-007 for "a lossy
  study is refused in-app". The allow-list is a RISK-003 control (RISK-003 control table, client allow-list
  row). Fix: "(RISK-003; Download kept, RISK-007)".
- **QA-9 LOW. The import rule names the wrong path.** `08-cross-cutting-concepts.md:113` says "Core imports
  `modules/registry`". `AttachmentItem` and `AppNavigation` import the `modules` barrel (`../../modules`), and
  `App.tsx` imports `modules/ModuleRoutes`. Fix: "Core imports the `modules` barrel and `ModuleRoutes`, never a
  module folder".
- **QA-10 LOW. There is a double blank line** in `docs/design/05-building-blocks.md:172` (markdownlint MD012,
  new in this diff). Fix: remove one of the two blank lines.

Observations (no finding): section 6.4.1 embeds the same diagram as `diagram-seq-dicom-view.puml` and says so.
Keep the two equal; today they differ only in the title and one blank line. The records point to arc42 and do not
copy it. Traceability: 0 errors.

Verification run (round 1):

- `plantuml -checkonly` on both specification diagrams and the five blocks of `06-runtime-views.md`: exit 0.
- `uv run --with pyyaml python <scratchpad>/trace.py docs TASK-245,ADD-021,ADD-022,ADD-026,SOUP-038..043,045..047`:
  0 errors, 48 W5 warnings (approved TASKs linking to the `in_review` ADDs, the draft RISKs and SR-017, which is
  expected until the human approves). Every SOUP-038 to SOUP-047 that exists (044 was not created) has an inbound
  `relates_to` from ADD-022 and from RISK-003. Each ADD `implements` at least one SR.
- `npx markdownlint-cli2` (Node 20.19.0, default rules; the repo has no markdownlint config) on the 10 changed
  `.md` files compared with their HEAD versions: new MD012 ×1 (QA-10). MD013 grew from 1063 to 1121 and MD060
  from 146 to 154, both repo-wide patterns that no project rule covers. `.editorconfig`: no trailing whitespace,
  final newlines present.
- `uv run --with pytest python -m pytest -q infra/tests/test_spa_csp.py`: 11 passed, 5 subtests.
- `npx vitest run src/modules/dicom-viewer/devPrebundle.test.ts src/modules/composition.test.ts` (Node 24.22.2):
  12 passed.

## QA review, round 2 (2026-11-29): APPROVED

All ten round 1 findings are fixed, and each fix was checked against the code:

- QA-1: `12-interfaces.md:168` now says the study comes only from `getDicomStudy`, and names `listAttachments`,
  `useMe()` and `listPatients` (doctor) for the patient. This matches `useMedHubPatient.ts`.
- QA-2: section 8.16 and `infra/DEPLOY.md:283` now cite the TASK-102 and TASK-247 checks.
- QA-3: section 8.16 says Node 24 (`skipIf(nodeMajor < 24)`), and the ADR README says to read 24 for the QA-R2-5
  note. The ADR itself is unedited.
- QA-4 to QA-10 are fixed: the `ModuleGate` scope; the header locations in ADD-026 and section 8.16; Cornerstone
  `#lightgray` with in-system participants uncoloured in both sequence diagrams; `relates_to` RISK-002; RISK-003
  for lossy refusal; the import wording (barrel plus `ModuleRoutes`); the extra blank line in section 5.

Carried LOWs (not blocking; for the human's review of the ADDs, or for TASK-246):

- **QA-R2-1 LOW.** In `ADD-022` line 99 the risk list is missing a comma: "fail closed) RISK-001 (...)". Fix: "fail
  closed), RISK-001 (...)".
- **QA-R2-2 LOW.** `06-runtime-views.md:139` calls the lossy refusal "no lossy image without an indicator". The
  viewer shows no lossy image at all, and RISK-003 has no such "indicator" wording. Fix: "(a RISK-003 control: a
  lossy object is never shown as if it were the acquired image)".

Verification run (round 2):

- `plantuml -checkonly` on both specification diagrams and the five blocks of `06-runtime-views.md`: exit 0. The
  section 6.4.1 block equals `diagram-seq-dicom-view.puml` apart from the title.
- `trace.py docs TASK-245,ADD-021,ADD-022,ADD-026,SOUP-038..043,045..047`: 0 errors and 48 warnings. The warnings
  are W5 for approved TASKs that link to `in_review` or draft records, plus one pre-existing W6 (CR-008 links the
  obsolete ADD-004, reached through the new RISK-002 link).
- `npx markdownlint-cli2` (Node 20.19.0) on the 10 changed `.md` files, compared with HEAD: no new rule hits apart
  from repo-wide MD013 line length. MD012 is gone, MD032 dropped from 27 to 25 and MD060 from 146 to 144. No
  added line has trailing whitespace.

## Version history

- 1.0 (2026-11-27) — Draft (viewer phase Plan stage, Software Architect role).
- 1.1 (2026-11-27) — Plan-stage decisions: SOUP-045 to SOUP-047 definite (H-2 (b)); TASK-247 (SPA CSP,
  H-4) a dependency and an §8 topic; DEPLOY.md lists the nine in-app syntaxes. Stays `draft`.
- 1.2 (2026-11-28) — TASK-248 (PRB-100, CR-011: the viewer under the dev server) added to the
  dependencies, in phase order after TASK-103 (Software Architect role). Stays `draft`.
- 1.3 (2026-11-29) — Implemented (Document Writer role): ADD-021 1.6, ADD-022 1.2 and ADD-026 1.8 (`in_review`, approval records removed); arc42 05, 06 (6.4.1 to 6.4.4), 08 (new 8.16 and a pointer in 8.3, 8.7) and 12.2; the ADR README; `infra/DEPLOY.md`; the two PlantUML specification diagrams of the viewer and the building blocks. `ADD-026` linked `relates_to` (its CSP unit). `in_review`.
- 1.4 (2026-11-29) — QA review round 1 (QA Engineer role): CHANGES REQUESTED (QA-1 HIGH; QA-2, QA-3 MEDIUM; QA-4 to QA-10 LOW). `in_review` → `draft`.
- 1.5 (2026-11-29) — Round 2 (Document Writer role): QA-1 to QA-10 fixed in the files QA named; ADD-021, ADD-022 and ADD-026 extend their current history (no new version). `in_review`.
- 1.6 (2026-11-29) — QA review round 2 (QA Engineer role): APPROVED; acceptance criteria ticked; QA-R2-1 and QA-R2-2 (LOW) carried. `in_review` → `approved`. ADD-021, ADD-022 and ADD-026 stay `in_review` for the human.
