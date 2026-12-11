---
id: "TASK-255"
type: task
title: "Run the end-to-end tests in CI on Chrome, Edge and Firefox"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-019"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "ADD-024"
    relation: relates_to
  - target: "SR-028"
    relation: relates_to
  - target: "TS-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "ci", "tests", "control:protective"]
---

# TASK-255 — Run the end-to-end tests in CI on Chrome, Edge and Firefox

- **Software item / unit:** CI (ADD-024)
- **Implements:** SR-019 (verification)
- **Mitigates:** RISK-003
- **Depends on:** TASK-111
- **Size:** M (workflow, config)
- **Needs:** a push and hosted CI (Chrome and Edge are not installed on the development Mac)

## Objective

One CI job starts the stack and runs the suite on the real Chrome and Edge channels, Firefox, and WebKit as an early check only.

## Implementation detail

- Generated secrets per run; seed as in TASK-111.
- Actions pinned by SHA and images by digest (SR-028 AC 8, `infra/check_image_pins.py`).
- Record each browser version and upload the report. A WebKit result never counts as Safari.
- Specs that need local reference images not in the repository are excluded by name and listed in TS-012.

## Files likely touched

- `.github/workflows/ci.yml`, `frontend/tests/e2e/playwright.config.ts`; ADD-024, TS-012

## Acceptance criteria

- [ ] The job passes on a hosted run, whose URL and browser versions are recorded here.
- [ ] A deliberately broken spec fails the job.
- [ ] The pin check passes.

## Verification

A hosted CI run on this branch.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
