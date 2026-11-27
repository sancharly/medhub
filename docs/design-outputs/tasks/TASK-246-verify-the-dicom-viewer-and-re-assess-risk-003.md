---
id: "TASK-246"
type: task
title: "Verify the DICOM viewer on a started stack and re-assess RISK-003"
status: draft
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-27"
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
- **Depends on:** TASK-100 to TASK-103, TASK-242 to TASK-245, TASK-247 (the checks run under the SPA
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
2. **Browser check (H-5: Playwright, pinned exactly as a `devDependency` of `frontend/`, not SOUP):** on
   a started stack
   (`infra/` Compose, branch head), open each fixture through the attachment action and read back, through
   a test-only hook exposed by the adapter in non-production builds (`viewport.getImageData()` /
   `getCurrentImageId()`), the modality-LUT values at the marked pixels, the VOI applied and the rendered
   canvas grey levels; compare with the JSON within ±1 grey level. Slice scroll: the digit read from the
   rendered slice equals "slice i of n" for every i. Browsers: Chromium, Firefox and WebKit through
   Playwright, plus a manual pass on Safari and Edge (SR-019 browsers) following a written protocol, with
   screenshots compared to the reference renderings and the browser versions recorded. Every run is
   through the reverse proxy with TASK-247's CSP active, and the console shows no CSP violation report.
   The test-only hook is absent from the production build (asserted on `dist/`).
3. **SR-026 AC 3:** time from clicking "Open in viewer" to the first rendered frame for a typical study
   (a 150-slice 512 x 512 16-bit CT as one object per slice, and one 150-frame object), five runs each,
   through the proxy; pass at p95 < 10 s.
4. **Purge:** open study A, navigate to study B, then let the session time out; heap snapshot shows no
   Cornerstone cache entry or `fileManager` entry for A after B opens, and none for either after the
   timeout (RISK-001).
5. **Records:**
   - **TS-020**: TC-020.11 (reference images per modality and syntax), TC-020.12 (SR-026 AC 3 timing),
     TC-020.13 (purge in a browser); **TS-021**: TC-021.6 (slice index on rendered pixels), TC-021.7
     (controls per browser, SR-018 AC 5). **TS-019**: TC-019.5's open "first rendered image within 10 s"
     part closed by reference to TC-020.12.
   - **RISK-003**: replace the "planned" verification of each viewer row by the evidence; re-score
     severity_residual / probability_residual from the evidence (expected 4 x 2, alarp, unless the human
     decides otherwise), `acceptability` derived from `risk_matrix`; rewrite the ALARP justification
     (the "viewer is not implemented yet" sentences); `in_review` for the owner's acceptance.
   - **RISK-001**: the cache-purge row's verification.
   - A test report (TR) is not written here: the release (TP/TR/REL) stage does that; this task records
     executed results in the TS and RISK records as TASK-239 did.
6. `traceability-check` over SR-015 to SR-018, SR-026, RISK-001, RISK-003, TS-005, TS-010, TS-019 to
   TS-021, SOUP-038 onwards, PRB-097, CR-009, TASK-100 to TASK-103, TASK-242 to TASK-247: **0 errors**; report the
   warnings. Full suites: backend (`uv run pytest`, coverage gate), frontend (`npm test -- --run`) on
   Node 24.22.2 (locally, as CI; H-7) plus a Node 20.19.0 compatibility run of `npm test -- --run`, build
   and budget, `infra/smoke-test.sh` (including TASK-247's CSP check).

## Acceptance criteria

- [ ] Every RISK-003 viewer control row has executed evidence or a stated reason it has none.
- [ ] RISK-003 re-scored from the evidence, `in_review`; acceptability left to the human.
- [ ] SR-026 AC 3 measured; TS-019 TC-019.5 closed or its remaining gap stated.
- [ ] Full suites green; `traceability-check` 0 errors.

## Version history

- 1.0 (2026-11-27) — Draft (viewer phase Plan stage, Software Architect role).
- 1.1 (2026-11-27) — Plan-stage decisions: H-5 (Playwright dev tooling for Chromium, Firefox, WebKit;
  manual Safari and Edge), H-2 (b) fixtures for the lossless compressed syntaxes, H-7 Node versions;
  depends on TASK-247 and runs under its CSP. Stays `draft`.
