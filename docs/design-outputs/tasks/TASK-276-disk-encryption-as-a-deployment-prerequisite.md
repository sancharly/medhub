---
id: TASK-276
type: task
title: State disk or volume encryption as a deployment prerequisite and correct the at-rest design text
status: approved
version: "1.0"
author: Carlos Santiago Liceras
created: "2026-12-21"
updated: "2026-12-21"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-21"
approved_digest: 29c7e20173aaf114d6d9dfdf1609e1a305bb9ddf0d2c1a98cb3839b9932d37a2
approval_note: self-approved
links:
  - target: SR-022
    relation: implements
  - target: RISK-001
    relation: mitigates
  - target: ADD-026
    relation: relates_to
  - target: PRB-131
    relation: relates_to
  - target: TASK-272
    relation: relates_to
  - target: TASK-113
    relation: relates_to
  - target: CR-012
    relation: relates_to
tags:
  - phase:9-integration-system-testing-compliance
  - issue:30
  - cr:CR-012
  - prb:PRB-131
  - docs
  - infra
  - security
  - control:protective
---

# TASK-276 — State disk or volume encryption as a deployment prerequisite and correct the at-rest design text

- **Software item / unit:** SI-DEPLOY (ADD-026) `U-DEP-EnvTemplate` (`infra/DEPLOY.md`); design text in arc42 §7, §8, §11 and the `backend/app/db/crypto.py` module docstring
- **Implements:** SR-022 AC 2 and AC 9 (drafted in 1.6, `in_review`)
- **Mitigates:** RISK-001 (control row drafted in RISK-001 1.11)
- **Resolves:** PRB-131 (`major`), through CR-012 (D-23: disk encryption required, a documentation change)
- **Depends on:** SR-022 1.6 and ADD-026 1.12 re-approved by the human; TASK-272 committed first (both edit `infra/DEPLOY.md` and ADD-026).
- **Size:** S (documentation; no behaviour change)

## Objective

Every installation encrypts the disks that hold MedHub's data and backups, the guide says how to check it, and the design no longer claims an encrypted volume that nothing requires.

## Defect (from PRB-131)

Only `clinical_entry.description` and `anonymized_dataset.clinical_entries` are field-encrypted; attachments are encrypted by the object store. Everything else (names, dates of birth, e-mail addresses, appointments, notification text, the audit log, attachment file names, DICOM metadata) is plain text in PostgreSQL. The design says it relies on an encrypted volume (TASK-004), but `infra/docker-compose.yml` uses a plain `postgres_data` volume and `infra/DEPLOY.md` has no encryption step.

## Design decision (Architect)

- **Prerequisite, not a container feature.** Docker named volumes cannot be encrypted by Compose. The guide requires that Docker's data directory (`docker info --format '{{.DockerRootDir}}'`), which holds `postgres_data`, `redis_data` and the object-store volume, and the backup destination of "Backup and restore" are on block devices encrypted with LUKS2 (AES-256-XTS) or the cloud provider's volume encryption with a managed key. Keys and passphrases are kept apart from the backups.
- **Operator check, recorded.** A "Disk encryption" step in "Prerequisites", before the first start: commands that show, for the data directory and the backup destination, the backing device chain and whether it is a `crypt` device (`findmnt -no SOURCE -T <dir>`, `lsblk -o NAME,TYPE,FSTYPE,MOUNTPOINT -s <device>`, `cryptsetup status <mapper>`), the expected output, and the line to write in the installation record. The macOS/Docker Desktop development setup is named as not a deployment.
- **Backups.** The backup procedure says the backup files hold plain-text personal data and must be written only to the encrypted destination (or encrypted before they leave it).
- **Design text.** arc42 §7 (PostgreSQL row: "encrypted volume" becomes "on an encrypted disk, a deployment prerequisite"), §8 "At rest" (three mechanisms and which data each covers), §11 (PRB-131 recorded as a deployment dependency), and the `crypto.py` docstring (which columns are field-encrypted and that the rest relies on the prerequisite, not on TASK-004) say the same thing. ADD-026 loses its "planned" marker.
- **Not done:** field encryption of more columns (option (a) of PRB-131, not chosen by the human); an automatic start-up check of the disk (the containers cannot see the host's block devices reliably; the operator's recorded check is the control).

## Files likely touched

- `infra/DEPLOY.md`, `backend/app/db/crypto.py` (docstring only)
- `docs/design/07-deployment-view.md`, `docs/design/08-cross-cutting-concepts.md`, `docs/design/11-risks-and-technical-debt.md`
- ADD-026 (marker), TS-008 or TS-015 (a documentation-inspection case)

## Acceptance criteria

- [ ] AC 1 — `infra/DEPLOY.md` states the prerequisite as SR-022 AC 9 words it: which directories, which encryption, the check commands with their expected output, the installation-record line, and the backup rule. A reviewer other than the author checks the text against SR-022 AC 9 line by line.
- [ ] AC 2 — The check is shown to work on a Linux host (the CI runner or a Linux VM): run on an unencrypted Docker data directory it reports "not encrypted"; if a LUKS-backed loop device is available on that host, run on it it reports "encrypted". The commands and their output are recorded in the handoff.
- [ ] AC 3 — No design text claims more than is built: arc42 §7, §8, §11, ADD-026 and the `crypto.py` docstring agree on the three mechanisms and the prerequisite; a search for "encrypted volume", "encrypted Postgres volume" and "TASK-004" finds no stale claim.
- [ ] AC 4 — CI test sets green (docstring change only in code); `traceability-check` on TASK-276, PRB-131, SR-022, ADD-026, RISK-001, CR-012: 0 errors.
- [ ] AC 5 — The security review `docs/security/security-review-mvp.md` is updated for this change before the human signs TASK-113: the SR-022 AC 2 row re-checked against the new text, PRB-131 marked resolved with the commit.

## Verification

Inspection of the documents against SR-022 AC 9; the check commands run on a Linux host (AC 2); `cd backend && uv run ruff check . && uv run black --check .` for the docstring.

## Record updates in this task

- **TS-008:** a case for SR-022 AC 9 (inspection plus the AC 2 run). QA re-approves.
- **ADD-026:** remove the "planned" marker of the disk-encryption note. `in_review`.
- **RISK-001:** planned verification of the new row replaced by what ran.
- **PRB-131:** Resolution filled; `resolved` when QA approves.

## Version history

- 1.0 (2026-12-21) — Created (Software Architect role) for PRB-131, CR-012 D-23, plan row 13e, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
