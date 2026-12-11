---
id: "TASK-251"
type: task
title: "Encrypt credentials and addresses passed to background tasks"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-022"
    relation: implements
  - target: "SR-043"
    relation: implements
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-008"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "PRB-074"
    relation: relates_to
  - target: "ADD-017"
    relation: relates_to
  - target: "TS-017"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "worker", "security", "control:design"]
---

# TASK-251 — Encrypt credentials and addresses passed to background tasks

- **Software item / unit:** SI-IDENTITY, SI-WORKER (ADD-008, ADD-017)
- **Implements:** SR-022 (protection at rest), SR-043 (no credential disclosed)
- **Mitigates:** RISK-005, RISK-008
- **Resolves:** PRB-074, through CR-012
- **Depends on:** TASK-249
- **Size:** M (4 files)

## Objective

Redis (with its append-only file) must not hold a usable activation token, retrieval code or erased user's e-mail address.

## Implementation detail

- Encrypt those arguments with `app.db.crypto.encrypt` before `.delay(...)` and decrypt them at the start of the task. Both processes already hold the key; retired keys keep queued messages readable during a rotation.
- Identifiers stay plain. A value that cannot be decrypted ends the task with an ERROR naming identifiers only.
- No schema change and no new setting. Messages queued by an older version are not supported: the queue is drained before an upgrade (one line in `infra/DEPLOY.md`).

## Files likely touched

- `backend/app/identity/account_service.py`, `activation.py`, `erasure.py`
- `backend/app/workers/email_tasks.py`
- `backend/tests/workers/`, `backend/tests/identity/`; ADD-017, TS-017

## Acceptance criteria

- [ ] For activation, resend and erasure the arguments handed to Celery contain neither the raw token or code nor the address, in any argument or in the task's `repr`.
- [ ] The e-mail is still sent with the right link, code and address, also after a retry and with a retired key.
- [ ] An undecryptable argument logs no value and sends nothing.

## Verification

`cd backend && uv run pytest -q tests/workers tests/identity tests/api`; on a started stack, `infra/log-secrets-check.sh` passes and a search of the Redis queue entry does not find the known token.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
