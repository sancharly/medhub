---
id: "TASK-252"
type: task
title: "Keep the test-account seeder out of the production image"
status: approved
version: "1.2"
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

- [x] The built image holds the two scripts and no other under `scripts/`. Substitute evidence: `docker build backend` hung on the base-image metadata (pinned digest not local, no registry access; stopped after 90 s), so the final-stage lines of the branch `backend/Dockerfile` were built on the local `python:3.12-slim` and `ls -1A /app/scripts` gave exactly `check_image_modules.py` and `migrate_object_store.py`. A started stack then ran with `/app/scripts` holding only those two files.
- [ ] CI fails when the seeder is in the image (negative control recorded). The step's shell logic was run locally (TS-013 TC-013.16): exit 0 on the two-file image, exit 1 with the names printed on four negative images (whole `scripts/` as before, plus seeder, plus load test, one required script missing). Waits for the hosted Docker Build job (checkpoint C, after the push).
- [x] `infra/log-secrets-check.sh`, the object-store migration entry point and the load test still run. Own Compose project, throwaway secrets, SMTP sink, `/app/scripts` holding only the two files: `log-secrets-check.sh` 40 passed, 0 failed (seeder copied in for steps 0 and 5, folder removed after each); `python scripts/migrate_object_store.py` exit 0 (empty store, then 251 attachments already present and matching); `check_image_modules.py /app` exit 0; load-test seed (copy in, run, remove) then a 20 s run with 4 clients: 3040 requests, 0 5xx.

## Verification

`docker build backend -t medhub-backend:t252 && docker run --rm --entrypoint ls medhub-backend:t252 scripts`; `infra/log-secrets-check.sh` on a started stack. The CI part needs hosted CI.

## QA review — round 1 (2026-12-11): APPROVED

Approval covers everything but the hosted Docker Build run (AC 2), which is checked at checkpoint C after the push.

- **AC 1 substitute accepted.** The pinned base image is not local and the registry is unreachable here. QA built an image from `medhub-backend:ci` with the exact branch line `COPY scripts/check_image_modules.py scripts/migrate_object_store.py ./scripts/` (after removing `/app/scripts`). `ls -1A /app/scripts` lists the two files. `check_image_modules.py /app` exits 0, and `migrate_object_store.py` loads and stops at its missing-settings message. The builder stage did not change. The hosted step (AC 2) checks the real build.
- **CI step re-run.** The `run:` block was extracted from `ci.yml` with a YAML parser and run under `bash -eo pipefail`. It exits 1 and prints the names on `medhub-backend:ci` and `infra-backend:latest` (both hold all five scripts), on the two-file image plus `setup_test_data.py`, plus `load_test.py`, with `migrate_object_store.py` missing, and with a `__pycache__/` added. It exits 0 on the two-file image and exits non-zero on a missing image.
- **Nothing else runs a seeder or load test from `/app/scripts`.** Searched: Compose files, `infra/migration/` (both run only `scripts/migrate_object_store.py`), `entrypoint.sh`, `smoke-test.sh`, `DEPLOY.md`, CI and READMEs. `docs/implementation-plan/SMOKE-RESULTS.md:5` and older TASK records are historical results, not instructions.
- **`log-secrets-check.sh` staging.** The quoting is correct. A harness ran the real `cleanup`/`stage_seeder`/`unstage_seeder` bodies with a logging `compose` stub. After a normal run, `exit 3`, an unbound variable, SIGINT, SIGTERM and SIGHUP during the staged window, the folder is removed exactly once, and the EXIT trap keeps the script's exit status. If staging fails, the seed step fails closed, because the import fails. QA did not re-run the script on a stack.
- **`load_test.py` recipe.** In the two-file image, the copied-in `seed` gets past its imports with `PYTHONPATH=/app` and stops at the missing database settings. Without it, the seed fails with `ModuleNotFoundError: No module named 'app'`.
- **PRB-106 fix** (orchestrator). The HEAD test fails against the current `email_tasks.py`, and the new test passes. Mutants: a `?token=` query form and an `/activate/` path both fail, and a renamed variable passes.

Findings (none blocking):

- **M-1 (MEDIUM)**: `docs/problem-reports/PRB-106-...md` has no `## Investigation` or `## Safety evaluation` (§9.2, §9.3). Add both. Investigation: TASK-251 renamed the variable at `backend/app/workers/email_tasks.py:142`, and the test pattern at `infra/tests/test_activation_link_route.py:19` hard-coded the old name. Safety evaluation: the defect is in a test only, the product is not affected, criticality is minor, and no released version exists, so no notification is needed.
- **L-1 (LOW)**: `infra/tests/test_activation_link_route.py:19`. When the activation template does not match, `re.search` falls through to the appointments link (`email_tasks.py:329`). The failure then reads `'/appointments/' != '/activation/'` instead of "template not found". The test still fails closed. Fix: anchor the group on the activation path, `(/activation[^{"]*)`.
- **L-2 (LOW)**: PRB-054 `## Resolution`. The excluded part of the proposal has no stated disposition: refuse under `ENVIRONMENT=production`, and generated passwords. QA judges `resolved` right and no new PRB necessary: the reported defect (the seeder ships in the image) is removed, and getting the seeder into a deployment now needs Docker-host access and a repository checkout, which already give database access. Fix: add one sentence that says the remainder is not pursued, with that rationale, and point to TS-013 TC-013.16 and this task for the reproducible verification.
- **L-3 (LOW)**: TS-013 TC-013.16 names SR-041 and SR-031 without an AC. SR-041 AC 1 to AC 6 cover secret settings and non-root users, not seeded account credentials. TS-013 links and scopes only SR-041. Fix: write "SR-041 (purpose; no AC), SR-031" in the row and name SR-031 in the Scope, or drop it from the row. Raise an SR-041 AC for seeded credentials with the human at the next SR revision.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
- 1.1 (2026-12-11) — Built. `backend/Dockerfile` copies the two operator scripts by name; Docker Build step, `infra/log-secrets-check.sh` (copy in, import, remove), `load_test.py` docstring, arc42 section 7, ADD-026 1.9 and TS-013 1.9 (TC-013.16) updated; PRB-049 corrected, PRB-054 `resolved`, PRB-106 raised (unrelated failing infra test). Two criteria ticked, the CI one waits for hosted CI; `in_review`.
- 1.2 (2026-12-11) — QA review round 1: APPROVED (`in_review` to `approved`). AC 2 stays unticked until the hosted Docker Build run (checkpoint C). M-1 and L-1 to L-3 carried (section above).
