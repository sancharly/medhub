---
id: "TASK-254"
type: task
title: "Write and rehearse the backup and restore procedure"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-028"
    relation: implements
  - target: "SR-022"
    relation: implements
  - target: "RISK-007"
    relation: mitigates
  - target: "RISK-008"
    relation: mitigates
  - target: "RISK-011"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "PRB-057"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "infra", "docs", "control:information"]
---

# TASK-254 — Write and rehearse the backup and restore procedure

- **Software item / unit:** SI-DEPLOY (ADD-026), documentation
- **Implements:** SR-028 (deployment documentation), SR-022 (data readable only with its keys)
- **Mitigates:** RISK-007 (permanent loss), RISK-008 (a restore brings erased data back), RISK-011 (lost key)
- **Resolves:** PRB-057, through CR-012
- **Depends on:** TASK-253, TASK-115 (same document)
- **Size:** S (documents and a rehearsal)

## Objective

An operator can restore the database, the attachments and their keys from a backup, and this has been done once.

## Implementation detail

New section in `infra/DEPLOY.md`, commands only, no automation:

- Stop the writers; `pg_dump`; archive the object-store volume in the same window; checksum both.
- Keep `AT_REST_ENCRYPTION_KEY`, its retired keys and `OBJECT_STORE_SSE_KEY` apart from the data they open. A lost key makes the backup unreadable.
- Restore into an empty stack, then check.
- **Erased patients come back with a restore.** Bound the age of kept backups, keep an erasure list (account id and date) outside the database, and re-apply every later erasure before reopening the system.

Correct the untrue statements in ADR-0010, arc42 7 and 11.

## Files likely touched

- `infra/DEPLOY.md`, `docs/design/adr/0010-deployment-model.md` (dated note), `docs/design/07-deployment-view.md`, `docs/design/11-risks-and-technical-debt.md`

## Acceptance criteria

- [ ] A rehearsal on a throwaway Compose project restores the dump and volume into an empty one: row counts match, a clinical entry is readable and an attachment downloads with a matching checksum.
- [ ] With the wrong field key the entry is not readable (shows the key must be kept).
- [ ] The rehearsal's date, commands and results are recorded here.
- [ ] The section states the RPO the operator gets (the last backup) and the erasure rule.

## Verification

The rehearsal itself, with Docker, on synthetic data only.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
