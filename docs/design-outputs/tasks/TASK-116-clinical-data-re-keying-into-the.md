---
id: "TASK-116"
type: task
title: "Clinical data re-keying into the anonymized dataset on erasure"
status: draft
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-11"
links:
  - target: "SR-024"
    relation: implements
  - target: "SR-022"
    relation: implements
  - target: "RISK-002"
    relation: mitigates
  - target: "RISK-008"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-121"
    relation: relates_to
  - target: "TASK-036"
    relation: relates_to
  - target: "TASK-045"
    relation: relates_to
  - target: "TASK-044"
    relation: relates_to
  - target: "TASK-253"
    relation: relates_to
  - target: "ADD-008"
    relation: relates_to
  - target: "TS-004"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "control:design", "control:protective"]
---

# TASK-116 — Clinical data re-keying into the anonymized dataset on erasure

- **Software item / unit:** SI-IDENTITY `U-ID-Erasure` (ADD-008), SI-PERSIST
- **Implements:** SR-024 AC 7, AC 8, AC 9 (database part); SR-022 AC 2; ADR-0027
- **Mitigates:** RISK-002, RISK-008
- **Depends on:** TASK-251 (same code); ADR-0027 accepted
- **Size:** M (5 product files, plus tests)

## Objective

Erasing a patient moves the clinical text into the anonymized dataset and removes the originals from the database, in one transaction.

## Implementation detail

Within the request's transaction, for a PATIENT:

1. Lock the account row (`FOR UPDATE`).
2. Per clinical entry, in `occurred_at` order, build `{"month": "YYYY-MM", "text": <full text>, "files": [{"content_type", "size", "removed": true}]}`. Nothing else.
3. Store the list as JSON in a new nullable `EncryptedString` column `clinical_entries` of `anonymized_dataset` (migration 0013). The existing `payload` column is plain JSONB and must not hold clinical text. Key rotation covers the column without more code; a test proves it. Retrieval adds the list to the returned payload, so the API schema does not change.
4. Insert every storage key into the new table `pending_object_deletion` (same migration: id, storage_key, created_at). TASK-253 empties it.
5. Delete the attachment rows, then the clinical entries.

For every erased account, also delete:

- the `in_app_notification` rows of appointments where the account is patient or doctor. Checked on 2026-12-11: `message` holds the rendered e-mail, with the patient's first name and the doctor's surname, in plain text, and no endpoint reads it;
- its `password_history` rows (credentials, SR-034 AC 5), which the erasure leaves behind today.

A doctor's authored entries belong to their patients and stay. Out of scope (accepted, D-2): appointment, consent and audit rows that still point at the renamed account.

## Files likely touched

- `backend/app/identity/erasure.py` and its two factories (`api/routers/lifecycle.py`, `api/routers/anonymized_data.py`)
- `backend/app/db/models/` (anonymized dataset, pending deletion), migration `0013`, repositories
- `backend/tests/identity/`, `backend/tests/api/`, `backend/tests/db/`; arc42 5 and 6.7, ADD-008, TS-004

## Acceptance criteria

- [ ] On real PostgreSQL, retrieving with the code returns every entry's full text, its month and year, and per file only content type, size and the removed marker (AC 7).
- [ ] A search of the whole stored and returned dataset for the patient's and doctor's names, addresses, birth dates and identifiers, the entry and attachment identifiers, file names, storage keys, full dates and DICOM values finds none (AC 8).
- [ ] After success no entry or attachment row of the patient remains, and every storage key is pending deletion; another patient's rows are untouched (AC 9).
- [ ] A failure at any step, including the e-mail enqueue and the commit, leaves everything as it was (AC 9).
- [ ] The stored column is ciphertext in SQL and readable after a key rotation.
- [ ] No notification or password-history row of the account remains.
- [ ] Migration 0013 upgrades and downgrades, and the runtime role can use the new table.

## Verification

`cd backend && uv run pytest -q tests/identity tests/api tests/db tests/workers`, then the full suite, `uv run ruff check .`, `uv run mypy app`; export the OpenAPI schema and confirm no diff.

## Version history

- 1.1 (2026-09-17) — Added `mitigates` link to RISK-002, RISK-008 (risk register bootstrap, TASK-147). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-10-21) — Tagged `control:design`, `control:protective` (type of the risk control it implements,
  medical-records 0.3.2). Traceability only: the content is unchanged, so the existing approval stands.
- 1.3 (2026-12-11) — Rewritten to SR-024 1.6 AC 7 to AC 9 and CR-012 D-1, D-2: no attachment file is copied, so the binary copy, checksum, DICOM allow-list and retention-worker extension are gone; the dataset's clinical text is encrypted (SR-022 AC 2); file deletion is TASK-253. Stale text removed.
