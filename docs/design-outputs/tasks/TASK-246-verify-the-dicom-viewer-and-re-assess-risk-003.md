---
id: "TASK-246"
type: task
title: "Verify the DICOM viewer on a started stack and re-assess RISK-003"
status: draft
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-28"
links:
  - target: "SR-017"
    relation: implements
  - target: "SR-018"
    relation: implements
  - target: "SR-026"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "RISK-001"
    relation: mitigates
  - target: "TASK-111"
    relation: relates_to
  - target: "TASK-112"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "verification", "control:protective"]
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

- [ ] Every RISK-003 viewer control row has executed evidence or a stated reason it has none.
- [ ] RISK-003 re-scored from the evidence, `in_review`; acceptability left to the human.
- [ ] The #757, #1925 and damaged-but-complete cases executed, each outcome recorded as rendered or refused
      apart from its grey levels; a PRB for #757 or #1925 if it reproduces.
- [ ] SR-026 AC 3 measured; TS-019 TC-019.5 closed or its remaining gap stated.
- [ ] Full suites green; `traceability-check` 0 errors.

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
