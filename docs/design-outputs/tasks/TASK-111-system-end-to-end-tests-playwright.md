---
id: "TASK-111"
type: task
title: "End-to-end tests of the user workflows"
status: draft
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-11"
links:
  - target: "SR-019"
    relation: implements
  - target: "SR-020"
    relation: implements
  - target: "SR-027"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-102"
    relation: relates_to
  - target: "TASK-103"
    relation: relates_to
  - target: "TASK-255"
    relation: relates_to
  - target: "TASK-256"
    relation: relates_to
  - target: "SR-028"
    relation: relates_to
  - target: "TS-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "frontend", "tests", "control:protective"]
---

# TASK-111 — End-to-end tests of the user workflows

- **Software item / unit:** SI-FE (test code only)
- **Implements:** SR-019 AC 1, SR-020, SR-027 (verification)
- **Mitigates:** RISK-003
- **Depends on:** TASK-115, TASK-253
- **Size:** M (4 spec files and a seed helper)

## Objective

Drive every SR-019 AC 1 workflow in a browser on a started stack. Only the DICOM viewer is covered today.

## Implementation detail

- Specs: sign-in and activation; profile and role data; appointments and consent; clinical entries with upload and the viewer opened from an entry. One spec repeats the key pages at phone, tablet and desktop widths (SR-020).
- Reuse the present `playwright.config.ts`; replace its `T246_*` variables by neutral names only if needed to run both sets.
- Seed through the API; the first administrator comes from TASK-115's command, with a password generated per run.
- For SR-027 AC 4 each user type completes its core task from on-screen text only; the human's judgement is recorded in TASK-256.

## Files likely touched

- `frontend/tests/e2e/*.pw.ts` (new specs), `helpers.ts`, `playwright.config.ts`; TS-012

## Acceptance criteria

- [ ] Every SR-019 AC 1 workflow has a spec that passes on Chromium, Firefox and WebKit locally.
- [ ] No horizontal scrolling and no unreachable control at the SR-020 widths.
- [ ] A non-permitted API call made from the page is refused with 403.
- [ ] The existing viewer specs still pass.

## Verification

With Node 20 and a started stack: `cd frontend && npx playwright test -c tests/e2e/playwright.config.ts`.

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-003 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:protective` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-11) — Split: this task writes the workflow specs; the browser matrix in CI is TASK-255 and the Safari pass TASK-256. The viewer is already covered by `frontend/tests/e2e`. `implements` SR-028 became `relates_to`.
