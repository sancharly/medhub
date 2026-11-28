---
id: "TS-020"
type: test-specification
title: "DICOM viewer rendering, access and state verification (frontend)"
status: approved
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-28"
links:
  - target: "SR-017"
    relation: verifies
tags: ["level:unit", "level:system", "class:B", "issue:29", "phase:8-frontend-module-system-dicom"]
---

# TS-020 — DICOM viewer rendering, access and state verification (frontend)

## Scope

Software requirement covered: SR-017, frontend half, as built by TASK-102: AC 1 (a valid object opens and
is displayed), AC 2 (CT, MR and X-ray: no modality-specific code path; the per-modality rendering evidence is
the reference-image cases of TASK-246), AC 4 (modality LUT, VOI LUT and the object's default window come from
Cornerstone3D; MedHub sets no VOI and rescales nothing), AC 5 (frontend half: 401, 403 and the other failures
show a message and no image), AC 11 (the study is obtained only through the module endpoint, and the bytes reach
the loader unchanged), and AC 12 (the purge and no-carry-over part: TC-020.6, TASK-102; the identity of the displayed object, the orientation
markers, the MedHub patient and no identity of a previous study: TC-020.7, TASK-242), and the patient-aware "Back to the
entry" of the refusal (SR-017 AC 5, frontend half; QA-R1-8 of TASK-102; extension of TC-020.3 by TASK-242). Risks
controlled: RISK-003 (authoritative object only, client transfer-syntax allow-list before decode, refusal
instead of partial display, identity shown beside the image), RISK-001 (Cornerstone cache purged on unmount and study
change), RISK-002 (an attachment under the wrong patient becomes visible at viewing time). Software item
under test: SI-MOD-DICOM-FE `U-DICOMFE-Viewport` (ADD-022), in `frontend/src/modules/dicom-viewer/`. Levels:
unit (TC-020.1 to TC-020.7, Cornerstone mocked, plus the cases that run the real metadata provider) and, for the
rendered image, system (the reference-image cases are added by TASK-246; TC-020.8 onward are named in RISK-003 for
TASK-243 and TASK-246 and are not defined here; the started-stack browser runs of TASK-102 and TASK-242 are recorded
under "Verification results").

## Preconditions and environment

Frontend on Node 24.22.2 (CI, decision H-7) with the dependencies of `frontend/package-lock.json`: the
`@cornerstonejs/*` 5.x packages exactly 5.17.2 (SOUP-038 to SOUP-041), `dicom-parser` 1.8.21 (SOUP-042) and the
codecs SOUP-045 to SOUP-047. Vitest with jsdom and MSW (`npm test -- --run`). **`cornerstone.ts`, the only file
that imports `@cornerstonejs/*`, is never imported with the real packages under jsdom** (ADR-0025 decision 9):
the page tests replace `./cornerstone` with `showStudy`, `purge` and `readDataSet` mocks; `cornerstone.test.ts`
replaces the three Cornerstone packages themselves and runs the real adapter against them;
`cornerstone.realIdentity.test.ts` runs the real adapter against the real metadata provider (Node >= 24). The identity
and MedHub-patient cases use MSW for `GET /api/v1/clinical-entries/{entryId}/attachments`, `GET /api/v1/me` and
`GET /api/v1/clinical-entries/patients`. The tests therefore show the call
sequence, the bytes, the allow-list and the purge, **not correct pixels**: that evidence comes only from a
browser (TASK-246). The system level is the started-stack browser run of TASK-102 round 2 (see "Verification results"): a scratch
Compose project (backend, workers, PostgreSQL, Redis, object store, the frontend image and the TLS reverse proxy,
all built from the branch), accounts and a clinical entry created through the API, and Chromium (the Browser
pane) at `https://localhost:<port>`. Test objects are built by
`frontend/src/modules/dicom-viewer/testFixtures.ts` (a Part 10 preamble, `DICM` and the file meta group with one
(0002,0010) element).

## Test cases

| ID | Verifies | Automated test reference | Expected result | Pass criteria |
|---|---|---|---|---|
| TC-020.1 | SR-017 AC 1, AC 2 (frontend half) | `frontend/src/modules/dicom-viewer/ViewerPage.test.tsx`: `requests only GET .../modules/dicom-viewer/studies/<id>, without frame, and shows the viewport`; `cornerstone.test.ts`: `hands the bytes to the loader unchanged, as one stack viewport frame 0`, `initialises Cornerstone and the loader with at most two decode workers`, `rejects with DecodeError and renders nothing when the loader rejects`; `descriptor.test.ts`: `is the dicom-viewer module with one lazy route`, `is registered by registerModules with one call`; `adapterBoundary.test.ts` | A study the module endpoint serves is fetched, checked against the allow-list and shown in one `StackViewport` on frame 0 (`enableElement` with `type: "stack"`, `setStack([imageId], 0)`, then `render`); Cornerstone and the loader are initialised once, with at most two decode workers. The route is lazy and registered | Every listed test passes. This case shows the call sequence, not the rendered pixels; the per-modality image evidence is TASK-246 |
| TC-020.2 | SR-017 AC 4 | `cornerstone.test.ts`: `sets no VOI: Cornerstone applies the object's modality LUT and default window` | The viewport is enabled with exactly `viewportId`, `type` and `element`: no `defaultOptions`, no `setProperties`, no VOI range, no window; MedHub holds no rescale code (the adapter is the only caller of Cornerstone, and it does no arithmetic on pixels) | The enable entry has exactly those three keys and `setProperties` is never called. Negative control (2026-11-27): adding `defaultOptions` to the entry fails the case |
| TC-020.3 | SR-017 AC 5 (frontend half) | `ViewerPage.test.tsx`: `answers 403`, `answers 404`, `answers a 400 problem with its detail`, `sends a 401 to the existing sign-in path by invalidating the me query`, `shows a generic message for a server error`, `shows no image when the loader rejects, and purges`, `shows the browser message when there is no WebGL context`, `refuses a truncated JPEG-family codestream before the loader, as not decodable`, `hands a complete JPEG-family codestream to the loader`; `cornerstone.test.ts`: `refuses with NoWebGlError, touching no Cornerstone API, when the browser has no WebGL`, `rejects with DecodeError and renders nothing when the loader rejects but setStack resolves`, `rejects with DecodeError and renders nothing when the loader returns 0 / 15 samples for 16 pixels (silent decode failure)`, `rejects with DecodeError when setStack itself rejects`; `everyFrameComplete.test.ts` (all; renamed from `firstFrameComplete.test.ts` in TASK-103); `ViewerPage.test.tsx`: `goes back to the page the user came from after a refusal when the list gives no patient`, `offers an in-app link, not a history step out of the app, when there is no history and the list gives no patient`; `ViewerPage.identity.test.tsx`, describe `Back to the entry (TC-020.3 extension, ...)` (all 8: link to the list's patient on a refusal with no history, ignoring a URL and router state that name another patient, the same link on the displayed view, following the patient of each study, the history and profile fallbacks when the list fails (refusal and displayed view), the fallback when the list lacks the attachment or has not answered) | 401: "Your session has ended. Sign in again." and the `me` query is invalidated, which sends the user to sign-in through `RequireAuth`; 403: "You do not have access to this study"; 404: "This study was not found"; 400: the problem's detail; 5xx: "The study could not be loaded"; loader rejection: "The image could not be decoded"; no WebGL: "This browser cannot display images". In every case no viewport is rendered, `showStudy` is not called for an HTTP failure and no image is shown. A loader that resolves with an image holding fewer samples than rows times columns (what the JPEG 2000 codec returns after a failed decode, and what a short uncompressed pixel buffer gives) and `setStack` that resolves although the load failed both end in the decode message with `render` not called; a JPEG-family object in which any frame (every frame since TASK-103, cut at the loader's own frame boundaries, with or without a basic offset table) lacks the end-of-image marker is refused as not decodable before the loader. When the opened attachment is in the entry's attachment list, "Back to the entry" (the refusal and, with the same rule, the displayed view) is a link to `/patients/<patientId>/clinical-entries` with the `patientId` the server returns for that attachment, never one from the URL, the router state or another attachment; otherwise (the list request failed or has not answered, or it lacks the attachment) the user goes back to the page they came from, or, with no in-app history, to an in-app link to the profile | Every listed test passes; no `img` role is present in any failure case. Negative control (2026-11-28): taking the patient of the list's first attachment instead of the opened one fails the cases that name the study's own patient and the "list lacks the attachment" case |
| TC-020.4 | SR-017 AC 11, SR-016 AC 3; RISK-003 | `ViewerPage.test.tsx`: `requests only GET .../modules/dicom-viewer/studies/<id>, without frame, and shows the viewport`, `hands the response bytes to the adapter unchanged`; `cornerstone.test.ts`: `hands the bytes to the loader unchanged, as one stack viewport frame 0` | MSW records every request of a viewer session: the study only as `GET http://localhost/api/v1/modules/dicom-viewer/studies/<id>` with no `frame` parameter (never through the core attachment URL), and, since TASK-242, besides it only `GET .../clinical-entries/<entryId>/attachments` and `GET .../me` (and, for a doctor, `GET .../clinical-entries/patients`), which resolve the MedHub patient; nothing else, and nothing read from the route but the entry id and the attachment id. The bytes the adapter receives equal the response bytes, and the `Blob` given to `wadouri.fileManager.add` holds those same bytes | The recorded list equals those requests (`ViewerPage.test.tsx`: three for the signed-in patient; `ViewerPage.identity.test.tsx`: `reads nothing from the route but the entry id and the attachment id`, four for a doctor); the byte arrays are equal. Negative control (2026-11-27): dropping the first byte of the `Blob` fails the case |
| TC-020.5 | SR-017 AC 11 (frontend); RISK-003 | `transferSyntaxes.test.ts` (all); `ViewerPage.test.tsx`: `refuses <syntax> before the loader is reached, naming the UID` (8 cases), `refuses an object with no transfer syntax, and one with no preamble, before the loader` | The allow-list holds exactly the nine UIDs of decision H-2 (b): Implicit VR LE (1.2.840.10008.1.2), Explicit VR LE (.1.2.1), Deflated Explicit VR LE (.1.2.1.99), Explicit VR BE (.1.2.2), RLE Lossless (.1.2.5), JPEG Lossless Process 14 (.1.2.4.57), JPEG Lossless SV1 (.1.2.4.70), JPEG-LS Lossless (.1.2.4.80), JPEG 2000 Lossless Only (.1.2.4.90); each is accepted. JPEG Baseline (.4.50), JPEG Extended (.4.51), JPEG-LS near-lossless (.4.81), JPEG 2000 (.4.91), HTJ2K (.4.201, .4.202, .4.203), an unknown UID, a prefix of an allowed UID, an object with no (0002,0010) and an object with no preamble are refused with "This study's encoding (<UID>) cannot be shown here" and no image; `showStudy` (and so `fileManager.add`) is never called. The UID is read from the file meta group only | Every listed test passes. Negative controls (2026-11-27): replacing .4.90 by .4.91 in the table, and skipping the refusal in the page, each fail the cases |
| TC-020.6 | SR-017 AC 12 (purge and no carry-over); RISK-001 | `ViewerPage.test.tsx`: `purges on unmount`, `purges and starts a new viewport when the attachment changes`, `carries no error of the previous study to the next one`, `shows no image when the loader rejects, and purges`; `cornerstone.test.ts`: `gives two consecutive studies different image ids, the second never the first's`, `destroys the engine and empties the image, file, data set and metadata caches`, `destroys no engine twice when called twice`, `leaves nothing of study A when its load finishes after the purge, and B is unaffected`, `renders nothing, and caches nothing, when purged while decoding (superseded)`, `also discards a late load that fails after the purge`; `cornerstone.realLoader.test.ts` (the real file manager and data set cache, Node >= 24) | Unmounting the viewer, and changing the attachment, call `purge` (before the next study is shown); `purge` destroys the rendering engine and empties Cornerstone's image cache, `wadouri.fileManager`, `wadouri.dataSetCacheManager` and the metadata cache; a decode that finishes after a purge draws nothing and its data set, cached image and metadata are unloaded; **no image id is ever reused** (the loader's file index is never reset: `purge` removes only this adapter's files, because `fileManager.purge()` makes the next study `dicomfile:0` again and a load in flight at the purge writes its data set under that id, which QA reproduced against the real loader: study B was handed study A's data set); a new attachment starts a new component, so no error of the previous study is shown | Every listed test passes. Negative controls (2026-11-27): removing the cleanup `purge()`, removing the `key` of the study component, and restoring the old behaviour (`fileManager.purge()` and no discard of a late load) each fail the cases; the old behaviour fails `cornerstone.realLoader.test.ts` with the first study's transfer syntax (`1.2.840.10008.1.2.1` instead of `1.2.840.10008.1.2`) |
| TC-020.7 | SR-017 AC 12; RISK-003 (information for safety: metadata displayed alongside the image so a mismatch is visible), RISK-002 (an attachment under the wrong patient becomes visible at viewing time) | `identity.test.ts` (all 55); `orientation.test.ts` (all 28); `ViewerPage.identity.test.tsx`, all describes except `Back to the entry` (40 cases); `cornerstone.test.ts`, describes `readDataSet` and `readDataSet of a superseded study` (5); `cornerstone.realIdentity.test.ts` (all 9, real metadata provider, Node >= 24; the enhanced-object cases, including a synthetic fixture with shared and per-frame groups and, where the local pydicom install has it, pydicom's `eCT_Supplemental.dcm`); started-stack and dev-server browser runs, see "Verification results" | While an image is displayed, a panel beside it (a sibling of the image element, whose column exists from the first render; below the md breakpoint the panel is above the image, compact (two columns of label and value from sm), and the image is shorter, so the whole panel and the image are in the same view of a phone or a tablet held upright (QA-R1-2)) shows, each labelled, Patient's Name (DICOM Person Name components joined by ", "; ideographic and phonetic groups after " = "), Patient ID, Patient's Birth Date (a valid eight-digit DA date, leap years included, as YYYY-MM-DD; any other present value exactly as stored; no age), Study Date and Study Description, Series Number (0 is a value) and Series Description, laterality (Image Laterality (0020,0062), else Laterality (0020,0060), else the Frame Laterality (0020,9072) of the Frame Anatomy Sequence of the displayed frame, read in the Shared Functional Groups first and then the Per-frame ones: decision of the human, 2026-11-28) and the orientation (top, bottom, left, right), with the same letters on the four image edges: from Image Orientation (Patient) (0020,0037) by its row direction (right edge) and column direction (bottom edge), a direction cosine of 0.2 or more giving a letter, the stronger axis first, where the object keeps it in this order: the top level, the Shared Functional Groups (Plane Orientation Sequence), the Per-frame Functional Groups of the displayed frame (so for an enhanced object the orientation and the frame laterality follow the slice on screen, and a mirrored row direction such as `[-1,0,0,0,1,0]` shows R on the right edge); else from Patient Orientation (0020,0020) (first value the right edge, second the bottom edge); a list that is not exactly six numbers is not an orientation. A value absent from, or empty (also blank) in, the object shows "not in file"; no markers when neither orientation attribute gives any. All values are read from the naturalized data set the adapter holds for the displayed image id (`readDataSet`), after the object is on screen, never from MedHub or a default; a data set that cannot be read refuses the study ("The identity of this study could not be read"): no image and no panel, the way back kept (QA-R1-7, decision of the human 2026-11-28). In a second group, labelled "In MedHub", "MedHub patient" shows the name of the patient the server names for the opened attachment (`patientId` in the entry's list): the signed-in patient's own name from `me` when the ids match, for a doctor the consented-patients entry with that id; "loading" while it is being read; "unknown" for any other role, no match or no name, never a guess. An attachment that is not in the entry's list, or an attachment list that answers 403 or 404, refuses the study ("This study was not found in this entry"): no image, no panel, `showStudy` not called; the image is not shown before the list has answered. A temporary failure of the list (5xx, network) shows the image with "unknown (could not be checked)" (QA-R1-6, decision of the human 2026-11-28). The patients list is requested only for a doctor and a verified attachment; nothing is taken from the URL or the router state when the list failed or has not answered. On a study change the new study has a new component: no value, marker or MedHub name of the previous study is in the document at any change after B is requested, B's panel appears only once B is on screen, and B's data set is read only then | Every listed test passes. Negative controls (2026-11-28, source changed and restored): not reformatting the birth date, ignoring leap years, swapping the laterality order, taking the right edge from the opposite direction, reading the data set by a fixed image id, taking the MedHub patient from the list's first attachment, not clearing the identity when the bytes change, reading the per-frame group of frame 0 whatever the slice, reading the frame laterality of frame 0, accepting more than six orientation values, `gcTime` not 0 on the attachment list, no "loading" state, an unconditioned patients request, no `current` guard before reading the data set, setting the displayed image id before the supersede check, treating a 403 or 404 of the list as a temporary failure, dropping the "could not be checked" label and showing the image when the data set is unreadable each fail one or more cases. The real-provider cases show the shapes dcmjs gives (`{ Alphabetic }` names, numeric Series Number, empty string for a zero-length element) |

## Acceptance criteria (class B unit level, §5.5.3)

- Interfaces: `cornerstone.ts` is the only importer of `@cornerstonejs/*` (`adapterBoundary.test.ts`, a scan of
  every non-test file under `frontend/src`; and `descriptor.test.ts`, which reads the descriptor's imports); the
  viewer's only request is the module endpoint.
- Fault handling: every failure of the fetch, of the allow-list, of the loader and of WebGL ends in a message and
  no image, never in a partial image; a purge never throws when nothing is shown.
- Resource handling: at most two decode workers (`maxWebWorkers: 2`); `purge` is idempotent.
- Identity (TASK-242): the identity values come only from the displayed object's data set through the adapter
  (`readDataSet`; `cornerstone.ts` stays the only importer of `@cornerstonejs/*`); the MedHub patient comes only from
  the server's attachment list, `me` and the consented-patients list; a value that is not there is "not in file" or
  "unknown", never blank and never a default.

## Verification results

**Unit level, executed 2026-11-27 (TASK-102 round 2, Software Developer role).** Node 24.22.2, `npm ci` then
`npm test -- --run`: 52 files, 588 tests passed; Node 20.19.0: 587 passed and 1 skipped (`cornerstone.realLoader.test.ts`
needs Node >= 22.13 for `dcmjs` and skips itself). The viewer's own files: `ViewerPage.test.tsx` 25,
`cornerstone.test.ts` 17, `transferSyntaxes.test.ts` 42, `everyFrameComplete.test.ts` 23 (9 before TASK-103), `descriptor.test.ts` 6,
`adapterBoundary.test.ts` 1, `cornerstone.realLoader.test.ts` 1. The negative controls named in the table were run by
changing the source and restoring it.

**System level, executed 2026-11-27, started stack, Chromium.** Fixtures were generated for the run (not downloaded):
a 256 x 256, 16-bit grey image with an asymmetric "F", a body-like ellipse, a bright disc and a ramp strip;
CT (stored 24 to 2024, Rescale Intercept -1024, window 40/400, so the modality LUT and window decide what is seen), MR
and DX (12 bit) in Explicit VR Little Endian; the MR image in JPEG Lossless SV1 (`cjpeg -lossless 1`, libjpeg-turbo
3.2.0), JPEG-LS Lossless (the project's own `@cornerstonejs/codec-charls` encoder) and JPEG 2000 Lossless
(`opj_compress`); a JPEG Baseline object; and damaged objects. Screenshots are in
`docs/design-outputs/tasks/TASK-102-smoke-screenshots/`.

| Case | Result | Screenshot |
|---|---|---|
| CT opened from the entry page ("Open in viewer") | rendered; the window is applied (body below the window black, the bright disc and ramp saturating), "F" upright | 01 |
| MR, DX (X-ray) | rendered, "F" upright, ellipse mid-grey, ramp 0 to white | 02, 03 |
| JPEG Lossless SV1 (.4.70), JPEG-LS Lossless (.4.80), JPEG 2000 Lossless (.4.90) | each renders the same image as the uncompressed MR by eye (lossless); sample-exact comparison is TASK-246 | 04, 05, 06 |
| JPEG Baseline (.4.50) | "This study's encoding (1.2.840.10008.1.2.4.50) cannot be shown here", no image | 07 |
| JPEG 2000 with a damaged main header | "The image could not be decoded" (found black without the round 2 fix) | 08 |
| Explicit LE with 40,000 of 131,072 pixel bytes | "The image could not be decoded" (found black without the round 2 fix) | 09 |
| JPEG-LS damaged in the middle, JPEG-LS cut in half, JPEG 2000 cut in half | "The image could not be decoded" (read from the page text; screenshot 10 is the JPEG 2000 cut; run on the build before the end-of-image check, whose code path these cases do not use) | 10 |
| JPEG Lossless SV1 cut in half | "The image could not be decoded" (found displayed as a half image with no error without the round 2 end-of-image check) | 11 |
| Quick switch, 7 and 4 study changes at 70 to 90 ms ending on B (upright "F") and on A (flipped image) | the last study only, nothing of the others | 12, 13 |
| 24 study changes, 600 ms apart | no WebGL context warning from Cornerstone | (console) |
| Refusal then "Back to the entry" | back on the entry page | (session) |

**Not detectable, stated residual.** A JPEG Lossless SV1 stream damaged in the middle but complete was displayed
(an image with local errors, no message): lossless JPEG, JPEG-LS and JPEG 2000 carry no integrity check, so a damaged
but complete stream is not told apart from a good one by the viewer; the reference-image control (TASK-246) and the
integrity of the stored object are the controls, and RISK-003's residual covers it.
**Not executed:** the execution under a Content-Security-Policy (TASK-247) and the reference-image cases (TASK-246).
Found only in the browser and fixed in round 2: the viewer chunk threw at load because Vite emptied the Node builtin
`events` (`xmlbuilder2` in `@kitware/vtk.js`), so the route showed "This page could not be loaded"; the unit tests
cannot see this.

**Unit level, executed 2026-11-28 (TASK-242, Software Developer role; round 1 and, after QA, round 2).** Node 24.22.2 (round 2):
`npm run lint`, `npm run typecheck`, `npm test -- --run` (61 files, 820 tests passed) and `npm run build` with the bundle
budget (initial JavaScript 162.45 kB gzip against 165.00 kB); Node 20.19.0: 803 passed, 17 skipped
(`cornerstone.realLoader.test.ts`, `cornerstone.realIdentity.test.ts` and `cornerstone.realTools.test.ts` need Node >= 24);
Prettier clean on the changed files. (Round 1: 783 tests on Node 24, 771 passed and 12 skipped on Node 20.) The viewer's own
files: `identity.test.ts` 55, `orientation.test.ts` 28, `ViewerPage.identity.test.tsx` 48 (TC-020.7: 40, TC-020.3 extension:
8), `cornerstone.realIdentity.test.ts` 9, `cornerstone.test.ts` 43 (5 for `readDataSet`), `ViewerPage.test.tsx` 29 (the two
back-link cases and the request-list case adapted), `everyFrameComplete.test.ts` 23 (`[...body, 0x12, 0xd9]` added to the
truncated cases: removing the 0xFF half of the end-marker check fails three of them) and `devPrebundle.test.ts` 8 (the
comment stripping is one left-to-right pass; the four-form case gains the QA-R3-1 shape of TASK-248). The negative
controls named in TC-020.3 and TC-020.7 were run by changing the source and restoring it (round 1: nine; round 2: the
per-frame frame index, `length < 6`, `gcTime`, `nameLoading`, the patients request gate, the `current` guard, the
supersede-check order, the 403 and 404 mapping, the "could not be checked" label, the unreadable data set and the frame
laterality frame index, each killed by at least one test).

**System level, executed 2026-11-28, started stack, Chromium (TASK-242).** A scratch Compose project (`smoke242`: backend,
workers, PostgreSQL, Redis, object store, the frontend image built from the branch, TLS reverse proxy on 127.0.0.1:18443)
beside the dev stack, torn down afterwards with its volumes and images. Test accounts (SYSADMIN, a doctor and two patients,
with generated passwords) and the group, module enablement, consents, two clinical entries and the uploads were made through
the API; the objects are synthetic phantoms generated for the run with pydicom (256 x 256, 16 bit, an asymmetric "F", an
ellipse, a disc and a ramp), nothing downloaded and no real patient data. Screenshots are in
`docs/design-outputs/tasks/TASK-242-smoke-screenshots/`.

| Case | Result | Screenshot |
|---|---|---|
| Doctor opens object A (every attribute present, valid birth date 19700131, axial) from the entry page of the MedHub patient "Anna Alpha" | panel beside the image: Alpha, Anna / PH-A-0001 / 1970-01-31 / 20240315 / Phantom head CT / 4 / Axial 5 mm / L / "top A, bottom P, left R, right L", markers A, P, R, L on the edges; "MedHub patient Anna Alpha" in its own group; the image is not squeezed (canvas and element have the same aspect) | 01 |
| Deliberate mismatch: object M (DICOM "Mismatch, Morgan", sagittal, Laterality (0020,0060) only) in the same entry | DICOM "Mismatch, Morgan" next to "MedHub patient Anna Alpha"; laterality R from (0020,0060); markers H, F, A, P | 02 |
| Study A, then study B of the other patient, switched in the page | only B: "Beta, Boris, Quentin", birth date `19810229` (not a calendar date) exactly as stored, Study Description, Series Description and Laterality "not in file", Series Number 0, markers from Patient Orientation (no (0020,0037)), "MedHub patient Boris Beta". A DOM observer recorded 4 changes after the switch, none containing a value of A | 03 |
| Object C with no identity attributes and empty Patient's Name and Birth Date | every value "not in file", no markers; the MedHub patient still shown | 04 |
| "Back to the entry" on the displayed view | a link to `/patients/<patient 2>/clinical-entries`, which opens that patient's entries | 05 |
| Refusal (JPEG Baseline, refused before decoding) opened from the entry page, and in a new tab with no history | both show a link to `/patients/<patient 1>/clinical-entries` (the entry's patient), which opens it | 06, 07 |
| Attachment of another entry opened under this entry's URL | "This study was not found in this entry", no image, fallback "Back to your profile" (`/profile`) | 08 |
| The patient (not the doctor) opens A | "MedHub patient Anna Alpha" from `me`; the consented-patients list was not requested; the same identity | 09 |

**Found only in the browser and fixed in this task.** The first browser run showed the picture squeezed to about two
thirds of its width: the panel's column appeared after the identity was read, which shrank the image element after
Cornerstone had sized its canvas for the full width (canvas 736 x 538, element 400 x 538). The panel's column now exists
from the first render (`identity-slot`, asserted by `has the panel's column beside the image from the first render`); the
second run checked, on every case above, that the canvas and the element have the same aspect. The unit tests cannot see
this. **Not run:** Firefox and WebKit (TASK-246).

**Dev-server run, executed 2026-11-28 (round 2; QA-R1-1 to QA-R1-3), Chromium.** `npm run dev` (Vite 5.4.21, Node 24.22.2) with
a configuration outside the repository that proxies `/api` to a stub API (a doctor, one entry, attachments served from local
files: the phantom of the first run, pydicom's `eCT_Supplemental.dcm` from the local install and a synthetic 3-frame
enhanced object with Per-frame Functional Groups; entries answering 403, 404 and 500). Nothing was downloaded. The viewer,
the panel and the markers load under the dev server; the console shows only the stub's own 501 for a POST and the induced
403 and 500.

| Case | Result | Screenshot |
|---|---|---|
| Enhanced CT (`eCT_Supplemental.dcm`, shared Image Orientation (Patient) `[-1,0,0,0,1,0]`, two frames) | "Orientation top A, bottom P, left L, right R", markers A, P, L, R (QA-R1-1: this showed "not in file" before) | 10 |
| Synthetic enhanced object with per-frame orientation and Frame Laterality, slice 1 of 3 | laterality L from Frame Laterality, markers A, P, R, L | 11 |
| The same, slice 2 of 3 | laterality R, markers H, F, A, P: the panel and the edge letters follow the slice | 12 |
| Phone 390 x 844 (QA-R1-2) | the whole panel, "MedHub patient" row included (panel y 117 to 358), is above the image (y 374 to 712), everything inside the 844 px viewport; canvas and element have the same aspect | 13 |
| Tablet 768 x 1024 (QA-R1-2) | the panel in two columns (y 117 to 286), the image (y 302 to 814) and the controls all inside the viewport; same aspect | 14 |
| Attachment list answers 403 (QA-R1-6) | "This study was not found in this entry", no image, "Back to your profile" | 15 |
| Attachment list answers 500 (QA-R1-6) | the image and the DICOM identity are shown, "MedHub patient: unknown (could not be checked)" | 16 |

The refusal for an unreadable data set (QA-R1-7) cannot be produced in a browser, because the loader naturalizes the same bytes
that it decodes; it is covered by `refuses the study, with no image and no identity, when the data set of the object cannot
be read`.

## Version history

- 1.0 (2026-11-27) — TASK-102 (issue #29): TC-020.1 to TC-020.6 written (viewer opening, default VOI, error
  surfaces, module-endpoint-only request and unchanged bytes, client allow-list, purge). `in_review`; QA
  approves. The reference-image and browser cases are added by TASK-246.
- 1.1 (2026-11-27) — TASK-102 round 2 (QA-R1-1, QA-R1-2, QA-R1-4, QA-R1-8): TC-020.3 gains the silent decode failure, the incomplete-codestream refusal and the back link; TC-020.6 gains the no-id-reuse and late-load cases with the real-loader test; the system-level browser run is recorded. `in_review`.
- 1.1 (2026-11-27) — QA review of TASK-102 (round 2): `approved` (status only; content unchanged).
- 1.2 (2026-11-27) — TASK-103 round 2 (QA-R1-1): the end-of-image check judges every frame, not one stream (a first frame
  with an empty basic offset table was not judged by the TASK-102 check, which read the last frame); module renamed
  `everyFrameComplete.ts`; TC-020.3 references updated. Content change to an approved record, so `in_review`; QA approves.
- 1.2 (2026-11-28) — QA review of TASK-103 (round 2): `approved` (status only; content unchanged).
- 1.3 (2026-11-28) — TASK-242 (issue #29): TC-020.7 written (identity panel, orientation markers, MedHub patient, no
  identity of a previous study; SR-017 AC 12, RISK-003 information control, RISK-002); TC-020.3 extended with the
  patient-aware "Back to the entry" and the two QA-R1-8 cases renamed; TC-020.4 now names the three (four for a doctor)
  requests of a viewer session; the unit and started-stack browser results recorded. Content change to an approved
  record, so `in_review`; QA approves.
  Extended in TASK-242 round 2 (QA review round 1; same version, still `in_review`): TC-020.7 gains the enhanced-object
  orientation (shared and per-frame groups, following the slice, mirrored rows), the Frame Laterality (decision of the human,
  SR-017 AC 12 being extended by the product owner), the responsive panel (QA-R1-2), the refusals for an attachment list that
  answers 403 or 404 and for an unreadable data set, the "unknown (could not be checked)" label for a temporary failure
  (QA-R1-6, QA-R1-7, decisions of the human), and the tests of QA-R1-4 and QA-R1-5; the dev-server run (QA-R1-3) is recorded.
- 1.3 (2026-11-28) — QA review of TASK-242 (round 2): `approved` (status only; content unchanged). Carried LOW (QA-R2-1 of
  TASK-242): cite TS-019 TC-019.12 for AC 12's "Download link stays available" clause.
