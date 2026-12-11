---
id: "TASK-253"
type: task
title: "Delete the files of an erased patient and refuse late writes"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-024"
    relation: implements
  - target: "SR-043"
    relation: implements
  - target: "RISK-008"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-116"
    relation: relates_to
  - target: "SR-040"
    relation: relates_to
  - target: "ADD-008"
    relation: relates_to
  - target: "TS-004"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "backend", "object-store", "control:design"]
---

# TASK-253 — Delete the files of an erased patient and refuse late writes

- **Software item / unit:** SI-IDENTITY, SI-CLINICAL, SI-ATTACH, SI-PERSIST object storage
- **Implements:** SR-024 AC 9 (files); SR-043 AC 1; keeps SR-040 AC 3
- **Mitigates:** RISK-008
- **Depends on:** TASK-116
- **Size:** M (5 files)

## Objective

Remove the files listed by TASK-116 from the object store, retry until it works, and prevent new clinical data for an erased patient.

## Implementation detail

- The **backend** process deletes the files (ADR-0027): a background task after the erasure response, and a periodic loop started in the lifespan (every 10 minutes and at start-up). The worker must not do it: SR-040 AC 3 keeps the worker off the object-store network.
- Each pending row is taken `FOR UPDATE SKIP LOCKED`, so several processes do not collide; the row is removed only after the store confirms. A missing object counts as deleted.
- `ObjectStorageClient.delete_object` swallows errors: add a variant that raises; its current callers keep today's behaviour.
- Log failures with the pending row's id and a count. Never log the storage key: it contains the patient id and the file name.
- Creating an entry or uploading a file takes the patient's account row `FOR KEY SHARE` before writing and is refused when the account is DELETED. A doctor's consent survives the erasure, so without this an erased patient can receive new clinical data.

## Files likely touched

- `backend/app/core/object_storage.py`, a small module for the drain, `backend/app/main.py`
- `backend/app/clinical/` service, `backend/app/attachments/service.py`
- `backend/tests/`; arc42 6.7, TS-004

## Acceptance criteria

- [ ] After an erasure with the real store, the patient's objects are gone and another patient's remain.
- [ ] With the store down the erasure still succeeds, a failure is logged without personal data, and the files are deleted once the store returns, also after a backend restart.
- [ ] Nothing is deleted from the store when the erasure rolls back.
- [ ] Two processes draining at once delete each object once, without error.
- [ ] An entry or upload for an erased patient is refused; one committed before the lock is included in the erasure.
- [ ] The worker still cannot reach the object store (smoke test).

## Verification

`cd backend && uv run pytest -q tests/identity tests/attachments tests/clinical tests/integration`; `infra/smoke-test.sh` on a started stack.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
