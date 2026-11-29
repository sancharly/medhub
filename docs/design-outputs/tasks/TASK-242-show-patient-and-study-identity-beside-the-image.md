---
id: "TASK-242"
type: task
title: "Show patient and study identity beside the DICOM image"
status: approved
version: "1.7"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-28"
links:
  - target: "SR-017"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "RISK-002"
    relation: mitigates
  - target: "TASK-102"
    relation: relates_to
  - target: "ADD-022"
    relation: relates_to
  - target: "TASK-103"
    relation: relates_to
  - target: "TASK-248"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "frontend", "control:information"]
---

# TASK-242 — Show patient and study identity beside the DICOM image

- **Software item / unit:** SI-MOD-DICOM-FE `U-DICOMFE-Viewport` (identity panel).
- **Implements:** SR-017 AC 12 (identity of the displayed object beside the image, "not in file" for
  absent values, the MedHub patient labelled distinctly next to it, nothing of a previous study shown;
  SR-017 1.8, decision H-1 of 2026-11-27). This is the RISK-003 information-for-safety control
  "Metadata (patient, study, series) displayed alongside the image so a mismatch is visible".
- **Mitigates:** RISK-003 (wrong study displayed is visible to the clinician), RISK-002 (an attachment
  under the wrong patient becomes visible at viewing time, through the DICOM patient shown next to the
  MedHub patient).
- **Why a separate task:** this is the information-for-safety control the issue asks to verify ("patient/
  study identity shown next to the image"); it has its own acceptance and tests and must not be lost
  inside the TASK-102 rendering work.
- **Also implements:** the patient-aware "Back to the entry" (QA-R1-8 of TASK-102), adopted as scope by
  the human on 2026-11-28 (see "Back to the entry" below). It is part of the refusal of SR-017 AC 5
  (frontend half, TC-020.3) and uses the same server-derived `patientId` as the MedHub patient.
- **Depends on:** TASK-102, TASK-103 and TASK-248, in this phase order: TASK-103 (viewer page and
  controls) → TASK-248 (viewer loads under the dev server, PRB-100) → TASK-242. TASK-103 and this task
  both change `ViewerPage.tsx`, and the manual check below runs under `npm run dev` as well as on a
  started stack, which needs TASK-248. Parallel with TASK-243.
- **Size:** M (identity panel, MedHub-patient hook and the back link; existing calls only).

## Objective

A panel always visible next to (not over) the image, in the same view, with no user action. Exactly the
SR-017 AC 12 values, each labelled with its name, read from the displayed object's own data set through
the Cornerstone metadata provider (the adapter), never from MedHub records or a default:

- Patient's Name (0010,0010), Patient ID (0010,0020) and Patient's Birth Date (0010,0030) (a valid DA
  value shown as YYYY-MM-DD, any other value shown as stored; no age computed).
- Study Date (0008,0020) and Study Description (0008,1030).
- Series Number (0020,0011) and Series Description (0008,103E).
- Laterality: Image Laterality (0020,0062), else Laterality (0020,0060).
- Patient-orientation markers on the image edges, derived from Image Orientation (Patient) (0020,0037),
  or from Patient Orientation (0020,0020) when the object has no (0020,0037).
- A value absent from or empty in the object shows "not in file", never blank, and never a value from
  another object, the MedHub record or a default.

**MedHub patient (AC 12, labelled distinctly, e.g. "MedHub patient"):** the name of the MedHub patient
whose clinical entry holds the attachment, shown next to the DICOM values so a mismatch is visible. It is
taken from server data only, never from the URL or router state (a wrong URL must not produce a false
match):

1. `patientId` of the opened attachment from `GET /api/v1/clinical-entries/{entryId}/attachments`
   (`AttachmentResponse.patientId`, server-derived; TASK-243 already calls this list). If the opened
   `attachmentId` is not in the list, the viewer refuses to display (no image) rather than show an
   unverified pairing.
2. The name: for a `PATIENT` user, `GET /api/v1/me` (`firstName`, `surname`) when `me.id` equals that
   `patientId`; for a `DOCTOR`, the matching `PatientSummaryResponse` from
   `GET /api/v1/clinical-entries/patients` (consented patients).
3. Not resolvable (no match, request failed, another role) → "MedHub patient: unknown", never a guess.
   If the developer finds a role that can open a study but cannot resolve the name with these calls, stop
   and return it to the architect (a backend field would be a contract change, not part of this task).

No automatic DICOM-to-MedHub match check is implemented: the side-by-side display is the control
(SR-017 AC 12 as written).

**No carry-over (AC 12, last sentence):** the panel is keyed by the rendered image id and the attachment
id; on study change it is cleared before B's metadata is read, so it shows only B's values. Image, slice
index and viewport state are covered by TASK-102 (purge, new viewport) and TASK-103 (initial viewport
state); this task asserts the identity part and the combined A-then-B case.

## Files

`frontend/src/modules/dicom-viewer/IdentityPanel.tsx`, `identity.ts` (tag extraction via the adapter,
DICOM Person Name formatting `^` → ", "), `orientation.ts` (markers from (0020,0037) or (0020,0020)),
`useMedHubPatient.ts` (steps 1 to 3 above, existing `ApiClient` methods only; also returns the verified
`patientId` for the back link), `Viewport.tsx` (layout), `ViewerPage.tsx` (the back link), tests
(`ViewerPage.test.tsx` and the new units' test files).

## Tests (write first)

- Every AC 12 attribute shown, labelled, from a fixture's metadata; each absent or empty one says
  "not in file" (one case per attribute, Patient's Birth Date (0010,0030) included).
- Patient's Birth Date: a DA value `19700131` shows `1970-01-31`; a malformed value is shown as stored,
  never reinterpreted or replaced by a date from MedHub; absent or empty → "not in file".
- Laterality: (0020,0062) preferred over (0020,0060); only (0020,0060) present; neither → "not in file".
- Orientation markers for axial, sagittal, coronal and oblique (0020,0037) fixtures; from (0020,0020)
  when (0020,0037) is absent; "not in file" when both are absent.
- MedHub patient: shown with its distinct label for a `DOCTOR` and for a `PATIENT`; "unknown" when not
  resolvable; an attachment id missing from the entry's list → refusal, no image; nothing read from the
  route other than the two ids (MSW records every request).
- Study change A → B (different patients and birth dates): the panel shows B's values (B's birth date
  included) and B's MedHub patient, and no A value remains in the DOM at any render after B is requested (RISK-003, wrong study; RISK-002).
- Person Name formatting with components and with an empty name ("not in file").
- Back to the entry (extends TC-020.3): on a refusal, with the attachment in the entry's list, the control
  is a link whose `href` is `/patients/<patientId>/clinical-entries` with the list's `patientId`, also when
  the route was opened with no history and when the URL or router state names another patient; the same
  link on the displayed view; the list request failing (500) → the TASK-102 fallback (history, else
  `/profile`); the list lacking the attachment → the fallback, never a link built from another
  attachment's `patientId`. The two existing QA-R1-8 cases keep passing for the fallback.

## Verification records

- **TS-020**: TC-020.7 added (identity panel, `verifies` SR-017 AC 12; RISK-003 information control,
  RISK-002); TC-020.3 extended with the patient-aware back link cases above (SR-017 AC 5, frontend half;
  QA-R1-8). TS-020 is edited by this task's developer once QA has finished TASK-103 with it.

## Verification

- Node 24.22.2 (as CI): `cd frontend && npm ci && npm run lint && npm run typecheck && npm test -- --run
  && npm run build`; then the same `npm test -- --run` on Node 20.19.0 as a compatibility run.
- Manual check on a started stack, and under `npm run dev` (TASK-248), with two studies of different
  patients opened one after the other, and one object whose Patient's Name differs from the MedHub
  patient; a refusal opened from the entry page and from a new tab shows the link to that patient's entries;
  screenshots in the task record.
- `traceability-check` on TASK-242 and TS-020: 0 errors.

## Acceptance criteria

- [x] Exactly the SR-017 AC 12 values, labelled, beside the image for every study; absent ones show
      "not in file" (SR-017 AC 12).
- [x] The MedHub patient, from server data only and labelled distinctly, shown next to them, and "Back to
      the entry" links to that patient's entries when the attachment is verified in the list, else the
      TASK-102 fallback (SR-017 AC 12, AC 5; RISK-002; QA-R1-8).
- [x] Nothing of a previous study shown after a study change (SR-017 AC 12; RISK-003); TC-020.7 written,
      TC-020.3 extended.

## Implementation (Software Developer role, 2026-11-28)

- **Adapter.** `cornerstone.ts` gains `readDataSet()`: the naturalized data set the metadata provider holds for the
  displayed image id (set when the stack is shown, cleared by `purge`; an id is never reused). `identity.ts`
  (`identityOf`, `readIdentity`, `formatBirthDate`, `NOT_IN_FILE`) and `orientation.ts` (`orientationMarkers`) are
  pure over that data set; `IdentityPanel.tsx` shows it; `Viewport.tsx` reads it once `showStudy` has resolved, so the
  panel appears only when the object is on screen and is cleared when the bytes change.
- **MedHub patient.** `useMedHubPatient(entryId, attachmentId)`: the entry's attachment list (own query key,
  `gcTime: 0`, no retry), `useMe`, and, for a doctor, the consented-patients list; existing `ApiClient` methods and
  generated types only, no contract change. `ViewerPage.tsx` shows the image only after the list has answered; the list
  answering without the attachment is a refusal ("This study was not found in this entry"); a failed list request shows
  the image with "unknown" and the fallback back control. One `BackToEntry` serves the refusal and the displayed view.
- **Decisions the task leaves open.** Orientation markers: a direction cosine of 0.2 or more gives a letter, the
  stronger axis first (an oblique direction gives two letters); an Image Orientation (Patient) that is not six numbers
  falls back to Patient Orientation. Laterality: an empty (0020,0062) falls back to (0020,0060). Study Date is shown as
  stored (AC 12 gives a format for the birth date only). Image Orientation (Patient) is read from the top level, then the Shared and the Per-frame Functional
  Groups of the displayed frame, then Patient Orientation (round 2, QA-R1-1). Person Names: components joined by ", ", groups by " = ".
- **Found in the browser.** The panel's column must exist from the first render, or the image element shrinks after
  Cornerstone sized its canvas and the picture is squeezed (TS-020 "Found only in the browser"); fixed and tested.
- **Carried findings.** TASK-103 round 2 (low): `[...body, 0x12, 0xd9]` added to the truncated cases of
  `everyFrameComplete.test.ts`. TASK-248 round 3 (QA-R3-1): `devPrebundle.test.ts` strips both comment kinds in one
  left-to-right pass, with the N9 shape in the four-form case.
- **Verification.** Results, negative controls and the started-stack run with screenshots: TS-020 (TC-020.7, the
  TC-020.3 extension, "Verification results"); screenshots in `TASK-242-smoke-screenshots/`. Node 24.22.2: lint,
  typecheck, 783 tests, build and budget pass (initial JavaScript 162.44 kB gzip of 165.00 kB); Node 20.19.0: 771 passed,
  12 skipped; Prettier clean on the changed files.

## QA review round 1 (2026-11-28): CHANGES REQUESTED

Checks run by QA. Node 24.22.2: `npm ci`, lint, typecheck, 783 tests and build all pass; initial JavaScript is 162.44 kB
gzip of 165.00 kB, and the viewer chunk is 1,147.17 kB gzip (TASK-103: 1,144.63 kB). Node 20.19.0: 771 passed, 12 skipped.
Prettier is clean on the 17 changed files. `traceability-check` on TASK-242, TS-020, SR-017, RISK-003 and RISK-002 gives
0 errors and 8 W5 warnings, all of them precedent. Of 58 QA mutants, 46 were killed; 5 of the 12 survivors are
equivalent or unrealistic. A run under `npm run dev` (Firefox, stub API) found QA-R1-1 and QA-R1-2. The carried LOWs are closed: the
`[...body, 0x12, 0xd9]` case kills the 0xFF mutant, and the one-pass strip kills both order mutants.

- **QA-R1-1 HIGH: Enhanced multi-frame objects show "Orientation: not in file" although the object holds (0020,0037).**
  The problem is in `orientation.ts` `orientationMarkers`, called from `identity.ts` `identityOf`. Enhanced CT and MR keep
  Image Orientation (Patient) in Shared or Per-frame Functional Groups > Plane Orientation Sequence, not at the top level.
  QA checked pydicom's `eCT_Supplemental.dcm` (Enhanced CT, Explicit VR LE, 2 frames) twice, through the real metadata
  provider and in the browser under `npm run dev`. The panel showed "Orientation: not in file" and no edge markers. The
  shared IOP of that file is `[-1,0,0,0,1,0]`, so its right edge is the patient's **R**. A reader who sees no markers would
  assume the usual display (patient's right on screen left), which is wrong for this object. That is the
  laterality/orientation misread of RISK-003, and AC 12 requires the markers from "that object's (0020,0037)". The fix:
  after the top-level attribute, read
  `SharedFunctionalGroupsSequence[0].PlaneOrientationSequence[0].ImageOrientationPatient`, then
  `PerFrameFunctionalGroupsSequence[<displayed frame>].PlaneOrientationSequence[0].ImageOrientationPatient`. If the
  orientation is per-frame, the markers must follow the displayed slice. Only after those, fall back to Patient
  Orientation. Add unit and real-provider cases for the shared, per-frame and mirrored (`-1` row) cases, and TS-020
  TC-020.7 text. For the human (requirement question, not fixable here): enhanced objects keep laterality as Frame
  Laterality (0020,9072) in the Frame Anatomy Sequence, which AC 12 does not list, so they show "Laterality: not in file".
  The human decides whether SR-017 AC 12 and the RISK-003 identity row should name it.
- **QA-R1-2 HIGH: On phone and tablet-portrait viewports the identity panel is not in the same view as the image.** The
  problem is in `Viewport.tsx`: the column layout `flexDirection: { xs: "column", md: "row" }` with the image at 70vh.
  Measured in Firefox under `npm run dev`: at 768x1024 the image runs from y 145 to 861 and the "MedHub patient" row is at
  y 1184 (the page is 1357 px tall). At 390x844 the "Patient's Name" row is at y 845, so the whole panel is below the fold.
  SR-017 AC 12 says "beside it, in the same view and without any further user action", and SR-020 AC 2 names the DICOM
  viewer on phone and tablet. The fix: on xs/sm, keep the panel in view with the image. For example, put a compact panel
  before the image and size the image to the remaining height (`height: { xs: <smaller>, md: "70vh" }`), keeping the
  slot from the first render (the canvas-sizing rule). Verify in a browser at 390x844 and 768x1024 that the whole panel,
  the MedHub patient included, is inside the viewport with the image, and record the result with screenshots in TS-020.
- **QA-R1-3 MEDIUM: The task Verification requires the manual check under `npm run dev`, and TS-020 records it as "Not
  run".** QA ran it (above): the viewer, the panel and the back link load under the dev server, with no console errors.
  The fix: in round 2, run the dev check yourself together with the QA-R1-1 and QA-R1-2 cases, and record it in TS-020
  "Verification results" instead of "Not run".
- **QA-R1-4 LOW: The rule "never from the URL" is untested on the fallback path.** A mutant that uses a `?patientId=` from
  the route when the list failed or has not answered (`ViewerPage.tsx` `BackToEntry`) survives. Add a case: list 500 and
  pending, with the URL and router state naming a patient, and expect the history/profile fallback.
- **QA-R1-5 LOW: Untested details (surviving mutants).** These are: `gcTime: 0` on the attachment list
  (`useMedHubPatient.ts`); `nameLoading` forced to false, which shows a transient "unknown" before the name; the
  `current` guard on `setIdentity` (`Viewport.tsx`); `displayedImageId` set before the supersede check (`cornerstone.ts`
  `showStudy`); an Image Orientation (Patient) with more than 6 values accepted (`orientation.ts`, `value.length !== 6`
  mutated to `< 6`); and the doctor's patients query not gated on `patientId`. Add cases where cheap, starting with
  "loading", not "unknown", while `me` or the patients list is pending.
- **QA-R1-6 LOW: A 403 or 404 from the attachment list counts as a transient failure, so the image is shown with
  "unknown".** A 404 means the entry does not exist, so the attachment cannot be in it, which is the step-1 refusal case.
  Consider treating a 4xx answer as `missing` (refusal), or at least label the MedHub patient "unknown (could not be
  checked)". This is an architect or human decision; the current behaviour matches the task text.
- **QA-R1-7 LOW: An unreadable data set still shows the image, with an alert and no DICOM values** (`Viewport.tsx`,
  `identity === null`). AC 12 requires the values while an image is displayed. Refusing, as the `missing` case does,
  would be consistent. In practice this case is unlikely, because the loader naturalizes the same bytes.

Rulings on the stated assumptions. A cosine of 0.2 or more giving a letter, strongest axis first, is accepted: it never
gives a wrong letter, only drops a component under about 11.5 degrees. Reading the top level only is **not** accepted
(QA-R1-1). An empty Image Laterality falling back to Laterality is accepted, because empty means no value and AC 12 says
"else". Study Date as stored is accepted, since AC 12 fixes a format only for the birth date; the human may want one date
format in the panel. A failed list showing the image with "unknown" is accepted for a transient failure: the missing
cross-check is visible, no false match is possible, the study endpoint authorizes on its own and the DICOM identity is
shown (see QA-R1-6 for 4xx). 3 to 4 requests per session are accepted: the strict request lists of TC-020.4 and QA's
stub log show the study bytes only from `/modules/dicom-viewer/studies/<id>`.

## Round 2 (Software Developer role, 2026-11-28; answers QA review round 1)

- **QA-R1-1 (HIGH), done.** `orientation.ts` reads Image Orientation (Patient) from the top level, then the Shared
  Functional Groups, then the Per-frame Functional Groups of the displayed frame (new `functionalGroups.ts`), then Patient
  Orientation; a list that is not six numbers is not an orientation. `Viewport.tsx` keeps the object's data set and derives
  the identity for the slice on screen, so the markers follow the slice. Unit tests (shared, per-frame, mirrored `[-1,0,0,0,1,0]`),
  real-provider tests (a synthetic enhanced fixture added to `testFixtures.ts`: shared, per-frame, precedence; and pydicom's
  `eCT_Supplemental.dcm` from the local install, skipped where absent) and the dev-server check (screenshots 10 to 12).
- **Frame Laterality (decision of the human), done.** Laterality is Image Laterality, else Laterality, else the Frame
  Laterality (0020,9072) of the Frame Anatomy Sequence of the displayed frame (Shared groups first, then Per-frame), with unit,
  page (follows the slice) and real-provider tests. SR-017 is not touched here (the product owner is editing it).
- **QA-R1-2 (HIGH), done.** Below md the panel is above the image, compact (two columns from sm), the image is 40vh (xs)
  or 50vh (sm) instead of 70vh; from md the panel is the right column (`row-reverse`). The slot stays from the first render.
  Measured under `npm run dev`: at 390 x 844 the whole panel (y 117 to 358) and the image (y 374 to 712) are inside the
  viewport, and at 768 x 1024 the panel (y 117 to 286), the image (y 302 to 814) and the controls are; canvas and element keep
  the same aspect (screenshots 13 and 14).
- **QA-R1-3 (MEDIUM), done.** The dev-server run (stub API outside the repository, as QA did) is recorded in TS-020.
- **QA-R1-4 and QA-R1-5, done.** Tests: a patient in the URL and router state ignored when the list failed or is pending;
  `gcTime: 0` on the attachment list; "loading" while `me` or the patients list is pending; the `current` guard before the data
  set is read; `displayedImageId` set only after the supersede check; more than six orientation values rejected; the patients
  request only for a doctor and a verified attachment. Each was checked by changing the source.
- **QA-R1-6 (decision of the human), done.** An attachment list answering 403 or 404 refuses the study like "not in the
  list" ("This study was not found in this entry", no image, the entry's page keeps Download); a temporary failure (5xx,
  network) still shows the image, now with "MedHub patient: unknown (could not be checked)". Both tested; screenshots 15, 16.
- **QA-R1-7 (decision of the human), done.** A data set that cannot be read refuses the study ("The identity of this study
  could not be read": no image, no identity panel, the back link kept); the alert state of the panel is removed.
- **Checks.** Node 24.22.2: lint, typecheck, 820 tests, build and budget (initial JavaScript 162.45 kB gzip of 165.00 kB);
  Node 20.19.0: 803 passed, 17 skipped; Prettier clean on the changed files. `traceability-check` (fallback parser, TASK-242 and
  TS-020): 0 errors. TS-020 stays 1.3 `in_review` with its version entry extended.

## QA review round 2 (2026-11-28): APPROVED

Checked against SR-017 1.8 AC 12 as now worded, which adds the Frame Laterality, the orientation lookup order, the 403/404
and unreadable-data-set refusals, the Download clause and "unknown (could not be checked)".

Checks run by QA. Node 24.22.2: `npm ci`, lint, typecheck, 820 tests and build all pass; initial JavaScript is 162.45 kB
gzip of 165.00 kB, and the viewer chunk is 1,147.55 kB gzip. Node 20.19.0: 803 passed, 17 skipped. Prettier is clean on the
18 changed files. `traceability-check` on TASK-242, TS-020, SR-017 and RISK-003 gives 0 errors and 8 W5 warnings, all
precedent.

Mutants: 35 new ones for round 2, 30 killed. Every functional-group order and frame-index mutant was killed, and so were
the Frame Laterality order, the markers following the slice, the unreadable-data-set refusal, the 403/404 mapping and the
"could not be checked" label. The R1-4 and R1-5 survivors are now killed too. Re-running the 53 round-1 mutants: 43 killed,
5 no longer match the changed code (covered by the new set), and 5 survivors that are equivalent or unrealistic.

Browser run under `npm run dev` (Firefox, stub API, synthetic responses):
- At 390x844 the panel is at y 188-429 and the image at 445-783; at 768x1024 the panel is at 145-314 and the image at
  330-842. Both are fully in view, and canvas and element have the same size.
- `eCT_Supplemental.dcm`: markers right R / left L (mirrored row from the Shared Functional Groups), Laterality "U" from
  the shared Frame Laterality, and the same markers on slice 2 of 2.
- A 403 from the list refuses ("This study was not found in this entry", no image). A 500 shows the image with "MedHub
  patient: unknown (could not be checked)".
- No console errors. The study bytes came only from `/modules/dicom-viewer/studies/<id>`.

Rulings on the round-2 assumptions:
- (a) The unreadable-data-set refusal is unit-tested only. This is accepted: the real loader naturalizes the same bytes it
  decodes, so no real object reaches that state, and N16 is killed.
- (b) Frame Laterality is read at the displayed frame only. This is accepted: it is AC 12's wording ("of the displayed
  frame").
- (c) The refusal page has no Download link of its own. This is accepted: AC 11's Download link belongs to the attachment
  on the entry page, which the refusal leaves untouched, and that link is verified by TS-019 TC-019.12
  (`AttachmentItem.test.tsx`, `ClinicalEntriesPage.test.tsx`). A Download in the viewer would add a core-URL control to
  the module. See QA-R2-1.

Carried findings (LOW, not blocking):
- **QA-R2-1 LOW: TS-020 has no verification reference for AC 12's "In both refusals the Download link stays available
  (AC 11)".** Cite TS-019 TC-019.12 in TC-020.7 (or TC-020.3), and ask the human to confirm the reading in (c).
- **QA-R2-2 LOW: The unreadable-data-set check runs after `showStudy` has called `viewport.render()`** (`Viewport.tsx`,
  `cornerstone.ts` `showStudy`). Whether a frame is painted before React commits the refusal depends on scheduling.
  Check `readDataSet()` inside `showStudy` before `render()` and reject with `IdentityUnreadableError`.
- **QA-R2-3 LOW: Untested details (surviving mutants).** These are: a malformed IOP in the Shared group with a valid one
  in the Per-frame group (N10, `orientation.ts` `.find`); a single-item Per-frame sequence given as an object (N6); and
  4xx answers other than 403/404 (N25, not specified by AC 12). The layout mutants N19 and N20 are covered only by the
  browser run.
- **QA-R2-4 LOW: The list's 403/404 is read from the problem body's `status`, not the HTTP status**
  (`useMedHubPatient.ts`). A problem+json without `status` would count as a temporary failure.

## Back to the entry (QA-R1-8 of TASK-102; scope, decision of the human 2026-11-28)

- **Problem.** The entries page is `/patients/:patientId/clinical-entries` (there is no single-entry page),
  and the viewer route and the ADR-0026 attachment-action context (`{ entryId }`) carry no patient.
  TASK-102 therefore goes back in the in-app history, or, with none (a bookmark, a new tab), links to
  the profile (`ViewerPage.tsx` `Refusal`).
- **Behaviour.** When step 1 of the MedHub patient above has resolved the opened attachment's `patientId`
  from `GET /api/v1/clinical-entries/{entryId}/attachments` and the opened `attachmentId` is in that list,
  "Back to the entry" is a link to `/patients/<patientId>/clinical-entries`, with that server-derived
  `patientId`, never one from the URL or router state. Otherwise (the list request failed or is still
  pending, or it lacks the attachment) today's TASK-102 behaviour stays: back in the in-app history, else
  "Back to your profile" (`/profile`).
- **Where.** The refusal's back control, and the same control on the displayed view, with the same rule
  (today only the refusal has one; the human's decision names both). One small element in
  `ViewerPage.tsx` used by both, fed by `useMedHubPatient`'s verified `patientId`.
- **No contract change.** No ADR-0026 amendment, no backend, OpenAPI or registry change: the action
  context, the module route and `FrontendModule` stay as accepted, and the entries page keeps its own
  server authorization (`routeRoles`: DOCTOR, PATIENT). Alternatives rejected (Software Architect role,
  2026-11-27): `patientId` in the action context and the route (an ADR-0026 amendment, core changes, and a
  URL-supplied patient id that could disagree with the server's), and a new `GET /clinical-entries/{id}`
  (a backend and OpenAPI change for a value the attachment list already returns).

## Version history

- 1.0 (2026-11-27) — Draft (viewer phase Plan stage, Software Architect role).
- 1.1 (2026-11-27) — Decision H-1 applied: implements SR-017 AC 12 (SR-017 1.8); the field list is
  exactly AC 12's (birth date, sex, accession number and modality removed, Patient Orientation fallback
  added); the MedHub patient, from server data only, added to scope; no automatic mismatch check. Stays
  `draft`.
- 1.2 (2026-11-27) — Plan gate follow-up (Software Architect role): SR-017 AC 12 gains Patient's Birth
  Date (0010,0030) (the product owner is editing SR-017; the field is planned here ahead of that edit):
  added to the field list, the per-attribute "not in file" case, a date-format case and the A-then-B
  case. Stays `draft`. Same version (2026-11-27, Software Architect role, after TASK-102 QA round 2): the
  proposal for a patient-aware back link (QA-R1-8 of TASK-102) recorded for the human; scope unchanged until
  the human decides. Stays `draft`.
- 1.3 (2026-11-28) — Decisions of the human (Software Architect role): the patient-aware "Back to the
  entry" (QA-R1-8) becomes scope of this task (the proposal of 1.2 replaced by the "Back to the entry"
  section; refusal and displayed view; no ADR-0026, backend or API change); tests and the TC-020.3
  extension added; files, verification and acceptance updated; size M. Phase order TASK-103 → TASK-248
  (PRB-100, dev server) → TASK-242; `relates_to` TASK-103 and TASK-248 added. Open point for the human,
  not changed here: SR-017 1.8 AC 12 now says Patient's Birth Date is shown "as the raw DICOM date value
  without conversion", while the Objective and Tests above (from 1.2) show a valid DA as YYYY-MM-DD; to be settled
  by the human before this task starts. Stays `draft`.
- 1.4 (2026-11-28) — Implemented (Software Developer role): "Implementation" section added; the open point of 1.3 is
  settled by SR-017 1.8 AC 12 (a valid DA birth date as YYYY-MM-DD, any other present value as stored). `in_review`;
  QA approves.
- 1.5 (2026-11-28) — QA review round 1: CHANGES REQUESTED (QA-R1-1 and QA-R1-2 HIGH: enhanced-object orientation shown as
  "not in file", and the identity panel out of view on phone and tablet; QA-R1-3 MEDIUM; QA-R1-4 to QA-R1-7 LOW); back to
  `draft`. TS-020 1.3 stays `in_review`.
- 1.6 (2026-11-28) — Round 2 (Software Developer role): QA-R1-1 to QA-R1-5 done; the human's decisions applied (Frame Laterality,
  QA-R1-6, QA-R1-7); "Round 2" section added. `in_review`; QA approves.
- 1.7 (2026-11-28) — QA review round 2: APPROVED (QA-R2-1 to QA-R2-4 LOW carried); acceptance criteria ticked. TS-020 1.3
  approved (status only).
