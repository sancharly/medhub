---
id: "TASK-275"
type: task
title: "Upgrade react-router-dom and the production npm packages that have advisory fixes"
status: approved
version: "1.5"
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

- [x] AC 1 — `react-router-dom` is 7.18.8 (7.18.5 or later) and `npm audit --omit=dev` on the new lock reports no advisory fixed by refreshing lock entries within the current versions (`npm audit fix` without `--force`); the remaining ones are listed with their parent and reachability. The `adm-zip` item (fixed by Cornerstone 5.27 or later, which removes `dcmjs`) is handled by the Cornerstone upgrade task per CR-012 D-25, not here. `npm ci` from the lock is reproducible on Node 20 and Node 24.
- [ ] AC 2 — No regression: `npm run lint`, `npm run typecheck`, the full vitest suite, `npm run build` (bundle budget at most 165 kB gzip, SR-026 AC 7; the DICOM reference `check-dist`) on Node 20; the hosted end-to-end run and the five workflow specs on three engines; the routing tests (`routeRoles`, `App.lazy`, the navigation specs) unchanged and passing.
- [x] AC 3 — SOUP records match the lock: SOUP-027 `soup_version` equals the resolved version, `anomaly_review` dated with the source cited (the GitHub advisory database and the package's release notes for the exact version); each other changed record likewise; all `in_review`. `image-pins` and `openapi-lint` stay green.
- [x] AC 4 — `traceability-check` on TASK-275, PRB-132, SOUP-027 and every changed SOUP record, SR-019, RISK-010, CR-012: 0 errors.
- [x] AC 5 — The security review `docs/security/security-review-mvp.md` is updated for this change before the human signs TASK-113: the `npm audit` result re-run on the new lock, PRB-132 marked partly resolved with the commit (`adm-zip` by the Cornerstone task, CR-012 D-25; QA round 2).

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

## Verification results (Software Developer, 2026-12-21)

| Check | Result |
|---|---|
| `npm ci` from the new lock | Node 20.19.0 (npm 10.8.2) and Node 24.22.2 (npm 11.19.1, scratch copy): lock unchanged |
| `npm audit --omit=dev` | 19 (11 moderate, 8 high) before; 12 (11 moderate, 1 high, 0 critical) after; full audit 40 → 35 |
| `npm run lint`, `npm run typecheck` | exit 0 |
| `npx vitest run` | 64 files passed, 4 skipped; 957 tests passed, 24 skipped |
| `npm run build` | initial JavaScript 163.16 kB gzip against the 165 kB budget (margin under 2 kB: a later router or MUI upgrade needs care); `check-dist` passed |
| `run-ci.sh production`, chromium, firefox, webkit, `E2E_PROJECT=medhub-t275` | five workflow specs 144 passed, 3 skipped as before; `prb113` 1 passed; viewer `controls` and `csp` 6 passed; 150-slice series (`ct150`, multiframe) 9 passed; exit 0 |
| Security review | `docs/security/security-review-mvp.md` section 4d and section 5 updated |

Not run: the `verify` and `purge` e2e groups, and the hosted CI run (waits for the push).

## QA review — round 1 (2026-12-21, uncommitted on HEAD 4f5f377)

**Verdict: CHANGES REQUESTED** (1 MEDIUM, 2 LOW). No box is ticked.

What holds (QA reran these checks in a scratch copy of `frontend/`):

- **Lock and audit.** Only `package.json` (`^7.18.8`) and `package-lock.json` changed: `react-router` and `react-router-dom` 7.18.8, `postcss` 8.5.35, `nanoid` 3.3.20, `source-map-js` 1.3.0, `js-yaml` 4.3.3, `brace-expansion` 1.1.22 and `set-cookie-parser` 2.7.3. No other package and no major version changed. `npm ci` with Node 20.19.0 / npm 10.8.2 and with Node 24.22.2 / npm 11.19.1 leaves the lock byte-identical and installs the same production tree. `npm audit --omit=dev`: 12 advisories (11 moderate, 1 high). Full `npm audit`: 35. Both match the developer's counts.
- **Parents of the refreshed packages.** `postcss`, `nanoid`, `source-map-js`, `js-yaml` and `brace-expansion` sit under `@cornerstonejs/core` → `@kitware/vtk.js`, and `set-cookie-parser` sits under `react-router`. This matches the SOUP-038, SOUP-043 and SOUP-027 notes.
- **Reachability.** QA ran `vite build --sourcemap` on the new lock. `adm-zip`, `uuid`, `shelljs`, `glob`, `js-yaml`, `postcss`, `nanoid`, `source-map-js`, `brace-expansion` and `set-cookie-parser` appear in no source map, and the built JS contains no `adm-zip` or `AdmZip` string. The `dcmjs` builds contain no `adm-zip` reference. `fflate` is in the bundle only through `@kitware/vtk.js/IO/XML/XMLReader.js` (`decompressSync`), and `unzipSync`, the subject of the fflate advisory, does not occur in any built asset. The "not reachable" claims hold.
- **react-router 7.18.1 to 7.18.8.** OSV lists 7 advisories for `react-router` 7.18.0 and none for 7.18.8. The changelog covers optional-segment limits, redirect targets with three or more slashes or a backslash, `href`/`generatePath` validation, RSC/Framework mode and the lazy-discovery manifest. The app uses declarative mode only (`BrowserRouter`, `Routes`/`Route`, `Navigate`, `Outlet`, `useNavigate`, `useLocation`, `useParams`, `Link`). It has no optional segments, no data APIs (`createBrowserRouter`, loaders, actions, `redirect`, `href`, `generatePath`), and every navigation target is an internal constant (`roleLanding`, menu paths, `-1`). No behaviour change applies.
- **Checks.** On Node 20.19.0: lint 0 and typecheck 0. Full vitest: 957 passed, 24 skipped. The 2 drift-test failures came from QA's scratch copy, which lacked the backend `openapi.json`; with the file copied in they pass. `npm run build`: initial JS 163.16 kB gzip against the 165 kB budget, and `check-dist` passes.
- **Records.** SOUP-027 has `soup_version` 7.18.8, `anomaly_review` 2026-12-21 and its sources. SOUP-038 to SOUP-041 and SOUP-043 carry dated re-reviews. All six are `in_review`, and none still carries `approved_by`, `approved_on`, `approved_digest` or `approval_note`. Records check on TASK-275, PRB-132, SOUP-027/038/039/040/041/043, SR-019, RISK-010 and CR-012: 0 errors. `.editorconfig`: no trailing whitespace and a final newline in every changed doc. Prettier: `frontend/.prettierrc` governs only `frontend/`, so the security review is out of its scope. The new tables in section 4d follow the file's existing unaligned style; HEAD already differs from Prettier output on 154 lines.

Findings:

1. **MEDIUM — the remaining `adm-zip` / `dcmjs` advisory does have a fix within major 5, so AC 1 is not met, and the records say otherwise.**
   - **What npm reports.** On the new lock, `npm audit --omit=dev --json` gives `@cornerstonejs/utils` the value `fixAvailable: @cornerstonejs/utils@5.29.8, isSemVerMajor: false`. The `@cornerstonejs/metadata` advisory range is `<=5.26.0`.
   - **What the registry shows.** `@cornerstonejs/utils` and `@cornerstonejs/metadata` up to 5.26.0 pin `dcmjs` 0.52.0. From 5.27 onward they no longer depend on `dcmjs`. `metadata@5.29.8`, published 2026-12-17 (before this review date), has `@dcmjs-org/core` and `@dcmjs-org/legacy ^1.1.0` as peers, and `utils@5.29.8` depends only on `loglevel`. `dcmjs` 0.53.0 (2026-11-24) also drops `adm-zip`. So the only high advisory left (`adm-zip` 0.5.17, 8 GHSAs) is removable by staying in Cornerstone major 5.
   - **Where the records are inaccurate.** SOUP-040 line 49 says a newer Cornerstone release does not change the `dcmjs` version; that was true on 2026-11-27 but is stale in the 2026-12-21 re-review. SOUP-041 says "no fix available". PRB-132's Resolution says "every remaining one has no fix inside the pinned versions or only through a major version". The security review (section 4d and section 5) says "`adm-zip` through `dcmjs` … no fix".
   - The advisory is not reachable (QA confirmed), so the risk is low. This is a record-accuracy and AC problem, not an exposure.
   - Taking 5.29.x is not a lockfile refresh. It means 12 minor Cornerstone releases, `dcmjs` replaced by `@dcmjs-org/*`, the `dcmjs` override removed, and the viewer's DICOM verification (TS-020, the reference images) rerun. This task's design decision excludes direct-dependency changes beyond react-router.
   - **Fix.** Correct SOUP-040, SOUP-041, PRB-132 and security review sections 4d and 5: a fix exists in Cornerstone 5.27 and later within major 5 (5.29.8 on the review date), and `dcmjs` 0.53 drops `adm-zip`. Then get a human decision. Either (a) take Cornerstone 5.29.x in its own task (for example with TASK-257) and reword AC 1 here to "no fix within the current major versions that this task's design allows", or (b) accept the `adm-zip` item as a known anomaly in REL-001, stating it is not reachable. Record that decision in CR-012.
2. **LOW — the bundle margin is below 2 kB.** Initial JS is 163.16 kB gzip against the 165 kB budget (162.58 kB at TASK-274; react-router 7.18.8 added 0.58 kB). This is not a defect. Note it for TASK-257 and any later upgrade: the Cornerstone upgrade above does not touch the initial chunk (the viewer is lazy), but a router or MUI upgrade will.
3. **LOW — this task has no "Verification results" section.** The developer's runs (Node 20/24 `npm ci`, e2e `medhub-t275` 144 passed / 3 skipped plus `prb113`, `controls`/`csp`, `ct150`) are recorded only in security review section 4d. **Fix:** add the section here, as TASK-272 to TASK-274 did.

Not rerun by QA: the e2e runs on three engines (the developer's results are in section 4d). AC 2's hosted run waits for the push.

## QA review — round 2 (2026-12-21, uncommitted on HEAD 3354cc1)

**Verdict: APPROVED.** AC 1, AC 3, AC 4 and AC 5 are ticked. AC 2 waits for the hosted end-to-end run after the push: run 50816329471 did not contain this task. PRB-132 stays `open` until the Cornerstone task of CR-012 D-25. The SOUP records stay `in_review` for the human.

- **Packages:** `frontend/package.json` and `package-lock.json` are byte-identical to the ones QA checked in round 1, so the round-1 runs still apply (`npm ci` on Node 20 and 24, audit 12/35, sourcemap reachability, lint, typecheck, vitest, build 163.16 kB).
- **Round-1 MEDIUM (fix within major 5): closed.**
  - AC 1 is reworded under D-25.
  - SOUP-040 (lines 49 to 50 and the re-review), SOUP-041, PRB-132 and the security review (section 4d intro, section 5) now state the fix path. The historical section 5 line has a pointer to it.
  - QA re-verified "5.27 and later" in the registry. `@cornerstonejs/metadata` and `utils` 5.26.0 pin `dcmjs` 0.52.0. 5.27.0 exists: `metadata` 5.27.0 has the `@dcmjs-org/core ^1.1.0` peer and `utils` 5.27.0 has no dependencies. `dcmjs` 0.53.0 does not declare `adm-zip`.
- **Round-1 LOW 2 (bundle margin): closed.** It is recorded in Verification results. **LOW 3 (Verification results section): closed.** Its figures match QA's round-1 runs, and the developer's e2e counts are consistent (3 projects: 144 = 3 × 48, controls/csp 6, ct150 9).
- **Wording QA corrected (status only, following D-25).** AC 5, the security review (the "Updated" row, the PRB-132 findings row, the 4d heading and the 4d intro) and the first sentence and the QA-decision sentence of PRB-132's Resolution still said PRB-132 is "resolved" by TASK-275, or that it would be `resolved` when QA approves this task. That contradicted D-25 and PRB-132's own Dependency paragraph. They now say "partly resolved", with `adm-zip` left to the Cornerstone task. No content changed apart from these status words.
- **Records.** None of SOUP-027/038/039/040/041/043 has an `approved_*` or `approval_note` field. Records check on TASK-275, PRB-132, SOUP-027/038/039/040/041/043, SR-019, RISK-010 and CR-012: 0 errors. `.editorconfig`: clean.

## Version history

- 1.0 (2026-12-21) — Created (Software Architect role) for PRB-132, CR-012 D-23, plan row 13d, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
- 1.1 (2026-12-21) — Plan gate passed (CR-012 D-24); the human chose to trace the task to SR-019 instead of SR-031, which has no criterion on dependency advisories. `in_review`.
- 1.2 (2026-12-21) — Implemented (Software Developer role): `react-router-dom` 7.18.0 → 7.18.8, five transitive packages refreshed, SOUP-027, 038, 039, 040, 041 and 043 re-reviewed, security review and PRB-132 updated. The approval entered in MedTrace while the work was in progress is withdrawn: re-approval after QA. `in_review`.
- 1.3 (2026-12-21) — QA round 1: CHANGES REQUESTED (1 MEDIUM, 2 LOW; see QA review). `in_review → draft`. The SOUP records stay `in_review`, and PRB-132 stays `open`.
- 1.4 (2026-12-21) — QA round 1 addressed (records only, no package change): AC 1 reworded to what this task does, the `adm-zip` item moved to the Cornerstone upgrade task per CR-012 D-25; SOUP-040, SOUP-041, PRB-132 and the security review corrected (a fix exists in Cornerstone 5.27 and later); Verification results added. `draft → in_review`.
- 1.5 (2026-12-21) — QA round 2: APPROVED. AC 1, 3, 4 and 5 ticked; AC 2 waits for the hosted run after the push. AC 5 wording changed to "partly resolved" (CR-012 D-25). `in_review → approved`. PRB-132 stays `open`; the SOUP records stay `in_review`.
