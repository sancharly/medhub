---
id: "TASK-115"
type: task
title: "First system administrator command and deployment documentation"
status: draft
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-11"
links:
  - target: "SR-032"
    relation: implements
  - target: "SR-025"
    relation: implements
  - target: "SR-028"
    relation: implements
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-007"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-004"
    relation: relates_to
  - target: "TASK-003"
    relation: relates_to
  - target: "TASK-030"
    relation: relates_to
  - target: "TASK-032"
    relation: relates_to
  - target: "NFR-006"
    relation: relates_to
  - target: "ADD-008"
    relation: relates_to
  - target: "TS-003"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "docs", "control:protective", "control:information"]
---

# TASK-115 — First system administrator command and deployment documentation

- **Software item / unit:** SI-IDENTITY (ADD-008), deployment documents
- **Implements:** SR-032 AC 8, SR-025, SR-028, NFR-006
- **Mitigates:** RISK-005 (no default administrator), RISK-007
- **Depends on:** TASK-252
- **Size:** M (4 files)

## Objective

A host-only command creates the first system administrator, and the deployment guide explains a new installation from start to first login.

## Implementation detail

- `python -m app.identity.bootstrap_sysadmin`, run with `docker compose run --rm`. It prompts for the SR-032 AC 2 fields and reads the password twice with `getpass`; never from an argument or environment variable.
- It validates the password with `PasswordService`, creates the account ACTIVE with its password history and automatic group, and audits `ACCOUNT_CREATED` with no actor, all in one transaction.
- Any SYSADMIN in any state, deleted included, makes it change nothing and exit non-zero. A PostgreSQL advisory lock makes two simultaneous runs safe.
- `AccountService.create` needs an acting user, so the command uses the repositories and services below it. No HTTP route.
- `infra/DEPLOY.md`: fresh installation, first login, monitoring. `README.md`: correct what is stale only.

## Files likely touched

- `backend/app/identity/bootstrap_sysadmin.py` (new), `backend/tests/identity/`
- `infra/DEPLOY.md`, `README.md`; ADD-008, TS-003

## Acceptance criteria

- [ ] On an empty database the command creates one active system administrator who can log in.
- [ ] A weak password is rejected and nothing is written.
- [ ] With an existing system administrator in any state, or on a second simultaneous run, nothing changes and the exit code is not zero.
- [ ] The audit row has no actor; no password appears in output, logs, process arguments or files.
- [ ] The guide, followed literally on an empty host stack, ends in a successful login.

## Verification

`cd backend && uv run pytest -q tests/identity`; a fresh Compose project brought up by following `infra/DEPLOY.md` only.

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-007, RISK-011 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:information`, `control:protective` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-11) — Rewritten to SR-032 1.2 AC 8 and CR-012 D-3. `infra/DEPLOY.md` and the smoke test already exist, so only the missing parts are planned; backup moved to TASK-254. `mitigates` RISK-011 removed (nothing left here controls it) and RISK-005 added.
