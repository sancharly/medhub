---
id: "PRB-106"
type: problem-report
title: "infra/tests/test_activation_link_route.py no longer finds the activation link template after TASK-251"
status: resolved
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
criticality: minor
links:
  - target: "TASK-251"
    relation: relates_to
  - target: "PRB-070"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["test-infrastructure", "infra", "found-in:TASK-252"]
---

# PRB-106 — infra/tests/test_activation_link_route.py no longer finds the activation link template after TASK-251

## Observed

Found while running `python3 -m unittest discover -s infra/tests` for TASK-252 (CR-012, HEAD 9cdfdcc). One of 189
tests fails: `ActivationLinkMatchesRoute.test_the_email_link_is_the_activation_path_form` reports "activation link
template not found in email_tasks.py". The test's regular expression expects the link to end in
`{activation_token}`; since TASK-251 (`FIX: Encrypt credentials and addresses passed to background tasks`)
`backend/app/workers/email_tasks.py:142` builds `f"{settings.public_base_url}/activation/{raw_token}"` from the
decrypted value. The file is not touched by TASK-252.

## Impact

The CI job that runs `infra/tests` fails on the branch, and the guard of PRB-070 (the e-mailed link and the SPA route
cannot diverge) does not run. The link itself is unchanged (`/activation/<token>`), so the product is not affected.

## Investigation

TASK-251 renamed the local variable that holds the decrypted token (`backend/app/workers/email_tasks.py:142`), and the
test's pattern (`infra/tests/test_activation_link_route.py:19`) had the old name `activation_token` written into it.
The link's form did not change. The TASK-251 reviews ran the backend suite but not `infra/tests`, which CI runs.

## Safety evaluation

The defect is in a test only: the product's activation link is unchanged, and no safety-related function, data or
clinical decision is affected. Criticality `minor`. No released version exists, so no notification is needed.

## Proposed resolution

Make the expression accept the variable name `raw_token` (or any identifier). Needs a task.

## Source

Software developer, TASK-252 verification (2026-12-11).

## Resolution

Resolved in CR-012 with TASK-252 (2026-12-11). The test's pattern now accepts any variable name in the link
template and is tied to the activation path (`(/activation[^{"]*)\{[A-Za-z_]\w*\}`), so it still checks the path form (`/activation/`, no `?token=`) and that the template
exists, without tying the test to a local variable name. `python3 -m unittest discover -s infra/tests`: 189 passed.
TASK-251 QA ran the backend suite but not `infra/tests`, which CI runs: the CI job would have failed on the first push.

## Version history

- 1.0 (2026-12-11) — Raised during TASK-252.
- 1.1 (2026-12-11) — Resolved with TASK-252 (orchestrator, CR-012). `resolved`.
