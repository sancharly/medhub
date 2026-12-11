# ADR-0027: Patient erasure deletes the originals, and files go through a database outbox

## Status

Accepted (2026-12-11, by the human at the CR-012 Plan gate). Refines [ADR-0013](0013-account-deletion-anonymized-retention.md).

## Context

ADR-0013 says a patient's clinical data is re-keyed into an anonymized dataset, but not how. SR-024 AC 7 to AC 9 now do: the entry text stays, the files do not, the originals disappear, and a failed erasure changes nothing. Two facts make this an architecture decision:

- PostgreSQL and the object store share no transaction, and a deleted file cannot be brought back.
- SR-040 AC 3 keeps the Celery worker off the object-store network.

## Decision

1. **In the database, in the request's transaction:** write the entries to an encrypted column of `anonymized_dataset`, delete the original rows, and record every storage key in a table `pending_object_deletion`.
2. **After the commit, in the backend process:** delete the files and remove their pending rows. A background task does it at once; a periodic loop, also at start-up, retries what is left.
3. **No file is copied.** A DICOM file or a scan carries identifiers inside it that cannot be removed reliably.

## Consequences

- **Gained:** a rolled-back erasure never loses a file, and a committed one always ends with the files deleted, through crashes and store outages. RISK-012's network isolation is kept. Key rotation covers the new column with no extra code.
- **Given up:** the files are gone for good, from the patient too. For a short time after the erasure they still exist.
- **Cost:** one migration, one small table and a loop in the backend. Storage keys, which contain the patient id and file name, stay in that table until the file is deleted.

## Alternatives considered

- **Delete files before the commit.** Rejected: a rollback would leave entries without their files, against AC 9.
- **A Celery task with the keys as arguments.** Rejected: the worker would need the object-store network and keys (SR-040 AC 3), and a lost broker message would leave files behind.
- **Copy the files under new keys** (the earlier TASK-116). Rejected by the human (D-1): the content can identify the patient.
- **Clinical text in the existing plain JSON column.** Rejected: SR-022 AC 2 requires it encrypted.
