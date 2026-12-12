---
id: "TASK-254"
type: task
title: "Write and rehearse the backup and restore procedure"
status: approved
version: "1.3"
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

## Follow-up round (Developer, 2026-12-12): QA round 1 findings

All eight fixed in `infra/DEPLOY.md` (and ADR-0018 for L-5); no code touched. Verified on two throwaway Compose projects (`t254c` source, `t254d` restore; subnets 10.85.85 and 10.86.86; `infra-backend:latest` and `infra-frontend:latest` with `backend/app` mounted read-only, `pull_policy: never`; secrets generated outside the repository), with the guide's code blocks extracted from the document and run as they are (the one edit: `--build` left out, and the e-mail of the example in the password block). The block extraction found that step 2 of the restore is run before PostgreSQL is healthy when pasted straight after `up -d postgres`: the `pg_restore` then fails and changes nothing (single transaction); the guide already says "wait until it is healthy" and the rehearsal waited.

- **M-1** (unpack over the old volume). Fix: step 3 chains the unpack to the empty check with `&&` and prints `attachments restored` or `STOP: volume ... is not empty`; the "Restore" intro now restricts the restore to a new host or to this host after the old stack's containers, network and volumes are removed (including the volume named by `OBJECT_STORE_VOLUME`), and says a second stack beside a running one is not supported (fixed subnet and `ip_range`, ports 80/443, `OBJECT_STORE_VOLUME`); the rehearsal's other-subnet set-up is called a test set-up. Why restrict instead of listing conditions: each condition is a manual change to the compose file or to `infra/.env`, and a wrong one is the data-loss path. Evidence: `OLD-DATA` file planted in `t254d_object_store_data`; the block printed `STOP: volume t254d_object_store_data is not empty ...` and the volume held only `OLD-DATA` (archive not unpacked); after removing it, the same block printed `attachments restored`, and the stack started (`db-migrate`, preflight and init exit 0, backend healthy). Not re-run: the old block on a non-empty volume (QA showed it unpacks).
- **M-2** (revocations come back). Fix: "What you get back" names them (revoked consent active again, deactivated accounts, passwords changed after a compromise and the password history, group members and modules; lock-outs are not restored because they live in Redis, sessions are gone); new section "Review revocations before reopening" (restore step 6, check 4): where to find them (audit log of the lost database if readable, operations records, users), an audit query, and the redo for each: **Deactivate** (account list, `POST /accounts/{id}/deactivate`), passwords (the application has no force-change command: ageing `account.password_changed_at` past the 180-day expiry makes the next sign-in answer `mustChangePassword`, stated as a direct column update that writes no audit row), group members and modules (`DELETE /groups/{id}/members/{account_id}`, `PUT /groups/{id}/modules/{key}`), consents (only the patient can revoke: no administrator function; the guide says to deactivate the doctor until the patient has revoked). Features checked in code: `backend/app/api/routers/lifecycle.py`, `consents.py` (patient-only), `groups.py`, `auth/password.py` (`MAX_AGE_DAYS = 180`, `is_expired`), `auth/lockout.py` (Redis), `frontend/src/core/admin/accounts/LifecycleActions.tsx`, `frontend/src/auth/ForcedPasswordGate.tsx`. Evidence: after the backup, on the source: a system administrator deactivated the doctor, a patient revoked a consent, another changed the password (all 204); the audit query (block extracted from the guide, time from `MANIFEST`) listed exactly `ACCOUNT_DEACTIVATED`, `CONSENT_REVOKED`, `PASSWORD_CHANGED` with actor and target. After the restore: the doctor `ACTIVE`, both consents active (the revoked one is back). The password block (one e-mail) answered `UPDATE 1`; sign-in then answered `mustChangePassword` true for that account and false for the others (before: false for all).
- **L-1** (incomplete MANIFEST). Fix: the checksum and the read-only step run only when `grep -c .` finds four lines; otherwise `MANIFEST incomplete or checksum failed ...`. Evidence: with `GIT_DIR=/nonexistent` the block wrote a three-line MANIFEST, printed the message and wrote no `SHA256SUMS` (files left writable); the normal run printed `set complete`, four lines, `shasum -c` all `OK`.
- **L-2** (`touch`). Fix: step 2 has `touch "$ERASURES"`. Evidence: the first backup of `t254c` (no list before) ran step 2 with no error from `cat`; `erasures.txt` present in the set (0 bytes).
- **L-3** (dump and passwords). Fix: the keys list says the dump holds the account password hashes and the password history but no database credential.
- **L-4** (own id last). Fix: the re-apply script reads the signed-in account's id (`lower(email)`) and sorts it last; the text says why. Evidence: list `[sysadmin's own id, patient, unknown id]` with the e-mail typed in upper case: output `patient erased`, `unknown: not in this database`, `own id erased`, exit 0 (own last, no 401).
- **L-5** (ADR-0018). Fix: the Consequences bullet restored from `f7001fe`; a dated "Notes" entry "2026-12-12 (TASK-254, CR-012), no change to the decision" added, as in ADR-0010. Evidence: `git diff` of the file against `f7001fe` shows only the added section.
- **L-6** (retired key). Fix: "Keys" says that a restore with a backup-time `infra/.env` puts that file's keys back in service, and to rotate again afterwards when the key was retired since (for example after a compromise), pointing to "Field-encryption key rotation". Documentation only.

Other checks: `python3 -m unittest discover -s infra/tests` 189 OK; `python3 infra/check_image_pins.py` exit 0. Cleanup: both projects removed with `down -v` (16 and 13 objects), no `t254*` volume, network or container left, scratch trees and secrets deleted; `infra/.env`, the `infra_*` volumes, the `infra-*` containers, `jovial_bassi` and `optimistic_goldwasser` untouched. Not rehearsed: the full re-apply with mail and file deletion (unchanged since round 0), the proxy, `smoke-test.sh`.

### Round 2 (QA review round 2: H-1, L-7 to L-9)

`infra/DEPLOY.md` only; no code touched. Verified on two new throwaway projects (`t254e` the old stack, `t254f` the restored one; same substitutions as above; the guide's blocks extracted from the document). The old stack held three accounts (a system administrator, a doctor, a patient); after its backup the doctor was deactivated and the patient changed their password.

- **H-1** (ageing is no barrier). Fix: "Review revocations before reopening" now says that a password changed after a suspected compromise is handled by **deactivating the account** and keeping it deactivated until the legitimate user is present; reactivating makes the restored (old) password valid again, so reactivate only with the user present, who changes it at once (the change asks for the current password; the new one cannot be in the restored history); there is no administrator password reset. The ageing `UPDATE` stays only as a prompt for honest users, and the text says plainly it is not a barrier (the API only reports the expiry, the change asks for the current password). The closing paragraph also says to deactivate any account whose password cannot be vouched for. Evidence, on `t254f`: the patient signed in with the restored password (200, `GET /me` 200); the administrator deactivated the account (204); the existing token then answered `GET /me` 401 and a new sign-in with the restored password 401; after reactivation (204) the same password signed in again (200), as the text warns. The expiry-not-enforced behaviour (QA's probe) was reproduced: aged account, sign-in 200 with `mustChangePassword` true, `GET /me` 200, `GET /me/consents` 200, `POST /consents` 201 (PRB-109).
- **L-7** (wait for health). Fix: `dc up -d --wait postgres` and the sentence now says `--wait` returns when it is healthy. Evidence: the restore on `t254f` run straight after it: `exit=0`, `row counts equal` (the first attempt of round 1 had run before the server was ready; this one did not). Compose 2.20.2 accepts the flag.
- **L-8** (availability cost). Fix: the consent paragraph says that deactivating a doctor blocks that doctor for every patient until the patient revokes, an availability cost (RISK-007), that nothing else is changed (no consent or appointment is touched), and asks the patient to revoke at once when the system reopens. Documentation only.
- **L-9** (audit query against the old stack). Fix: the query is shown with `OLD` and `OLD_COMPOSE` (`docker compose -p "$OLD" -f "$OLD_COMPOSE" exec -T postgres ...`), no longer through `dc`; the text says an empty result from the restored database proves nothing, and that the old database is started as its own project with its own compose file. Evidence: the block (placeholders and the `MANIFEST` time filled in) against `t254e` listed `ACCOUNT_DEACTIVATED` (doctor) and `PASSWORD_CHANGED` (patient); the same SQL through `dc` on the restored `t254f` listed 0 rows.

Problem reports raised, not fixed, criticality proposed and to be set by the human, each linked to CR-012 and TASK-254 (`relates_to`, no `resolves`): **PRB-109** (`major`: password expiry enforced only in the web app, no administrator password reset; against SR-025 AC 7 and its description "server-side at every point", with AC 5/AC 6 naming an administrator reset that does not exist) and **PRB-110** (`minor`: `POST /consents` with an unknown `doctorId` answers 500 on `fk_consent_grant_doctor_id`, reproduced: 500 twice, 201 for an existing doctor).

Checks: `python3 -m unittest discover -s infra/tests` 189 OK; `python3 infra/check_image_pins.py` exit 0. Cleanup: both projects removed with `down -v` (16 and 13 objects); no `t254*` container, volume or network left; scratch trees and secrets deleted; `infra/.env`, the `infra_*` volumes, the `infra-*` containers, `jovial_bassi` and `optimistic_goldwasser` untouched.

## QA review — round 2 (2026-12-12): CHANGES REQUESTED

Re-run by QA, using the guide's own blocks extracted from `infra/DEPLOY.md` (throwaway projects `qa254c`/`qa254d`, secrets in the scratchpad, removed afterwards):
- M-1, non-empty volume: a file was planted in `qa254c_object_store_data`. The step-3 block printed `STOP: volume qa254c_object_store_data is not empty ...` and the volume held only the planted file. Empty `qa254d`: `attachments restored`. A failed `dc create` also ends in `STOP`, which fails safe. Side observation: `dc create object-store` also creates the `medhub` network, so a second project on an overlapping subnet stops at `create` (`Pool overlaps`). This confirms the restriction now in the guide.
- L-1: the step-6 block run from a non-git directory wrote a three-line MANIFEST, printed `MANIFEST incomplete ...` and wrote no `SHA256SUMS`. From the repository it printed `set complete`, wrote four lines and a read-only `SHA256SUMS`.
- `python3 -m unittest discover -s infra/tests`: OK (189). `python3 infra/check_image_pins.py`: exit 0. `git diff --stat HEAD -- backend frontend`: empty (no code touched).
- L-2 to L-6: checked against the text. L-4: the `ids.sort` key puts the account's own id last and is stable; an unknown e-mail gives `own = None`, so the order is unchanged. L-5: the ADR-0018 bullet is restored and a dated "Notes" entry is added, as in ADR-0010. All resolved.

Findings:

- **H-1 (HIGH)** `infra/DEPLOY.md:1464-1473`: ageing `password_changed_at` does not undo a password changed after a suspected compromise, which is the case M-2 named and the case this paragraph claims to cover ("for the accounts whose password changed after the recovery point").
  - (a) The expiry is enforced only by the web app (`frontend/src/auth/ForcedPasswordGate.tsx`). The API only reports it (`routers/auth.py:87`, `routers/me.py:40`). QA probe: after the guide's UPDATE (`UPDATE 1`), sign-in answered 200 with `mustChangePassword` true, then `GET /me` 200, `GET /me/consents` 200, and a write (`POST /consents`) was processed.
  - (b) Even in the web app, the forced change asks for the current password. Whoever holds the restored, compromised password completes the change and keeps the account.
  - So the step is a prompt for honest users, not a barrier, and the text says "the sign-in then forces a change".
  - Fix:
    - For an account whose password was changed because of a suspected compromise, deactivate it (server-enforced: sessions killed, sign-in refused) and keep it deactivated until the legitimate user can take it back. Say that reactivating makes the old password valid again, so reactivate only with the user present to change it at once.
    - Keep ageing only as "prompt every user to choose a new password", and state that it does not lock out someone who knows the old password.
    - Recommend a PRB, for the human: no administrator password reset exists, and SR-025 AC 7 ("required to change their password at next login after expiry") is enforced only client-side. This is pre-existing, not this task's to fix.
- **L-7 (LOW)** `infra/DEPLOY.md:1323-1324`: you asked whether the block should wait for health. Yes. When pasted straight after `dc up -d postgres`, `pg_restore` can run before the server is ready. A first-start container also runs a temporary socket-only server during init, which can accept the restore and then shut down under it. `--single-transaction` makes either case harmless but confusing. Fix: `dc up -d --wait postgres` (Compose 2.20 supports `--wait`, which waits for the healthcheck).
- **L-8 (LOW)** `infra/DEPLOY.md:1476-1479`: the consent answer is sound. Deactivation is reversible and has no cascade (`app/identity/lifecycle.py:42-100`: status, session kill and audit row only; no consent or appointment change). But it blocks the doctor for every patient until the one patient revokes. Fix: say so (an availability cost, RISK-007), and suggest the patient revokes immediately at reopening so the doctor is reactivated the same day.
- **L-9 (LOW)** `infra/DEPLOY.md:1455-1456`: the audit query uses `dc exec -T postgres`, which is the restored stack, with a trailing comment "run against the old database". Pasted as is, it queries the restored database and finds nothing, which looks like "no revocations". Fix: show it with the old database's own project and compose (`docker compose -p <old project> ...`), or say explicitly to change `dc` first, and that an empty result from the restored database proves nothing.

Your three open questions:
1. **The direct UPDATE (no audit row):** acceptable as a documented operator step. The owner role `medhub` (`POSTGRES_USER`) is correct and sufficient. SR-023 covers application events, the guide tells the operator to record it in the operations records, and the user's next change writes `PASSWORD_CHANGED`. SR-025 AC 7 is not broken by the UPDATE. Its limit is H-1.
2. **Consent:** sound, with L-8.
3. **Wait for health:** yes (L-7).

Pre-existing, not blocking: `POST /consents` with a `doctorId` that does not exist answers 500 (an `IntegrityError` on `fk_consent_grant_doctor_id` reaches the handler); it should be 404 or 422. Recommend a PRB.

## QA review — round 3 (2026-12-12): APPROVED

Re-run by QA on throwaway projects (`qa254e`, `qa254f`; secrets in the scratchpad; removed afterwards):
- **H-1 resolved.**
  - A patient signed in (200, `GET /me` 200) and a system administrator deactivated the account (204).
  - The existing token was then refused: `GET /me` 401, `GET /me/consents` 401.
  - A new sign-in with the same, restored password was refused: 401.
  - After reactivation (204) the same password signed in again (200), as the guide warns.
  - A password change ends the account's other sessions (`routers/auth.py:147`, `:195`), so the "user present, changes at once" step also ends any session opened in the window.
  - The text now calls ageing a prompt for honest users, not a barrier, and sends compromised or unvouched accounts to deactivation.
- **L-7 resolved.** `dc up -d --wait postgres` on a fresh project returned exit 0, and `psql` answered at once.
- **L-8 resolved.** The availability cost (RISK-007) and the no-cascade statement are both stated, and match `app/identity/lifecycle.py:42-100`.
- **L-9 resolved.** The query uses `OLD`/`OLD_COMPOSE`, not `dc`, and the guide says an empty result from the restored database proves nothing.
- Checks: `python3 -m unittest discover -s infra/tests` 189 OK; `python3 infra/check_image_pins.py` exit 0; `git diff --stat HEAD -- backend frontend` empty. `traceability-check` on TASK-254, PRB-109, PRB-110 and SR-025 plus the CR-012 records: 0 errors; the 8 warnings predate this round (W5 on ADD-008 `in_review`, and older W5/W6).

Nothing blocking is open on TASK-254.

PRB-109 and PRB-110 are valid records: frontmatter complete, `relates_to` links resolve, and the sections match PRB-107/108. QA did not set their criticality or status. Notes for the human, not blocking:
- **PRB-109, SR-025 AC 7: I agree it is a defect against the approved requirement.** The description says rules are enforced server-side, and the API serves an expired account normally.
- **PRB-109, AC 5/6:** I agree they are the human's decision. Both are worded as conditions: rules apply at an administrator reset, and a system-assigned password must be changed. Since SR-033, accounts get activation links, so no system-assigned password exists. A missing reset is therefore not by itself a defect against AC 5/6, unless they are read as requiring the feature.
- **PRB-109, "Safety evaluation":** it says "not evaluated beyond the above". It should state the evaluation itself:
  - Harm path: a holder of an expired or old credential reads and writes PHI through the API, a privacy harm under RISK-005. No direct physical harm.
  - No released version, so no notification.
- **PRB-109, "Investigation":** it should name the verification records that overstate SR-025. TS-001 line 61 says every SR-025 AC maps to a case, but AC 5 to AC 7 have none. TR-002 counts SR-025 as verified. Both need correcting when the PRB is worked.
- **PRB-110:** honest and sufficient. A `relates_to` SR-008 (consent grants) would place it.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
- 1.1 (2026-12-12) — Build stage (Developer): section written and rehearsed; criteria ticked with evidence; handed to QA (`draft` to `in_review`). Also carries the TASK-115 QA follow-ups M-1, L-1, L-2, L-3.
- 1.2 (2026-12-12) — QA review round 1: APPROVED (M-1, M-2, L-1 to L-6 carried, see above); `approved`.
- 1.3 (2026-12-12) — Follow-up round (Developer): QA round 1 findings M-1, M-2, L-1 to L-6 fixed (`infra/DEPLOY.md`, ADR-0018 note), evidence above; `approved` to `in_review` for QA.
  Same version, QA review round 2: CHANGES REQUESTED (H-1, L-7 to L-9, see above); `in_review` to `draft`.
  Same version, Developer follow-up to QA round 2: H-1, L-7 to L-9 fixed (`infra/DEPLOY.md`), PRB-109 and PRB-110 raised, evidence in "Round 2" of the follow-up section; `draft` to `in_review` for QA.
  Same version, QA review round 3: APPROVED (H-1, L-7 to L-9 resolved; notes on PRB-109/110 for the human); `in_review` to `approved`.
