---
id: "PRB-124"
type: problem-report
title: "A narrow-window 16-bit image is drawn up to 3 grey levels off in WebKit on Linux"
status: open
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-12-18"
updated: "2026-12-18"
criticality: major
links:
  - target: "RISK-003"
    relation: relates_to
  - target: "SR-017"
    relation: relates_to
  - target: "SR-019"
    relation: relates_to
  - target: "TASK-255"
    relation: relates_to
  - target: "TASK-246"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["dicom-viewer", "webkit", "rendering", "found-in:TASK-255"]
---

# PRB-124 — A narrow-window 16-bit image is drawn up to 3 grey levels off in WebKit on Linux

## Observed

Hosted run 50345430157 (commit eda4492, GitHub-hosted Ubuntu, WebKit 27.2 as built by Playwright, no GPU): the reference cases `s757-narrow-declared-sv1` and `s757-narrow-nowindow-sv1` of `reference.pw.ts` (TS-020 TC-020.11) fail the grey-level comparison, worst error 2.43 and 2.65 against the tolerance of 1. The same two cases pass in Chromium and Chrome and Edge on the same runner and in WebKit on macOS (worst 0.57 and 0.55). Every other reference case, including `s757-full-declared-sv1`, passes in WebKit on Linux.

Evidence (the `reference-webkit.jsonl` of the run against the local WebKit run):
- the values the page holds are exact: `values[].cached` and `scalar` equal the stored values (2000, 2009, ... 2099) and `worstModalityError` is 0; only the grey read from the canvas differs;
- both cases hold 12 sample values between 2000 and 2099, with a window of 100 to 120 values wide (one stored unit is 2.1 to 2.55 grey levels);
- the grey levels read on Linux, against macOS, differ at 2063, 2081 and 2099 by 2 to 3 levels and at 2036 by 1; the values below 2048 and the even ones above agree;
- a model in which a value of 2048 or more loses its last bit (rounded down to an even number) gives exactly the grey levels read for `s757-narrow-nowindow-sv1` and the ones of the other case within 1.

## Impact

On the WebKit built for Linux that Playwright runs on a GitHub-hosted runner (no GPU, software GL), a 16-bit image whose values lie above 2048 is drawn with the last bit of the odd values lost. How much that costs depends on the window: one stored unit is 255 divided by the window width in grey levels, so the error grows as the user narrows the window. At the two test windows (100 and 120 values wide) it is up to 3 of 255; at a window 20 values wide it would be about 13. If the loss is one of precision, the step doubles with each doubling of the value above 2048 (2 above 2048, 4 above 4096, up to 32 above 32768), so the error also grows as the values rise. Either way it is outside the TS-020 acceptance (within 1 grey level) of a control of RISK-003, and the object is shown with a different grey than it holds.

Whether a named browser is affected is open. The macOS evidence is Playwright's WebKit with a GPU, not Safari (TS-012, TASK-256), and Safari on iOS and iPadOS has never been run. Chrome, Edge, Firefox (on a Mac) and the Playwright WebKit on a Mac draw the two cases within 1.

## Investigation

Evidence, as above: the page holds the exact values; only the grey read from the canvas differs; a loss of the last bit for values of 2048 or more reproduces one case exactly and the other within 1. The cause is open. Two hypotheses fit:

1. A half-float texture (11 significant bits). Corrected from the first version of this report: vtk.js (under Cornerstone) uses half-float for 16-bit data only when the data range fits within plus or minus 2048 (`hasExactHalfFloat`, `setCanUseHalfFloat` in `@kitware/vtk.js/Rendering/OpenGL/Texture.js`) unless Cornerstone's `preferSizeOverAccuracy` is set, which the viewer does not set. These cases span 2000 to 2100, so that path is refused, and this hypothesis needs a different route to the same texture.
2. A shader float or texture path on that GL with less precision than requested. Not `mediump`: vtk.js starts every shader with `precision highp float` under `GL_FRAGMENT_PRECISION_HIGH` (`@kitware/vtk.js/Rendering/OpenGL/ShaderCache.js`), which WebGL 2 always defines, and no Cornerstone or vtk.js shader uses `mediump`. This agrees with the Mac data: Chromium on SwiftShader reports `mediump` at 10 bits and still draws both cases within 1 grey level. What would fit is a `highp` float that the Linux GL carries in fewer than 24 significand bits, or a texture storage or sampling path on that GL; the `highp` figure in `browser-versions.txt` is the one to read. Whether Safari (macOS or iOS) is affected is open only because it has not been run.

The job now prints, per browser, whether WebGL 2 is available, its renderer, `OES_texture_float_linear`, `EXT_color_buffer_float`, `EXT_texture_norm16` and the fragment shader's `mediump` and `highp` float precision (the `highp` figure is the relevant one) (`getShaderPrecisionFormat`), without asserting anything (`browser-versions.mjs`, in the job summary and `browser-versions.txt`). To do: read that output of the next hosted run; run the two narrow-window reference cases (`s757-narrow-declared-sv1`, `s757-narrow-nowindow-sv1`) in Safari on macOS and on iOS as part of TASK-256's manual protocol; then decide between the options below.

Decision (CR-012 D-20, human): CI skips the two cases, `s757-narrow-declared-sv1` and `s757-narrow-nowindow-sv1`, on WebKit for Linux only (`browserName` webkit and `process.platform` linux, `test.skip` naming this report); WebKit on macOS and every other engine run them unchanged and the tolerance is not loosened. The report stays `open`: the skip hides no result on a supported browser, and the cause and Safari remain to be settled (TASK-256).

## Safety evaluation

RISK-003 (image rendered incorrectly). A grey level is wrong by one stored unit, in proportion to the window and to how far the values lie above 2048; the clinician reads an image that is not exactly the acquired data. The size at the tested windows is small, but a narrower window gives a larger error, and a named browser (Safari, in particular on iOS) may be affected: that is not known. Proposed criticality `major` until the investigation shows that only platforms outside SR-019 are affected; the human sets the final value.

## Resolution

Not yet planned. Options, for the human: (a) accept WebKit on Linux as out of scope for the reference comparison and run the two cases there as an observed difference, recording the reason in TS-020 (a change of the acceptance, the human's decision); (b) make the viewer refuse or warn when the browser's texture path is lossy for 16-bit data (a product change under SR-017); (c) set `preferSizeOverAccuracy` or another exact path where the browser offers one. Nothing was skipped or loosened in TASK-255.

## Version history

- 1.0 (2026-12-18) — Raised from hosted run 50345430157 during TASK-255. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-18) — TASK-255 QA round (H-1): impact stated as growing with a narrower window and higher values; a named browser being affected is open; the half-float point corrected and the `mediump` hypothesis added; the shader precision is now printed per browser; Safari (macOS and iOS) to be run through TASK-256. Proposed criticality `major`; `open`.
- 1.2 (2026-12-18) — TASK-255 QA round 5 (M-1): hypothesis 2 corrected: the shaders run at `highp`, not `mediump` (vtk.js `ShaderCache.js`), consistent with Chromium passing at a 10-bit `mediump`; the fitting route is a reduced-precision `highp` or a texture path on the Linux GL. Proposed criticality stays `major` until Safari is run (TASK-256); `open`.
- 1.3 (2026-12-18) — TASK-255 round 6: investigation line for CR-012 D-20 (CI skips the two cases on WebKit for Linux only). Status `open`; criticality unchanged, the human has not set it.
