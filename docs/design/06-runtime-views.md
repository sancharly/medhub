# 06 - Runtime View

Critical scenarios that illustrate item interactions, security enforcement, and error/exception behavior. Each links to a PlantUML diagram in `docs/specifications/`.

## 6.1 Login with lockout and session creation (SR-002, SR-029, SR-030)

Diagram: [`../specifications/diagram-seq-login.puml`](../specifications/diagram-seq-login.puml)

- Credentials verified with Argon2id; invalid attempts and non-existent usernames are treated identically (generic error) to prevent enumeration (SR-002.2, SR-029.6).
- 5 consecutive failures lock the account for 30 minutes; lockout is audited (SR-029).
- A failed attempt increments the lockout counter first and is audited afterwards, so a refused audit write cannot skip the count (SR-029).
- On success: Redis session created with role-based TTL, hardened cookie set, success audited with the originating client address (section 6.9; SR-030, SR-023 AC 6).
- **Session cap (SR-030 AC 7):** counting the account's live sessions, evicting the oldest above 3 and storing the new session are one optimistic Redis transaction (`WATCH`/`MULTI`/`EXEC`), so parallel logins cannot exceed the cap. Members whose `session:{id}` key has expired are dropped in the same transaction. The login response reports an evicted session (`evicted_session`) and the login page shows the notification. A refresh is a conditional write, so a session ended by logout, eviction or a password-change kill is never recreated.
- **Error/exception:** locked or invalid → 401 generic; expired absolute lifetime later forces re-auth (SR-030.3). If other logins for the same account keep committing and the cap cannot be applied within 20 attempts, no session is stored and the answer is `503` with `Retry-After: 1` (problem type `session-cap-contention`; section 12).

## 6.2 Doctor views a patient's clinical data (SR-005, SR-006, SR-036)

Diagram: [`../specifications/diagram-seq-doctor-access.puml`](../specifications/diagram-seq-doctor-access.puml)

- Every request resolves the session, then `AuthorizationService` evaluates the **union of active consent grants** for the (doctor, patient) pair (SR-036.3).
- No active grant → deny-by-default 403, access attempt audited, no data disclosed (SR-005.2/4, SR-023.2).
- Active grant (manual or any confirmed appointment) → entries returned, access audited with basis (SR-006.4).

## 6.3 Appointment creation, notification, confirmation → consent; decline scoping (SR-010, SR-035, SR-036)

Diagram: [`../specifications/diagram-seq-appointment-consent.puml`](../specifications/diagram-seq-appointment-consent.puml)

- Creation validates references/datetime, sets PENDING, enqueues dual-channel notification (SR-010, SR-035.1/2/3).
- **Only the patient** can confirm/decline (SR-035.9). Confirm creates an `APPOINTMENT:{id}` consent grant (SR-036.1); the doctor's effective access is the union of all grants.
- Decline deactivates **only** that appointment's grant (Cases A/B/C, SR-036.4): pre-existing manual or other-appointment grants are untouched.
- Every confirm/decline + grant change is audited (SR-035.10, SR-036.6).

## 6.4 Open and view DICOM via the frontend module (SR-015, SR-016, SR-017, SR-018, SR-026; ADR-0025, ADR-0026)

Diagram (the same as below): [`../specifications/diagram-seq-dicom-view.puml`](../specifications/diagram-seq-dicom-view.puml)

### 6.4.1 Open a study: action, gate, route, module endpoint, loader, viewport

```plantuml
@startuml
skinparam linetype ortho
actor "Clinician" as U
participant "AttachmentItem\n(SI-FE-CORE)" as AI
participant "ModuleRegistry +\nuseMyModules\n(SI-FE-MODREG)" as REG
participant "ModuleGate" as GATE
participant "ViewerPage chunk\n(SI-MOD-DICOM-FE)" as VP
participant "cornerstone.ts\n(adapter)" as AD
participant "Cornerstone3D loader\n+ decode workers" as CS #lightgray
participant "API\n/me/modules, /modules/dicom-viewer,\nentry attachments" as API

U -> AI : views the attachments of an entry
AI -> REG : actions of enabled modules for this attachment
REG --> AI : "Open in viewer" if enabled and\ncontentType is application/dicom
U -> GATE : follows /modules/dicom-viewer/entries/{e}/studies/{a}
GATE -> REG : is "dicom-viewer" in the list?
alt list never loaded
  GATE --> U : spinner (error alert if the first load failed)
else key not in the list
  GATE --> U : "This module is not available to you"
else key in the list
  GATE -> VP : mount (lazy chunk loads now)
  VP -> API : GET studies/{a} (whole object)
  VP -> API : GET entry attachments (names the patient)
  API --> VP : bytes, attachment list
  VP -> VP : refusalOf(bytes): allow-list, frames complete
  VP -> AD : showStudy(element, bytes)
  AD -> CS : fileManager.add(Blob), decode every frame
  CS --> AD : images, naturalized data set
  AD --> VP : view state, data set
  VP --> U : image, identity panel, controls
end
@enduml
```

- The entry point is an attachment action, not a navigation item: the viewer has no `navItem` (ADR-0026). `AttachmentItem` offers "Open in viewer" next to Download for an attachment of content type `application/dicom` when `dicom-viewer` is in the user's module list; Download is always offered (SR-017 AC 11).
- `ModuleGate` mounts the route, and so loads the viewer chunk and starts its requests, only when the key is in the list. A fetch of the study can be refused by the server independently: `ModuleAccessGuard` (enablement), then `AuthorizationService` (consent), then the audited attachment read (SR-005, SR-015, SR-017 AC 5, SR-023); the module reaches the bytes only through `AttachmentService` (SR-016 AC 3).
- The viewer takes the study only from `GET /api/v1/modules/dicom-viewer/studies/{attachment_id}` without `frame` (whole object), through `ApiClient`. The patient named next to the image is the one the server returns for that attachment in its entry's list, never one from the URL (SR-017 AC 12; RISK-002).
- Cornerstone3D applies the modality and VOI LUT and the default window/level; the viewer re-encodes and rescales nothing. The first image is measured against SR-026 AC 3 on a started stack (TASK-246).

### 6.4.2 Switch study, leave the viewer, session end

- The route component is keyed by `entryId/attachmentId`. A new attachment unmounts the previous `Study` (viewport, identity panel, MedHub patient), and the viewport's cleanup calls `purge()` first: it destroys the rendering engine and empties the image cache, the loader's file and data set caches and the metadata cache (patient name and ID included). A new study never shows a trace of the previous one (SR-017 AC 12; RISK-001).
- The same cleanup runs when the user leaves the route. The inactivity timeout or a 401 unmounts the signed-in tree (section 6.16), so it runs there too. The study and the attachment list are queries with `gcTime: 0`, so their bytes leave the query cache with the viewer.
- Every study gets new `dicomfile:<n>` ids, and `purge()` bumps a generation counter; a load still in flight when the user leaves finds the counter changed and stops without writing anywhere.

### 6.4.3 A series loads

```plantuml
@startuml
skinparam linetype ortho
participant "Viewport" as VW
participant "useSeries" as US
participant "API\n/modules/dicom-viewer" as API
participant "cornerstone.ts\n(adapter)" as AD

VW -> US : opened object drawn (first image on screen)
US -> US : candidates = other DICOM attachments\nof the entry, same patient
loop at most 4 in flight
  US -> API : GET studies/{id}
  API --> US : bytes
  US -> US : read Series Instance UID from the header
  alt not the opened series
    US -> US : drop the bytes unread
  else same series
    US -> US : refusalOf(bytes)
    US -> AD : loadObject(bytes), every frame decoded
    US -> US : orderSlices(all loaded slices)
    US -> AD : showSlices(ordered ids), opened image kept
  end
end
alt a slice refused or the order cannot be stated
  US -> VW : onError(SeriesRefusedError)
  VW -> VW : whole viewer replaced by the refusal
end
@enduml
```

- The series is the other DICOM attachments of the same entry and the same server-named patient. At most four are fetched at a time; their bytes are dropped unread when their Series Instance UID differs from the opened object's. An opened object without a Series Instance UID gets no siblings.
- Order: position along the normal of Image Orientation (Patient). When a slice lacks position or orientation, orientations differ, or two slices share a position, the order is by Instance Number with a visible notice naming the reasons. When Instance Numbers cannot order the slices either, the series is refused. The opened image stays on screen, with the user's window, zoom and pan, while slices are added (ADR-0025 decision 5; SR-017 AC 3).
- Every slice is judged like the opened object (allow-list, complete frames, readable identity).

### 6.4.4 Refusal paths

| Cause | What the user sees | Where decided |
| --- | --- | --- |
| Module list never loaded | Spinner; an error alert if the first load failed (fail closed) | `ModuleGate` |
| Module not in the list | "This module is not available to you", link to the profile | `ModuleGate`; server `ModuleAccessGuard` answers 403 audited |
| 401 | "Your session has ended. Sign in again."; the `me` query is invalidated so `RequireAuth` redirects once | `ViewerPage` |
| 403, 404, 400 | "You do not have access to this study", "This study was not found", the problem detail | server response |
| Attachment not in the entry's list | "This study was not found in this entry"; no image | `useMedHubPatient` |
| Entry list failed temporarily | Image shown; the MedHub patient reads "unknown (could not be checked)" | `IdentityPanel` |
| Transfer syntax not in the allow-list or none declared | "This study's encoding (UID) cannot be shown here" | `refusalOf`, before the loader |
| A JPEG-family frame cut short, or a decode failure, or a short image | "The image could not be decoded"; no partial image | `everyFrameComplete`, adapter |
| No WebGL 2 | "This browser cannot display images" | adapter |
| Data set not readable | "The identity of this study could not be read"; no image | adapter, `Viewport` |
| A slice of the series refused, or an order that cannot be stated | The series message naming the file; no image with a hole in it | `useSeries`, `orderSlices` |
| Lazy chunk fails to load | Retry, then reload, inside the shell (section 8.15) | `lazyRoute` |

Every refusal offers a way back (the patient's entries, history, or the profile); the Download link stays on the entry. A lossy study is refused in-app (a RISK-003 control: a lossy object is never shown as if it were the acquired image); Download staying available limits the information delay (RISK-007).

## 6.5 Account creation, activation and lifecycle (SR-032, SR-033, SR-034)

Diagram: [`../specifications/diagram-activity-account-lifecycle.puml`](../specifications/diagram-activity-account-lifecycle.puml)

- Role-constrained creation (admin cannot create sysadmin), unique-email enforcement, INACTIVE state, audited (SR-032).
- Single-use 72 h activation link; user sets policy-compliant password twice; account becomes ACTIVE; audited (SR-033). The e-mailed link is `/activation/<token>`, the route of the SPA, which posts the token to `POST /api/v1/activation/{token}`. The API process puts the e-mail on the Celery broker (it binds the configured Celery app in its lifespan), the `celery-worker` service sends it, and `U-ID-Activation` resend is decided by `AuthorizationService` (`activation:resend`) like every other account action.
- The token is a path segment, so it is kept out of every log: the API's 500 record names the route template, the reverse proxy writes an allow-list access log with the activation paths replaced by `[redacted]` and logs only `crit` errors on the activation locations, and Celery's debug task headers are redacted (SR-043 AC 4; section 8.4).
- Every account action (create, deactivate, reactivate, delete, activation resend) is a decision of `U-AUTHZ-Policy` and is audited as allowed or denied (SR-032 AC 1, AC 4, AC 5; SR-034 AC 1). If the broker is unreachable the enqueue fails within about a second inside the request and the request fails; the appointment-notification and session-kill call sites log a WARNING with identifiers only (PRB-013 stays open).
- Lifecycle: deactivate (sessions killed ≤30 s, data retained), reactivate, or delete (confirm → anonymize with 5-year retention, email released); all audited (SR-034, SR-024). Deactivating or deleting the only active system administrator is refused with a 409 and a FAILURE audit row; both routes take one advisory lock first, so two administrators removing each other at once leave one (SR-034 AC 9). Deletion detail in 6.7.
- **Error/exception:** expired token → admin resend; password policy/mismatch → rule-specific error (SR-033.3/4).

## 6.6 Patient revokes manual consent (SR-008)

- Patient revokes a `MANUAL` grant via `DELETE /consents/{id}`; the row is deactivated transactionally; subsequent doctor requests are denied **immediately** because authorization reads live consent on each request (SR-008.4). Revoke requires confirmation (SR-027.2) and is audited (SR-008.5).

## 6.7 Account deletion → anonymized retention, and self-service retrieval (SR-024, SR-034, ADR-0013, ADR-0027)

Decisions: [ADR-0013](adr/0013-account-deletion-anonymized-retention.md), [ADR-0027](adr/0027-patient-erasure-deletes-originals-through-a-database-outbox.md). Flow shown in [`../specifications/diagram-activity-account-lifecycle.puml`](../specifications/diagram-activity-account-lifecycle.puml) (delete branch).

- **Delete:** after the SR-034.6 confirmation, `SI-IDENTITY` (`U-ID-Erasure`) severs credentials + PII from the record data and re-keys it into an **anonymized dataset**; the email is released for reuse (SR-034.7). A high-entropy **anonymization code** is generated, sent to the user by email, and **never stored** — only a salted KDF hash is persisted to locate-and-authorize later retrieval (ADR-0011). A 5-year retention deadline is set. The deletion is audited with the anonymized dataset id but never the code (SR-023, SR-024.3).
- **Clinical data (PATIENT only; SR-024 AC 7 to AC 9, TASK-116):** inside the same transaction, `U-ID-Erasure` locks the account row, writes each clinical entry as `{month, text, files: [{content_type, size, removed}]}` (entries by `occurred_at`; no id, day, author, file name, storage key or DICOM value) into the encrypted column `anonymized_dataset.clinical_entries`, inserts every storage key into `pending_object_deletion`, and deletes the attachment rows and then the entries. For every account type it deletes the notifications of the account's appointments and its password history. The e-mail is enqueued and the audit rows written next, and the sessions are ended last. A failure at any step, or of the commit, rolls everything back. The files are deleted after the commit from the pending table (TASK-253):
  - *Who and when:* the backend process, never the worker (SR-040 AC 3). The lifespan starts `run_drain_loop` (a pass at start-up, then every 10 minutes); `DELETE /accounts/{id}` adds a background task, run after the response (the request's transaction has committed, ADR-0023), that only wakes that loop (`request_drain`), so the request's thread does no store or database work for the files and a process runs one pass at a time. An erasure that rolled back raised before the task and left no pending row, and a pass sees only committed rows, so a rolled-back erasure deletes nothing.
  - *Per row:* `SELECT ... ORDER BY attempts, created_at LIMIT 1 FOR UPDATE SKIP LOCKED`, delete the object (a missing one counts as deleted), delete the row, commit. Two passes (two gunicorn workers, or the task and the loop) never take the same row, so each object is deleted once; a crash between the delete and the commit repeats a delete the store accepts.
  - *Store down:* the row stays with its `attempts` raised by one (so it is claimed after the files that have not failed), one WARNING carries the row id and the exception class (never the key, which holds the patient id and file name, and never the exception text, which can hold the store's URL), and a pass ends after three failed rows in a row. The store client times out after 5 s to connect and 10 s to read, with one retry, so a pass against a store that hangs ends in seconds per row. The erasure itself already succeeded.
  - *Late writes:* creating an entry or uploading a file locks the patient's account row `FOR KEY SHARE` and answers 404 when the account is DELETED (a doctor's consent survives the erasure). The erasure's `FOR UPDATE` waits for a write in progress and so includes it; a write that waited for the erasure sees DELETED and is refused, the upload before any object is written. The appointment notification task takes the same lock on both accounts, stores nothing for a DELETED one, and commits its QUEUED row before it sends, so a slow SMTP call holds no account lock and no erasure waits for it (TASK-116 QA H-1 and L-6).
- **Retrieve (within 5 years):** the (now anonymous) user presents the code; the system derives the same salted hash, matches the anonymized dataset, authorizes retrieval, and audits it. The returned payload holds the dataset's payload and, for a patient, the decrypted `clinical_entries` list. A wrong/lost code cannot retrieve the data — there is no recovery path (by design, ADR-0013).
- **Expiry:** a scheduled `SI-WORKER` job permanently and irreversibly erases any anonymized dataset whose 5-year deadline has passed (SR-024.4).
- **Error/exception:** invalid/expired code → generic denial, audited; expired dataset → not found.

## 6.8 Start-up order and migration (SR-023 AC 8, SR-041 AC 3, SR-022 AC 7; ADR-0017, ADR-0018)

Compose file: `infra/docker-compose.yml`. Procedure: `infra/DEPLOY.md`.

```plantuml
@startuml
skinparam linetype ortho
participant "postgres" as PG #lightgray
participant "db-migrate (owner)" as MIG
participant "object-store-preflight" as PRE
participant "object-store" as OBJ #lightgray
participant "object-store-init" as INIT
participant "backend" as API
participant "celery-worker / celery-beat" as WK
PG -> PG : healthy
MIG -> MIG : enforce secret rule
MIG -> PG : alembic upgrade head
MIG -> PG : app.db.roles (runtime role and grants)
MIG -> PG : app.db.reencrypt --verify-key-ids
PRE -> PRE : refuse weak or equal keys
PRE -> OBJ : started after exit 0
OBJ -> INIT : started when healthy
INIT -> INIT : bucket, AES256, no policy
MIG -> API : exit 0
INIT -> API : exit 0
MIG -> WK : exit 0
@enduml
```

- `db-migrate` is the only process that runs Alembic and the only one given `DATABASE_OWNER_URL`. In one run it checks the secret settings, migrates, creates or refreshes the runtime role and its grants, then refuses (changing nothing) if a stored field value names a key id that is not configured. A refusal keeps `backend`, `celery-worker` and `celery-beat` down, so the application cannot be used to repair data.
- `backend`, `celery-worker` and `celery-beat` connect as the runtime role and run the secret rule themselves on start (the API in its lifespan, Celery on `worker_init`/`beat_init`). A missing or placeholder secret stops the process with a message naming the setting.
- The image entrypoint only runs `exec "$@"`: gunicorn is the image default, and `celery-worker` and `celery-beat` give their own `command:`. Exactly one `celery-beat` runs the retention schedule.
- Error/exception: a rejected object-store key keeps the store, the initialiser and the backend down; a volume written under another SSE key makes the initialiser exit 1 before the backend starts.

## 6.9 Client address through the proxy (SR-042, SR-023 AC 6; ADR-0019)

- The reverse proxy sets `X-Forwarded-For` and sits at a fixed address on the fixed `medhub` subnet. `U-API-ClientAddress` is the first middleware: the address of a request is the TCP peer unless the peer is in `TRUSTED_PROXIES`; then it is the right-most `X-Forwarded-For` entry that is not a trusted proxy. A forged header from any other peer is ignored; malformed entries are skipped.
- The address is published once per request. `AuditService.record` reads it when the caller passes none (no address outside a request, for example in a Celery task), and the retrieval rate limit uses it as its key.
- Error/exception: a wrong `TRUSTED_PROXIES` fails silently, so every address becomes the proxy's; `TS-016` checks on the started stack that an audit row's address is not the proxy's.

## 6.10 Field-encryption key rotation (SR-022 AC 6 to AC 8; ADR-0018)

- Every field value is stored as `mh1:<key-id>:...`. The operator makes the new key current, moves the old one to `AT_REST_ENCRYPTION_RETIRED_KEYS`, restarts the application services, then runs `python -m app.db.reencrypt --check` and `--apply` from the `db-migrate` image as the owner, and drops the old key only when `--check` shows no value under it.
- `--apply` refuses before writing if any value is unreadable. Otherwise it converts in batches; each batch is one transaction that takes a table lock against writers (readers continue), re-encrypts, decrypts the new value and compares it, reads the row back from the database and commits. A mismatch or error rolls that batch back and stops. Earlier batches stay committed and every row stays readable under the current or a retired key; running the command again continues. A run that cannot get the table lock within 10 seconds stops. For the first batch nothing has changed; after it, the earlier batches stay committed and the instruction is the same: run it again.
- The application stays up. A retired key cannot be removed while a value needs it, because `db-migrate` runs `--verify-key-ids` on every start.

## 6.11 Moving attachments to a new object-store SSE key (SR-041 AC 5; ADR-0018)

- The store cannot tell which key an object was written under: the key belongs to the volume. Changing `OBJECT_STORE_SSE_KEY` in place makes stored attachments unreadable, so the key is changed only by a copy: stop the stack and back up read-only, restore the backup into a copy, start a new store on a new volume under the new key with uploads blocked, start the source store on the copy, copy through the S3 API with checksum comparison (`backend/scripts/migrate_object_store.py`), verify, then retire the source and open the stack (`OBJECT_STORE_VOLUME` names the new volume). The source is read only throughout.
- Error/exception: a mismatch stops the copy; the rollback paths are in `infra/DEPLOY.md`, "Separating the object-store SSE key".

## 6.12 Attachment download: two reads, bound by the ETag (SR-013 AC 5, AC 6; ADR-0021, ADR-0023)

```plantuml
@startuml
skinparam linetype ortho
participant "Browser" as BR #lightgray
participant "attachments router" as RT
participant "AttachmentService" as SVC
participant "AuditService / DbSession" as AUD
participant "Object store" as OBJ #lightgray
BR -> RT : GET /attachments/{id}
RT -> SVC : open_stream(actor, id)
SVC -> OBJ : GetObject (pass 1)
OBJ --> SVC : 64 KiB chunks, hashed and dropped, ETag kept
SVC -> SVC : compare SHA-256 with the stored checksum
SVC -> OBJ : GetObject(IfMatch = ETag) (pass 2, opened)
SVC -> AUD : ATTACHMENT_ACCESS and AUTHZ_ALLOWED rows
RT -> AUD : commit (function-scope dependency closes)
RT --> BR : response starts, pass 2 streamed and hashed
@enduml
```

- Pass 1 keeps nothing in memory. A checksum mismatch is refused before any byte is sent: 502 `attachment-integrity-failure` with a FAILURE audit row on its own transaction (ADR-0016). Pass 2 is opened before the response starts; a changed object makes it fail with 412, answered as the same 502.
- The SUCCESS `ATTACHMENT_ACCESS` row and the allowed authorization row are committed before the first byte (ADR-0023). If that commit fails no content is served and the client gets a 5xx. The response generator runs after the session is closed and uses plain values captured earlier, so a download holds no database connection during the transfer.
- A mismatch found at the end of pass 2 records a FAILURE row and aborts the connection without completing the chunked body, so the client never sees a complete response.
- Two object-store reads per download are a known cost (section 11).

## 6.13 Attachment upload and its size refusal (SR-013 AC 1, AC 6; ADR-0021)

- The proxy accepts bodies up to 151 MiB on `/api/`; above that it answers 413 itself, mapped to the API's 400 `validation-error`. In the API, `AttachmentBodyLimitMiddleware` refuses an oversize `Content-Length` before the form is parsed and counts bytes as they arrive, so a body whose headers lie is stopped after the maximum plus one chunk.
- The handler reads Starlette's spooled file in 64 KiB chunks, counting and hashing, and refuses at the first chunk that passes 150 MiB. A name over 255 UTF-8 bytes is refused with 400 before anything is written. The object goes to the store with one `PutObject`; the metadata row is committed before the 201 is sent. If that commit fails after the object was written, an unreferenced encrypted object remains and no record points to it (ADR-0023).

## 6.14 Erasure refused when its e-mail cannot be queued; e-mail sent only after commit (SR-024 AC 3, AC 6; PRB-013, PRB-083)

```plantuml
@startuml
skinparam linetype ortho
participant "Admin client" as CL
participant "delete_account / U-ID-Erasure" as ER
participant "Redis (Celery broker, sessions)" as BRK #lightgray
participant "PostgreSQL" as DB #lightgray
participant "celery-worker" as WK
CL -> ER : DELETE /accounts/{id}
ER -> DB : anonymize, add the dataset row (open transaction)
ER -> BRK : send_erasure_code_email.delay(encrypted address, encrypted code, dataset id)
alt broker unreachable
  ER -> DB : rollback (sessions untouched)
  ER --> CL : 503 erasure-notification-unavailable, Retry-After 30
else queued
  ER -> BRK : invalidate_all(account sessions)
  ER -> DB : audit rows ACCOUNT_DELETED, DATA_ANONYMIZED
  ER -> DB : commit (before the response)
  ER --> CL : 200 DeletionResponse
  WK -> DB : is the dataset row visible?
  WK -> WK : if not, re-check (2 s doubling to 60 s, up to 14 re-checks after the first check)
  WK -> WK : send the e-mail (3 SMTP retries)
end
@enduml
```

- The task is queued before anything outside the database changes, so an unreachable broker rolls the erasure back with the sessions still valid (`backend/app/identity/erasure.py`: `.delay`, then `invalidate_all`, then the audit rows). The worker sends the code only when the `anonymized_dataset` row is visible, with 15 checks in all (the first and 14 re-checks over about 10 minutes); if the erasure never committed it drops the code (WARNING, no address and no code in the log). If the visibility check itself cannot be made, the e-mail is sent after the last re-check with a WARNING, so a committed erasure never loses its code.
- **Commit failure after the sessions were revoked:** `invalidate_all` is a Redis write and is not undone by the rollback. If the commit then fails, the client receives a 5xx, the account is unchanged, but its sessions are already revoked and the user must sign in again; the e-mail task finds no dataset row and drops the code.
- Error/exception: the 503 problem names neither the address nor the code; the client may retry after 30 s.

## 6.15 Retention sweep (SR-024 AC 4 to AC 6; PRB-012, PRB-084)

- `celery-beat` runs the sweep on `RETENTION_SWEEP_CRON`. One short session lists at most 100 due dataset ids. Each dataset is then handled in its own session and transaction: its row is locked (`SELECT ... FOR UPDATE`) with the deadline re-checked in the same statement, deleted, audited (`ANONYMIZED_DATASET_ERASED`) and committed; the session is closed on every path.
- A dataset that fails is rolled back and counted, and the sweep continues. If any failed, the task retries itself up to 3 times (backoff from 300 s, doubling); after that it logs the number of datasets left and stops. Logs hold dataset ids, exception class and counts only. Two overlapping sweeps erase a dataset once and write one audit row.

## 6.16 Client session timers and the end of a session (SR-030 AC 1, AC 2, AC 4, AC 8; SR-015 AC 5)

- `useMe` reads `GET /me`; the response carries `sessionExpiresInSeconds`, and an extend carries `expiresInSeconds`. The idle timer's deadline is the time of that response plus the seconds; only those responses re-arm it. User input is not tracked, because the server slides the session on requests only.
- `useMyModules` polls `GET /me/modules` every 50 s while the tab is visible. That route validates the session without sliding it, so the poll cannot keep an idle session alive.
- Three paths go through `handleExpired` (`frontend/src/auth/SessionActivityProvider.tsx`): the client deadline, the warning countdown reaching zero, and an extend answered 401. It logs out on the server without waiting, redirects once to `/login?timeout=1`, and the first caller wins. The `AuthError` handler (a 401 on any mutation) sets the same ended flag and redirects to `/login?timeout=1` without a server logout, because the server already answered 401. Log out awaits the server logout and goes to `/login`. On every path the query cache is cleared when the signed-in tree unmounts, so Back shows no cached clinical data. A wrong current password on `POST /auth/password` is a 400, not a 401, so it does not end the session.
- Error/exception: a failed refetch of the module list keeps the last list; a failed lazy route chunk shows Retry and then reload inside the shell.
