# 07 - Deployment View

Decisions: [ADR-0010](adr/0010-deployment-model.md); object store: [ADR-0015](adr/0015-object-store-component-after-minio.md); database roles: [ADR-0017](adr/0017-database-roles-and-append-only-audit-log.md); keys: [ADR-0018](adr/0018-field-encryption-key-identifier-and-key-separation.md); client address: [ADR-0019](adr/0019-originating-client-address-trusted-proxy-rule.md). Software item: SI-DEPLOY ([05 building blocks](05-building-blocks.md), ADD-026). Diagram: [`../specifications/diagram-deployment.puml`](../specifications/diagram-deployment.puml)

## MVP topology

A single-tenant deployment (one organization per instance) orchestrated with **Docker Compose** on one host, behind a **reverse proxy** that terminates TLS.

| Node / Container                 | Contents                                              | Notes                                 |
|----------------------------------|-------------------------------------------------------|---------------------------------------|
| Client device                    | Browser running the SPA + Cornerstone3D (WebGL)       | desktop / tablet / phone (SR-020)     |
| Reverse proxy (nginx 1.31)       | TLS 1.2+, HTTP→HTTPS redirect, HSTS, security headers; only service that publishes ports (80, 443); fixed address `10.77.77.2` on the `medhub` network; allow-list JSON access log | SR-001, SR-022, SR-031.4, SR-042, SR-043 |
| SPA static server (nginx)        | Built SPA assets; runs as the unprivileged `nginx` user on port 8080; logs no access | served via proxy; SR-041 AC 1, SR-043 |
| Backend API (gunicorn + uvicorn) | FastAPI app, all backend items + mounted modules; user `medhub`, port 8000, connects as the runtime database role | scale by adding replicas behind proxy; SR-041 AC 1 |
| Database migration (one-shot)    | `db-migrate`: secret check, Alembic, runtime role and grants, key-id guard; the only holder of `DATABASE_OWNER_URL` | ADR-0017; SR-023 AC 8, SR-022 AC 7 |
| Celery worker                    | Async email + session-revocation tasks; runs `celery worker` (PRB-061); the only service with SMTP credentials | SR-033, SR-035, SR-034 |
| Celery beat                      | Scheduler for the retention sweep; exactly one instance; schedule file under `/tmp` | SR-024 AC 4; PRB-061 |
| PostgreSQL 16                    | Domain + audit data, encrypted volume; two roles: the owner `medhub` (migrations only) and the runtime role `medhub_app` (no `UPDATE`, `DELETE` or `TRUNCATE` on `audit_log`) | ADR-0004, ADR-0017; backup by `pg_dump` (no point-in-time recovery) |
| Redis                            | Server-side sessions + Celery broker                  | SR-030; ADR-0012                      |
| Object store (SeaweedFS 4.51)    | Encrypted attachment objects (SSE-S3 AES-256 under its own `OBJECT_STORE_SSE_KEY`); no console or admin UI, no host port | ADR-0009, ADR-0015, ADR-0018; SR-022, SR-040, SR-041 AC 5 |
| Credential preflight (one-shot)  | Refuses weak or default object-store keys before the store starts; no network | ADR-0015 D3; SR-040 AC 2 |
| Bucket initialiser (one-shot)    | Creates the bucket, sets AES-256 default encryption, checks it has no policy; backend image, boto3 | ADR-0015 D2; SR-040 AC 4, SR-022 AC 4 |
| External SMTP                    | Email delivery                                        | SR-033, SR-035                        |

## Network, start-up order and runtime users

- The `medhub` network has a fixed subnet (`10.77.77.0/24`, outside Docker's default address pools so that no automatically allocated network, `object-store` included, can overlap it: PRB-076); containers without a fixed address get one from `ip_range` (`10.77.77.128/25`), so none can take the reverse proxy's address (`10.77.77.2`) first. The backend's `TRUSTED_PROXIES` is set to that one address in the Compose file; a value in `infra/.env` does not override it. Changing the network means changing three lines together: the subnet with its `ip_range`, the proxy's `ipv4_address`, and `TRUSTED_PROXIES` (`infra/tests/test_compose_trusted_proxy.py` checks that they agree). A wrong value does not stop the start: every request then appears to come from the proxy (ADR-0019).
- Redis (SR-041 AC 7, PRB-126): the server requires `REDIS_PASSWORD`, which it reads from a file the container writes at start into a `tmpfs` (mode 0600), so the password is in no command line; its health check and `redis-cli` authenticate through `REDISCLI_AUTH`. The `session-store` network is `internal: true` and joined only by `redis`, `backend`, `celery-worker` and `celery-beat`; Redis is not on `medhub`, so the proxy, the frontend and PostgreSQL cannot reach it. Compose builds the `REDIS_URL` of the three clients (and of `db-migrate`, which does not connect) from the password. `backend`, `celery-worker` and `celery-beat` wait for Redis to be healthy. Checked by `infra/tests/test_compose_redis.py` and, on a started stack, by `infra/smoke-test.sh` (section 10b).
- Start order: PostgreSQL healthy, then `db-migrate` completes, then `backend`, `celery-worker` and `celery-beat` start (the backend also waits for `object-store-init`; runtime view in [06](06-runtime-views.md), 6.8). `db-migrate` is the only migrating process; a refusal of any of its four steps keeps the application services down.
- Ports: only the reverse proxy publishes ports (80, 443). Containers listen on 8000 (backend), 8080 (frontend), 5432, 6379 and 8333, none published.
- Users: the backend image runs as `medhub`; the frontend image runs nginx as its unprivileged `nginx` user on 8080 (SR-041 AC 1). The reverse proxy is the pulled official nginx image, not built by MedHub; its master process runs as UID 0 (a residual for the release evaluation, PRB-007).
- No service reads `infra/.env` as a whole. Each service lists the settings it reads, so the owner password reaches `postgres` and `db-migrate` only, and the API gets no SMTP credential. `celery-beat` holds object-store and field-key settings it does not use, and `db-migrate` holds object-store settings it does not use (it does use the field keyring), because the shared start-up rule checks them; narrowing this is an open decision (section 11).
- Proxy logging: the access log is an allow-list JSON format with no request line, query string or header, and the two activation paths replaced by `[redacted]`; the activation locations log errors at `crit` only and the activation page sends `Referrer-Policy: no-referrer` (SR-043 AC 4).

## Backend image and installed modules (CR-008)

Decision: [ADR-0024](adr/0024-backend-modules-installed-as-uv-workspace-members.md). Image: `backend/Dockerfile`.

- The builder stage copies `pyproject.toml`, `uv.lock` and `modules/`, and runs `uv sync --frozen --no-dev --no-editable`: every module, with its own dependencies (for the DICOM module `pydicom` and `numpy`), is installed from the lock as a built package. The runtime stage copies only the virtual environment, `alembic.ini`, `app/`, the two operator tools `scripts/check_image_modules.py` and `scripts/migrate_object_store.py` (an explicit `COPY` of those two files, so the test-account seeder and the load test never ship, PRB-054, TASK-252) and the entry script; it does not ship `modules/`, so the module runs from `site-packages` and its entry point (group `medhub.modules`) is what start-up discovery finds (`U-MH-Discovery`, section 5).
- Development and CI install workspace members editable (`uv sync --frozen`); only the image runs the built package, so a packaging defect shows in the image check.
- The Docker Build job in `.github/workflows/ci.yml` runs `backend/scripts/check_image_modules.py` inside the built image and fails unless the `medhub.modules` entry points are exactly `dicom-viewer`, `dicom_viewer.manifest`, `numpy` and `pydicom` import, `/app/modules` does not exist, and `dicom_viewer` is imported from the virtual environment's `site-packages` (TS-013 TC-013.15, TASK-236). A second step of the job fails when `/app/scripts` holds any file other than those two (TS-013 TC-013.16, TASK-252). The started-stack smoke test (`infra/smoke-test.sh`) expects 401, not 404, for an unauthenticated `GET /api/v1/modules/dicom-viewer/studies/<uuid>`. The module suite has the matching guard for the test environment (TS-010 TC-010.8).
- Installing a module makes it available, not enabled; a system administrator enables it per group. The operator's note is in `infra/DEPLOY.md`, "Module manifests".

## Object store network and start-up order

Software item: SI-OBJSTORE ([05 building blocks](05-building-blocks.md)). Compose file: `infra/docker-compose.yml`.

- The `object-store` Docker network is `internal: true` (no egress, no published port). Only `object-store`, `object-store-init` and `backend` join it. The proxy, frontend, PostgreSQL, Redis and the Celery worker cannot reach the store (SR-040 AC 3; checked by `infra/smoke-test.sh`).
- Object-store start order: `object-store-preflight` completes, then `object-store` becomes healthy, then `object-store-init` completes, then `backend` starts. Any failure keeps the backend down.
- The store runs `weed server` with master, volume server and filer bound to loopback; only S3 (8333, plus its gRPC port 18333) listens on the container address. Admin UI, WebDAV, SFTP, Iceberg, Lance and telemetry are off (SOUP-036 lists the listeners).
- `infra/compose.ci-object-store.yml` is a CI-only override (extra non-internal network, S3 port on the runner's loopback). It is never part of a deployment (SI-DEVINFRA, ADD-024).
- `infra/compose.ci-e2e.yml` (a mail sink started from the backend image) and `infra/compose.ci-e2e-verify.yml` (serves a `--mode verify` build of the frontend) are CI-only overrides of the end-to-end job, started by `frontend/tests/e2e/run-ci.sh`. Never part of a deployment (SI-DEVINFRA, ADD-024).

## Threads, connection pools and request limits (CR-006)

Decision: [ADR-0022](adr/0022-blocking-io-off-the-event-loop-with-matched-pools.md). Settings are read by `backend/app/core/config.py`; the deployed values are the Compose defaults in `infra/docker-compose.yml` (`backend` service) and `infra/.env.example`; the procedure is in `infra/DEPLOY.md`, "Threads and connection pools".

| Setting | Code default | Deployed value (Compose) | Effect |
|---|---|---|---|
| `API_THREADPOOL_SIZE` | 15 | 20 | AnyIO thread limit of the API worker; also the Redis pool size |
| `DB_POOL_SIZE` | 5 | 20 | SQLAlchemy pooled connections |
| `DB_MAX_OVERFLOW` | 10 | 20 | Extra connections above the pool |
| `DB_POOL_TIMEOUT` | 30 s | 10 s | Wait for a connection before the request fails with 500 |

- **Start-up invariant:** `API_THREADPOOL_SIZE <= DB_POOL_SIZE + DB_MAX_OVERFLOW`, checked when settings load; a violation (or a thread, pool or timeout value below 1, or a negative overflow) stops the process with a message naming the settings. The code defaults are the largest thread limit the default pool (5 + 10) can serve; the deployed values were approved by the human (CR-006 D-24, D-25) from the SR-026 AC 5 load test (20 concurrent mixed clients on one worker: 0 transport errors, 0 worker kills).
- **Capacity:** the invariant bounds threads, not requests. A connection belongs to the request, so one worker serves about threads + connections requests at once (here 20 threads + 40 connections, about 60); beyond that requests wait `DB_POOL_TIMEOUT` and answer 500 (PRB-081, open). PostgreSQL's `max_connections` (default 100) must cover pool + overflow of every API process plus the Celery worker, beat and `db-migrate`. Independent audit rows add a second pool of at most 5 + 5 connections per process (ADR-0016, CR-012): 50 for the one API worker with the deployed values, about 60 with the Celery worker (4 children, at most two connections each) and `db-migrate`.
- **Request body:** the reverse proxy sets `client_max_body_size 151m` on `/api/` (`infra/reverse-proxy/nginx.conf`): the 150 MiB attachment maximum plus the multipart framing. Its own 413 is mapped to the API's 400 `validation-error`. `ATTACHMENT_MAX_BYTES` must not be raised above 150 MiB without raising this value (`infra/tests/test_proxy_body_limit.py`). The API refuses over-limit bodies itself as well (section 6.13).
- **Upload scratch space:** Starlette spools a file part above 1 MiB to a temporary file in the API container, so concurrent large uploads need free disk there (section 11).

## Migrations 0011, 0012 and 0015: lock windows (SR-026 AC 6)

Both create plain btree indexes with `CREATE INDEX`, not `CONCURRENTLY`. Each statement takes a `SHARE` lock on its table: writes (insert, update, delete) wait while the index builds, reads continue. The build is fast at the current data size, and a single host with a maintenance window accepts the pause; run them on an existing database only with the operator's go-ahead. `db-migrate` applies them like any migration (`infra/DEPLOY.md`, section 6).

| Migration | Index | Table | Writes blocked while building |
|---|---|---|---|
| 0011 | `ix_appointment_scheduled_at` | `appointment` | yes |
| 0011 | `ix_consent_grant_appointment_id` | `consent_grant` | yes |
| 0011 | `ix_clinical_entry_patient_id` | `clinical_entry` | yes |
| 0011 | `ix_attachment_patient_id` | `attachment` | yes |
| 0012 | `ix_attachment_clinical_entry_id` | `attachment` | yes |
| 0012 | `ix_consent_grant_doctor_id_active` | `consent_grant` (`doctor_id`, `active`) | yes |

So 0011 locks four tables (one at a time) and 0012 locks `attachment` and `consent_grant`; together the window covers `appointment`, `consent_grant`, `clinical_entry` and `attachment`. Each migration's `downgrade` drops its indexes.

Migration 0015 (SR-008, SR-036 AC 7, PRB-118) adds the partial unique index `uq_consent_grant_active_manual` on `consent_grant` (`patient_id`, `doctor_id`) where `active` and the source is MANUAL. It first takes `LOCK TABLE consent_grant IN SHARE MODE`, held until `db-migrate`'s single transaction commits, so writes to `consent_grant` wait for the whole migration and no duplicate can enter before the index exists. Unlike 0011 and 0012 it changes data: for each pair with several active MANUAL grants it keeps the oldest and sets the others inactive with `revoked_at` = now. Access is unchanged (one grant stays active), nothing is deleted, and no audit row is written because no person acted. The downgrade drops the index and does not reactivate the rows. Before upgrading, the operator counts the affected pairs and keeps the result with the deployment record:

```sql
SELECT count(*) AS pairs, coalesce(sum(n - 1), 0) AS rows_to_deactivate
FROM (SELECT patient_id, doctor_id, count(*) AS n FROM consent_grant
      WHERE active AND source_type = 'MANUAL'
      GROUP BY patient_id, doctor_id HAVING count(*) > 1) AS duplicates;
```

## Operational notes

- **Keys:** `OBJECT_STORE_ACCESS_KEY` and `OBJECT_STORE_SECRET_KEY` have no default and are generated by the operator; the preflight rejects unset, empty, well-known-default or short values. The store's SSE-S3 key is its own setting, `OBJECT_STORE_SSE_KEY` (base64 of 32 bytes), never `AT_REST_ENCRYPTION_KEY`: the preflight refuses the stack when they are equal, so rotating the field key cannot make an attachment unreadable. The SSE key belongs to the volume that holds the attachments, so it changes only by the copy procedure. The field key `AT_REST_ENCRYPTION_KEY` carries an identifier (`AT_REST_ENCRYPTION_KEY_ID`) and optional retired keys, and rotates by `app.db.reencrypt` (sections 6.10, 6.11, 8.11). Procedures: `infra/DEPLOY.md`.
- **No console:** the store has no admin UI. The bucket is created and configured by `object-store-init` (re-run with `docker compose run --rm object-store-init`); other administration is scripted S3 calls from the backend image (`infra/DEPLOY.md`, "Check the object store").
- **Component currency:** SeaweedFS ships fixes only in its latest release, so its advisories are read monthly (PLAN-002, SOUP-036); see [11 risks](11-risks-and-technical-debt.md).
- **Migration from MinIO:** a host that still holds attachments in the old MinIO volume follows `infra/DEPLOY.md`, "Migrating from MinIO" (`backend/scripts/migrate_object_store.py`, `infra/migration/compose.minio-legacy.yml`): backup through a read-only mount, copy through the S3 API with checksum comparison, rehearsal on a restored copy.
- **First system administrator:** a new installation has no account, so one host command, `docker compose run --rm backend python -m app.identity.bootstrap_sysadmin`, creates it (SR-032 AC 8, TASK-115, `U-ID-Bootstrap` in [05](05-building-blocks.md)). It runs in a one-off `backend` container with the runtime database role, publishes no port and has no HTTP route; it needs a terminal for the password (`infra/DEPLOY.md`, "First system administrator and first login").

- **Secrets** (owner and runtime database credentials, the Redis password, object-store access, secret and SSE keys, the field-encryption key and its retired keys, SMTP creds) injected via environment; never committed. The template `infra/.env.example` holds no value for any of them and Compose has no default (`${NAME:?…}`); the session signing key no longer exists, because sessions are opaque tokens held in Redis (PRB-018, ADR-0010 note) (NFR-007, SR-041).
- **TLS** terminates at the proxy; internal traffic on the Docker network; PHI never served over plain HTTP (SR-001.2).
- **Backups:** a backup is a `pg_dump -Fc` of the database and a tar of the object-store volume taken in the same window with the writers stopped (the proxy, the API, the scheduler and, once the Celery queue has drained, the worker), plus the keys that open them: `AT_REST_ENCRYPTION_KEY` with its id, the retired keys and `OBJECT_STORE_SSE_KEY`, which the operator keeps in a secret store apart from the backup set (a lost key makes the backup unreadable: RISK-011). There is no point-in-time recovery, no WAL archive, no replication and no schedule. The recovery point is the last backup: everything written after it, and its audit rows, is lost. Redis is not backed up. A restore brings back an account erased after the backup, so the age of kept backups is bounded, an erasure list (account id and date) is kept outside the database, and every later erasure is made again through the application before the system reopens (RISK-008, SR-024). Commands and the rehearsal result: `infra/DEPLOY.md`, "Backup and restore" (TASK-254, CR-012; resolves [PRB-057](../problem-reports/PRB-057-no-backup-and-restore-procedure.md) once the CR does).
- **Build/deploy instructions** (`README`/`DEPLOY`/`INSTALL`) are version-controlled per the development plan (NFR-006).
- **Data residency** is a deployment-time choice of the operator: no hosting region is pinned and no non-EU-only managed service is required, so EU-only hosting/residency is fully supported when the operator selects an EU region (NFR-004, ADR-0010).
- **Future scaling (out of MVP scope):** managed Postgres/object store, multiple API replicas, Kubernetes, and HA are additive because everything is containerized (ADR-0010). Multi-tenancy is deliberately deferred.
