---
id: "TS-020"
type: test-specification
title: "DICOM viewer rendering, access and state verification (frontend)"
status: approved
version: "1.2"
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
the loader unchanged), and the purge and no-carry-over part of AC 12 (the identity values are TASK-242's). Risks
controlled: RISK-003 (authoritative object only, client transfer-syntax allow-list before decode, refusal
instead of partial display), RISK-001 (Cornerstone cache purged on unmount and study change). Software item
under test: SI-MOD-DICOM-FE `U-DICOMFE-Viewport` (ADD-022), in `frontend/src/modules/dicom-viewer/`. Levels:
unit (TC-020.1 to TC-020.6, Cornerstone mocked) and, for the rendered image, system (the reference-image and
browser cases are added by TASK-246; TC-020.7 onward are named in RISK-003 for TASK-242, TASK-243 and TASK-246
and are not defined here).

## Preconditions and environment

Frontend on Node 24.22.2 (CI, decision H-7) with the dependencies of `frontend/package-lock.json`: the
`@cornerstonejs/*` 5.x packages exactly 5.17.2 (SOUP-038 to SOUP-041), `dicom-parser` 1.8.21 (SOUP-042) and the
codecs SOUP-045 to SOUP-047. Vitest with jsdom and MSW (`npm test -- --run`). **`cornerstone.ts`, the only file
that imports `@cornerstonejs/*`, is never imported with the real packages under jsdom** (ADR-0025 decision 9):
the page tests replace `./cornerstone` with `showStudy` and `purge` mocks; `cornerstone.test.ts` replaces the
three Cornerstone packages themselves and runs the real adapter against them. The tests therefore show the call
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
| TC-020.3 | SR-017 AC 5 (frontend half) | `ViewerPage.test.tsx`: `answers 403`, `answers 404`, `answers a 400 problem with its detail`, `sends a 401 to the existing sign-in path by invalidating the me query`, `shows a generic message for a server error`, `shows no image when the loader rejects, and purges`, `shows the browser message when there is no WebGL context`, `refuses a truncated JPEG-family codestream before the loader, as not decodable`, `hands a complete JPEG-family codestream to the loader`; `cornerstone.test.ts`: `refuses with NoWebGlError, touching no Cornerstone API, when the browser has no WebGL`, `rejects with DecodeError and renders nothing when the loader rejects but setStack resolves`, `rejects with DecodeError and renders nothing when the loader returns 0 / 15 samples for 16 pixels (silent decode failure)`, `rejects with DecodeError when setStack itself rejects`; `everyFrameComplete.test.ts` (all; renamed from `firstFrameComplete.test.ts` in TASK-103); `ViewerPage.test.tsx`: `goes back to the page the user came from after a refusal`, `offers an in-app link, not a history step out of the app, when there is no history` | 401: "Your session has ended. Sign in again." and the `me` query is invalidated, which sends the user to sign-in through `RequireAuth`; 403: "You do not have access to this study"; 404: "This study was not found"; 400: the problem's detail; 5xx: "The study could not be loaded"; loader rejection: "The image could not be decoded"; no WebGL: "This browser cannot display images". In every case no viewport is rendered, `showStudy` is not called for an HTTP failure and no image is shown. A loader that resolves with an image holding fewer samples than rows times columns (what the JPEG 2000 codec returns after a failed decode, and what a short uncompressed pixel buffer gives) and `setStack` that resolves although the load failed both end in the decode message with `render` not called; a JPEG-family object in which any frame (every frame since TASK-103, cut at the loader's own frame boundaries, with or without a basic offset table) lacks the end-of-image marker is refused as not decodable before the loader. After a refusal the user goes back to the page they came from, or, with no in-app history, to an in-app link (the entry page needs the patient id, which the module route does not carry) | Every listed test passes; no `img` role is present in any failure case |
| TC-020.4 | SR-017 AC 11, SR-016 AC 3; RISK-003 | `ViewerPage.test.tsx`: `requests only GET .../modules/dicom-viewer/studies/<id>, without frame, and shows the viewport`, `hands the response bytes to the adapter unchanged`; `cornerstone.test.ts`: `hands the bytes to the loader unchanged, as one stack viewport frame 0` | MSW records every request of a viewer session: exactly one, `GET http://localhost/api/v1/modules/dicom-viewer/studies/<id>` with no `frame` parameter and no other path. The bytes the adapter receives equal the response bytes, and the `Blob` given to `wadouri.fileManager.add` holds those same bytes | The recorded list equals the one request; the byte arrays are equal. Negative control (2026-11-27): dropping the first byte of the `Blob` fails the case |
| TC-020.5 | SR-017 AC 11 (frontend); RISK-003 | `transferSyntaxes.test.ts` (all); `ViewerPage.test.tsx`: `refuses <syntax> before the loader is reached, naming the UID` (8 cases), `refuses an object with no transfer syntax, and one with no preamble, before the loader` | The allow-list holds exactly the nine UIDs of decision H-2 (b): Implicit VR LE (1.2.840.10008.1.2), Explicit VR LE (.1.2.1), Deflated Explicit VR LE (.1.2.1.99), Explicit VR BE (.1.2.2), RLE Lossless (.1.2.5), JPEG Lossless Process 14 (.1.2.4.57), JPEG Lossless SV1 (.1.2.4.70), JPEG-LS Lossless (.1.2.4.80), JPEG 2000 Lossless Only (.1.2.4.90); each is accepted. JPEG Baseline (.4.50), JPEG Extended (.4.51), JPEG-LS near-lossless (.4.81), JPEG 2000 (.4.91), HTJ2K (.4.201, .4.202, .4.203), an unknown UID, a prefix of an allowed UID, an object with no (0002,0010) and an object with no preamble are refused with "This study's encoding (<UID>) cannot be shown here" and no image; `showStudy` (and so `fileManager.add`) is never called. The UID is read from the file meta group only | Every listed test passes. Negative controls (2026-11-27): replacing .4.90 by .4.91 in the table, and skipping the refusal in the page, each fail the cases |
| TC-020.6 | SR-017 AC 12 (purge and no carry-over); RISK-001 | `ViewerPage.test.tsx`: `purges on unmount`, `purges and starts a new viewport when the attachment changes`, `carries no error of the previous study to the next one`, `shows no image when the loader rejects, and purges`; `cornerstone.test.ts`: `gives two consecutive studies different image ids, the second never the first's`, `destroys the engine and empties the image, file, data set and metadata caches`, `destroys no engine twice when called twice`, `leaves nothing of study A when its load finishes after the purge, and B is unaffected`, `renders nothing, and caches nothing, when purged while decoding (superseded)`, `also discards a late load that fails after the purge`; `cornerstone.realLoader.test.ts` (the real file manager and data set cache, Node >= 24) | Unmounting the viewer, and changing the attachment, call `purge` (before the next study is shown); `purge` destroys the rendering engine and empties Cornerstone's image cache, `wadouri.fileManager`, `wadouri.dataSetCacheManager` and the metadata cache; a decode that finishes after a purge draws nothing and its data set, cached image and metadata are unloaded; **no image id is ever reused** (the loader's file index is never reset: `purge` removes only this adapter's files, because `fileManager.purge()` makes the next study `dicomfile:0` again and a load in flight at the purge writes its data set under that id, which QA reproduced against the real loader: study B was handed study A's data set); a new attachment starts a new component, so no error of the previous study is shown | Every listed test passes. Negative controls (2026-11-27): removing the cleanup `purge()`, removing the `key` of the study component, and restoring the old behaviour (`fileManager.purge()` and no discard of a late load) each fail the cases; the old behaviour fails `cornerstone.realLoader.test.ts` with the first study's transfer syntax (`1.2.840.10008.1.2.1` instead of `1.2.840.10008.1.2`) |

## Acceptance criteria (class B unit level, §5.5.3)

- Interfaces: `cornerstone.ts` is the only importer of `@cornerstonejs/*` (`adapterBoundary.test.ts`, a scan of
  every non-test file under `frontend/src`; and `descriptor.test.ts`, which reads the descriptor's imports); the
  viewer's only request is the module endpoint.
- Fault handling: every failure of the fetch, of the allow-list, of the loader and of WebGL ends in a message and
  no image, never in a partial image; a purge never throws when nothing is shown.
- Resource handling: at most two decode workers (`maxWebWorkers: 2`); `purge` is idempotent.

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
