---
id: "PRB-132"
type: problem-report
title: "npm audit reports 19 advisories in the production dependency tree, 8 of them high"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
criticality: minor
links:
  - target: "SR-031"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "RISK-001"
    relation: relates_to
tags: ["security", "found-in:TASK-113", "github:sancharly/medhub#30"]
---

# PRB-132 — npm audit reports 19 advisories in the production dependency tree, 8 of them high

## Observed

Retrospective security review of 2026-12-21 (TASK-113), `npm audit --omit=dev` on the frontend (npm 9.6.7, registry reachable): 19 vulnerabilities (11 moderate, 8 high, 0 critical). Direct: `react-router` and `react-router-dom` 7.18.0 (high, fix available at 7.18.5). Transitive with a fix: `postcss`, `nanoid`, `source-map-js`, `js-yaml`, `brace-expansion`. No fix: `adm-zip` through `dcmjs` 0.52.2, and moderate items in `@cornerstonejs/*`, `@kitware/vtk.js`, `fflate`, `glob`, `shelljs`, `uuid`. The full audit adds development-only items, 5 of them critical (`vite` <= 6.4.5, `vitest`, `@vitest/coverage-v8`, `tinypool`, `cross-spawn`), and `pip-audit` reports `black` and `certifi` in the Python development set; neither set is built into an image.

## Impact

Most `react-router` advisories concern server rendering and framework mode, which the app does not use. Two apply to library mode (path-matching ReDoS, `redirect()` with a tab character); the app navigates only to fixed paths and `LoginPage` ignores `?next`. `adm-zip` is not imported by the `dcmjs` build nor present in `dist/assets`. Reachability of the other items was not established. Overlaps the SOUP review of TASK-257.

## Investigation

Not fixed here. Direction: upgrade `react-router-dom` to 7.18.5 or later and the transitive packages with a fix, record the remaining ones in the SOUP anomaly review (TASK-257) with the reachability reasoning above.

## Safety evaluation

No effect on data integrity or a clinical decision. Proposed `minor`: no reachable path was found; revise to `major` if a review shows one for the `react-router` library-mode advisories. No released version is in use. The criticality is proposed by the reviewer; the human sets it.

## Resolution

Not fixed. Found by the retrospective security review `docs/security/security-review-mvp.md`, which does not change code.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3. `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `minor` by the human (CR-012 D-23). `open`.
