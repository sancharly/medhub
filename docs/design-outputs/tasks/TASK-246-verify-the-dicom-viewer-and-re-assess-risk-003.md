---
id: TASK-246
type: task
title: Verify the DICOM viewer on a started stack and re-assess RISK-003
status: approved
version: "1.8"
author: Carlos Santiago Liceras
created: "2026-11-27"
updated: "2026-11-29"
approved_by: Carlos Santiago Liceras
approved_on: "2026-11-29"
approved_digest: 46d8ece786ec28c80a734fdfe31a88562ecc472f7e63e73bec69d1e5ded18ab5
approval_note: self-approved
links:
  - target: SR-017
    relation: implements
  - target: SR-018
    relation: implements
  - target: SR-026
    relation: implements
  - target: RISK-003
    relation: mitigates
  - target: RISK-001
    relation: mitigates
  - target: TASK-111
    relation: relates_to
  - target: TASK-112
    relation: relates_to
tags:
  - phase:8-frontend-module-system-dicom
  - issue:29
  - verification
  - control:protective
---

# TASK-246 — Verify the DICOM viewer on a started stack and re-assess RISK-003

- **Role:** Software Architect for the RISK re-scoring, Software Developer for the test execution (as
  TASK-226 and TASK-239 did).
- **Implements:** SR-017 AC 1 to AC 4 at system level (reference images), SR-018 AC 4 and AC 5 (slice
  index on rendered pixels; browsers), SR-026 AC 3 (first image within 10 s).
- **Mitigates:** RISK-003 (protective control "verification against reference images per supported
  browser", RISK-003 row 3), RISK-001 (cache purge shown in a real browser).
- **Why a separate task:** issue #29 "Done when" 2 and 4: RISK-003's controls must be verified against the
  real implementation and the record re-assessed; jsdom tests cannot show a rendered image, and TASK-111
  (Playwright, phase 9) is still `draft`. Method per decision H-5 (2026-11-27): Playwright as dev
  tooling (not SOUP: not shipped) for Chromium, Firefox and WebKit, plus a manual pass on Safari and
  Edge.
- **Depends on:** TASK-100 to TASK-103, TASK-248, TASK-242 to TASK-245, TASK-247 (the checks run under the SPA
  Content-Security-Policy that ships).
- **Size:** M.

## Steps

1. **Reference set** (`frontend/tests/dicom-reference/`, generated, no patient data): for CT (signed
   16-bit, Rescale Intercept -1024), MR (unsigned 16-bit) and X-ray (DX MONOCHROME1 and CR MONOCHROME2),
   each in Explicit VR Little Endian, JPEG Lossless SV1 (.4.70), JPEG-LS Lossless (.4.80) and JPEG 2000
   Lossless (.4.90) (H-2 (b); one Process 14 (.4.57) CT as well), plus one JPEG Baseline object for the
   refusal: known
   pixel patterns (ramps, a marker in one corner for orientation, a distinct digit per slice), a declared
   window, and a shuffled 20-slice series. A JSON file lists, per fixture, the expected stored values,
   the expected modality-LUT values at marked pixels and the expected grey level at those pixels under the
   default window.
   **Known-anomaly and residual cases** (added 2026-11-27 from TASK-102 QA-R2-2 and the human's decision (b)
   of that day; RISK-003 1.8):
   - **cornerstone3D #757**: a JPEG Lossless SV1 (.4.70) object whose known values span the full stored range
     (and one with a narrow range), to show whether it renders too bright or with wrong min/max (SOUP-039,
     SOUP-045 known anomaly).
   - **cornerstone3D #1925**: objects with a fractional Rescale Slope (for example 0.5 and 0.25, with a
     non-zero Rescale Intercept), in Explicit VR LE and one allow-listed compressed syntax, to show whether a
     slope below 1 gives a black image (SOUP-039 known anomaly).
   - **Damaged but complete**: one JPEG Lossless SV1, one JPEG-LS and one JPEG 2000 Lossless object whose
     pixel stream is altered in the middle with its end-of-image marker intact; expected: displayed with
     local errors and no message (RISK-003's stated residual). The case records the behaviour; it is not a
     pass of a control, and a different outcome (a refusal, or an undamaged-looking image) is reported.
   The JSON gives each case an `expectedOutcome` of `rendered` or `refused` in addition to the grey levels.
2. **Browser check (H-5: Playwright, pinned exactly as a `devDependency` of `frontend/`, not SOUP):** on
   a started stack
   (`infra/` Compose, branch head), open each fixture through the attachment action and read back, through
   a test-only hook exposed by the adapter in non-production builds (`viewport.getImageData()` /
   `getCurrentImageId()`), the modality-LUT values at the marked pixels, the VOI applied and the rendered
   canvas grey levels; compare with the JSON within ±1 grey level. **A black render is told apart from a
   refused load**: for every case the run records, separately, (a) the outcome, from the page (the decode
   or refusal message present, no viewport) and from the hook (an image id rendered, the cached image's
   sample count equal to rows × columns), and (b) the grey levels, only when (a) is `rendered`. A case with
   all-zero canvas pixels and a rendered image id is a black render (a #1925 reproduction if the expected
   levels are not black), never counted as a refusal; a refusal with no image is never compared on pixels.
   Slice scroll: the digit read from the
   rendered slice equals "slice i of n" for every i. Browsers: Chromium, Firefox and WebKit through
   Playwright, plus a manual pass on Safari and Edge (SR-019 browsers) following a written protocol, with
   screenshots compared to the reference renderings and the browser versions recorded. Every run is
   through the reverse proxy with TASK-247's CSP active, and the console shows no CSP violation report.
   The test-only hook is absent from the production build (asserted on `dist/`).
3. **SR-026 AC 3:** time from clicking "Open in viewer" to the first rendered frame for a typical study
   (a 150-slice 512 x 512 16-bit CT as one object per slice, and one 150-frame object), five runs each,
   through the proxy; pass at p95 < 10 s. **Order check (TASK-243 QA-R1-7):** the 150-slice CT is uploaded
   shuffled (one object per slice, a random upload order, Instance Numbers not in position order) on the
   started stack, and on a started stack (production build, proxy, CSP) the run checks, besides its timing,
   that the slices are in position order: the slice index "slice i of n" runs 1 to 150 with i-th position
   along the normal ascending, and the per-slice marker (the distinct digit per slice of step 1) read from
   the rendered canvas equals the expected digit for every i, with the identity panel following the slice
   drawn. Record any notice shown (none is expected for this set) and that 150 of 150 slices load. The
   timing runs and the order check use the same upload. This closes the Verification item of TASK-243 that
   its QA round 1 found not run (the 20-slice series of step 1 and TC-020.11 alone do not check the order
   of the 150-slice series). Context, not evidence: QA's headless Firefox 161 run of TASK-243 (software
   WebGL, Vite dev server, local stub API, 40-slice oblique series, 6 full page loads) showed the first
   image state 291 to 882 ms after navigation start, 87 to 254 ms after the opened object's response ended,
   and all 40 slices in 615 to 1,451 ms. It is not a measurement of SR-026 AC 3 (dev server, stub, 40
   slices, software WebGL, one browser); only the five runs per shape through the proxy are.
4. **Purge:** open study A, navigate to study B, then let the session time out; heap snapshot shows no
   Cornerstone cache entry or `fileManager` entry for A after B opens, and none for either after the
   timeout (RISK-001).
5. **Records:**
   - **TS-020**: TC-020.11 (reference images per modality and syntax), TC-020.12 (SR-026 AC 3 timing),
     TC-020.13 (purge in a browser); **TS-021**: TC-021.6 (slice index on rendered pixels), TC-021.7
     (controls per browser, SR-018 AC 5). **TS-019**: TC-019.5's open "first rendered image within 10 s"
     part closed by reference to TC-020.12.
   - **TS-020** also: correct the "never imported with the real packages under jsdom" sentence of
     "Preconditions and environment" (line ~38 of TS-020 1.1, QA-R2-5 of TASK-102):
     `cornerstone.realLoader.test.ts` imports the real `@cornerstonejs/core` (rendering engine and image
     load replaced) and `@cornerstonejs/dicom-image-loader` under Vitest's jsdom environment, on Node >=
     22.13 only; ADR-0025 decision 9 carries the dated editorial note (2026-11-27). Same correction for the
     comment at `frontend/src/modules/dicom-viewer/cornerstone.ts:1-2`.
   - **SOUP-039, SOUP-045**: the #757 and #1925 outcomes; if either reproduces, a PRB
     (`problem-report-resolution`) per the human's decision (b); otherwise they stay known anomalies.
   - **RISK-003**: replace the "planned" verification of each viewer row by the evidence (the damaged-but-
     complete outcome goes to the stated residual, not to a control row); re-score
     severity_residual / probability_residual from the evidence (expected 4 x 2, alarp, unless the human
     decides otherwise), `acceptability` derived from `risk_matrix`; rewrite the ALARP justification
     (the "viewer is not implemented yet" sentences); `in_review` for the owner's acceptance.
   - **RISK-001**: the cache-purge row's verification.
   - A test report (TR) is not written here: the release (TP/TR/REL) stage does that; this task records
     executed results in the TS and RISK records as TASK-239 did.
6. `traceability-check` over SR-015 to SR-018, SR-026, RISK-001, RISK-003, TS-005, TS-010, TS-019 to
   TS-021, SOUP-038 onwards, PRB-097, CR-009, PRB-100, CR-011, TASK-100 to TASK-103, TASK-242 to TASK-248: **0 errors**; report the
   warnings. Full suites: backend (`uv run pytest`, coverage gate), frontend (`npm test -- --run`) on
   Node 24.22.2 (locally, as CI; H-7) plus a Node 20.19.0 compatibility run of `npm test -- --run`, build
   and budget, `infra/smoke-test.sh` (including TASK-247's CSP check).

## Acceptance criteria

- [x] Every RISK-003 viewer control row has executed evidence or a stated reason it has none.
- [x] RISK-003 re-scored from the evidence, `in_review`; acceptability left to the human.
- [x] The #757, #1925 and damaged-but-complete cases executed, each outcome recorded as rendered or refused
      apart from its grey levels; a PRB for #757 or #1925 if it reproduces.
- [x] SR-026 AC 3 measured; TS-019 TC-019.5 closed or its remaining gap stated.
- [x] Full suites green; `traceability-check` 0 errors.

## Implementation record (Software Developer, 2026-11-29)

**Environment.** Node 24.22.2; `@playwright/test` 1.65.1 (exact, `devDependency`; `package-lock.json` gains `@playwright/test`, `playwright` and
`playwright-core` 1.65.1, nothing else; the installer downloaded Chromium 159.0.8154.6 (with its headless shell), Firefox 159.0, WebKit 27.2 and FFmpeg to
`~/Library/Caches/ms-playwright`, outside the repository). A scratch Compose project `t246` beside the dev stack (not touched): the branch's backend, workers,
PostgreSQL, Redis, object store, a frontend image built from `dist/` and the TLS reverse proxy on 127.0.0.1:18443; credentials in a scratch file, deleted with the
stack at the end; the stack, its volumes, images and the throwaway CI containers are removed. Two frontend images were served in turn: the production build and a
build made with `vite build --mode verify` (the read-only hook of `cornerstone.ts`, absent from `dist/`: `tests/dicom-reference/check-dist.mjs dist`).

**Files.** `frontend/tests/dicom-reference/` (`generate.py`, `charls-encode.cjs`, `upload.py`, `check-dist.mjs`, `cases.json`, `fixtures/` 30 objects and `series20/`,
`manual-safari-edge-protocol.md`; 1.2 MB), `frontend/tests/e2e/` (`playwright.config.ts`, `helpers.ts`, `reference.pw.ts`, `series.pw.ts`, `purge.pw.ts`, `csp.pw.ts`,
`controls.pw.ts`; named `*.pw.ts` so Vitest ignores them), `cornerstone.ts` (the `--mode verify` hook, the header comment corrected), `cornerstone.verifyHook.test.ts`,
`ViewerPage.tsx` and `ViewerPage.series.test.tsx` (the 401 carried item), the four copies of the CSP and `infra/tests/test_spa_csp.py`, `infra/DEPLOY.md`,
`.gitignore` (`frontend/test-results/`), 16 screenshots (1.5 MB) in `docs/design-outputs/tasks/TASK-246-verification-screenshots/`, and the records listed below.

**Acceptance criteria.**
1. *Every RISK-003 viewer control row has executed evidence or a stated reason it has none:* the rows now cite their evidence (RISK-003 1.9); the stated gaps are Safari and Edge
   (pending, manual protocol), the per-release repetition (TASK-111) and real studies.
2. *RISK-003 re-scored, `in_review`, acceptability left to the human:* 4 x 2 → alarp, unchanged, proposed with its reasoning in "Residual risk" and the ALARP justification;
   not marked accepted; probability 1 is not proposed (damaged-but-complete streams, Safari and Edge, synthetic data). RISK-001: no change; its CSP and purge cells filled.
3. *#757, #1925 and damaged-but-complete executed:* each outcome recorded as rendered or refused apart from its grey levels (TS-020 TC-020.11); #757 and #1925 not
   reproduced, so no PRB; damaged SV1 and JPEG 2000 rendered with no message (the stated residual), damaged JPEG-LS refused.
4. *SR-026 AC 3 measured:* five cold runs per shape in three engines, p95 at most 615 ms (150 slices) and 1,877 ms (150 frames); TS-019 TC-019.5 closed by reference.
5. *Full suites green; `traceability-check` 0 errors:* see the gates below.

**Gates.** Node 24.22.2: lint, typecheck, `npm test -- --run` 65 files, 914 passed; `npm run build` initial JavaScript 162.45 kB gzip against 165.00 kB; Node 20.19.0: 890
passed, 24 skipped; Prettier clean on the changed frontend files; `python3 -m unittest discover -s infra/tests` 189 passed; backend as CI runs it (throwaway PostgreSQL and
Redis): `pytest --cov=app --cov-fail-under=85` 1775 passed, 10 skipped, 95.24 %; `pytest modules/dicom_viewer/tests` 91 passed; `infra/smoke-test.sh` on the scratch stack
(path-adapted copy) 86 passed, 0 failed. Playwright: reference 87 of 90 in round 1 (the three failures were the expected-outcome check of the damaged JPEG-LS case, refused instead of
displayed; the baseline is corrected in round 2: 90 of 90), 20-slice 3 of 3, 150-slice order 3 of 3, timing 6 of 6, purge 3 of 3, CSP 3 of 3, controls 3 of 3.

**Carried items closed.** TASK-243 QA-R2-1 (`unauthenticated` also derives from `renderError`, a 401 on a sibling slice invalidates `me`; test fails without the fix) and QA-R2-2
(the TS-020 row and screenshot 10 marked as round 1); TASK-102 QA-R2-5 (the TS-020 sentence and the `cornerstone.ts` comment); TASK-247 QA-R1-4 (`data:` dropped from
`img-src`, ADR-0025 editorial note, evidence: no violation in three engines without it, a violation for `blob:` without it), QA-R2-3 ("(WebKit: TASK-246)", TASK-247 1.7 `in_review`
as an approved record changed); RISK-001's CSP and purge cells; PRB-101's line ranges (1.1); TASK-245 QA-R2-1 and QA-R2-2 (ADD-022 line 99, `06-runtime-views.md` line 139).

**For QA to know.** (1) The browser steps use a verify build because step 2's hook is absent from production; the timing, the order check and the controls ran on the production
build. (2) `blob:` stays in `img-src`: the tool cursor needs it in all three engines. (3) A first timing run measured the end of loading wrongly and was discarded; the fixed run is the
evidence. (4) The upload for the 150-slice run used the API, 150 objects of 0.5 MB in a random order (5 s), and one 78.6 MB object for the 150-frame shape (the proxy's 151 MiB limit).
(5) Not done: Safari and Edge (pending, the human); touch and non-button pointer gestures in Firefox and WebKit.

**PRB candidates (round 1; (a) is filed in round 2 as PRB-102).** (a) minor: a refused JPEG-LS object also raises one uncaught promise rejection ("Invalid JPEG-LS stream" from the decode worker),
in each engine (known from TASK-243's run, now reproduced with a damaged-but-complete stream); no wrong image. (b) informational, no PRB proposed: the Firefox console shows the
adapter's deliberately released probe context as "WebGL context was lost" and the library's `WEBGL_debug_renderer_info` deprecation warning.

## QA review, round 1 (2026-11-29): CHANGES REQUESTED

QA re-ran the gates and one Playwright run of its own. Two HIGH findings block approval. The records (RISK-003 1.9, RISK-001 1.9,
TS-011 1.9, TS-019 1.11, TS-020 1.6, TS-021 1.2, TASK-247 1.7) stay `in_review` until round 2. RISK-003's proposal is not touched:
its acceptance is the human's.

**QA-R1-1 (HIGH): a committed Playwright spec fails.** `frontend/tests/e2e/reference.pw.ts` (`expect.soft(row.outcome).toBe(reference.expectedOutcome)`)
asserts the expected outcome of the damaged cases too. `cases.json` says `rendered` for `damaged-jls`, because `generate.py:221` hard-codes
`"outcome": "rendered"` for all three damaged kinds. JPEG-LS refuses that stream in every engine, so `reference damaged-jls` fails 3 times
(QA run: 90 passed, 3 failed). The refusal is the safe outcome, and TS-020 TC-020.11 says the damaged cases are recorded, not passed, so
the expectation is wrong, not the viewer.
→ Fix it in `generate.py`: `refused` for `jls`, `rendered` for `sv1` and `j2k`. That is the observed baseline, so any later change in either
direction fails and gets reported. Regenerate `cases.json` (only that field should change) and re-run `reference.pw.ts` to 90 of 90 in three
engines. Update TC-020.11's expected result and the "87 of 90" in this record to match.

**QA-R1-2 (HIGH): Prettier on new files.** `frontend/.prettierrc` applies to `frontend/tests/`, and `npm run format` covers it.
`npx --no-install prettier --check "tests/**/*.{ts,tsx,mjs,cjs,json,md}"` exits 1 on three files:
- `tests/dicom-reference/cases.json` and `tests/dicom-reference/fixtures/series20/series.json`: `json.dumps(..., indent=1)` in `generate.py:248`
  and `:305`.
- `tests/dicom-reference/manual-safari-edge-protocol.md`: unaligned tables.

The implementation record says "Prettier clean on the changed frontend files", but that is true only of `src/`.
→ Run `npx prettier --write` on the three files. Make `generate.py` output Prettier-stable, or have its docstring say to run Prettier
after generating.

**QA-R1-3 (MEDIUM): the uncaught JPEG-LS rejection is not a PRB.** "PRB candidate (a)" was seen in each engine during formal verification
(QA saw it too: `Invalid JPEG-LS stream ...` as `pageerror` in Chromium, Firefox and WebKit). It is not a wrong image, but it is a defect
outside this task. Under the overlay and `test-plan-and-report-writer`, an anomaly found in verification is filed, not just reported.
→ File a `minor` PRB (`problem-report-resolution`), and reference it from TC-020.11's results and RISK-003's change analysis.

**QA-R1-4 (LOW): the list of `data:` image sources is incomplete.** The ADR-0025 editorial note and TS-020 ("The only `data:` image sources
in the build are ...") leave out the `data:image/svg+xml` CSS cursors of `@cornerstonejs/tools`' `ClickSegmentTool`
(`tools/annotation/regionSegmentHoverCursors.js`). They are in the `ViewerPage` chunk, and a CSS `cursor: url(data:...)` is an `img-src`
load. The adapter does not register that tool (`cornerstone.ts` `TOOL_CLASSES`: window/level, pan, zoom, stack scroll), so they are never
reached and the decision holds.
→ Add them to the list in both places ("not registered by the adapter").

**QA-R1-5 (LOW): the object counts under the new policy disagree.** The ADR-0025 note says "the 30 reference objects" ran under
`img-src 'self' blob:`. TS-020 says 27, because the three damaged objects were not re-run.
→ Align the ADR note with TS-020.

**QA-R1-6 (LOW): RISK-003 states the heap result too broadly.** RISK-003's change analysis says "nothing of study A in the caches or the
heap" with no engine named. Heap snapshots were taken only in Chromium (`purge.pw.ts`, TS-020 TC-020.13).
→ Add "(heap: Chromium)".

**QA-R1-7 (LOW): PRB-101 `updated` was not bumped.** PRB-101 1.1 still has `updated: "2026-11-28"`, but its 1.1 entry is dated 2026-11-29.
→ Set it to 2026-11-29.

**QA-R1-8 (LOW): the hook-absence check is not repeatable.** `check-dist.mjs` is the only check that a production build carries no
verification hook. It ran once, by hand.
→ Do one of these:
- Append `&& node tests/dicom-reference/check-dist.mjs dist` to `npm run build`.
- Add it as a CI step.
- State in TC-020.11 that it is repeated at each release (TASK-111).

**Observations (not findings).**
- The hook itself is sound:
  - `import.meta.env.MODE === "verify"` is replaced and tree-shaken. QA's production `dist/` has no `__medhubVerify`, and no
    `willReadFrequently` from the hook.
  - A `--mode verify` build has it, and `check-dist.mjs --expect-present` passes on it, so the check discriminates.
  - Nothing at run time enables it, and the Dockerfile builds with `npm run build`.
  - It sits inside the adapter (`adapterBoundary` holds).
  - It reads only pixel values, sizes and `dicomfile:` ids, no identity strings.
- The Playwright specs are not wired into CI. That is acceptable for now: they need a started stack and a verify build, and TASK-111
  (phase 9) owns the per-release run.
- Safari and Edge are pending with the human, which RISK-003 and TS-021 state.
- **Pre-existing, not blocking:** one of three Node 20.19.0 full runs failed in
  `ViewerPage.series.test.tsx` "refuses the whole series when a slice of it cannot be decoded (a truncated slice)". The cause is
  `refused()` at line 432, which asserts `purge` synchronously after `findByText`. The file passed 6 of 6 times alone and 2 of 2 in full
  runs. The helper predates this task; it is a PRB candidate (wrap the `purge` assertion in `waitFor`).

**Verified by QA.**
- RISK-003's proposal is consistent with the evidence:
  - 4 x 2 gives `alarp` from `risk_matrix` row 4, column 2.
  - Severity is not lowered, and probability 1 is not proposed, for stated reasons.
  - It records "Decided by: pending", and no record marks acceptance.
- The record bumps are correct: approved records changed, so `in_review` with a minor version; RISK-001 stays `draft`.
- `img-src` is `'self' blob:` in all four copies, and the drift test kills a `data:` mutant in each copy (4 of 4).
- The new 401 test fails with the `renderError` clause removed.
- The fixtures are synthetic (`Reference^<case>`, `REF-<case>`, birth date 19700101). The WebKit PNGs' eXIf holds only the dimensions.
- No credentials or local paths are committed.

## Round 2 (Software Developer, 2026-11-29)

All eight findings of QA round 1 are addressed; the gates are re-run.

- **QA-R1-1:** `generate.py` sets the damaged-case baseline to `refused` for JPEG-LS and `rendered` for SV1 and JPEG 2000; `cases.json` regenerated (only the `damaged-jls`
  expected outcome and its note changed). On a rebuilt scratch stack (same recipe, synthetic data, credentials in scratch files, torn down afterwards) `reference.pw.ts` passed
  **90 of 90** (30 cases in Chromium, Firefox and WebKit). TS-020 TC-020.11's expected result states the baseline. The generator was also made deterministic (fixed implementation
  class and study UIDs: before, every regeneration changed every committed fixture).
- **QA-R1-2:** Prettier run on the three files; `generate.py` states that Prettier is run after generating; `npx --no-install prettier --check "tests/**/*.{ts,tsx,mjs,cjs,json,md}"`
  exits 0. (The committed `upload.py` also had a precedence bug in its last line, found while rebuilding the stack, and is fixed.)
- **QA-R1-3:** filed **PRB-102** (`minor`, `open`, no CR): a refused JPEG-LS object also raises an uncaught rejection. Cited from TS-020 TC-020.11's results and RISK-003's change analysis.
- **QA-R1-4:** the `ClickSegmentTool` SVG cursors (not registered by the adapter) are in the `data:` source list of the ADR-0025 note and of TS-020.
- **QA-R1-5:** the ADR-0025 note says 27 reference objects, as TS-020.
- **QA-R1-6:** RISK-003 says "(heap: Chromium)". **QA-R1-7:** PRB-101 `updated` is 2026-11-29.
- **QA-R1-8:** `npm run build` ends with `node tests/dicom-reference/check-dist.mjs dist`, so the Docker build of CI (`RUN npm run build`) fails if the hook is in `dist/`; TC-020.11 says so.
  Run locally: the build, the budget check and the hook check pass. The Docker image itself was not built (its `npm ci` downloads packages; not done here); `tests/` is in the build
  context (`.dockerignore` lists only `node_modules`, `dist`, `.env*`).
- **Node 20 flake:** in `ViewerPage.series.test.tsx` the `refused()` helper asserts `purge` inside `waitFor`. On Node 20.19.0 the file passed 10 of 10 runs and the full suite twice
  (890 passed, 24 skipped).
- **Gates (round 2).** Node 24.22.2: lint, typecheck, `npm test -- --run` 65 files, 914 passed, build with budget 162.45 kB gzip against 165.00 kB; Node 20.19.0 as above; Prettier clean;
  infra unittests 189 passed. Backend and DICOM module suites: no backend change in round 2, round 1 result stands (1775 passed, 10 skipped, 95.24 %; 91 passed).
  Traceability: 0 errors (`docs/reports/gap-report-2026-11-29.md`, regenerated).

## QA review, round 2 (2026-11-29): APPROVED

All eight round-1 findings and the Node 20 flake are fixed, and QA verified each fix itself. Approved: this task and TS-011 1.10,
TS-019 1.12, TS-020 1.7, TS-021 1.3 and TASK-247 1.8 (status only). These stay as they are, because their approval is not QA's:
- RISK-003 1.9 `in_review`: the proposed residual 4 x 2 `alarp` is for the human's acceptance.
- RISK-001 1.9 `draft`.
- PRB-101 and PRB-102 `open`.
- SOUP-039 and SOUP-045 `in_review`.
- ADD-022 `in_review`.

**What QA checked for each fix**
- **QA-R1-1:**
  - `cases.json` differs from round 1 only in `damaged-jls`: `expectedOutcome` and `note`.
  - `reference.pw.ts` passed 90 of 90 on QA's scratch stack: stub API, the branch's reverse proxy and SPA policy, a `--mode verify`
    build from a clean copy, and Chromium, Firefox and WebKit.
  - Damaged cases: SV1 and JPEG 2000 `rendered`, JPEG-LS `refused`. Worst grey error 0.61, modality-LUT error 0, 0 CSP events.
- **Generator determinism:**
  - Two regenerations (reference set, and a 20-slice series of 128) are byte-identical to each other.
  - They are byte-identical to the 30 committed fixtures and the 20 `series20` slices. `cases.json` and `series.json` are equal after
    Prettier.
  - Against the round-1 fixtures, only `ImplementationClassUID` (and its group length) changed, and the pixel data is equal in all 30.
    So the round-1 evidence stands.
- **`upload.py`:**
  - The last line was `OUT / f"...".write_text(...)`, which raises `AttributeError` because `write_text` binds to the str.
    It is now parenthesised.
  - The re-run path no longer needs an existing map.
- **QA-R1-2:** `npx --no-install prettier --check src/modules/dicom-viewer tests package.json` exits 0.
- **QA-R1-3:** PRB-102 (`minor`, `open`) has a complete safety evaluation, and TS-020 and RISK-003 cite it.
- **QA-R1-4 to QA-R1-7:** fixed as asked.
  - The ADR-0025 note and TS-020 name the `ClickSegmentTool` cursors and say 27 objects.
  - RISK-003 says "(heap: Chromium)".
  - PRB-101 is `updated` 2026-11-29.
- **QA-R1-8:** `npm run build` ends with `check-dist.mjs dist`.
  - QA built the frontend Docker image from a clean copy (tracked and untracked files, `.dockerignore` applied); its `npm ci`
    installed the locked dependencies.
  - The build passed, and both checks ran inside it: `budget 165.00 kB gzip: within the budget` and `dist: the verification hook is
    absent, as expected`.
  - The image's `/usr/share/nginx/html` has no `__medhubVerify`, no `.dcm` and no spec. Its policy is `img-src 'self' blob:`.
  - A `--mode verify` dist fails the plain check (exit 1), also when it is named `dist` as in the build.
  - CI builds this image (`docker build -t medhub-frontend:ci ./frontend`), so TS-020's "the Docker build of CI enforces it" is accurate.
- **Node 20 flake:** `refused()` now waits for `purge`. On Node 20.19.0 the file passed 10 of 10, and the full suite passed twice
  (890 passed, 24 skipped).

**Findings (LOW, not blocking)**
- **QA-R2-1 (LOW): leftovers in the reference tooling.**
  - `generate.py:32` still imports `generate_uid`, which round 2 left unused.
  - `generate.py:241` `random.seed(number)` has no consumer: the UIDs are built from `number`, and its comment says otherwise.
  - `upload.py` hard-codes the `-r2` suffix in the entry descriptions (`series20-r2`, `ct150-r2`, `multiframe150-r2`, and `<id>-r2`
    for a partial reference upload). It names the developer's re-run, not the tool's.
  - → Remove the import and the seed line. Drop the `-r2` suffixes, or take a suffix from an argument. Do this in TASK-111, or now if
    the commit is still open.

**Observation.** One Node 24 full run had a timeout (5 s) in `cornerstone.realTools.test.ts`, a file this task does not change. That run
was concurrent with QA's Docker build. Two later runs on an idle machine passed 914 of 914.

**Gates (QA, round 2).**

| Gate | Result |
|---|---|
| Node 24.22.2: `npm ci`, lint, typecheck | exit 0 |
| Node 24.22.2: `npm run build` | exit 0; 162.45 kB gzip against 165.00 kB; hook check absent |
| Node 24.22.2: Vitest | 914 passed, twice |
| Node 20.19.0: Vitest | as above |
| `python3 -m unittest discover -s infra/tests` | 189 OK |
| Frontend Docker image | built, as above |
| Traceability (fallback parser; phase scope plus TS-011, PRB-101, PRB-102 and ADD-022, 40 records out of 516) | 0 errors. Before these approvals: 27 W5 warnings (approved records that link to records still in review), as in `docs/reports/gap-report-2026-11-29.md`. After them: 35 W5, the newly approved records linking to RISK-003, the SRs and ADD-022, which are still in review. |

## Safari manual pass (2026-11-29)

After the QA approval the owner ran the manual protocol in Safari (Safari 26.6.2 on macOS 26.6.2 (25G83)): checks 1 to 8 passed, recorded in
`frontend/tests/dicom-reference/manual-safari-edge-protocol.md`, TS-020, TS-021 and RISK-003 1.10. This supersedes the "Safari pending" statements of the records above, which
are kept as written at their date. Edge is still not run.

## Version history

- 1.0 (2026-11-27) — Draft (viewer phase Plan stage, Software Architect role).
- 1.1 (2026-11-27) — Plan-stage decisions: H-5 (Playwright dev tooling for Chromium, Firefox, WebKit;
  manual Safari and Edge), H-2 (b) fixtures for the lossless compressed syntaxes, H-7 Node versions;
  depends on TASK-247 and runs under its CSP. Stays `draft`. Same version (2026-11-27, Software Architect role,
  after TASK-102 QA round 2): reference cases for cornerstone3D #757 and #1925 (human decision (b)) and a
  damaged-but-complete stream added to step 1; step 2 records the load outcome separately from the grey
  levels so a black render is told apart from a refused load; step 5 carries the TS-020 jsdom correction
  (QA-R2-5) and the SOUP and PRB follow-up. Stays `draft`.
- 1.2 (2026-11-28) — TASK-248 (PRB-100, CR-011) added to the dependencies, in phase order after TASK-103,
  and to the step 6 traceability scope with PRB-100 and CR-011 (Software Architect role). Stays `draft`.
- 1.3 (2026-11-28) — TASK-243 QA round 1 (QA-R1-7, Software Architect role): step 3 gains an order check of
  the timed 150-slice CT uploaded shuffled on a started stack (slice order and per-slice markers), and
  notes QA's indicative headless-Firefox first-image timings as context, not evidence. Stays `draft`.
- 1.4 (2026-11-29) — Implemented (Software Developer role): the reference set, the Playwright specs, the hook, the executed results in TS-020, TS-021, TS-019, SOUP-039, SOUP-045,
  RISK-003 (proposed residual 4 x 2, alarp) and RISK-001, the carried items, the `img-src` decision. `draft` → `in_review`.
- 1.5 (2026-11-29) — QA review round 1 (QA Engineer role): CHANGES REQUESTED (QA-R1-1, QA-R1-2 HIGH; QA-R1-3 MEDIUM; QA-R1-4 to QA-R1-8 LOW). `in_review` → `draft`.
- 1.6 (2026-11-29) — Round 2 (Software Developer role): QA-R1-1 to QA-R1-8 and the Node 20 flake addressed; PRB-102 filed; `reference.pw.ts` 90 of 90. `draft` → `in_review`.
- 1.7 (2026-11-29) — QA review round 2 (QA Engineer role): APPROVED; acceptance criteria ticked; QA-R2-1 (LOW) recorded. RISK-003 stays `in_review` for the owner's acceptance. `in_review` → `approved`.
- 1.8 (2026-11-29) — Safari manual pass noted; Edge stays pending. Content change to an approved record, so `in_review`;
  QA or the owner approves.
