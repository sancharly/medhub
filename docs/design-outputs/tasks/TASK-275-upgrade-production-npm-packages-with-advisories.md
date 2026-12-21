---
id: "TASK-275"
type: task
title: "Upgrade react-router-dom and the production npm packages that have advisory fixes"
status: in_review
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
links:
  - target: "SR-019"
    relation: implements
  - target: "SR-026"
    relation: implements
  - target: "RISK-010"
    relation: mitigates
  - target: "RISK-001"
    relation: mitigates
  - target: "SOUP-027"
    relation: relates_to
  - target: "ADD-018"
    relation: relates_to
  - target: "PRB-132"
    relation: relates_to
  - target: "TASK-257"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-132", "frontend", "soup", "security", "control:protective"]
---

# TASK-275 — Upgrade react-router-dom and the production npm packages that have advisory fixes

- **Software item / unit:** SI-FE-SHELL (ADD-018) routing; the frontend production dependency tree (`frontend/package.json`, `frontend/package-lock.json`)
- **Implements:** SR-019 (the supported browsers the frontend packages serve; CR-012 D-24); SR-026 AC 7 (initial payload at most 165 kB gzip) re-verified after the upgrade
- **Mitigates:** RISK-010 (unreviewed SOUP change: every changed package is reviewed and recorded), RISK-001
- **Resolves:** PRB-132 (`minor`), through CR-012 (D-23)
- **Depends on:** nothing unfinished; can run in parallel with TASK-272 to TASK-274. TASK-257 (SOUP and support review, `draft`) runs after it and starts from the records it updates.
- **Size:** M (lockfile change, SOUP records, full frontend and e2e verification)

## Objective

The production dependency tree built into the frontend image has no advisory for which a fix exists within the current major versions, and every SOUP record matches what is built.

## Defect (from PRB-132)

`npm audit --omit=dev` (2026-12-21): 19 advisories, 8 high. Direct: `react-router` and `react-router-dom` 7.18.0 (fixed in 7.18.5). Transitive with a fix: `postcss`, `nanoid`, `source-map-js`, `js-yaml`, `brace-expansion`. No fix: `adm-zip` through `dcmjs` 0.52.2, and moderate items in `@cornerstonejs/*`, `@kitware/vtk.js`, `fflate`, `glob`, `shelljs`, `uuid`.

## Design decision (Architect)

- Raise `react-router-dom` to the latest 7.x patch release at the time of the task that fixes the advisories (7.18.5 or later; the lock pins the exact version, and `react-router` follows it). No major version change of any package.
- Update the transitive packages with a fix by refreshing only their lock entries (`npm update <name>` or `npm audit fix --omit=dev` without `--force`), so no direct dependency changes beyond react-router. Any fix that needs `--force` or a major version is not taken here; it is recorded.
- For every advisory left (no fix, or a fix only through a major version), record in the SOUP anomaly review of the direct parent the advisory, the version, and whether the vulnerable code is reachable in the built app (the PRB's reasoning: `adm-zip` is not imported by the `dcmjs` build and absent from `dist/assets`; the `react-router` framework-mode items do not apply to library mode). A reachable one becomes a PRB.
- Development-only advisories (`vite`, `vitest`, `@vitest/coverage-v8`, `tinypool`, `cross-spawn`; Python `black`, `certifi`) are out of scope: not SOUP, not built into an image. They are listed in the TASK-113 review as observed.
- SOUP management (`soup-management`): SOUP-027 gets the new `soup_version`, the anomaly review of the exact version with source and date, and a change-log line with this impact analysis; each direct parent of an updated transitive package gets a body note; all changed records `in_review`.

## Files likely touched

- `frontend/package.json` (react-router-dom range), `frontend/package-lock.json`
- `docs/soup/SOUP-027-react-router.md` and the SOUP records of the direct parents of the updated transitive packages (found from `npm ls <name> --omit=dev`), e.g. SOUP-038 to SOUP-047 for the Cornerstone tree
- no source change expected; if the upgrade needs one, it is limited to routing and named in the handoff

## Acceptance criteria

- [ ] AC 1 — `npm audit --omit=dev` on the new lock reports no advisory that has a fix within the current major versions; the remaining ones are listed in the handoff with their parent and reachability. `npm ci` from the lock is reproducible on Node 20 and Node 24.
- [ ] AC 2 — No regression: `npm run lint`, `npm run typecheck`, the full vitest suite, `npm run build` (bundle budget at most 165 kB gzip, SR-026 AC 7; the DICOM reference `check-dist`) on Node 20; the hosted end-to-end run and the five workflow specs on three engines; the routing tests (`routeRoles`, `App.lazy`, the navigation specs) unchanged and passing.
- [ ] AC 3 — SOUP records match the lock: SOUP-027 `soup_version` equals the resolved version, `anomaly_review` dated with the source cited (the GitHub advisory database and the package's release notes for the exact version); each other changed record likewise; all `in_review`. `image-pins` and `openapi-lint` stay green.
- [ ] AC 4 — `traceability-check` on TASK-275, PRB-132, SOUP-027 and every changed SOUP record, SR-019, RISK-010, CR-012: 0 errors.
- [ ] AC 5 — The security review `docs/security/security-review-mvp.md` is updated for this change before the human signs TASK-113: the `npm audit` result re-run on the new lock, PRB-132 marked resolved with the commit.

## Verification

```
cd frontend && npm ci && npm audit --omit=dev
cd frontend && npm run lint && npm run typecheck && npm test -- --run && npm run build   # Node 20
frontend/tests/e2e/run-ci.sh <group>   # every group, Node 20
```

## Record updates in this task

- **SOUP-027** and the other changed SOUP records, `in_review` for the human.
- **PRB-132:** Resolution filled, with the list of remaining advisories and their reachability; `resolved` when QA approves.
- **TASK-257:** no change to its record; it starts from these SOUP versions.

## Risks

| Risk | Mitigation |
|---|---|
| A patch release of react-router changes routing behaviour | AC 2 runs the unit, route and five workflow specs on three engines |
| A transitive update grows the bundle over 165 kB | AC 2 runs the budget check |
| The Safari pass (TASK-256) ran on the old tree | TASK-256 runs after this task (CR-012 plan) |

## Version history

- 1.0 (2026-12-21) — Created (Software Architect role) for PRB-132, CR-012 D-23, plan row 13d, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
- 1.1 (2026-12-21) — Plan gate passed (CR-012 D-24); the human chose to trace the task to SR-019 instead of SR-031, which has no criterion on dependency advisories. `in_review`.
