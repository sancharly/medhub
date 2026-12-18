---
id: TS-020
type: test-specification
title: DICOM viewer rendering, access and state verification (frontend)
status: approved
version: "1.9"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-11-29"
links:
  - target: SR-017
    relation: verifies
tags:
  - level:unit
  - level:system
  - class:B
  - issue:29
  - phase:8-frontend-module-system-dicom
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
rendered image, system (the reference-image cases are TC-020.11 to TC-020.13 of TASK-246; TC-020.8 to TC-020.10 are the multi-slice series cases of
TASK-243 (SR-017 AC 3, and AC 12 per slice; SR-026 AC 3 for the order of loading, not for its time, which TASK-246 measures);
TC-020.11 (reference images per modality and transfer syntax, the known-anomaly and damaged-stream cases), TC-020.12 (time to the first image, SR-026 AC 3) and TC-020.13 (purge in a browser) are the started-stack browser cases of TASK-246; the started-stack browser runs of TASK-102 and TASK-242 are recorded
under "Verification results").

## Preconditions and environment

Frontend on Node 24.22.2 (CI, decision H-7) with the dependencies of `frontend/package-lock.json`: the
`@cornerstonejs/*` 5.x packages exactly 5.17.2 (SOUP-038 to SOUP-041), `dicom-parser` 1.8.21 (SOUP-042) and the
codecs SOUP-045 to SOUP-047. Vitest with jsdom and MSW (`npm test -- --run`). **`cornerstone.ts` is the only file
that imports `@cornerstonejs/*`** (ADR-0025 decision 9), and the component tests never import Cornerstone (corrected 2026-11-29, TASK-246, QA-R2-5 of
TASK-102; the ADR carries the dated editorial note): the page tests replace `./cornerstone` with `showStudy`, `purge` and `readDataSet` mocks; `cornerstone.test.ts`
replaces the three Cornerstone packages themselves and runs the real adapter against them;
`cornerstone.realLoader.test.ts` imports the real `@cornerstonejs/core` (rendering engine and image load replaced) and the real
`@cornerstonejs/dicom-image-loader` under Vitest's jsdom environment, on Node >= 22.13 only; `cornerstone.realIdentity.test.ts` runs the real
adapter against the real metadata provider, `cornerstone.realTools.test.ts` against the real tools and `cornerstone.verifyHook.test.ts` imports
the real packages to show that the verification hook exists only in a `--mode verify` build (all on Node >= 24). The identity
and MedHub-patient cases use MSW for `GET /api/v1/clinical-entries/{entryId}/attachments`, `GET /api/v1/me` and
`GET /api/v1/clinical-entries/patients`. The tests therefore show the call
sequence, the bytes, the allow-list and the purge, **not correct pixels**: that evidence comes only from a
browser (TASK-246, TC-020.11 to TC-020.13). The system level is the started-stack browser run of TASK-102 round 2 (see "Verification results"): a scratch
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
| TC-020.4 | SR-017 AC 11, SR-016 AC 3; RISK-003 | `ViewerPage.test.tsx`: `requests only GET .../modules/dicom-viewer/studies/<id>, without frame, and shows the viewport`, `hands the response bytes to the adapter unchanged`; `cornerstone.test.ts`: `hands the bytes to the loader unchanged, as one stack viewport frame 0` | MSW records every request of a viewer session: the study only as `GET http://localhost/api/v1/modules/dicom-viewer/studies/<id>` with no `frame` parameter (never through the core attachment URL), and, since TASK-242, besides it only `GET .../clinical-entries/<entryId>/attachments` and `GET .../me` (and, for a doctor, `GET .../clinical-entries/patients`), which resolve the MedHub patient, and, since TASK-243, the module-endpoint `GET` of each other `application/dicom` attachment of the same patient in that entry (the slices of the opened object's series, TC-020.8 to TC-020.10); nothing else, and nothing read from the route but the entry id and the attachment id. The bytes the adapter receives equal the response bytes, and the `Blob` given to `wadouri.fileManager.add` holds those same bytes | The recorded list equals those requests (`ViewerPage.test.tsx`: three for the signed-in patient; `ViewerPage.identity.test.tsx`: `reads nothing from the route but the entry id and the attachment id`, four for a doctor); the byte arrays are equal. Negative control (2026-11-27): dropping the first byte of the `Blob` fails the case |
| TC-020.5 | SR-017 AC 11 (frontend); RISK-003 | `transferSyntaxes.test.ts` (all); `ViewerPage.test.tsx`: `refuses <syntax> before the loader is reached, naming the UID` (8 cases), `refuses an object with no transfer syntax, and one with no preamble, before the loader` | The allow-list holds exactly the nine UIDs of decision H-2 (b): Implicit VR LE (1.2.840.10008.1.2), Explicit VR LE (.1.2.1), Deflated Explicit VR LE (.1.2.1.99), Explicit VR BE (.1.2.2), RLE Lossless (.1.2.5), JPEG Lossless Process 14 (.1.2.4.57), JPEG Lossless SV1 (.1.2.4.70), JPEG-LS Lossless (.1.2.4.80), JPEG 2000 Lossless Only (.1.2.4.90); each is accepted. JPEG Baseline (.4.50), JPEG Extended (.4.51), JPEG-LS near-lossless (.4.81), JPEG 2000 (.4.91), HTJ2K (.4.201, .4.202, .4.203), an unknown UID, a prefix of an allowed UID, an object with no (0002,0010) and an object with no preamble are refused with "This study's encoding (<UID>) cannot be shown here" and no image; `showStudy` (and so `fileManager.add`) is never called. The UID is read from the file meta group only | Every listed test passes. Negative controls (2026-11-27): replacing .4.90 by .4.91 in the table, and skipping the refusal in the page, each fail the cases |
| TC-020.6 | SR-017 AC 12 (purge and no carry-over); RISK-001 | `ViewerPage.test.tsx`: `purges on unmount`, `purges and starts a new viewport when the attachment changes`, `carries no error of the previous study to the next one`, `shows no image when the loader rejects, and purges`; `cornerstone.test.ts`: `gives two consecutive studies different image ids, the second never the first's`, `destroys the engine and empties the image, file, data set and metadata caches`, `destroys no engine twice when called twice`, `leaves nothing of study A when its load finishes after the purge, and B is unaffected`, `renders nothing, and caches nothing, when purged while decoding (superseded)`, `also discards a late load that fails after the purge`; `cornerstone.realLoader.test.ts` (the real file manager and data set cache, Node >= 24) | Unmounting the viewer, and changing the attachment, call `purge` (before the next study is shown); `purge` destroys the rendering engine and empties Cornerstone's image cache, `wadouri.fileManager`, `wadouri.dataSetCacheManager` and the metadata cache; a decode that finishes after a purge draws nothing and its data set, cached image and metadata are unloaded; **no image id is ever reused** (the loader's file index is never reset: `purge` removes only this adapter's files, because `fileManager.purge()` makes the next study `dicomfile:0` again and a load in flight at the purge writes its data set under that id, which QA reproduced against the real loader: study B was handed study A's data set); a new attachment starts a new component, so no error of the previous study is shown | Every listed test passes. Negative controls (2026-11-27): removing the cleanup `purge()`, removing the `key` of the study component, and restoring the old behaviour (`fileManager.purge()` and no discard of a late load) each fail the cases; the old behaviour fails `cornerstone.realLoader.test.ts` with the first study's transfer syntax (`1.2.840.10008.1.2.1` instead of `1.2.840.10008.1.2`) |
| TC-020.7 | SR-017 AC 12; RISK-003 (information for safety: metadata displayed alongside the image so a mismatch is visible), RISK-002 (an attachment under the wrong patient becomes visible at viewing time) | `identity.test.ts` (all 55); `orientation.test.ts` (all 28); `ViewerPage.identity.test.tsx`, all describes except `Back to the entry` (40 cases); `cornerstone.test.ts`, describes `readDataSet` and `readDataSet of a superseded study` (5); `cornerstone.realIdentity.test.ts` (the 9 identity cases, real metadata provider, Node >= 24; the enhanced-object cases, including a synthetic fixture with shared and per-frame groups and, where the local pydicom install has it, pydicom's `eCT_Supplemental.dcm`); started-stack and dev-server browser runs, see "Verification results" | While an image is displayed, a panel beside it (a sibling of the image element, whose column exists from the first render; below the md breakpoint the panel is above the image, compact (two columns of label and value from sm), and the image is shorter, so the whole panel and the image are in the same view of a phone or a tablet held upright (QA-R1-2)) shows, each labelled, Patient's Name (DICOM Person Name components joined by ", "; ideographic and phonetic groups after " = "), Patient ID, Patient's Birth Date (a valid eight-digit DA date, leap years included, as YYYY-MM-DD; any other present value exactly as stored; no age), Study Date and Study Description, Series Number (0 is a value) and Series Description, laterality (Image Laterality (0020,0062), else Laterality (0020,0060), else the Frame Laterality (0020,9072) of the Frame Anatomy Sequence of the displayed frame, read in the Shared Functional Groups first and then the Per-frame ones: decision of the human, 2026-11-28) and the orientation (top, bottom, left, right), with the same letters on the four image edges: from Image Orientation (Patient) (0020,0037) by its row direction (right edge) and column direction (bottom edge), a direction cosine of 0.2 or more giving a letter, the stronger axis first, where the object keeps it in this order: the top level, the Shared Functional Groups (Plane Orientation Sequence), the Per-frame Functional Groups of the displayed frame (so for an enhanced object the orientation and the frame laterality follow the slice on screen, and a mirrored row direction such as `[-1,0,0,0,1,0]` shows R on the right edge); else from Patient Orientation (0020,0020) (first value the right edge, second the bottom edge); a list that is not exactly six numbers is not an orientation. A value absent from, or empty (also blank) in, the object shows "not in file"; no markers when neither orientation attribute gives any. Since TASK-243 the identity, the markers and the Frame Laterality follow the slice that is drawn: they are read, at every render, from the data set of the image id the viewport reports as drawn (`readDataSet(imageId)`, which answers only for ids this study loaded), with that image's frame index, and a slice whose data set cannot be read refuses the study. All values are read from the naturalized data set the adapter holds for the displayed image id (`readDataSet`), after the object is on screen, never from MedHub or a default; a data set that cannot be read refuses the study ("The identity of this study could not be read"): no image and no panel, the way back kept (QA-R1-7, decision of the human 2026-11-28). In a second group, labelled "In MedHub", "MedHub patient" shows the name of the patient the server names for the opened attachment (`patientId` in the entry's list): the signed-in patient's own name from `me` when the ids match, for a doctor the consented-patients entry with that id; "loading" while it is being read; "unknown" for any other role, no match or no name, never a guess. An attachment that is not in the entry's list, or an attachment list that answers 403 or 404, refuses the study ("This study was not found in this entry"): no image, no panel, `showStudy` not called; the image is not shown before the list has answered. A temporary failure of the list (5xx, network) shows the image with "unknown (could not be checked)" (QA-R1-6, decision of the human 2026-11-28). The patients list is requested only for a doctor and a verified attachment; nothing is taken from the URL or the router state when the list failed or has not answered. The refusals leave the Download link of the attachment available (SR-017 AC 12 and AC 11): the link belongs to the entry page, which the refusal does not touch, and is verified by TS-019 TC-019.12 (`AttachmentItem.test.tsx`, `ClinicalEntriesPage.test.tsx`; QA-R2-1 of TASK-242). On a study change the new study has a new component: no value, marker or MedHub name of the previous study is in the document at any change after B is requested, B's panel appears only once B is on screen, and B's data set is read only then | Every listed test passes. Negative controls (2026-11-28, source changed and restored): not reformatting the birth date, ignoring leap years, swapping the laterality order, taking the right edge from the opposite direction, reading the data set by a fixed image id, taking the MedHub patient from the list's first attachment, not clearing the identity when the bytes change, reading the per-frame group of frame 0 whatever the slice, reading the frame laterality of frame 0, accepting more than six orientation values, `gcTime` not 0 on the attachment list, no "loading" state, an unconditioned patients request, no `current` guard before reading the data set, setting the displayed image id before the supersede check, treating a 403 or 404 of the list as a temporary failure, dropping the "could not be checked" label and showing the image when the data set is unreadable each fail one or more cases. The real-provider cases show the shapes dcmjs gives (`{ Alphabetic }` names, numeric Series Number, empty string for a zero-length element) |
| TC-020.8 | SR-017 AC 3; RISK-003 (ordering control, ADR-0025 decision 5) | `series.test.ts` (all 29); `objectCheck.test.ts`, `readSeriesInstanceUid`; `cornerstone.realIdentity.test.ts`, describe `series geometry read from the real metadata provider` (5, real metadata provider, Node >= 24); `ViewerPage.series.test.tsx`: `orders shuffled slices by position whatever the order they arrive in or their Instance Numbers`, `shows the notice, with its reasons, when the geometry cannot order the slices, and orders by Instance Number`, `shows no notice when the geometry orders the slices`, `refuses the series when the geometry is ambiguous and the Instance Numbers cannot order it`, describe `the frame order of a multi-frame object on its own`; dev-server browser run (stub API), see "Verification results" | Slices are ordered by the dot product of Image Position (Patient) with the normal of Image Orientation (Patient) (row x column), ascending, for shuffled axial, sagittal and oblique sets, and reversed Instance Numbers do not change a geometric order. If any slice lacks a position or an orientation, the orientations differ by more than 1e-3 in a component, or two slices share a position within 1e-3 mm along the normal, the order is the Instance Number (frames of one object kept together), and a visible warning (MUI `Alert`, role `alert`) says "Slice order taken from instance numbers" and lists every reason (which slices have no position or orientation, "the image orientations differ", which slices share a position, by instance number, at most eight named per line). When the Instance Numbers cannot order the slices either (missing, or shared by two files) no order can be stated and the series is refused ("The series cannot be shown: ..."): no image. A multi-frame object keeps its frame order; if any frame has a position, the same checks run and the frame positions must run one way along the normal, else the frame order is kept with the notice "Slice order is the order of the frames in the file; their positions do not confirm it" and the reasons; an object with no frame position at all is not judged. The check of a multi-frame object runs when it is opened, before any other file arrives. Position and orientation are read from the top level (position only for a single-frame object), the Shared Functional Groups and the Per-frame Functional Groups of the frame, as the loader's naturalized form gives them (numbers; a one-item sequence as an object) | Every listed test passes. The real-provider cases show that numeric DS and IS values, and the per-frame sequences of an enhanced object, reach `series.ts` as it reads them. Negative controls (2026-11-28, source changed and restored): reversing the sort, a tolerance of 1e-1 instead of 1e-3, and dropping the check of a multi-frame object on its own each fail one or more cases |
| TC-020.9 | SR-017 AC 3, AC 5; RISK-003 (two series never mixed; every object checked before display) | `ViewerPage.series.test.tsx`: `keeps the objects of another series out of the stack, unread and undecoded`, `does not fetch attachments that are not DICOM, or are another patient's, or the opened one again`, `fetches no other attachment when the opened object names no series`, describe `fail closed (TC-020.9, RISK-003)` (7 cases: a slice that cannot be decoded, a slice in an encoding that is not shown, a slice whose data set cannot be read, an object that names no series, an ambiguous geometry without usable Instance Numbers, a slice fetch answering 500 and 403); `ViewerPage.series.test.tsx`: `refuses the study when the slice that is drawn has no readable data set`, `names the slice, not the opened image or the user's access, ...` and `refuses the series when the stack cannot be set for a slice that arrived (F6)`; `objectCheck.test.ts`, `refusalOf`; `cornerstone.test.ts`, describe `loadObject: one more slice of the series` (3) and `the identity of the object is checked before anything is drawn` (2; QA-R2-2 of TASK-242); dev-server browser run | Only the opened object's series is stacked: the header of every other attachment of the entry (same patient, `application/dicom`) is read for its Series Instance UID, and an object of another series is dropped before it is checked or decoded and is never kept (not in the loader or the image cache, not in the query cache); with no Series Instance UID on the opened object no other attachment is fetched. An object of the opened series goes through the same allow-list, completeness check, decode check and data-set read as the opened one. Any failure of such an object (a transfer syntax outside the allow-list, a truncated slice, a decode failure, an unreadable data set, a fetch that fails, an object that does not name its series because it cannot then be shown to belong to another) ends the whole series in "The series cannot be shown: slice <file name> ..." naming the slice and the cause (could not be decoded, is in an encoding that cannot be shown, identity could not be read, is not accessible for a 403 or 404 decided from the HTTP status, could not be loaded, does not name its series), never blaming the opened image or the user's access (QA-R1-5; a 401 still goes to the sign-in path), with no image: the study is never shown with a hole. `showStudy` itself reads the data set before it sets the stack or renders, and rejects with `IdentityUnreadableError` (no `setStack`, no `render`: QA-R2-2 of TASK-242) | Every listed test passes. Negative controls (2026-11-28, source changed and restored): not comparing the series, and dropping the data-set check before the stack is set each fail a case |
| TC-020.10 | SR-017 AC 3, AC 12 (per slice); SR-026 AC 3 (the order of loading); RISK-003 | `ViewerPage.series.test.tsx`: `shows the opened slice first, then fetches the others through the module endpoint only, and stacks all five in position order`, `renders the opened slice before any other fetch completes or even starts (SR-026 AC 3)`, `starts no fetch of another slice before the viewport has reported the opened image as drawn (QA-R1-3)`, `fetches at most four attachments at the same time`, `says 'Loading k of n' while slices arrive and nothing once all are in; the slice count is the loaded ones`, `reads the data set of the image that is drawn, and its frame, whatever slice that is`; `cornerstone.test.ts`, describe `showSlices: progressive stack` (9); `ViewerPage.series.test.tsx`: `reads the frame of a multi-frame object that is not the first of the series by its frame index ... (I2)`; `cornerstone.test.ts`, `reports the window, zoom and slice of the image that was drawn after each render` (image id and frame index); dev-server browser run (a 5-slice series, one file per slice, uploaded out of order, with the arrival of the slices delayed by the stub) | The opened object is fetched and shown first; only after the viewport has reported the first state of the opened image (drawn, not merely requested to render: QA-R1-3) are the other attachments fetched, through the module endpoint only (besides it only the entry's attachment list and `GET .../me`), at most four in flight. Each slice that arrives is inserted in order: `showSlices` sets the stack again at the index of the image id that is drawn, so the displayed image does not change, and keeps the zoom and pan, and the window only when the user set one (`isComputedVOI` false, QA-R1-2; an untouched window stays each slice's own default); calls run one after the other, a failed call refuses the series but neither the next call nor the next study (the queue survives a rejection and `purge` resets it, QA-R1-1); a call that finishes after a purge draws nothing (S8). While files are fetched the status shows "Loading k of n" (the files fetched, of the opened one and every other candidate, the ones of other series included) and the slice count is the number of slices loaded so far ("Slice i of m"); navigation reaches only loaded slices; the label goes when all are in. The identity panel, markers and Frame Laterality follow the slice that is drawn | Every listed test passes. Negative controls (2026-11-28, source changed and restored): five in flight instead of four, setting the stack at index 0, not restoring the window, restoring it when it was not set, reading the data set of a fixed image id (21 cases), a chain that is not kept alive after a rejection, no reset in `purge`, no generation check after `setStack`, the series started before the first state, the stack index instead of the frame index, and sibling failures not wrapped each fail one or more cases |
| TC-020.11 | SR-017 AC 1, AC 2, AC 4, AC 5 (system level); RISK-003 (verification against reference images per browser; the client allow-list and the refusal of a lossy object; the stated residual of a damaged but complete stream); SOUP-039, SOUP-045 (known anomalies cornerstone3D #757 and #1925) | `frontend/tests/e2e/reference.pw.ts` (30 tests per engine: `reference <id>`), with `frontend/tests/dicom-reference/cases.json` and `fixtures/*.dcm` (made by `generate.py`); `frontend/src/modules/dicom-viewer/cornerstone.verifyHook.test.ts`; `frontend/tests/dicom-reference/check-dist.mjs` | Each object is opened with "Open in viewer" on a started stack through the reverse proxy under the shipped Content-Security-Policy, in a build made with `--mode verify` (the read-only hook of `cornerstone.ts`). The run records, apart from each other, (a) the outcome: from the page (the image state shown, or the refusal message) and from the hook (an image id, and the cached sample count equal to rows x columns); and (b) only for `rendered`, the cached samples at 12 marked pixels (the modality-LUT values, Cornerstone pre-scales) and the grey levels read on the viewer canvas, against `cases.json` (expected stored value, modality-LUT value, and grey under the declared window of PS3.3 C.11.2.1.2, or from minimum to maximum when none is declared; inverted for MONOCHROME1) within +-1 grey level. A black render (all canvas pixels zero) is never counted as a refusal. Cases: CT (signed 16 bit, intercept -1024, 40 / 400), MR (unsigned 12 bit, 600 / 1200), DX MONOCHROME1 and CR MONOCHROME2, each in Explicit VR LE, JPEG Lossless SV1 (.4.70), JPEG-LS Lossless (.4.80) and JPEG 2000 Lossless (.4.90), CT also in Process 14 (.4.57); JPEG Baseline (refused); #757: SV1 over the full stored range and over a narrow one, with and without a declared window, and the uncompressed control; #1925: slope 0.5 (intercept -100) and 0.25 (intercept 50) in Explicit VR LE and SV1; damaged but complete: SV1, JPEG-LS, JPEG 2000 with 24 bytes in the middle altered and the end-of-image marker intact. The hook is absent from the production build (`check-dist.mjs dist`) | 26 compared cases `rendered` with every modality-LUT value exact and every grey level within +-1; the Baseline object `refused` with the UID named and no image; no CSP violation in any engine. #757 and #1925: reported as found (see results). Damaged cases: the outcome is recorded, not a pass of a control; the committed baseline is `rendered` for SV1 and JPEG 2000 (local errors, no message: RISK-003's stated residual) and `refused` for JPEG-LS (its decoder detects the alteration), and a change in either direction fails the spec and is reported. The absence of the hook from the production build is repeated by `npm run build` (`check-dist.mjs dist` as its last step), so the Docker build of CI enforces it. **Skipped in CI on WebKit for Linux (PRB-124, CR-012 D-20):** the two #757 narrow-window cases `s757-narrow-declared-sv1` and `s757-narrow-nowindow-sv1` are drawn up to 3 grey levels off there (tolerance 1) and the cause is open; the human decided CI skips them on that one engine and platform (`test.skip` on `browserName === "webkit"` and `process.platform === "linux"`, in `reference.pw.ts`), with a message naming PRB-124. Every other case and engine is unchanged, and WebKit on macOS still runs both; this is not a loosening of the tolerance and does not stand for Safari, which is checked by hand (TASK-256) |
| TC-020.12 | SR-026 AC 3 (the first rendered image within 10 s); TS-019 TC-019.5 (the part it left open) | `frontend/tests/e2e/series.pw.ts`: `ct150: five cold runs, click to first image`, `multiframe: five cold runs, click to first image` | On a started stack, production build, through the proxy: a 150-slice 512 x 512 16-bit CT (one object per slice, uploaded shuffled) and one 150-frame object of the same size (78.6 MB); five runs each, each in a new browser context (cold cache, the viewer chunk fetched), the clock from the click on "Open in viewer" to the first frame in which the image state reads "Slice i of n" and the canvas is not blank (measured in the page, on `requestAnimationFrame`); p95 < 10 s. The same upload as the order check of TC-021.6 | p95 < 10 s in each engine; 150 of 150 slices load for the series |
| TC-020.13 | SR-017 AC 12 (no state of another study); RISK-001 (cache purge shown in a real browser) | `frontend/tests/e2e/purge.pw.ts` (verify build; the backend's clinical inactivity timeout set to 20 s for the run) | Study A, then study B, then the session ends by inactivity (the next call answers 401 and the sign-in path takes over): after A, one image, one file; after leaving A none of the engine, viewport, image cache or file list; with B the same counts as with A; after the timeout none again. In Chromium also a heap snapshot after two forced collections: the identity strings of A (Patient ID, the two forms of the name) are in the heap with A open and nowhere once B is open; those of B are there with B open (positive control) and nowhere after the timeout | Counts as stated; in Chromium zero heap hits for A after B and for A and B after the timeout |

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

**Unit level, executed 2026-11-28 (TASK-243, Software Developer role; round 1 and, after QA, round 2).** Node 24.22.2 (round 2):
`npm run lint`, `npm run typecheck`, `npm test -- --run` (64 files, 910 tests passed) and `npm run build` with the bundle budget
(initial JavaScript 162.45 kB gzip against 165.00 kB; viewer chunk 4,083.43 kB raw, 1,150.16 kB gzip, against 1,147.55 kB
before this task); Node 20.19.0: 888 passed, 22 skipped. (Round 1: 902 tests on Node 24, 880 passed and 22 skipped on Node 20) (the three `cornerstone.real*.test.ts` files need Node >= 24); Prettier clean on the changed hunks
(`frontend/src/api/client.ts` and `client.test.ts` were not Prettier-clean before this task and keep their style outside the
hunks). The viewer's own files: `series.test.ts` 29, `objectCheck.test.ts` 5, `ViewerPage.series.test.tsx` 25 (22 in round 1),
`cornerstone.test.ts` 57 (14 more), `cornerstone.realIdentity.test.ts` 14 (5 more), `orientation.test.ts` 30 (the N6 and N10
cases of QA-R2-3), `ViewerPage.identity.test.tsx` 53 (the 403 or 404 without a status in the problem body, QA-R2-4, and the
400, 410 and 422 answers treated as temporary failures, QA-R2-3 N25), `client.test.ts` 13 (the HTTP status on `ApiError`).

**System level (dev server), executed 2026-11-28, Chromium (the Browser pane).** `npm run dev` (Vite 5.4.21, Node 24.22.2)
with a configuration outside the repository proxying `/api` to a stub API (a doctor; entries whose attachments are served from
local files, with per-attachment delays for one entry); no started stack was used, so the backend upload path is not part of
this run (the order of the attachments in the entry's list is the shuffled upload order). The objects are synthetic phantoms
generated for the run with pydicom (256 x 256, 16 bit, an asymmetric "F", an ellipse and a row of K + 1 discs, K being the
slice's place along the normal), nothing downloaded and no real data. Screenshots are in
`docs/design-outputs/tasks/TASK-243-smoke-screenshots/`.

| Case | Result | Screenshot |
|---|---|---|
| 5 axial slices, one file each, listed in shuffled order, Instance Numbers against the positions; the middle slice (3 discs) opened | "Slice 3 of 5", the 3-disc image stays; Home gives "1 of 5" with 1 disc, End "5 of 5" with 5 discs, and the slices in between 2, 3, 4 discs (monotonic); the Laterality of the panel follows the slice (L, R, L, R, L) | 01 to 03 |
| The same kind of series in an entry with 2 slices of another series (7 attachments; the slices arrive 0.5 to 6 s after the opened one), the opened slice first | the opened image is shown at once; "Slice 2 of 3, Loading 5 of 7" with the same image while slices arrive; at most 4 requests in flight (stub log) | 04 |
| The window widened and the zoom raised twice while slices were still arriving | after all had arrived: "Slice 3 of 5", window width 4235, zoom 1.56x as set, "Loading" gone | 05 |
| Opening a slice of the other series in that entry | "Slice 2 of 2" and the other series' patient name, none of the five slices | 06 |
| Ambiguous geometry: one slice with no position, one with another orientation | notice "Slice order taken from instance numbers", with "no image position: instance 2" and "the image orientations differ"; order by Instance Number ("3 of 4", then "4 of 4" with its own markers H, F, A, P) | 07, 08 |
| No position, no orientation, no Instance Number on two of three slices | refused: "The series cannot be shown: its slice geometry is ambiguous (...) and its instance numbers cannot order it (...)", no image | 09 |
| Three slices, the middle one cut short (**round 1**; round 2, QA-R1-5, names the slice: "The series cannot be shown: slice <file> could not be decoded", covered by `ViewerPage.series.test.tsx`; screenshot 10 shows the round 1 message) | "The image could not be decoded", no image, not even the opened slice (the loader also logs one uncaught rejection for the cut file, as in the TASK-102 run) | 10 |
| One enhanced object of 3 frames, Per-frame positions 0, 10, 5 mm | notice "Slice order is the order of the frames in the file; their positions do not confirm it" with its reason, frames in file order (found by this run: the first build showed no notice for an object with no other file, fixed in `useSeries.ts`, and covered by `the frame order of a multi-frame object on its own`) | 11 |
| Phone 390 x 844 with the notice, round 1 | the image ended 35 px below the view with two reasons (QA-R1-6) | (not kept) |
| Phone 390 x 844, round 2 (the image 64 px shorter on a phone, the notice more compact), one reason (a four-line notice, the worst case) and two reasons | no horizontal scroll; the whole image in view: bottom edge 823 px (one reason) and 803 px (two reasons) of 844, the bottom marker visible; canvas and element have the same aspect (1.250 and 1.248) | 12, 13 |

**Round 2 notes (QA-R1-1 to QA-R1-8).** In the dev-server run the series now starts when the first state is reported, so on the Browser pane (one frame per second) the siblings start about a frame later than in round 1; the code waits for the paint, not for the render request.

**Time to the first image (SR-026 AC 3), not a measurement.** In the Browser pane `requestAnimationFrame` ran once a second,
so the time to the first painted image is quantized to up to 1 s there. The pipeline before the paint, from the network log of
the page: the 5-slice series' opened object answered in 5 ms (6 to 11 ms after the route change) and the other four requests
started at 31 ms (the opened image decoded, set and rendered), and a frame-aligned run showed the opened image with "1 of 1" at
46 ms and 57 ms after the route change (warm chunk, dev server, local stub). The formal measurement is TASK-246.

**Not run in that dev-server run (done by TASK-246, below):** the upload path of a started stack (a 150-slice CT), Firefox and WebKit, a production build in a browser.

**Unit and gate level, executed 2026-11-29 (TASK-246, Software Developer role).** Node 24.22.2: `npm run lint`, `npm run typecheck`,
`npm test -- --run` (65 files, 914 tests passed) and `npm run build` with the bundle budget (initial JavaScript 162.45 kB gzip against
165.00 kB); Node 20.19.0: 890 passed, 24 skipped (the four `cornerstone.real*.test.ts` files); Prettier clean on the changed files; the infra
tests (189 passed). The new unit cases: `ViewerPage.series.test.tsx` `sends a slice fetch answering 401 to the sign-in path, by invalidating
the me query (QA-R2-1 of TASK-243)` (it fails with the old `ViewerPage.tsx`: the page showed "Your session has ended" and did not invalidate
`me`), and `cornerstone.verifyHook.test.ts` (2). Backend, as CI runs it (`.github/workflows/ci.yml`, throwaway PostgreSQL 16.15 and Redis
7.4.12): `pytest --cov=app --cov-fail-under=85` 1775 passed, 10 skipped, coverage 95.24 %; `pytest modules/dicom_viewer/tests` 91 passed.

**System level, executed 2026-11-29 (TASK-246), started stack, Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2 (Playwright 1.65.1, dev
tooling, not SOUP; macOS 26.6, arm64, headless).** The stack, accounts and objects are those described in TS-021's results for the same day;
every run is through the reverse proxy with the SPA Content-Security-Policy. Screenshots: `docs/design-outputs/tasks/TASK-246-verification-screenshots/`.

TC-020.11, reference images (30 objects, 128 x 128, one frame; verify build). Outcome and grey levels were recorded apart; the numbers are the
same worst cases in each engine:

| Group | Outcome (a) | Grey levels (b), modality-LUT values |
|---|---|---|
| CT, MR, DX (MONOCHROME1), CR in Explicit VR LE, SV1 (.4.70), JPEG-LS (.4.80), JPEG 2000 (.4.90), and CT in Process 14 (.4.57): 17 objects | `rendered`, in Chromium, Firefox and WebKit | the 12 modality-LUT values exact (error 0) for all 17; worst grey error 0.61 (DX), 0.56 (CT, Chromium and Firefox), 0.44 (CT, WebKit): within +-1; no black render. The compressed objects equal the uncompressed ones sample for sample |
| JPEG Baseline (.4.50) | `refused`: "This study's encoding (1.2.840.10008.1.2.4.50) cannot be shown here", no viewport | not compared |
| #757: SV1 over the full stored range 0 to 65535, with a declared window (32768 / 65535), without a window, and the Explicit VR LE control; a narrow range 2000 to 2099, with a declared window and without | all `rendered` | **not reproduced.** The window held by the viewport was the object's own (0.5 to 65534.5 for the declared one, 0 to 65535 and 2000 to 2100 for the computed ones), the values exact, the worst grey error 0.57; the SV1 and uncompressed pictures are the same |
| #1925: Rescale Slope 0.5 (intercept -100) and 0.25 (intercept 50) in Explicit VR LE and in SV1 | all `rendered` | **not reproduced.** The cached samples are `stored x slope + intercept` exactly (Cornerstone pre-scales; the hook reports `preScale.scaled`), no black render, worst grey error 0.57 |
| Damaged but complete (24 bytes in the middle altered, end-of-image marker intact), from the undamaged MR object | SV1 `rendered`, no message; JPEG 2000 `rendered`, no message; **JPEG-LS `refused` ("The image could not be decoded")**, the loader's `Invalid JPEG-LS stream` also surfacing as one uncaught rejection in the console (filed as PRB-102, `minor`, open) | SV1: 48 of 256 grid points differ from the undamaged image (the corner "L" and patches missing, large parts blank: screenshot 10); JPEG 2000: 244 of 256 differ (screenshot 11). The JPEG-LS decoder detects this alteration, the other two decoders do not: **the stated residual holds for SV1 and JPEG 2000** and is not a pass of a control; the JPEG-LS outcome is better than the stated residual (a refusal) |

No `securitypolicyviolation` event and no page error other than the JPEG-LS rejection above, in any engine. Firefox logs "WebGL context was
lost" (the probe context the adapter releases on purpose) and the library's deprecation warning for `WEBGL_debug_renderer_info`: warnings, not errors.

TC-020.12, time from the click on "Open in viewer" to the first rendered frame (production build, through the proxy, five cold runs per shape;
milliseconds, sorted; p95 of five is the largest):

| Engine | 150-slice 512 x 512 CT, one object per slice | all 150 slices loaded | 150-frame object (78.6 MB) |
|---|---|---|---|
| Chromium | 468, 470, 471, 485, 615 (p95 615) | 3,381 to 3,887 | 1,516, 1,530, 1,586, 1,731, 1,877 (p95 1,877) |
| Firefox | 456, 464, 479, 486, 561 (p95 561) | 3,443 to 3,829 | 1,657, 1,718, 1,748, 1,751, 1,807 (p95 1,807) |
| WebKit | 365, 374, 393, 430, 431 (p95 431) | 3,288 to 3,607 | 1,494, 1,528, 1,561, 1,562, 1,784 (p95 1,784) |

All p95 values are below 10 s by a factor of at least 5 (the worst is 1.88 s), so SR-026 AC 3 is met on this stack for these two shapes; the
opened slice is shown first and the others arrive during the following 3 s ("Loading k of n"). A first attempt of the timing run measured the
end of loading wrongly (it counted "no Loading text yet" as loaded) and was discarded; the first-image figures of that attempt were within
60 ms of these. Limits: one host, loopback network (no latency), the stack's own 4 CPU workers idle, synthetic data (uncompressed, so the
decode is cheap; a lossless-compressed 150-slice study decodes more slowly), the time is measured in the page on `requestAnimationFrame`.

TC-020.13, purge in a browser: in the three engines, after A one image and one file in the Cornerstone stores, none of either after leaving A, the same
counts with B, none after the inactivity timeout (the backend's `SESSION_INACTIVITY_CLINICAL_SECONDS` set to 20 for this run; the session ended
with the sign-in path). Chromium heap snapshots (two forced collections before each): with A open its Patient ID and both name forms occur once
each and B's nowhere; with B open A's occur nowhere and B's once each; after the timeout nothing of either. The data set cache holds no entry after a
decode in any case (0).

`img-src` (QA-R1-4 of TASK-247): the application and the viewer run in the three engines with `img-src 'self' blob:` (no `data:`) with no
violation (27 reference objects, every one but the three damaged, the 20-slice series, the controls and a drag, a refusal, the sign-in, profile, patients and entries pages); with
`img-src 'self'` the same test fails in each engine with `img-src blob`. `data:` is dropped (ADR-0025 editorial note, 2026-11-29). The reference, purge and first 20-slice runs were made under the policy with `data:`; the variant
without it re-ran the reference objects, the 20-slice series and the page tour, and the timing, the 150-slice order and the controls runs used the final
policy. The only `data:` image sources in the build are the SVG filter of Cornerstone's CPU path, the loader's baseline-JPEG `<img>` and the SVG cursors of `@cornerstonejs/tools`' `ClickSegmentTool` (not registered by the adapter), none reached.

`infra/smoke-test.sh` against the scratch stack (path-adapted copy, the stack's port): 86 passed, 0 failed, including the SPA header checks.

**Safari, manual pass (2026-11-29, tester Carlos Santiago Liceras).** Safari 26.6.2 on macOS 26.6.2 (25G83) (versions read from the host),
local stack built from the branch under test, protocol `frontend/tests/dicom-reference/manual-safari-edge-protocol.md` (checks and record there). Passed: the reference
objects of checks 1 to 3 as expected; JPEG Baseline refused (check 4); `damaged-jls` refused with "The image could not
be decoded", `damaged-sv1` and `damaged-j2k` accepted (check 5, the same outcomes as the three automated engines); the
20-slice series order, cell marker and Laterality (check 6); no Content-Security-Policy violation (check 8). The check
covers the objects the protocol names, not all 30, and records the tester's observation: no canvas grey-level readings
and no screenshots. Check 7 (controls) is recorded in TS-021.

**Not run, stated.** Edge (manual protocol, pending); in Safari the other reference objects, the 150-slice series,
purge and timing; non-synthetic studies; lossless-compressed 150-slice timing; a
timing over a network with latency; the dev server in Firefox and WebKit.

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
- 1.4 (2026-11-28) — TASK-243 (issue #29): TC-020.8 to TC-020.10 written (ordering rule and its fallback, series isolation and
  fail-closed refusals, progressive loading that keeps the displayed image); TC-020.4 names the requests of the other slices;
  TC-020.7 says the identity follows the slice that is drawn and cites TS-019 TC-019.12 for the Download link of the refusals
  (QA-R2-1 of TASK-242); the unit and dev-server results are recorded. Content change to an approved record, so `in_review`;
  QA approves.
- 1.4 (2026-11-28) — QA review of TASK-243 (round 1): `approved` (status only; content unchanged).
- 1.5 (2026-11-28) — TASK-243 round 2 (QA-R1-1 to QA-R1-6, QA-R1-8): QA-R1-1 (a rejected stack change no longer refuses every
  later series; the queue is reset on `purge`), QA-R1-2 (the opened slice's default window is not forced on the series), QA-R1-3
  (the series starts on the first reported state), QA-R1-4 (cases F6, I2, S8), QA-R1-5 (a failed slice is named in the refusal),
  QA-R1-6 (phone layout with the notice) done; TC-020.9 and TC-020.10 updated, results re-run and recorded. Content change to
  an approved record, so `in_review`; QA approves.
- 1.6 (2026-11-29) — TASK-246 (issue #29): TC-020.11 (reference images, #757, #1925, damaged but complete), TC-020.12 (time to the first image) and TC-020.13
  (purge in a browser) written and executed in Chromium, Firefox and WebKit; the "never imported under jsdom" sentence of "Preconditions and environment"
  corrected (QA-R2-5 of TASK-102); the dev-server row "Three slices, the middle one cut short" marked as round 1 (QA-R2-1 of TASK-243); the 401 case of a
  sibling slice added to the unit evidence. Content change to an approved record, so `in_review`; QA approves.
  Round 2 (TASK-246 QA round 1; same version, still `in_review`): the damaged-case baseline is `rendered` for SV1 and JPEG 2000 and `refused` for JPEG-LS (`reference.pw.ts` 90 of 90 in three
  engines), the `data:` source list gains the `ClickSegmentTool` cursors, the hook-absence check is part of `npm run build`, PRB-102 cited.
- 1.7 (2026-11-29) — QA review of TASK-246 (round 2): `approved` (status only; content unchanged).
- 1.8 (2026-11-29) — Manual Safari pass recorded in "Verification results"; Edge stays pending. Content change to an
  approved record, so `in_review`; QA or the owner approves.
- 1.9 (2026-12-18) — TASK-255, CR-012 D-20: TC-020.11 records that CI skips the two #757 narrow-window cases on WebKit for Linux only (PRB-124). Content change to an approved record, so `in_review`; QA or the owner approves.
- 1.9 (2026-12-18) — QA review of TASK-255 (round 6): `approved` (status only; content unchanged).
