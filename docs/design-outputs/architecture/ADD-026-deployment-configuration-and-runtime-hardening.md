---
id: ADD-026
type: architecture-doc
title: Deployment configuration, secrets and runtime users (SI-DEPLOY)
status: approved
version: "1.13"
author: Carlos Santiago Liceras
created: "2026-10-31"
updated: "2026-12-21"
safety_class: B
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-21"
approved_digest: a46f8cc5c98d862f8cbad2462a1bde69c427396d664fc77ef07c02aee33f1945
approval_note: self-approved
links:
  - target: SR-026
    relation: implements
  - target: SR-013
    relation: implements
  - target: SR-041
    relation: implements
  - target: SR-042
    relation: implements
  - target: SR-023
    relation: implements
  - target: SR-022
    relation: implements
  - target: RISK-001
    relation: relates_to
  - target: RISK-005
    relation: relates_to
  - target: RISK-006
    relation: relates_to
  - target: RISK-007
    relation: relates_to
  - target: RISK-011
    relation: relates_to
  - target: SOUP-020
    relation: relates_to
  - target: SOUP-024
    relation: relates_to
  - target: SOUP-005
    relation: relates_to
  - target: CR-004
    relation: relates_to
tags:
  - software-item:SI-DEPLOY
  - class:B
  - layer:infrastructure
  - cr:CR-004
---

# ADD-026 — Deployment configuration, secrets and runtime users (SI-DEPLOY)

## Responsibility

The deployment definition that MedHub ships, apart from the object store (SI-OBJSTORE, ADD-025):
the Compose topology and start-up order, the environment template, the start-up refusal of
missing or placeholder secrets, the database roles the services connect with, the trusted-proxy
setting, and the runtime users of the images MedHub builds. New item in CR-004; before it, these
concerns were spread over ADR-0010 and the deployment guide with no design record.

## Software units (IEC 62304 §5.4.1)

- `U-DEP-Compose` — `infra/docker-compose.yml`:
  - every secret setting passed with a `:?` guard and no default (SR-041 AC 2); no `env_file`:
    each service lists exactly the settings it reads, so the owner credential reaches `postgres`
    and `db-migrate` only and the API gets no SMTP credential;
  - the `medhub` network with a fixed subnet and an `ip_range` that excludes the proxy's address
    (so no other container can take it first), the reverse proxy at a fixed address, and
    `TRUSTED_PROXIES` set to that address in the Compose file (SR-042 AC 3,
    [ADR-0019](../../design/adr/0019-originating-client-address-trusted-proxy-rule.md));
  - a one-shot `db-migrate` service, the only holder of `DATABASE_OWNER_URL`: in one run it checks
    the secret settings, runs `alembic upgrade head`, `python -m app.db.roles` and
    `python -m app.db.reencrypt --verify-key-ids`; `backend`, `celery-worker` and `celery-beat`
    wait for it to complete ([ADR-0017](../../design/adr/0017-database-roles-and-append-only-audit-log.md));
  - `celery-worker` and `celery-beat` as separate services of the backend image, each with its own
    `command:` run by the image entrypoint, which ends in `exec "$@"` (gunicorn is the image
    default); beat writes its schedule file to `/tmp` and exactly one instance must run (PRB-061);
  - `OBJECT_STORE_SSE_KEY` given to `object-store` (as `WEED_S3_SSE_KEY`) and to
    `object-store-preflight` only, and `OBJECT_STORE_VOLUME` as the optional volume name for the
    SSE-key copy procedure (ADD-025);
  - ports: only the reverse proxy publishes ports (80, 443); the frontend listens on 8080 and the
    backend on 8000.
  - **CR-012 (TASK-272, PRB-126).** Redis runs with a password, `REDIS_PASSWORD`, a secret
    setting with a `:?` guard (SR-041 AC 2 to AC 4, AC 7). The server reads it from a configuration
    file written at container start, so it is never a command-line argument; the health check
    authenticates through `REDISCLI_AUTH`. The backend, worker and beat get a `REDIS_URL` that
    carries the password, built in the Compose file from `REDIS_PASSWORD`; `REDIS_URL` joins the
    secret settings of `U-DEP-SecretRule` and is refused without a password. Redis leaves the
    `medhub` network for an `internal: true` network `session-store`, joined only by `redis`,
    `backend`, `celery-worker` and `celery-beat`; the proxy, the frontend, `postgres`, `db-migrate`
    and the object-store services cannot reach it. The worker keeps `medhub` for SMTP egress.
- `U-DEP-SecretRule` — `backend/app/core/secret_settings.py`: one rule for every secret setting
  (unset, empty, a known placeholder in any case, `change-me-to-…`, any value the template ever
  shipped; `AT_REST_ENCRYPTION_KEY` and `OBJECT_STORE_SSE_KEY` must decode to 32 bytes and differ;
  retired field keys and the key identifier are checked; `SMTP_PASSWORD` required only when
  `SMTP_USER` is set). Called by the backend at start-up, by the worker and beat on `worker_init`
  and `beat_init`, by `db-migrate` and by the preflight. Messages name the setting, never the
  value (SR-041 AC 3, AC 5). It generalises the object-store rule of `U-OBJ-Preflight`. Settings
  are read through `Settings`; the SSE key is checked only where it is present, which is the
  preflight.
- `U-DEP-EnvTemplate` — `infra/.env.example` with no value for any secret setting, and
  `infra/DEPLOY.md` stating how to generate each one (SR-041 AC 4).
  **CR-012 (TASK-276, PRB-131, planned):** `infra/DEPLOY.md` states disk or volume encryption of
  Docker's data directory and of the backup location as an installation prerequisite, with the
  operator's check commands and the record to keep (SR-022 AC 2, AC 9). The application
  field-encrypts only the clinical entry text and the anonymized datasets; every other value at
  rest relies on that prerequisite.
- `U-DEP-DbRoles` — the owner role used only by `db-migrate` (`DATABASE_OWNER_URL`) and the
  runtime role used by `backend` and `celery-worker` (`DATABASE_URL`); the grants themselves are
  `U-PER-Roles` (ADD-016) (SR-023 AC 8, ADR-0017).
- `U-DEP-RuntimeUsers` — `backend/Dockerfile` (`USER medhub`) and
  `frontend/Dockerfile` (nginx master and workers as the image's unprivileged `nginx` user,
  listening on 8080, pid and temp paths under a writable directory; the reverse proxy targets
  `frontend:8080`). The pulled images (reverse proxy, PostgreSQL, Redis, SeaweedFS) are not built
  by MedHub and are outside SR-041 AC 1 (SR-041 AC 1). The backend image's `CMD` starts Gunicorn
  with `--no-control-socket`: nothing uses the `gunicornc` management interface and the service
  user has no home to put its socket in, so the control server otherwise logged an ERROR at every
  start (PRB-041, SOUP-005, TASK-214). A Compose `command:` for `backend` would replace the `CMD`
  and drop the flag; none is set. The image copies exactly two files into `/app/scripts`,
  `check_image_modules.py` and `migrate_object_store.py` (an explicit `COPY` list): the test-account
  seeder (`setup_test_data.py`, fixed passwords) and the load test are not in it (SR-041, PRB-054,
  TASK-252). The Docker Build job fails when `/app/scripts` holds any other file. A tool that needs
  the seeder or the load test copies it into a temporary folder of the running container with
  `docker compose cp` and removes the folder afterwards (`infra/log-secrets-check.sh`; the
  `load_test.py` docstring).
- `U-DEP-ProxyLogging` — `infra/reverse-proxy/nginx.conf` and `frontend/nginx.conf`: the proxy's access log is an
  allow-list JSON format (`medhub_redacted`: time, client address, method, normalised path with the two activation
  routes replaced by `[redacted]`, protocol, status, bytes, time, upstream status; no request line, query string
  or header variable). The two locations that carry the activation token in the path log errors at `crit` only,
  and the activation page sends `Referrer-Policy: no-referrer`. The frontend container logs no access and only
  `crit` errors. No backend access log option is set in the image or in Compose (SR-043 AC 4, SR-033; TASK-206).
- `U-DEP-SpaHeaders` — `frontend/nginx.conf` and `infra/reverse-proxy/nginx.conf` (TASK-247; CR-009, PRB-097, PRB-098): the SPA document's `Content-Security-Policy` and `Referrer-Policy`, set once in the frontend image and repeated, on the proxy's SPA locations and the activation location (upstream copy hidden there; the activation page sends `no-referrer`) and the upload-refusal location (no upstream copy to hide); the `/api/` location adds none. `infra/tests/test_spa_csp.py` keeps the copies equal and the inline theme script hash current (SR-031 AC 2, AC 4). The policy, the accepted `style-src 'unsafe-inline'` deviation and the font rule are described in [08 cross-cutting concepts](../../design/08-cross-cutting-concepts.md) §8.16; the operator notes are in `infra/DEPLOY.md`.
- **CR-006 (implemented).** `U-DEP-ProxyLogging`'s `nginx.conf` also sets `client_max_body_size` on `/api/` to the
  attachment maximum plus the multipart allowance (151m), so an upload above nginx's 1 MiB default reaches the
  application, which enforces the exact limit (SR-013 AC 1, AC 6; TASK-135, ADR-0021); an `infra/tests` check
  keeps it at least the maximum. `U-DEP-Compose`: `API_THREADPOOL_SIZE`, `DB_POOL_SIZE`, `DB_MAX_OVERFLOW`,
  `DB_POOL_TIMEOUT` for the backend, deployed as 20, 20, 20 and 10 s (code defaults 15, 5, 10, 30 s), as
  approved by the human from the load test (SR-026 AC 5; TASK-136, ADR-0022, CR-006 D-14, D-24, D-25); one Gunicorn worker as today.

Class B requires decomposition down to software units only.

## Requirements implemented

Software requirements: SR-041 (all AC), SR-042 AC 3, SR-023 AC 8 (deployment side), SR-022 AC 3
and SR-041 AC 5 (key settings); CR-006 adds SR-013 AC 1, AC 6 (proxy body limit) and SR-026 AC 5 (pool settings).

## Interfaces

Settings consumed by the backend, the worker and the preflights: see `infra/DEPLOY.md` and
[12-interfaces.md](../../design/12-interfaces.md). Settings added by CR-004: `DATABASE_OWNER_URL`,
`TRUSTED_PROXIES`, `AT_REST_ENCRYPTION_KEY_ID`, `AT_REST_ENCRYPTION_RETIRED_KEYS`,
`OBJECT_STORE_SSE_KEY`, `OBJECT_STORE_VOLUME`. Removed: `SESSION_SIGNING_KEY` (PRB-018).
Setting added by CR-012: `CLINIC_TIME_ZONE` (TASK-268, SR-010 AC 1), the IANA name of the clinic's time zone: required, not secret, no default, validated when `Settings` is built (`Region/City` form, a name `zoneinfo` knows, `Etc/UTC` the only `Etc/` name; an empty value, an unknown name, a fixed offset or an abbreviation is refused with a message naming the setting). The API lifespan, the worker module and `db-migrate` therefore exit non-zero before serving or consuming when it is wrong; Compose guards it with `:?` in the four Python services; `infra/.env.example` lists it and `infra/DEPLOY.md` documents it.

## Architecture narrative

This record is a summary and traceability anchor. The narrative is
[07 deployment view](../../design/07-deployment-view.md) (topology, start-up order) and
[08 cross-cutting concepts](../../design/08-cross-cutting-concepts.md) §8.3 and §8.11
(configuration and secrets); the item belongs in the table of
[05 building blocks](../../design/05-building-blocks.md) (item SI-DEPLOY). Open decisions are in
[11 risks](../../design/11-risks-and-technical-debt.md): `celery-beat` holds object-store and field-key
settings it does not use, `db-migrate` holds object-store settings it does not use, and the official reverse-proxy image runs its master as UID 0.
Governing decisions: [ADR-0025](../../design/adr/0025-dicom-viewer-whole-object-client-decode.md) (decision 6, the SPA policy), [ADR-0010](../../design/adr/0010-deployment-model.md),
[ADR-0011](../../design/adr/0011-security-compliance-approach.md),
[ADR-0017](../../design/adr/0017-database-roles-and-append-only-audit-log.md),
[ADR-0018](../../design/adr/0018-field-encryption-key-identifier-and-key-separation.md),
[ADR-0019](../../design/adr/0019-originating-client-address-trusted-proxy-rule.md).

## Verification

TS-015 (new; SR-041) for the Compose and template assertions, the start-up refusals and the UID
checks on images and the started stack; TS-016 (new; SR-042) for the trusted-proxy setting on the
started stack; TS-009 for the runtime-role privilege test.

## Risk relevance

Carries controls of RISK-001 and RISK-005 (no known credential, no root process, no superuser
application credential), RISK-011 (separate keys) and RISK-006 (append-only by privilege). Its
own failure modes are availability effects at deployment time (RISK-007): a refused start-up
names the setting; a missing grant makes a statement fail until the next `db-migrate` run.

## Version history

- 1.0 (2026-10-31) — Created at the CR-004 Plan stage (Software Architect role), `in_review`.
- 1.1 (2026-10-31) — TASK-185: unit text confirmed against the implementation; `ip_range` added to `U-DEP-Compose` (found on the started stack: without it Docker gave the proxy's fixed address to another container). Content change, so the approval record is cleared and the record returns to review.
- 1.2 (2026-11-07): TASK-206 (PRB-068). New unit `U-DEP-ProxyLogging`. `in_review`.
- 1.3 (2026-11-08) — TASK-201 (CR-004): `U-DEP-Compose` text replaced with the unit as built (`db-migrate` steps, `celery-worker` and `celery-beat`, entrypoint, SSE key and volume, ports); `U-DEP-SecretRule` checks listed; narrative pointer and open decisions updated. `in_review`.
- 1.4 (2026-11-08) — TASK-201 round 2: the unused-settings note corrected (`db-migrate` uses the field keyring; only `celery-beat` holds unused field keys). `in_review`.
- 1.5 (2026-11-12) — TASK-214 (CR-005, PRB-041): `U-DEP-RuntimeUsers` names `--no-control-socket` in the backend `CMD`. Content change, so the approval record is cleared and the record returns to review. `in_review`.
- 1.6 (2026-11-13) — CR-006 Plan stage (Software Architect role): proxy body limit and pool settings marked "CR-006 (planned)"; `implements` SR-013 and SR-026 added. Content change, so the 1.5 approval record is cleared and the record returns to review.
- 1.7 (2026-11-15) — TASK-225 (QA round 1, MEDIUM 3): the "CR-006 (planned)" marker is removed; the proxy body limit (TASK-135) and the pool settings (TASK-136) are implemented as described. The pool values are stated: code defaults 15, 5, 10, 30 s; deployed (Compose) `API_THREADPOOL_SIZE` 20, `DB_POOL_SIZE` 20, `DB_MAX_OVERFLOW` 20, `DB_POOL_TIMEOUT` 10 s (CR-006 D-24, D-25). Content change on an approved record, so the 1.6 approval record is cleared and the record returns to review.
- 1.8 (2026-11-29) — TASK-245 (Document Writer): unit `U-DEP-SpaHeaders` added for the SPA Content-Security-Policy and Referrer-Policy and where they are set (TASK-247, CR-009); ADR-0025 added as a governing decision. Content change on an approved record, so the 1.7 approval record is removed. `in_review`. Round 2 (QA of TASK-245): the header locations are stated exactly (activation page `no-referrer`; the upload refusal has no upstream copy).
- 1.9 (2026-12-11) — TASK-252 (CR-012, PRB-054): `U-DEP-RuntimeUsers` states that the backend image holds only `check_image_modules.py` and `migrate_object_store.py` under `/app/scripts`, the CI check, and how the seeder and the load test are copied in for a run. Content change on an approved record, so the 1.8 approval record is removed. `in_review`.
- 1.10 (2026-12-15) — TASK-268 (CR-012 plan row 10f, PRB-117, D-15): `CLINIC_TIME_ZONE` added to the settings (required, validated at start-up, guarded in Compose). Content change on an approved record: approval cleared, `in_review`.
- 1.11 (2026-12-15) — TASK-268 follow-up (CR-012 D-18, QA L-2): `Etc/` names other than `Etc/UTC` (fixed offsets) are refused. `in_review`.
- 1.12 (2026-12-21) — CR-012 Plan stage (Software Architect role, D-23): `U-DEP-Compose` gains the Redis password and the `session-store` network (TASK-272, PRB-126, SR-041 AC 7) and `U-DEP-EnvTemplate` the disk-encryption prerequisite (TASK-276, PRB-131, SR-022 AC 9), both marked "planned" until their tasks land. Content change on an approved record, so the 1.11 approval record is cleared and the record returns to review.
- 1.13 (2026-12-21) — TASK-272 (CR-012 D-23, PRB-126): the "planned" marker of the Redis password and `session-store` bullet of `U-DEP-Compose` is removed; the bullet is implemented as described (Redis runs as its image's `redis` user and the clients wait for its health check, which the bullet did not say). The "planned" marker of `U-DEP-EnvTemplate` (TASK-276) stays. `U-DEP-SecretRule` gains `REDIS_URL` in `SECRET_SETTINGS` as the bullet states. Stays `in_review`; no approval record.
