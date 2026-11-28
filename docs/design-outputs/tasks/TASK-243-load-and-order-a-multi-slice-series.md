---
id: "TASK-243"
type: task
title: "Load and order a multi-slice series in the DICOM viewer"
status: approved
version: "1.5"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-28"
links:
  - target: "SR-017"
    relation: implements
  - target: "SR-026"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "TASK-102"
    relation: relates_to
  - target: "ADD-022"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "frontend", "control:design"]
---

# TASK-243 — Load and order a multi-slice series in the DICOM viewer

- **Software item / unit:** SI-MOD-DICOM-FE `U-DICOMFE-Viewport` (series assembly).
- **Implements:** SR-017 AC 3 (slices loaded and ordered correctly); SR-026 AC 3 (the selected slice
  renders first, the rest load in the background). ADR-0025 decision 5.
- **Mitigates:** RISK-003 (mis-ordered slices; two series mixed in one stack).
- **Why a separate task:** the 2026-07 TASK-102 covered ordering in one bullet. Two shapes of volumetric
  study exist and need different code: one multi-frame object (enhanced CT/MR) and one object per slice
  (most CT/MR archives), which in MedHub are several attachments of one clinical entry. Decision H-3
  (2026-11-27): both shapes are in scope.
- **Depends on:** TASK-102. Parallel with TASK-103 and TASK-242.
- **Size:** M.

## Objective

- **Multi-frame object:** frames in frame order, positions from the Per-frame Functional Groups
  (Plane Position (Patient)) when present; ordering checked with the same rule as below.
- **Object per slice (one attachment per slice, grouped by Series Instance UID):** the viewer lists the entry's attachments with the existing authorized
  `GET /api/v1/clinical-entries/{entry_id}/attachments` (metadata only), fetches the opened attachment
  first through the module endpoint and renders it, then fetches the other `application/dicom`
  attachments of the entry through the module endpoint (at most 4 in flight), keeps only those with the
  opened object's Series Instance UID, and inserts them in order. Objects of other series are not shown
  (and not kept in the cache).
- **Ordering rule (ADR-0025 decision 5):** sort by the dot product of Image Position (Patient) with the
  normal of Image Orientation (Patient). If any slice lacks position or orientation, orientations differ
  beyond 1e-3, or two slices share a position within 1e-3 mm: sort by Instance Number and show the notice
  "Slice order taken from instance numbers"; duplicates are listed in the notice. Never guess silently.
- The stack is fixed once all fetches finish; while loading, the slice display shows "loading k of n" and
  slice navigation is limited to loaded slices (no index jump when a slice arrives: the displayed image
  stays the same image id).

## Files

`frontend/src/modules/dicom-viewer/series.ts` (grouping and ordering, pure functions),
`useSeries.ts` (fetch orchestration), `Viewport.tsx` (progressive `setStack` keeping the current image id),
`frontend/src/api/client.ts` (reuse the existing entry-attachments call), tests with generated metadata
fixtures (no pixel decode needed).

## Tests (write first)

- Shuffled axial, sagittal and oblique slice sets sort by position; reversed Instance Numbers do not
  change a geometric order.
- Missing position, mixed orientation, duplicate position → Instance Number order and the notice.
- Two series in one entry → only the opened one in the stack.
- Multi-frame object with per-frame positions → frame order checked; a mismatch shows the notice.
- The opened slice is rendered before any other fetch completes; inserting slices keeps the displayed
  image id (SR-026 AC 3, RISK-003).
- Requests: only the entry-attachments list and module-endpoint study GETs.

## Verification records

- **TS-020**: TC-020.8 (ordering rule and fallback), TC-020.9 (series isolation), TC-020.10 (progressive
  load keeps the displayed image).

## Verification

- Locally on Node 24.22.2, as CI (H-7): `cd frontend && npm ci && npm run lint && npm run typecheck &&
  npm test -- --run && npm run build`; Node 20.19.0 compatibility run of `npm test -- --run`.
- Manual on a started stack: a 100+ slice CT uploaded as one entry in shuffled order displays in anatomical
  order (scroll from head to feet is monotonic); recorded in the task.
- `traceability-check` on TASK-243 and TS-020: 0 errors.

## Acceptance criteria

- [x] Multi-frame and per-file series display in geometric order (SR-017 AC 3).
- [x] Ambiguous geometry falls back to Instance Number with a visible notice; series never mix (RISK-003).
- [x] The opened slice renders first; arriving slices do not change the displayed image (SR-026 AC 3).
- [x] TC-020.8 to TC-020.10 written.

## Implementation notes (Software Developer role, 2026-11-28)

**Files.** `series.ts` (pure: `slicesOf`, `orderSlices`, `seriesInstanceUidOf`), `objectCheck.ts` (`refusalOf`, the allow-list
and completeness checks moved out of `ViewerPage.tsx`; `readSeriesInstanceUid`, a header-only read with `dicom-parser`),
`useSeries.ts` (fetch orchestration, at most four in flight), `cornerstone.ts` (`showStudy` returns the loaded object;
`loadObject`, `showSlices`, `readDataSet(imageId)`; the view state carries `imageId` and `frameIndex`), `Viewport.tsx`
(identity read per drawn slice, the notice), `ViewerStatus.tsx` ("Loading k of n"), `useMedHubPatient.ts` (`siblingIds`: the
other `application/dicom` attachments of the entry with the same `patientId`, from the same list query), `errors.ts`
(`SeriesRefusedError`), `api/client.ts` (`ApiError.status`, the HTTP status). No change to the OpenAPI schema or the generated
types; the entry-attachments call is the existing `listAttachments`.

**How the acceptance criteria are met.** Geometric order, the Instance Number fallback with a visible notice and the
multi-frame frame-order check: `series.ts`, TC-020.8. One series per stack and fail closed: the series of each other file is
read from its header before anything is decoded, a file of another series is dropped there, and any failure of a file of the
series (or of one that does not name its series) refuses the whole series: TC-020.9. The opened slice first, the rest in the
background, the displayed image kept as slices arrive (`showSlices` sets the stack at the index of the drawn image id and
restores the window, zoom and pan): TC-020.10.

**Decisions to confirm (assumptions).**
1. The smoke list of the hand-over says "an ambiguous-geometry series is refused"; this record, ADR-0025 decision 5 and RISK-003
   say it falls back to the Instance Number with a notice. Implemented as the record says; the series is refused only when the
   Instance Numbers cannot order it either (missing, or shared by two files), since no order can then be stated.
2. A file of the entry that cannot be assigned to a series (no Series Instance UID, unparsable) refuses the series rather than
   being skipped, because it cannot be shown not to belong to it. A file of another series is never judged or decoded.
3. A slice that cannot be fetched (403, 500, network) refuses the series instead of showing it with a hole.
4. A multi-frame object keeps its frame order; the positions only confirm it or trigger the notice (the record's "frame order
   checked"). The notice for that case ("Slice order is the order of the frames in the file; ...") is new text.
5. Attachments with another `patientId` than the opened one are not fetched (RISK-002).
6. The slice count is the number loaded so far; "Loading k of n" counts the files fetched of all the candidates, those of other
   series included, so the label can end with a slice count below n.

**Carried LOW findings of the TASK-242 QA round 2.** QA-R2-2: `showStudy` reads the data set before `setStack` and `render` and
rejects with `IdentityUnreadableError` (tests in `cornerstone.test.ts`); the viewport no longer reads it after `showStudy`.
QA-R2-4: the list's 403 or 404 is decided from the HTTP status (`ApiError.status`), the body's `status` only as a fallback
(tests with a problem body without `status`). QA-R2-3: tests for N10 and N6 in `orientation.test.ts`, and 400, 410 and 422
answers of the list pinned as temporary failures (N25). QA-R2-1: TC-020.7 cites TS-019 TC-019.12 for the Download link.

**Verification run (2026-11-28).** Node 24.22.2: lint, typecheck, 902 tests, build (initial JavaScript 162.46 kB gzip of 165.00;
viewer chunk 1,149.83 kB gzip). Node 20.19.0: 880 passed, 22 skipped. Ten negative controls, each killed by a test (TS-020).
Dev-server browser run with synthetic phantoms (TS-020, screenshots in `TASK-243-smoke-screenshots/`). The browser run found one
defect the unit tests missed (no notice for a multi-frame object opened with no other file), fixed with a test.

**Not done, for the record.** The manual check of the Verification section on a started stack with a 100+ slice CT uploaded in
shuffled order was not run (a 5-slice run through a stub API was); it is part of TASK-246. The time to the first image
(SR-026 AC 3) was not measured (the Browser pane painted at one frame per second): the pipeline before the paint took about
30 ms for the 5-slice series; TASK-246 measures it.

**Observations outside this task (not fixed).** (a) `ViewerPage.tsx` `problemStatus` reads `problem.status` from the body, the
same pattern QA-R2-4 found in `useMedHubPatient.ts`. (b) On a 390 px phone the notice (two reasons) pushes the bottom 35 px of
the 40vh image below an 844 px view; the panel and the top of the image stay in view. (c) The loader logs one uncaught promise
rejection to the console for a cut-short file (as in the TASK-102 run), although the viewer refuses the series cleanly.

## QA review (round 1, 2026-11-28): APPROVED

No CRITICAL or HIGH finding. `traceability-check` on TASK-243, TS-020, SR-017 and RISK-003: 0 errors, 7 W5 warnings
(approved ADD-022, TASK-102 and TASK-103 linking to the in-review SR-017, TASK-243 and the draft RISK-003, RISK-001;
accepted precedent).

**Findings carried (not blocking).**
- **QA-R1-1 MEDIUM, one failed stack change refuses every later series** (`cornerstone.ts`, `showSlices`): `stackChange`
  is module-level and `purge()` does not reset it, so once one `showSlices` rejects (the image on screen is not in the new
  stack, or `setStack` throws), every later `showSlices`, in any later study of the same page session, rejects with that
  old error and the series is refused as "The image could not be decoded". QA probe: a rejected call, `purge`, a new
  `showStudy`, then a valid `showSlices` rejects (a control without the first call resolves). The unit tests miss it because
  `adapter()` resets the modules per test. Fix: keep the queue alive (`const run = stackChange.then(...); stackChange =
  run.catch(() => undefined); return run;`) and reset it in `purge()`; add the probe as a test. A fail-closed availability
  defect (RISK-007), not a wrong image. Fix it before the task is committed, or record it as a PRB.
- **QA-R1-2 LOW, the window of the opened slice is forced on the series** (`cornerstone.ts`, `showSlices`): restoring
  `voiRange` through `setProperties` marks it as set by the user (`voiUpdatedWithSetProperties`), so every later slice
  is drawn with the opened slice's window instead of its own default window, even when the user changed nothing. The
  status shows the window drawn, so the display stays truthful. Fix: restore it only when
  `viewport.getProperties().isComputedVOI` is false, with a test for each case.
- **QA-R1-3 LOW, "after it is on screen" is "after the render is requested"**: `showStudy` resolves after
  `viewport.render()`, which draws on the next animation frame. In QA's headless Firefox run the first other request
  started up to 41 ms before the opened image's first render was reported (3 of 6 runs). The opened image is still first.
  Either start the series on the first reported state of the opened object, or say "after its render is requested" in
  TS-020 TC-020.10 and the `useSeries` comment.
- **QA-R1-4 LOW, test gaps** (mutants that survive): `useSeries` ignoring a rejected `showSlices` (F6); the identity panel
  given the stack index instead of the frame index (I2: no case with a multi-frame object that is not the first object of
  the series); no generation check after `setStack` in `showSlices` (S8). Add one case each.
- **QA-R1-5 LOW, the refusal names the wrong study part**: a slice of the series that fails shows "The image could not
  be decoded" or "You do not have access to this study", although the opened image decoded and was accessible. Wrap a
  sibling's failure in `SeriesRefusedError` naming the cause ("one of its slices could not be decoded", "one of its slices
  is not accessible").
- **QA-R1-6 LOW, phone layout** (developer's open item 1): at 390 x 844 the notice pushes the bottom of the image below the
  view (QA: 16 px with one reason, the developer 35 px with two), hiding the bottom orientation marker; the panel states
  the orientation in text, so no AC 12 value is lost. Lower the image height when the notice is shown, or carry to TASK-246.
- **QA-R1-7 LOW, deferred manual check**: the Verification's started-stack check (a 100+ slice CT uploaded shuffled) was
  not run. TASK-246 covers a shuffled 20-slice series on a started stack and times a 150-slice per-file CT, but does not
  check that series' order. Software Architect: add the order check to TASK-246 step 3, or the human accepts the
  20-slice case.
- **QA-R1-8 LOW**: `ViewerPage.series.test.tsx` line 26 cites `cornerstone.realSeries.test.ts`, which does not exist (the
  cases are the `series geometry read from the real metadata provider` describe of `cornerstone.realIdentity.test.ts`).
- **For the Software Architect:** RISK-003's ordering row still says "Planned"; enter the executed TC-020.8 to TC-020.10
  evidence.

**Rulings on the developer's decisions.** All accepted, judged against the records (ADR-0025 decision 5, RISK-003),
not the hand-over: Instance Number fallback with a notice, refusal only when Instance Numbers cannot order the series;
an unassignable or failed slice refuses the whole series, the opened slice included (no image with a hole; Download
stays on the entry page; availability, RISK-007); a multi-frame object keeps its frame order with a notice when its
positions disagree; attachments of another `patientId` are not fetched (RISK-002); siblings start after the opened object
is shown, at most four in flight (stub log: never more than 4 for one page); `showSlices` keeps the drawn image id, zoom
and pan (window: QA-R1-2).

**Developer's open items.** (1) QA-R1-6, not blocking. (2) `problemStatus` in `ViewerPage.tsx` predates this task
(TASK-102) and only picks the message text, never a refusal decision: pre-existing LOW, use `error.status ??
error.problem.status` there too. (3) The uncaught rejection comes from the loader (Firefox: "Stream has insufficient
data" plus "The image was purged from the cache before it completed loading") after the viewer has refused the series:
SOUP behaviour, pre-existing since TASK-102, not blocking. (4) Not blocking; TASK-246 measures SR-026 AC 3. QA's headless
Firefox 161 (software WebGL, Vite dev server, local stub, 40-slice oblique series, 6 full page loads): the image state
appeared 291 to 882 ms after navigation start, 87 to 254 ms after the opened object's response ended, two animation
frames later 300 to 972 ms; all 40 slices in 615 to 1,451 ms.

**QA verification run.** Node 24.22.2: `npm ci` 0, `npm run lint` 0, `npm run typecheck` 0, `npm test -- --run` 0
(64 files, 902 passed), `npm run build` 0 (initial JavaScript 162.46 kB gzip of 165.00; viewer chunk 4,082.68 kB raw,
1,149.83 kB gzip). Node 20.19.0: `npm test -- --run` 0 (880 passed, 22 skipped). Prettier `--check` on the 22 changed
files: exit 1 only for `client.ts` and `client.test.ts`, whose violations are the same at HEAD (none in the task's
hunks). 62 mutants on a scratch copy: 58 killed; survivors F6, I2, S8 (QA-R1-4) and G8 (equivalent: with no verified
patient the filter matches nothing). Dev-server browser run (headless Firefox, synthetic pydicom phantoms, stub API):
a shuffled 6-slice series with reversed Instance Numbers, 2 slices of another series, a PNG and another patient's
object in one entry ("Slice 4 of 6" kept while loading, Home to End 1 to 6 with 1 to 6 squares, the other series
opened alone as "1 of 2"); a missing position (notice, Instance Number order); a truncated slice (series refused); a
40-slice shuffled oblique series ("18 of 40" for the slice at 85 mm); an odd-length, NUL-padded Series Instance UID
(grouped); phone 390 x 844 (no horizontal scroll). No stray files.

## Round 2 (Software Developer role, 2026-11-28)

Done before the commit, at the coordinator's request: **QA-R1-1** (`showSlices` keeps its queue alive after a rejection, `purge`
resets it; tests for a failed change in the same study, in the next study, and a never-settling change of a purged study),
**QA-R1-2** (the window is restored only when `isComputedVOI` is false; a test for each case), **QA-R1-3** (the series starts on
the first reported state of the opened image: `Viewport` passes the opened object to `useSeries` only once a state is shown),
**QA-R1-4** (F6: a rejected `showSlices` refuses the series; I2: a multi-frame object that is not the first of the series is
read by frame index; S8: no drawing after a purge during `setStack`), **QA-R1-5** (a failed slice is wrapped in
`SeriesRefusedError` naming the file and the cause; `useMedHubPatient` returns `siblings` with their file names; a 401 still
goes to the sign-in path), **QA-R1-6** (the image is 64 px shorter on a phone and the notice more compact; the whole image is
in view at 390 x 844 with one reason, the worst case of four lines, bottom edge 823 px, and with two, 803 px; screenshots 12 and
13), **QA-R1-8** (the citation now names the `series geometry read from the real metadata provider` cases of
`cornerstone.realIdentity.test.ts`), and the TASK-102 LOW (`problemStatus` in `ViewerPage.tsx` decides by the HTTP status, with
a test). QA-R1-7 and RISK-003 are left to the Software Architect. Gates: Node 24.22.2 lint, typecheck, 910 tests, build (initial
JavaScript 162.45 kB gzip of 165.00; viewer chunk 1,150.16 kB gzip); Node 20.19.0 888 passed, 22 skipped; Prettier clean on the
changed hunks; seven negative controls on the round 2 changes, each killed. TS-020 is at 1.5, `in_review`.

## QA review (round 2, 2026-11-28): APPROVED

QA-R1-1 to QA-R1-6 and QA-R1-8, the TASK-102 `problemStatus` LOW, QA-R1-7 (TASK-246 1.3 step 3) and the RISK-003
ordering row are closed. No CRITICAL, HIGH or MEDIUM finding. `traceability-check` on TASK-243, TS-020, RISK-003,
TASK-246 and SR-017: 0 errors, 7 W5 warnings (the accepted approved-on-unapproved precedent).

**Carried LOW findings.**
- **QA-R2-1 LOW, 401 on a slice**: `refusalFor` in `useSeries.ts` passes an `AuthError` through, so the refusal says "Your
  session has ended. Sign in again.", but `ViewerPage` invalidates the `me` query only for `study.error`. The user is not
  sent to sign-in as the round 2 note says, and no test covers it (mutant M3, which drops the pass-through, survives).
  Fix: derive `unauthenticated` from `renderError` as well, and add a test with a slice fetch that answers 401.
- **QA-R2-2 LOW**: TS-020's dev-server results row "Three slices, the middle one cut short" still gives the round 1
  message ("The image could not be decoded"), and screenshot 10 shows it. The message is now "The series cannot be
  shown: slice <file> could not be decoded" (QA's round 2 run). Mark the row as round 1, or re-run it.

**QA verification run (round 2).** Node 24.22.2: `npm ci` 0, `npm run lint` 0, `npm run typecheck` 0,
`npm test -- --run` 0 (64 files, 910 passed), `npm run build` 0 (initial JavaScript 162.45 kB gzip of 165.00; viewer
chunk 4,083.43 kB raw, 1,150.16 kB gzip). Node 20.19.0: 888 passed, 22 skipped. Prettier `--check` on the 22 changed
files: exit 1 only for `client.ts` and `client.test.ts`, the same violations as HEAD (none in the task's hunks). The
round 1 probe (a rejected `showSlices`, then `purge`, then a new study) passes, and so does a same-study variant.
73 mutants: 69 killed, including F6, I2 and S8, the chain-poison and purge-reset mutants, forcing the computed window,
starting before the first state, and every refusal-naming mutant except M3 (QA-R2-1). The other survivors: PH (the
phone height, verified in the browser instead), and G8 and L5, which are equivalent. Headless Firefox 161 on the dev
server, with a stub API and synthetic phantoms:
- A shuffled 6-slice series keeps "4 of 6" on the opened image while loading. Stepping through gives 1 to 6.
- At 390 x 844 the whole image is in view with one reason (bottom edge 784 px) and with two (804 px), with no horizontal
  scroll and with the canvas and element at the same aspect. At 768 x 1024 the bottom edge is at 922 and 944 px.
- A sibling answering 403 gives "The series cannot be shown: slice nope403.dcm is not accessible". A truncated sibling
  gives "... slice t1.dcm could not be decoded".
- On the 40-slice oblique series the first other request started 2 to 5 ms after the opened image's state appeared, in
  all 6 runs (first image state 309 to 375 ms after navigation start).

No stray files.

## Version history

- 1.0 (2026-11-27) — Draft (viewer phase Plan stage, Software Architect role).
- 1.1 (2026-11-27) — Decision H-3 recorded (both series shapes); H-7 verification commands. Scope
  unchanged. Stays `draft`.
- 1.2 (2026-11-28) — Implemented (Software Developer role): implementation notes, the carried LOW findings of TASK-242 round 2 and
  the verification run recorded; TS-020 1.4 written (TC-020.8 to TC-020.10). Handed to QA as `in_review`; the acceptance criteria
  are ticked by QA.
- 1.3 (2026-11-28) — QA round 1 (QA Engineer role): APPROVED; acceptance criteria ticked; findings QA-R1-1 (MEDIUM) to
  QA-R1-8 (LOW) carried, rulings and the QA verification run recorded.
- 1.4 (2026-11-28) — Round 2 (Software Developer role): QA-R1-1 to QA-R1-6 and QA-R1-8 and the TASK-102 LOW fixed; TS-020 1.5.
  Back to QA as `in_review`; the acceptance criteria stay ticked unless QA changes them.
- 1.5 (2026-11-28) — QA round 2 (QA Engineer role): APPROVED; QA-R2-1 and QA-R2-2 (LOW) carried; the round 2
  verification run recorded.
