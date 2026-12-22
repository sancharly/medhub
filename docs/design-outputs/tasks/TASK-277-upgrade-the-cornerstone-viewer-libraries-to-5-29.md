---
id: TASK-277
type: task
title: Upgrade the Cornerstone viewer libraries to 5.29.x, which drops dcmjs and adm-zip
status: approved
version: "1.0"
author: Carlos Santiago Liceras
created: "2026-12-21"
updated: "2026-12-22"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-22"
approved_digest: a8e71f11b79dccc555d1236b32df3641fae89ddbf892e6b36bb120b0b38999a0
approval_note: self-approved
links:
  - target: SR-017
    relation: implements
  - target: SR-018
    relation: implements
  - target: SR-019
    relation: implements
  - target: SR-026
    relation: implements
  - target: RISK-003
    relation: mitigates
  - target: RISK-010
    relation: mitigates
  - target: RISK-001
    relation: mitigates
  - target: ADD-022
    relation: relates_to
  - target: SOUP-038
    relation: relates_to
  - target: SOUP-039
    relation: relates_to
  - target: SOUP-040
    relation: relates_to
  - target: SOUP-041
    relation: relates_to
  - target: SOUP-043
    relation: relates_to
  - target: TS-020
    relation: relates_to
  - target: TS-021
    relation: relates_to
  - target: PRB-132
    relation: relates_to
  - target: PRB-124
    relation: relates_to
  - target: TASK-275
    relation: relates_to
  - target: TASK-256
    relation: relates_to
  - target: TASK-113
    relation: relates_to
  - target: CR-012
    relation: relates_to
tags:
  - phase:9-integration-system-testing-compliance
  - issue:30
  - cr:CR-012
  - prb:PRB-132
  - frontend
  - dicom-viewer
  - soup
  - security
  - control:design
---

# TASK-277 — Upgrade the Cornerstone viewer libraries to 5.29.x, which drops dcmjs and adm-zip

- **Software item / unit:** SI-MOD-DICOM-FE (ADD-022), the DICOM viewer module and its libraries: `@cornerstonejs/core`, `dicom-image-loader`, `metadata`, `utils`, `tools` (SOUP-038, 039, 040, 041, 043); `frontend/package.json`, `frontend/package-lock.json`
- **Implements (re-verified on the new libraries):** SR-017 AC 1 to AC 12 (opening and rendering, transfer syntaxes, series order, identity panel, no state of another study); SR-018 AC 1 to AC 5 (viewer controls); SR-019 (the supported browsers); SR-026 AC 3 (first image within 10 s) and AC 7 (initial payload at most 165 kB gzip); SR-031 AC 2 (the viewer stays within the Content-Security-Policy)
- **Mitigates:** RISK-003 (incorrect rendering: the reference-image and identity controls rerun on the new code), RISK-010 (SOUP change reviewed and recorded), RISK-001 (cache purge rerun)
- **Resolves:** the last high production advisory of PRB-132 (adm-zip 0.5.17 through dcmjs), through CR-012 (D-25)
- **Depends on:** TASK-275 committed (same `package.json` and lock; this task starts from its lock). Independent of TASK-272 to TASK-274 and TASK-276.
- **Size:** M (lockfile and SOUP records; no viewer source change expected; the cost is the verification)

## Objective

The shipped viewer has no high production advisory, and it renders, orders, labels and purges studies exactly as the verified 5.17.2 viewer did.

## Background (D-25, TASK-275 QA review)

`npm audit --omit=dev` after TASK-275: the remaining high advisory is `adm-zip` 0.5.17, pulled by `dcmjs` 0.52.2 under `@cornerstonejs/metadata` and `utils`; npm reports `@cornerstonejs/utils` 5.29.8 as a non-major fix. From 5.27, Cornerstone depends on `@dcmjs-org/core` and `@dcmjs-org/legacy` (`^1.1.0`) instead of `dcmjs`. `adm-zip` is not in the built app (TASK-275 reachability check), so the risk is in the supply chain and the audit result, not a reachable path. The viewer is lazy-loaded, so the initial chunk (163.16 of 165 kB) does not include it.

## Design decision (Architect)

- **Versions.** Move the five exact pins in `frontend/package.json` together to the same 5.29.x patch release (5.29.8 or the latest 5.29 patch at the time of the task); no other major or minor change in the tree beyond what these packages require. `@kitware/vtk.js` follows the version Cornerstone pins; it is recorded, not chosen. The codecs (SOUP-045 to SOUP-047) and `dicom-parser` (SOUP-042) stay at their versions unless 5.29.x requires others; any change is recorded the same way.
- **Override.** Remove `"overrides": { "dcmjs": "0.52.2" }`. After `npm install`, `npm ls dcmjs adm-zip --omit=dev` must show neither.
- **Parser change.** `@cornerstonejs/metadata` now parses with `@dcmjs-org/*`, so the values of the identity panel (SR-017 AC 12: patient name, ID, birth date, study, series, laterality, orientation) come through new code. The identity cases (TC-020.7) and the real-metadata-provider unit tests are therefore part of the required verification, not only the image references.
- **No adaptation by tolerance.** The reference tolerance (1 grey level), the reference images and the PRB-124 skip of the two narrow-window cases on WebKit on Linux (D-20) stay exactly as they are. Any rendering, ordering or identity difference from the references is a PRB and stops the task for a human decision; it is never fixed by changing a tolerance, a reference image or a skip.
- **API changes.** If 5.29.x changes an API the viewer uses (`ViewerPage`, `cornerstone.ts`, `Viewport.tsx`, the metadata provider, the tools), the change is limited to the adapter, named in the handoff, and covered by the existing tests; ADD-022 is updated only if a unit's described behaviour changes.
- **SOUP (`soup-management`).** SOUP-038, 039, 040, 041, 043: new `soup_version`, anomaly review of the exact version with source and date, change-log line with this impact analysis. SOUP-040's body replaces its `dcmjs` section by `@dcmjs-org/core` and `@dcmjs-org/legacy` and records `dcmjs` and `adm-zip` as removed. The two `@dcmjs-org` packages are transitive and no MedHub code imports them, so by the soup-management rule they could stay in SOUP-040's body; because they now parse every DICOM header the viewer shows (a RISK-003 path), each gets its own `soup` element (next free ids, SOUP-048 and SOUP-049 at the time of planning; check), linked `relates_to` ADD-022 and RISK-003 (soup-management allows the SOUP-side link while ADD-022 stays approved). Record the `engines` of each new package against the build Node versions (20 and 24). All changed and new SOUP records `in_review`.

## Files likely touched

- `frontend/package.json`, `frontend/package-lock.json`
- possibly `frontend/src/modules/dicom-viewer/*` (adapter only, if an API changed)
- `docs/soup/SOUP-038`, `-039`, `-040`, `-041`, `-043`, new `SOUP-048`, `SOUP-049`; TS-020, TS-021 (results); PRB-132 (resolution)
- `docs/security/security-review-mvp.md` (the `npm audit` result and the viewer rows)

## Acceptance criteria

- [ ] AC 1 — Supply chain: `npm ci` from the new lock is reproducible on Node 20 and Node 24; `npm ls dcmjs adm-zip --omit=dev` finds neither; `npm audit --omit=dev` reports no high or critical advisory; the remaining moderate ones are listed with parent and reachability in the SOUP records. `image-pins` green.
- [ ] AC 2 — Unit (vitest, full suite, Node 20): every viewer test passes unchanged, including the real-metadata-provider and identity cases of TC-020.7 (`identity.test.ts`, `orientation.test.ts`, `ViewerPage.identity.test.tsx`), the series cases of TC-020.8 to TC-020.10, the transfer-syntax and refusal cases (TC-020.1 to TC-020.6) and TS-021 TC-021.1 to TC-021.5. No test is loosened or skipped.
- [ ] AC 3 — Build: `npm run build` passes, initial payload at most 165 kB gzip (SR-026 AC 7) and the DICOM reference `check-dist`; the viewer chunk size before and after is recorded.
- [ ] AC 4 — Browsers, locally on Chromium, Firefox and WebKit, and in the hosted CI end-to-end run on every engine it covers: `reference.pw.ts` (TS-020 TC-020.11, tolerance 1, the PRB-124 skip unchanged), `controls.pw.ts` (TS-021 TC-021.6, TC-021.7), `series.pw.ts` (TC-020.10, the 150-slice series, every opening within 10 s, SR-026 AC 3, TC-020.12), `csp.pw.ts` (no CSP violation), `purge.pw.ts` (TC-020.13), and the clinical workflow specs (`clinical.pw.ts` and the other workflow specs) pass. The per-engine results and the 150-slice timings before (5.17.2) and after are recorded in the handoff.
- [ ] AC 5 — Any difference from a reference image, a wrong slice order, a changed identity value or a new CSP violation is raised as a PRB and the task stops for the human; no tolerance, reference image or skip is changed (QA checks the diff of `tests/dicom-reference` and the Playwright config).
- [ ] AC 6 — Records: SOUP-038, 039, 040, 041, 043 updated and SOUP-048, SOUP-049 created per soup-management, all `in_review`; TS-020 and TS-021 results updated; `traceability-check` on TASK-277, PRB-132, the SOUP records, TS-020, TS-021, SR-017, SR-018, SR-019, RISK-003, CR-012: 0 errors.
- [ ] AC 7 — The security review `docs/security/security-review-mvp.md` is updated for this change before the human signs TASK-113: the `npm audit --omit=dev` result re-run on the new lock and the viewer rows (SR-031 AC 2, the DICOM path) re-checked at the new commit.
- [ ] AC 8 — TASK-256 (the human's Safari pass) runs after this task is approved, on the upgraded viewer.

## Verification

```
cd frontend && npm ci && npm ls dcmjs adm-zip --omit=dev; npm audit --omit=dev
cd frontend && npm run lint && npm run typecheck && npm test -- --run && npm run build     # Node 20, then Node 24
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts reference.pw.ts controls.pw.ts series.pw.ts csp.pw.ts purge.pw.ts clinical.pw.ts   # started stack, three engines
frontend/tests/e2e/run-ci.sh <group>    # every group; then the hosted CI run
```

## Record updates in this task

- **SOUP-038, 039, 040, 041, 043** (updated) and **SOUP-048, SOUP-049** (new), `in_review` for the human after QA (D-25; the human re-approves after QA).
- **TS-020, TS-021:** results of the rerun on 5.29.x. QA re-approves.
- **RISK-003:** the planned verification of its CR-012 D-25 change analysis (1.11) replaced by the results.
- **PRB-132:** Resolution completed with the removal of `adm-zip`; `resolved` when QA approves TASK-275 and this task.

## Risks

| Risk | Mitigation |
|---|---|
| The new parser reads an identity value differently (encoding, a missing or empty value, a multi-frame tag) | TC-020.7 runs the real metadata provider on the reference objects; a difference is a PRB (AC 5) |
| 12 minor releases change rendering, VOI or decoding | Reference images per modality and transfer syntax on three engines, tolerance unchanged (AC 4, AC 5) |
| A new package needs a Node version the build does not use | AC 1 builds on Node 20 and 24; `engines` recorded in SOUP-048, SOUP-049 |
| WebKit on Linux behaves differently on the two PRB-124 cases | The skip stays as D-20 set it; the cases still run on the other engines; the Safari pass (TASK-256) follows |
| The hosted run is flaky for an unrelated reason | Rerun once as TASK-255 does; a repeated failure is investigated, not retried away |

## Version history

- 1.0 (2026-12-21) — Created (Software Architect role) for PRB-132, CR-012 D-25, plan row 13f, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
