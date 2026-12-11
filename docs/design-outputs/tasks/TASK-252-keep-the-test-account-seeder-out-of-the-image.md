---
id: "TASK-252"
type: task
title: "Keep the test-account seeder out of the production image"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-031"
    relation: implements
  - target: "SR-041"
    relation: implements
  - target: "RISK-005"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "PRB-054"
    relation: relates_to
  - target: "ADD-026"
    relation: relates_to
  - target: "TS-013"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "infra", "security", "control:design"]
---

# TASK-252 — Keep the test-account seeder out of the production image

- **Software item / unit:** SI-DEPLOY (ADD-026)
- **Implements:** SR-041 (no default credential in a deployment), SR-031
- **Mitigates:** RISK-005
- **Resolves:** PRB-054, through CR-012
- **Depends on:** TASK-251 (both run `infra/log-secrets-check.sh`)
- **Size:** M (4 files)
- **Needs:** hosted CI for the Docker Build job

## Objective

The shipped backend image must not contain `scripts/setup_test_data.py`, which creates accounts with a known password.

## Implementation detail

- Copy only `check_image_modules.py` and `migrate_object_store.py` into the image.
- The Docker Build CI job asserts that the seeder and the load test are absent.
- `infra/log-secrets-check.sh` (two imports) and the load-test seeding copy the script in for the run (`docker compose cp`), into a temporary folder removed afterwards.
- Out of scope: changing the development tool's password handling.

## Files likely touched

- `backend/Dockerfile`, `.github/workflows/ci.yml`, `infra/log-secrets-check.sh`, `infra/DEPLOY.md` or the `load_test.py` docstring
- TS-013, ADD-026

## Acceptance criteria

- [ ] The built image holds the two scripts and no other under `scripts/`.
- [ ] CI fails when the seeder is in the image (negative control recorded).
- [ ] `infra/log-secrets-check.sh`, the object-store migration entry point and the load test still run.

## Verification

`docker build backend -t medhub-backend:t252 && docker run --rm --entrypoint ls medhub-backend:t252 scripts`; `infra/log-secrets-check.sh` on a started stack. The CI part needs hosted CI.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
