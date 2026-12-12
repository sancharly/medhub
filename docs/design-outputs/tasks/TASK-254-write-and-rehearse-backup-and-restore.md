---
id: "TASK-254"
type: task
title: "Write and rehearse the backup and restore procedure"
status: approved
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-12"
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

- [x] A rehearsal on a throwaway Compose project restores the dump and volume into an empty one: row counts match, a clinical entry is readable and an attachment downloads with a matching checksum. *Evidence:* "Rehearsal" below: `pg_restore` exit 0 and `row counts equal` (15 tables, diff empty); patient A's three entries gave the same SHA-256 over their texts through the API before the backup and after the restore; the PDF downloaded through the proxy with the SHA-256 of the uploaded file; guide check 3 `1 attachments, 0 bad`; `reencrypt --check` exit 0; smoke test 75 passed, 0 failed.
- [x] With the wrong field key the entry is not readable (shows the key must be kept). *Evidence:* on the restored stack `db-migrate -m app.db.reencrypt --check` with another `AT_REST_ENCRYPTION_KEY` exit 1, naming every row (2 datasets, 3 entries); a second API container with that key answered `500` for the entry list (the right key: `200`, 3 entries).
- [x] The rehearsal's date, commands and results are recorded here. *Evidence:* section "Rehearsal (2026-12-12)" below; the results are also at the end of "Backup and restore" in `infra/DEPLOY.md`.
- [x] The section states the RPO the operator gets (the last backup) and the erasure rule. *Evidence:* `infra/DEPLOY.md`, "Backup and restore": "What you get back (the recovery point)" and "The erasure rule: a restore brings erased people back" (bounded age, erasure list outside the database, re-application before reopening), "Re-apply the erasures" for the exact procedure.

## Verification

The rehearsal itself, with Docker, on synthetic data only.

## Changes (Developer, 2026-12-12)

- `infra/DEPLOY.md`: new section "Backup and restore" (recovery point, keys and why apart, erasure rule, back up, restore, re-apply the erasures, checks, rehearsal result), placed before "Data Residency Note"; the rotation step 1 no longer says "no automated backup (PRB-057)" without a pointer; the first-login check (TASK-115 QA L-1) builds its JSON with `json.dumps` reading the password from standard input.
- `docs/design/adr/0010-deployment-model.md` (dated note), `07-deployment-view.md`, `11-risks-and-technical-debt.md`: the untrue statements (PITR, replication, "backups documented") corrected; a risk row for the restored-erasure case; the PRB-057 row brought up to date. Also two statements the new section made untrue: `08-cross-cutting-concepts.md` ("there is still no backup and restore procedure") and ADR-0018 consequences ("No backup procedure exists yet").
- TASK-115 QA follow-ups, TASK-115 itself unchanged: M-1 `05-building-blocks.md` (`U-ID-Bootstrap` unit and "first system administrator" in the SI-IDENTITY row) and `07-deployment-view.md` (one line on the host-only command); L-1 as above; L-2 `backend/tests/identity/test_bootstrap_sysadmin.py` (two tests: a forced `OperationalError` and a forced `SQLAlchemyError`, and a real unreachable database: exit 1, only the class name on stderr, no statement text, no row written); L-3 `backend/app/identity/bootstrap_sysadmin.py` prints "The database cannot be reached. Is the stack started ..." for `OperationalError` only.

## How the section answers the open questions

- **What to stop:** proxy, API and scheduler first (nothing enqueues or writes), then the queue is drained with the worker still running (`llen celery` and `hlen unacked` both 0; Redis is not backed up, so a queued task, and the retrieval code of an erasure in it, would be lost), then the worker; the object store is stopped only for the archive. The dump and the archive are one set.
- **Pending file deletions at backup time:** their rows are in the dump and the files are in the archive; the API's drain loop deletes them as soon as it starts after a restore (rehearsed: `Pending file deletions: 1 deleted, 0 failed`). Mixing a dump with an archive of another set is forbidden in the guide (orphan files of possibly erased people).
- **Re-applying an erasure:** `DELETE /api/v1/accounts/{id}` as an active system administrator with `confirmEmail` and `confirmAccountType` of the restored account (the account is restored active, as it was). The guide's command reads those two from the database, skips an id already erased or absent, and keeps the proxy stopped (it signs in at `localhost:8000` inside the `backend` container). A re-applied erasure creates a new anonymized dataset and a new retrieval code e-mailed to the restored address (the first code died with the lost dataset), restarts the 5-year retention, writes new `ACCOUNT_DELETED` and `DATA_ANONYMIZED` audit rows, and the files are deleted by the API's loop.

## Rehearsal (2026-12-12)

Host: the developer's Mac (arm64), Docker Desktop, Compose 2.20.2. Two throwaway Compose projects, `t254a` (source) and `t254b` (restore), on subnets 10.81.81.0/24 and 10.82.82.0/24, proxy on `127.0.0.1:18443` and `:18444`. Secrets generated for the rehearsal in a directory outside the repository and removed afterwards; `infra/.env`, the `infra_*` volumes, the `infra-*` containers and the containers `jovial_bassi` and `optimistic_goldwasser` were not touched. Synthetic data only: five accounts, five clinical entries, three PDF attachments of about 400 KB, made through the API (accounts through the ORM, as no first-administrator run is needed to rehearse).

**Substitutions** (the registries are unreachable): (1) `infra-backend:latest` and `infra-frontend:latest`, already on the host, in place of building the images, with `backend/app` mounted read-only over `/app/app` (`pull_policy: never`, `build: !reset null` in a scratch override; the compose file was rendered with `docker compose config` into a scratch tree, which is why `--build` is left out of `up` in the rehearsal); (2) SeaweedFS, PostgreSQL, Redis and nginx from the digests already on the host (the pinned images); (3) the helper image `alpine@sha256:ee16d92f...` (the guide's own, cached); (4) a 25-line SMTP sink container (`python:3.12-slim`) as `SMTP_HOST`, so the worker's mail could be counted; (5) scratch project names and subnets, proxy port on loopback instead of 80/443, `git -C <repo> rev-parse HEAD` because the scratch tree is not a git tree, and the smoke test with `https://localhost` replaced by the port. Not rehearsed: a wrong `OBJECT_STORE_SSE_KEY` (rehearsed in TASK-196), a restore with other database or object-store credentials, a restore on another host.

Order and results (commands as in `infra/DEPLOY.md`, "Backup and restore"):

1. Source stack `up -d`; 5 accounts, 5 entries (patient A 3, B 1, C 2) with a PDF on the first entry of each patient. Patient B was erased through the API with the object store stopped (200; one `pending_object_deletion` row, two warnings with a row id and no key); the store was started again.
2. Backup, steps 2 to 6: erasure list from the audit log (B), proxy, API and scheduler stopped, worker stopped, `pg_dump` exit 0 (38,218 bytes), store stopped, archive 1,289,216 bytes, stack started, `MANIFEST` (`2026-12-12T16:18:10Z`, commit `f7001fe`, key id `k1`, head `0014`), `SHA256SUMS`, files read-only. `row-counts.txt`: 15 tables (account 5, attachment 2, audit_log 49, clinical_entry 5, consent_grant 3, anonymized_dataset 1, pending_object_deletion 1). The counter lines of this first run were not kept; the second backup (below) shows both at 0.
3. After the backup: patient C erased (200; the line added to the list by hand, as the guide says), a new entry written for patient A, the source stack taken down.
4. Restore into `t254b`, steps 1 to 4: `SHA256SUMS` all OK; `pg_restore --single-transaction --no-acl` exit 0; `row counts equal`; `empty-check exit=0` (first attempt: the check was `ls -A` and failed because the store image creates an empty `filerldb2` directory; the guide now checks for files: found by this rehearsal); archive unpacked; `up -d backend celery-worker`: `db-migrate`, preflight and init exit 0 (`field-encryption key ids verified ... k1=1, k1=5`); the API deleted the restored pending file (bucket 2 objects). Patient C `ACTIVE`, 5 entries in the database.
5. Re-apply (the guide's command, the block extracted from the document and run as it is): `e234a097-... already erased: nothing to do`, `6a062ce0-... erased`, exit 0. C `DELETED`, entries 5 to 3, `pending_object_deletion` 0 after 5 s, bucket 1 object, anonymized datasets 2, audit `ACCOUNT_DELETED` 2 and `DATA_ANONYMIZED` 2, the sink received one message. A first attempt of the harness failed with `dc` not defined in a sub-shell (the machine's `dc` calculator ran); nothing was changed.
6. Checks: `--check` exit 0 (`k1=2`, `k1=3`, all current); attachment script `1 attachments, 0 bad`; reopened with `up -d`; through the proxy patient A's 3 entries hash equal to the pre-backup hash (the entry written after the backup is gone), A's PDF equal to the uploaded SHA-256, B and C answer empty and `404`; `bash infra/smoke-test.sh` 75 passed, 0 failed (73 first: the harness had replaced `https://localhost/` but not `https://localhost$ASSET`).
7. Wrong key: see criterion 2. The attachment still downloaded with the wrong field key (the object store has its own key).
8. A second backup from the restored stack, full output kept: both counters 0, dump exit 0, the erasure list merged from the audit log (two ids).
9. L-1: an account whose password holds `"` and `\`: the old `printf` command answered 400, the new one 200.

Negative controls for L-2 and L-3 (scratch copy of `backend/`, never the working tree; baseline 3 passed): no hint, 2 failed; hint for every database error, 1 failed; exception text printed, 3 failed; exit 0 on failure, 3 failed. Restored: 3 passed.

Cleanup: the two projects were removed with `down -v`, their network and the SMTP sink containers, the scratch tree and the throwaway secrets deleted; only objects named `t254*` were touched.

## QA review — round 1 (2026-12-12): APPROVED

Re-run by QA, not taken from the summary: a reduced rehearsal of the guide on two throwaway projects (`qa254a`, `qa254b`; subnets 10.83/10.84; the same substitutions as the developer's; an SMTP sink), with the commands taken from `infra/DEPLOY.md` as written and the re-apply block and check 3 extracted from the document. Results: `pg_dump` exit 0; `SHA256SUMS` all OK; `pg_restore --single-transaction --no-acl` exit 0; `row counts equal`; `empty-check exit=0`; `db-migrate` re-granted the runtime role (`medhub_app`: INSERT on `audit_log` yes, UPDATE no, DELETE on `clinical_entry` yes, UPDATE on `alembic_version` no), so `--no-acl` is right; the restored pending deletion was drained at start (`1 deleted, 0 failed`); re-apply `already erased` (B), `erased` (C), exit 0, password on standard input only; afterwards entries 3, anonymized datasets 2, `ACCOUNT_DELETED` 2, `DATA_ANONYMIZED` 2, `pending_object_deletion` 0, 1 object for 1 attachment, one message at the sink; check 2 exit 0; check 3 `1 attachments, 0 bad`; patient A's entries hash equal to the pre-backup hash (the post-backup entry gone), A's file matches, B and C empty and 404. Wrong field key: `--check` exit 1 naming 2 datasets and 3 entries; `decrypt` raises `InvalidTag`. CI sets: backend 1923 passed, 13 skipped, coverage 95.81 %; DICOM module 91 passed; infra 189 OK; image pins exit 0; Black, Ruff check, `ruff format --check` (changed files), mypy, `uv lock --check` exit 0; OpenAPI export no diff. L-2/L-3: 5 mutants on a scratch copy, all killed. `traceability-check`: 0 errors.

Findings (none blocking; carried):

- **M-1 (MEDIUM)** `infra/DEPLOY.md:1284` and `:1309-1310`: the guide allows a restore "into a new project name" on the same host, but (a) the fixed `medhub` subnet 10.77.77.0/24 and ports 80/443 make the new project fail while the old network exists (probe: `Pool overlaps with other one on this address space`), and (b) with the backup's `infra/.env`, a set `OBJECT_STORE_VOLUME` names the old installation's volume, so `dc create object-store` uses it. The empty-check then prints `exit=1`, but the next line unpacks the archive anyway when the block is pasted. Fix: chain the unpack to the check (`... && docker run ... tar -xpf ...`, or `|| { echo "not empty: stop"; false; }`), and say that a same-host restore needs another subnet, other host ports and an empty `OBJECT_STORE_VOLUME` (or a new host only).
- **M-2 (MEDIUM)** `infra/DEPLOY.md:1148-1153`, `:1454`: like an erasure, every revocation made after the backup comes back with the restore: a revoked consent is active again (a doctor regains access to a patient's record), a deactivated account is active, a password changed after a compromise is the old one. "Enter it again" covers new data, not these. Fix: name them in "What you get back", and add a step before reopening (review revocations and deactivations made after the recovery point, from the operators' and the users' knowledge, since the audit rows are lost; consider requiring a password change for all accounts after a restore).
- **L-1 (LOW)** `infra/DEPLOY.md:1271-1273`: the MANIFEST block does not fail when a command in it fails; QA's first run (harness error in `up -d`) wrote a MANIFEST without the key id line, then checksummed and protected it. Fix: check it has four lines before `shasum`, for example `[ "$(wc -l < "$BK/MANIFEST")" -eq 4 ] || echo "MANIFEST incomplete"`.
- **L-2 (LOW)** `infra/DEPLOY.md:1211`: on the first backup `$ERASURES` does not exist and `cat` prints an error (the result is still correct). Fix: `touch "$ERASURES"` in step 2, or say the first run prints it.
- **L-3 (LOW)** `infra/DEPLOY.md:1181-1184`: "the dump holds no password": it holds the account password hashes and history; the sentence means the database credentials. Fix: "holds no database credential".
- **L-4 (LOW)** re-apply block (`infra/DEPLOY.md`, "Re-apply the erasures"): when the signed-in system administrator's own id is on the list, its erasure ends the session and every later id fails with 401. Fix: process the signed-in account's id last, or tell the operator to use an account not on the list.
- **L-5 (LOW)** `docs/design/adr/0018-field-encryption-key-identifier-and-key-separation.md:90-93`: the Consequences bullet of an accepted ADR was rewritten in place, removing a statement that was true when accepted; ADR-0010 in the same task uses a dated note, as do ADR-0013/0016/0019/0023. Fix: restore the original sentence and add a dated note "2026-12-12 (TASK-254, CR-012)". The in-place edit of arc42 08 is right (narrative, not a decision record).
- **L-6 (LOW)** "Keys" section: a restore with the backup-time `infra/.env` brings back a key that may have been retired since (for example after a compromise). Fix: one sentence: after a restore, if the current key at backup time has since been retired, rotate again ("Field-encryption key rotation").

Records (not edited by QA): RISK-008's row "Later erasures applied again after a restore" can cite this task's and QA's rehearsals instead of "planned"; RISK-007's backup row (line 107, "Backup part not met") and its ALARP paragraph, and RISK-011's "What remains: the loss path" and the key-custody row (line 79, `none yet`; RISK-011 has no TASK-254 row although TASK-254 `mitigates` it) need re-scoring from this evidence, which is the human's re-scoring at TASK-258. PRB-057: the procedure exists and is rehearsed; it can be `resolved` by CR-012, with the SR question open. No SR states a backup requirement (SR-028 is records and traceability; TASK-254 `implements` it only by the precedent of RISK-007's deployment row): the human decides whether to add one (for example an SR with an RPO stated by the operator, a rehearsed restore and the erasure re-application), or to record the decision not to in PRB-057.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
- 1.1 (2026-12-12) — Build stage (Developer): section written and rehearsed; criteria ticked with evidence; handed to QA (`draft` to `in_review`). Also carries the TASK-115 QA follow-ups M-1, L-1, L-2, L-3.
- 1.2 (2026-12-12) — QA review round 1: APPROVED (M-1, M-2, L-1 to L-6 carried, see above); `approved`.
