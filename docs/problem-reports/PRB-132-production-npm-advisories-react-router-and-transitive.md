---
id: "PRB-132"
type: problem-report
title: "npm audit reports 19 advisories in the production dependency tree, 8 of them high"
status: open
version: "1.4"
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

Partly resolved by TASK-275 (CR-012 D-23), in the commit of TASK-275; `adm-zip` is removed by the Cornerstone 5.29.x task (CR-012 D-25) (the commit cannot name its own hash; `docs/security/security-review-mvp.md` section 4d names the task, and the human's sign-off of TASK-113 records the commit).

- `react-router-dom` (and `react-router`) 7.18.0 → 7.18.8 (range `^7.18.8`, lock pinned); the seven advisories OSV lists for 7.18.0 are fixed in 7.18.2 to 7.18.5, OSV lists none for 7.18.8 (SOUP-027).
- Transitive packages with a fix refreshed in `frontend/package-lock.json` by `npm audit fix --omit=dev` (no `--force`, no major version): `postcss` 8.5.15 → 8.5.35, `nanoid` 3.3.13 → 3.3.20, `source-map-js` 1.2.1 → 1.3.0, `js-yaml` 4.2.0 → 4.3.3, `brace-expansion` 1.1.15 → 1.1.22, and `set-cookie-parser` 2.7.2 → 2.7.3 (with `react-router`). No direct dependency changed except `react-router-dom`; no source change.
- `npm audit --omit=dev`: 19 vulnerabilities (11 moderate, 8 high) before, 12 (11 moderate, 1 high) after. The remaining ones are: `adm-zip` (high), which has a fix inside major 5 of Cornerstone: Cornerstone 5.27 and later (5.29.8 on 2026-12-21) no longer depend on `dcmjs`, and `dcmjs` 0.53.0 drops `adm-zip`; the upgrade is taken in a separate task (CR-012 D-25). Until then `adm-zip` is not reachable: no source map or built asset references it. The others (`uuid`, `fflate`, `shelljs`, `glob` and the packages that depend on them) have no fix inside the pinned versions or only through a major version.

Remaining advisories and reachability (published information plus the source map of a `vite build --sourcemap` of the new lock, which lists no `adm-zip`, `uuid`, `shelljs`, `glob`, `js-yaml`, `brace-expansion`, `postcss`, `nanoid` or `source-map-js`; evaluated in the SOUP record of the direct parent, 2026-12-21):

| Package | Advisory | Parent (SOUP) | Reachable in the built app |
|---|---|---|---|
| `adm-zip` 0.5.17 (high, 8 advisories) | ZIP extraction and allocation; removed by the Cornerstone upgrade of CR-012 D-25 | `dcmjs` 0.52.2 via `@cornerstonejs/metadata` and `utils` (SOUP-040, SOUP-041) | No: not referenced by the `dcmjs` builds, not in the bundle or `dist/assets` |
| `uuid` 9.0.1 (moderate) | GHSA-w5hq-g745-h8pq, `buf` argument of v3/v5/v6 | `@cornerstonejs/dicom-image-loader` (SOUP-039) | No: nothing imports it; not in the bundle |
| `fflate` 0.7.3 (moderate) | GHSA-px8p-9vwx-vf98, `unzipSync` | `@kitware/vtk.js` via `@cornerstonejs/core` and `tools` (SOUP-038, SOUP-043) | No: only `decompressSync` is imported; no ZIP is ever given to it |
| `shelljs` 0.8.5, `glob` 7.2.3 (moderate) | GHSA-c6wh-w8c3-cv3g (fix only in glob 14) | `@kitware/vtk.js` (SOUP-038, SOUP-043) | No: command-line tooling, not in the bundle |
| `dcmjs`, `@cornerstonejs/*`, `@kitware/vtk.js` | listed by `npm audit` only through the packages above | SOUP-038 to SOUP-043 | As the packages above |

No remaining advisory is reachable, so none becomes a PRB. The development-only advisories (`vite`, `vitest`, `@vitest/coverage-v8`, `tinypool`, `cross-spawn`; `black`, `certifi`) stay out of scope and are listed in the security review. The review is updated in section 4d.

Verification: lint, typecheck, 957 unit tests, `npm run build` (initial JavaScript 163.16 kB gzip against the 165 kB budget), `npm ci` on Node 20.19.0 and Node 24.22.2 reproduce the lock, and `run-ci.sh production` on Chromium, Firefox and WebKit (144 passed, 3 skipped as before; `prb113` 1 passed; viewer production 6 passed; 150-slice series 9 passed). **Dependency:** the `react-router` and in-range transitive fixes land in TASK-275; `adm-zip` lands in the Cornerstone 5.29.x task (CR-012 D-25, to be planned). The PRB is resolved only after both; At the QA of TASK-275, QA left it `open` until the Cornerstone task. Status stays `open` here; the human closes it.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3. `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `minor` by the human (CR-012 D-23). `open`.
- 1.2 (2026-12-21) — Resolution written by TASK-275 (Software Developer role). `open` until QA approves TASK-275.
- 1.3 (2026-12-21) — Resolution corrected after QA round 1 of TASK-275: `adm-zip` has a fix inside Cornerstone major 5 (5.27 and later), taken in its own task (CR-012 D-25); dependency on that task stated. `open`.
- 1.4 (2026-12-21) — QA approved TASK-275 (round 2). Resolution wording changed to "partly resolved" (CR-012 D-25). Stays `open` until the Cornerstone 5.29.x task removes `adm-zip`.
