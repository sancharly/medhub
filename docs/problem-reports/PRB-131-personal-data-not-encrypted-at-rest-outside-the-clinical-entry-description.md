---
id: "PRB-131"
type: problem-report
title: "Personal and health data outside the two field-encrypted columns are stored in plain text, and the volume encryption the design relies on is not configured"
status: open
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
criticality: major
links:
  - target: "SR-022"
    relation: relates_to
  - target: "NFR-007"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "RISK-001"
    relation: relates_to
tags: ["security", "found-in:TASK-113", "github:sancharly/medhub#30"]
---

# PRB-131 — Personal and health data outside the two field-encrypted columns are stored in plain text, and the volume encryption the design relies on is not configured

## Observed

Retrospective security review of 2026-12-21 (TASK-113). SR-022 AC 2 requires personal and health data to be encrypted at rest. The application field-encrypts two columns with AES-256-GCM: `clinical_entry.description` and `anonymized_dataset.clinical_entries` (`backend/app/db/crypto.py`, `db/models/anonymized_dataset.py:22`). Attachment bytes are encrypted by the object store (SR-022 AC 4, 5). Stored as plain text in PostgreSQL: account names, dates of birth and e-mail addresses; appointments; `notification.message`; the audit log; and health data in `attachment.filename` and `attachment.dicom_metadata` (DICOM PatientID, modality and study date, `attachments/dicom_validation.py:33-37`). The docstring of `db/crypto.py` and `docs/design/07-deployment-view.md` and `08-cross-cutting-concepts.md` say the rest relies on an encrypted volume (TASK-004), but `infra/docker-compose.yml` mounts a plain `postgres_data` volume and `infra/DEPLOY.md` contains no volume or disk encryption step.

## Impact

A copy of the database volume, a backup or a decommissioned disk exposes every personal and health value stored in plain text: account names, dates of birth and e-mail addresses, appointments, notification text, the audit log, attachment file names and the DICOM metadata of attachments (patient identifier, modality, study date). Whether that breaches SR-022 AC 2 depends on whether the host or volume is encrypted, which nothing in the repository requires or checks.

## Investigation

Mechanism: the design assumed deployment-level encryption that the deployment definition does not state. Not fixed here. Options for the human: (a) field-encrypt more columns (names, date of birth, e-mail; the e-mail is also the login key, so it needs a blind index), (b) make host or volume encryption a documented deployment prerequisite in `infra/DEPLOY.md` and correct the design text and the `crypto.py` docstring.

## Safety evaluation

Confidentiality of personal and health data at rest (RISK-001, RISK-005). The text of clinical entries, the erased patients' datasets and the attachment bytes are encrypted; account identity data, appointments, notification text, attachment file names and the DICOM metadata (which holds a patient identifier and study date) are not. Proposed `major`: an SR-022 criterion is open, and the fix is a decision plus a document or a migration. Not `critical`: it needs access to the storage, not to the application. No released version is in use, so no notification applies. The criticality is proposed by the reviewer; the human sets it.

## Resolution

Not fixed. Found by the retrospective security review `docs/security/security-review-mvp.md`, which does not change code.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3. `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `major` by the human (CR-012 D-23). `open`.
- 1.2 (2026-12-21) — Wording (TASK-113 QA LOW): title and Impact match the Observed section (all plain-text personal and health data, not only names, dates of birth and e-mail addresses). Direction decided by the human (CR-012 D-23): disk or volume encryption is a required deployment prerequisite, fixed in CR-012 as a documentation change. `open`.
