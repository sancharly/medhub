---
id: "TASK-103"
type: task
title: "DICOM viewer controls: window/level, zoom, pan and slice navigation"
status: draft
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-11-27"
links:
  - target: "SR-018"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "RISK-010"
    relation: mitigates
  - target: "TASK-102"
    relation: relates_to
  - target: "TASK-243"
    relation: relates_to
  - target: "ADD-022"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "frontend", "control:design", "soup"]
---

# TASK-103 — DICOM viewer controls: window/level, zoom, pan and slice navigation

- **Software item / unit:** SI-MOD-DICOM-FE `U-DICOMFE-Controls` (ADD-022).
- **Implements:** SR-018 AC 1 (window level/contrast), AC 2 (zoom), AC 3 (pan), AC 4 (slice navigation;
  the index shown equals the slice rendered), AC 5 (same behaviour in the supported browsers; evidence in
  TASK-246); SR-017 AC 12 (viewport-state part: window/level, zoom and pan of a previous study never shown;
  a study change starts from the new study's initial state). ADR-0008, ADR-0025 decisions 2 and 9.
- **Mitigates:** RISK-003 (controls that cannot misrepresent the image: slice index bound to the
  rendered image id, current window values and a reset always visible), RISK-010 (SOUP-043 reviewed).
- **Depends on:** TASK-102 (viewport and adapter). Slice navigation over multi-file series needs TASK-243;
  over the frames of one multi-frame object it works after TASK-102 alone, so TASK-103 and TASK-243 can be
  built in parallel and the slice tests use a multi-frame fixture.
- **Size:** M.

## Objective

Add a Cornerstone3D tool group bound to the TASK-102 viewport and an on-screen control bar, so every
control can be used with mouse, keyboard and touch, and the display states what it shows.

## Behaviour

- Tools (`@cornerstonejs/tools`): `WindowLevelTool` (primary drag), `PanTool` (middle drag / toolbar
  mode), `ZoomTool` (right drag, wheel with Ctrl, buttons ±), `StackScrollTool` (wheel, arrow keys,
  slider, previous/next buttons). No rotate, flip, invert or measurement tools (not required; a flip could
  invert laterality, RISK-003).
- Display, always on: current window width / center, zoom factor, "slice i of n" taken from the image id
  the viewport has rendered (`viewport.getCurrentImageIdIndex()` after the render event), not from the
  slider value; a "Reset" button restoring the object's default VOI, zoom and pan.
- Slice controls are hidden for a one-image stack; bounded at first and last slice (no wrap).
- Controls fetch nothing (no request after the study is loaded).

## SOUP (same commit as the dependency)

Install `@cornerstonejs/tools` at the TASK-102 version (exact 5.17.2, decision H-6), `--save-exact`; like
the other `@cornerstonejs/*` 5.x framework packages it is pinned exactly at 5.17.2. The codec packages
stay pinned exactly at the version `frontend/package-lock.json` resolved in TASK-102
(`@cornerstonejs/codec-charls` 1.2.7, `@cornerstonejs/codec-openjpeg` 1.3.6, `jpeg-lossless-decoder-js`
2.2.1; ADR-0025 decision 10): this install must not change any codec entry in the lock (check the lock
diff; a changed codec version goes back to the human). Create **SOUP-043**
(`@cornerstonejs/tools` 5.17.2, `in_review`, `relates_to` → ADD-022); body covers the peers that enter the
lock (`d3-array` 3.2.4, `d3-interpolate` 3.0.1, `@types/d3-*` (types only), `clipper2-ts` 2.0.1,
`lodash.get` 4.4.2). **SOUP-044** is reserved for `@kitware/vtk.js` 36.4.1 if TASK-102's review decides it
needs its own record; otherwise unused. Add `relates_to` → SOUP-043 on RISK-003.

## Files

- `frontend/package.json`, `package-lock.json`.
- `frontend/src/modules/dicom-viewer/cornerstone.ts` (tool group creation and binding, still the only
  Cornerstone import), `tools.ts` (configuration table), `ViewerControls.tsx` (MUI), `ViewerStatus.tsx`
  (window, zoom, slice display), `Viewport.tsx` (attach the group, render controls).

## Tests (write first; adapter mocked)

`frontend/src/modules/dicom-viewer/ViewerControls.test.tsx`, `ViewerStatus.test.tsx`:
- Each control calls the adapter with the expected tool and direction (SR-018 AC 1 to AC 3).
- Slice next/previous/slider/keys change the requested index, bounded at 0 and n-1; the displayed
  "slice i of n" follows the adapter's rendered-index event, not the request (SR-018 AC 4; a mock that
  renders a different index than requested shows the rendered one).
- One-image stack: no slice controls. Reset restores the default VOI, zoom and pan.
- Change window, zoom and pan on study A, open study B: B starts at its own default VOI, zoom and pan and
  slice 1, and the status shows B's values (SR-017 AC 12).
- No network request from any control (MSW records none after load).

## Verification records

- **TS-021** (new, `verifies` SR-018; `level:unit`, `level:system`): TC-021.1 to TC-021.5 for the cases
  above. The browser cases (AC 5 and slice-index correctness on rendered pixels) are added by TASK-246.

## Verification

- Locally on Node 24.22.2, as CI (H-7): `cd frontend && npm ci && npm run lint && npm run typecheck &&
  npm test -- --run && npm run build`; budget unchanged for the initial payload. Node 20.19.0
  compatibility run of `npm test -- --run`.
- Manual on a started stack: each control on a CT multi-frame and an X-ray object, recorded in the task.
- `traceability-check` on TASK-103, TS-021, SOUP-043, RISK-003: 0 errors. `graphify update .`.

## Acceptance criteria

- [ ] Window/level, zoom, pan and slice navigation work and update the image (SR-018 AC 1 to AC 4).
- [ ] The slice display shows the rendered index; current window and zoom are visible; Reset works (RISK-003).
- [ ] No rotate/flip/invert; no request from controls.
- [ ] SOUP-043 `in_review` with a dated anomaly review; TS-021 written.

## Version history

- 1.0 (2026-07-07) — Draft (phase 8 plan).
- 1.1 (2026-11-27) — Rewritten for today's code at the #29 Plan stage (Software Architect role): stack-only
  tools via the adapter (ADR-0025), rendered-index slice display, visible window/zoom and Reset, no flip or
  rotate; SOUP-043 named; TS-021 named; cross-browser evidence moved to TASK-246 (TASK-111 still covers
  the per-release pass); `mitigates` RISK-003, RISK-010 added; per-task branch replaced. Stays `draft`.
- 1.2 (2026-11-27) — Plan-stage decisions: SR-017 AC 12 viewport-state part and its A-then-B test added
  (H-1); exact 5.17.2 pin (H-6); Node 24.22.2 locally with a Node 20 compatibility run (H-7). Stays
  `draft`.
- 1.3 (2026-11-27) — Plan gate follow-up (Software Architect role): ADR-0025 accepted; the pin is stated
  as confirmed: `@cornerstonejs/tools` and the other 5.x framework packages exactly 5.17.2, the codec
  packages exactly at TASK-102's lock-resolved versions, unchanged by this install. Stays `draft`.
