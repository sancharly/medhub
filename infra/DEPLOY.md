# MedHub Deployment Guide

## Prerequisites

- Docker Engine 24+ and Docker Compose v2
- A TLS certificate and key for your domain (see step 2 below)
- A completed `infra/.env` file (copy from `.env.example`)

## Bring-Up Instructions

A new installation follows steps 1 to 4, then "First system administrator and first login" (which
follows step 4), and ends in a successful sign-in. Steps 5 and 6 and the sections after them explain
parts of the stack and what to do on an upgrade; a new installation does not need them to start.

### 1. Configure the environment

```bash
cp infra/.env.example infra/.env
# Edit infra/.env — the template holds no value for any secret. Fill in every secret in the
# "Secret settings" table below, plus the non-secret settings for your site:
#   SMTP_HOST (and SMTP_USER, SMTP_PASSWORD if your mail relay needs authentication)
#   CLINIC_TIME_ZONE (the time zone where appointments take place, for example Europe/Madrid)
```

Never commit `infra/.env` to version control.

#### Secret settings

This table is the definition of a *secret setting* (SR-041). `infra/.env.example` holds no value
for any of them and `infra/docker-compose.yml` has no default for any of them. Generate each one
with its own command: never reuse a value for two settings (the one exception is the password
inside `DATABASE_OWNER_URL`, which is `POSTGRES_PASSWORD`; the password inside `DATABASE_URL` must
be a different value), and never copy a value from this document or from a ticket.

| Setting | Used by | How to generate | Rotation |
|---|---|---|---|
| `POSTGRES_PASSWORD` | `postgres` (initialises the database owner user `medhub`) | `openssl rand -hex 24` | The image applies it only when the data volume is first created. To change it later run `ALTER USER medhub PASSWORD '…'` in the running database, then change this value and the password in `DATABASE_OWNER_URL` together |
| `DATABASE_OWNER_URL` | `db-migrate` only; no other service receives it | `postgresql://medhub:<POSTGRES_PASSWORD>@postgres:5432/medhub`; the password is `POSTGRES_PASSWORD` (percent-encode it if it is not hex) | With `POSTGRES_PASSWORD`; run `db-migrate` again |
| `DATABASE_URL` | `backend`, `celery-worker`, `celery-beat`, and `db-migrate` (which creates the role from it) | `postgresql://medhub_app:<password>@postgres:5432/medhub`; generate the password with a command of its own (`openssl rand -hex 24`): it must differ from `POSTGRES_PASSWORD`, and the user must be a different one from the owner's | Change the password here and run `db-migrate` (it applies the new password to the role), then recreate `backend`, `celery-worker` and `celery-beat` |
| `OBJECT_STORE_ACCESS_KEY` | `object-store`, `object-store-preflight`, `object-store-init`, `backend`, `celery-worker`, `celery-beat`, `db-migrate` (the last two do not use it; the start-up rule requires it) | `openssl rand -hex 12` | Change the value and recreate the stack (rules in "Generate the object-store keys") |
| `OBJECT_STORE_SECRET_KEY` | same as the access key | `openssl rand -base64 32` | As the access key |
| `AT_REST_ENCRYPTION_KEY` | `backend`, `celery-worker`, `celery-beat`, `db-migrate` (field encryption); `object-store-preflight` (compared with the SSE key, nothing else) | `openssl rand -base64 32` (base64 of exactly 32 bytes) | Not by editing the value (pair it with `AT_REST_ENCRYPTION_KEY_ID`): follow "Field-encryption key rotation" ([ADR-0018](../docs/design/adr/0018-field-encryption-key-identifier-and-key-separation.md)) |
| `OBJECT_STORE_SSE_KEY` | `object-store` (as `WEED_S3_SSE_KEY`) and `object-store-preflight`; no other service | `openssl rand -base64 32` (base64 of exactly 32 bytes), a command of its own: never `AT_REST_ENCRYPTION_KEY` or a retired field key | Not by editing the value: the key belongs to the volume that holds the attachments. Follow "Separating the object-store SSE key" (a copy to a new volume under the new key) |
| `AT_REST_ENCRYPTION_RETIRED_KEYS` | `backend`, `celery-worker`, `celery-beat`, `db-migrate` (optional; decryption only) | Earlier keys as comma-separated `id:key` entries, each key `openssl rand -base64 32` output; empty unless a rotation is under way. Ids differ from `AT_REST_ENCRYPTION_KEY_ID` and from each other; a key must not equal the current key | Remove an entry only as the last step of "Field-encryption key rotation", once `--check` shows no value under its id |
| `REDIS_PASSWORD` | `redis` (as `REDISCLI_AUTH`, read by its health check and by `redis-cli`) and, inside the `REDIS_URL` that Compose builds, `backend`, `celery-worker`, `celery-beat` and `db-migrate` | `openssl rand -hex 32` (hex: safe in a URL), a command of its own. Only letters, digits, `-` and `_` are accepted, at least 32 of them: the `redis` container refuses any other value (naming `REDIS_PASSWORD`, never the value) and stops, and the application refuses a shorter one. A base64 value does not fit | Change the value in `infra/.env` and run `docker compose -f infra/docker-compose.yml up -d` (every service that holds it is recreated). Sessions are not lost: the data does not change |
| `SMTP_PASSWORD` | `celery-worker` only | Issued by your mail relay. Required only when `SMTP_USER` is set; leave `SMTP_USER` and `SMTP_PASSWORD` empty for a relay without authentication | Issue a new one at the relay, change the value, recreate `celery-worker` |

`REDIS_PASSWORD` protects the session store (SR-041 AC 7, PRB-126). A session is a plain record in
Redis, so a process that could write to it could sign in as any account. Redis therefore refuses every
command without the password, and it is on a network of its own, `session-store`, which is `internal`
(no egress, no published port) and joined only by `redis`, `backend`, `celery-worker` and
`celery-beat`: the reverse proxy, the frontend and PostgreSQL cannot reach it. There is no `REDIS_URL`
setting to write: Compose builds `redis://:<REDIS_PASSWORD>@redis:6379/0` for the services that need it (which is why the password is limited to letters, digits, `-` and `_`: `/`, `#`, `?` and `%` break a URL, and a space or quote breaks the server's configuration file). The
password never appears in a command line (`ps`, `docker top`): the `redis` container writes it to a
configuration file in a `tmpfs` (mode 0600) when it starts and the server reads it from there. The
`redis` container also has `REDISCLI_AUTH` set to it, so `docker compose exec redis redis-cli ...` is
already authenticated: never pass the password with `-a` (it would show in the process list and in the
shell history). The commands of this guide that use `redis-cli` rely on this.

**Upgrading an installation that already runs.** Add `REDIS_PASSWORD=<value>` to `infra/.env` before the
next `docker compose up`, generated with `openssl rand -hex 32`. Until it is set, Compose stops and
names it (`REDIS_PASSWORD must be set`). Existing sessions and queued tasks stay (the data volume does
not change): `up` recreates `redis` and the services that connect to it, and signed-in users keep their
session. Remove a `REDIS_URL` line from `infra/.env` if you have one: it is ignored.

`AT_REST_ENCRYPTION_KEY_ID` is **not a secret** but is required, with no default: the identifier of
the current field-encryption key (1 to 32 characters of `a-z`, `0-9`, `-`; for example `k1`). Every
field value written from now on starts with `mh1:<id>:`, and the backend decrypts a value with the
key named in that prefix only. Existing installations must add it to `infra/.env` before upgrading;
pick an identifier for the key already in `AT_REST_ENCRYPTION_KEY` and keep it. Values written by
earlier versions have no prefix and are refused by the application; migration 0010, which
`db-migrate` runs before the backend starts, converts them (see "Converting existing field values"). The identifier and each retired id must have no spaces or
line breaks around them; the application refuses them at start-up.

`OBJECT_STORE_SSE_KEY` is the object store's server-side-encryption key (SR-041 AC 5, ADR-0018). It is
a key of its own: the field key and the SSE key are separate settings and the stack refuses to start
when they are equal, so replacing the field key (rotation) cannot make an attachment unreadable. The
object store and the preflight are the only services that receive it; the backend, the Celery
services and `db-migrate` do not (the object store encrypts, the backend only talks S3). The store
cannot tell which key an object was written under: **the key belongs to the volume**. Changing the
value on a volume that holds attachments makes them unreadable, so the stack checks it (below) and
the only way to move to another key is the copy in "Separating the object-store SSE key".

`OBJECT_STORE_VOLUME` is optional and empty by default (the volume is then `<project>_object_store_data`).
Never set `COMPOSE_PROJECT_NAME` empty or to a value other than the `-p` name: older Compose (2.20) builds the default
volume name from that variable, so the store would fail to start or use another project's volume.
Only "Separating the object-store SSE key" sets it, to switch the store to the volume that holds the
attachments under the new key.

What refuses an unsafe value, and where:

- **Compose**: `POSTGRES_PASSWORD`, `DATABASE_OWNER_URL`, `DATABASE_URL`, `REDIS_PASSWORD`, `AT_REST_ENCRYPTION_KEY`, `AT_REST_ENCRYPTION_KEY_ID`,
  `CLINIC_TIME_ZONE`, `OBJECT_STORE_SSE_KEY` and the two object-store keys use `${NAME:?…}`. `docker compose` stops before creating anything and the
  message names the first setting it finds unset or empty. Check it without starting anything: take
  a filled `.env`, remove one line (for example `POSTGRES_PASSWORD=`) and run
  `docker compose -f infra/docker-compose.yml --env-file <that file> config`; the message is
  `POSTGRES_PASSWORD must be set`.
- **The application** (backend and worker start-up): refuses a secret that is a known placeholder
  (the weak words, any value starting with the `change-me` prefix and any value earlier templates
  shipped; any case; list in `backend/app/core/secret_settings.py`), a database URL
  or a `REDIS_URL` without a password, an `AT_REST_ENCRYPTION_KEY` that does not decode to 32 bytes, a missing or
  malformed `AT_REST_ENCRYPTION_KEY_ID`, a retired key that is malformed, repeats an id, does not
  decode to 32 bytes or equals the current key, and (in
  `db-migrate`, where both URLs are present) a `DATABASE_URL` that names the same user or has the
  same password as `DATABASE_OWNER_URL`. The message names the setting, never the value. The
  backend, the Celery worker and Celery beat refuse at start-up; `db-migrate` refuses before it
  connects.
- **`object-store-preflight`** (before the object store starts): refuses an `OBJECT_STORE_SSE_KEY` that
  is unset, empty, a placeholder, not base64 of exactly 32 bytes, or **the same key as
  `AT_REST_ENCRYPTION_KEY` or as an entry of `AT_REST_ENCRYPTION_RETIRED_KEYS`** (compared as decoded
  bytes, so another spelling of the same key does not pass). The message names the settings
  (`OBJECT_STORE_SSE_KEY is the same key as AT_REST_ENCRYPTION_KEY`), never a value.
- **`object-store-init`** (after the store is healthy, before the backend starts): reads the first byte
  of the first object in the bucket. A store started with a key other than the one its volume was
  written with cannot decrypt it; the initialiser exits 1 with `an object in the bucket cannot be read
  ... OBJECT_STORE_SSE_KEY is not the key this volume was written with`, so the backend stays down and
  nothing is written under the wrong key.

#### The clinic's time zone (`CLINIC_TIME_ZONE`)

`CLINIC_TIME_ZONE` is **not a secret** but is required, with no default (SR-010 AC 1, CR-012 D-15). Set
it to the IANA name of the zone where appointments take place, in the `Region/City` form: `Europe/Madrid`,
`America/Mexico_City`, `Asia/Kolkata`. A fixed offset (`+01:00`, `Etc/GMT+5`) and an abbreviation (`CET`, `UTC`) are
refused, because only the IANA name carries the daylight-saving rules; for a clinic on UTC use `Etc/UTC`, the one
`Etc/` name accepted.

- **What it does.** A doctor types an appointment time as clock time in this zone, and the appointments page, the
  in-app notification and the notification e-mail show the same clock time in this zone with the zone named
  (for example `Friday 16 May 2031 at 09:30 (Europe/Madrid)`), whatever zone the user's browser is in. The
  API stores the appointment as an instant (a date-time with its UTC offset) and refuses a date-time with no offset.
- **Changing it later** changes the clock time shown for every existing appointment: the stored instants do not move, only
  the zone they are written in. Change it only when the clinic really moves to another zone, and tell the users.
- **Upgrading.** An existing installation must add it to `infra/.env` before the upgrade.
- **Appointments made before this upgrade are not corrected.** Before it, the page sent the time typed with no zone
  and the API stored it as UTC clock time (09:30 typed was stored as 09:30 UTC). After the upgrade such an
  appointment shows, with the zone named, the typed time plus the clinic's offset (09:30 typed, in summer in
  `Europe/Madrid`, shows as 11:30), and the notification mail it sent said "09:30 UTC". The upgrade moves no
  stored time. Before you tell users the system is in service, review every upcoming `PENDING` and `CONFIRMED`
  appointment made before the upgrade. The appointments page lists them (an administrator sees every
  appointment) but in no particular order, so every row would have to be read; list the ones to review with this
  read-only query instead, replacing the timestamp with the moment you upgraded:

  ```bash
  docker compose -f infra/docker-compose.yml exec -T -e PGOPTIONS='-c default_transaction_read_only=on' postgres \
    psql -U medhub -d medhub -c "SELECT id, doctor_id, patient_id, state, scheduled_at, created_at
      FROM appointment
      WHERE state IN ('PENDING', 'CONFIRMED') AND scheduled_at > now()
        AND created_at < '2026-12-20 09:00+00'
      ORDER BY scheduled_at"
  ```

  `scheduled_at` and `created_at` are shown in UTC clock time as stored. For each appointment whose time is not the
  one intended, **schedule the appointment again at the right time** (the appointments page, as a doctor or an
  administrator), then **contact the patient**, by a channel the clinic uses, to say which time is valid and to ask
  them to **decline the old appointment**. Staff cannot decline, cancel or delete an appointment: only the patient
  can decline their own, so until they do, the old row and the mail already sent still give the wrong time. A
  stack that holds only test appointments needs no review.
- **Start-up.** Compose stops before creating anything when it is unset or empty
  (`CLINIC_TIME_ZONE must be set`). The `backend`, `celery-worker`, `celery-beat` and `db-migrate` services exit
  with a non-zero status when it is empty or not a known IANA name, before serving or consuming anything; the
  error names the setting and the reason (`CLINIC_TIME_ZONE 'Europe/Madird' is not a known IANA time zone`) and
  no other setting's value.

`SESSION_SIGNING_KEY` is no longer a setting (sessions are opaque random tokens held in Redis,
not signed). Remove it from an existing `infra/.env`; a leftover value is ignored.

#### Generate the object-store keys

`OBJECT_STORE_ACCESS_KEY` and `OBJECT_STORE_SECRET_KEY` have no default. Generate both, and
generate `AT_REST_ENCRYPTION_KEY` and `OBJECT_STORE_SSE_KEY` the same way (the other secrets are in
the "Secret settings" table above):

```bash
openssl rand -hex 12      # OBJECT_STORE_ACCESS_KEY
openssl rand -base64 32   # OBJECT_STORE_SECRET_KEY
openssl rand -base64 32   # AT_REST_ENCRYPTION_KEY (base64 of 32 random bytes)
openssl rand -base64 32   # OBJECT_STORE_SSE_KEY (base64 of 32 random bytes)
```

Run each command separately: the four values must all be different.

The `object-store-preflight` service stops the object store and its bucket initialiser, naming
the setting, when either key is unset or empty, equals a well-known default value
(list in `backend/app/core/object_store_credentials.py`, compared in any case), or when the secret key is shorter than
16 characters, and when `OBJECT_STORE_SSE_KEY` is rejected (rules in "Secret settings").

`AT_REST_ENCRYPTION_KEY` and `OBJECT_STORE_SSE_KEY` must be base64 that decodes to exactly 32 bytes.
Thirty-two ASCII characters decode to 24 bytes and `openssl rand -hex 32` to 48 bytes, so neither
works; the application and the preflight refuse them at start-up.

Set `OBJECT_STORE_SSE_KEY` **before the first start** and never change it on a store that holds data
(`WEED_S3_SSE_KEY` is taken from it): with a different value on the same volume the stored
attachments can no longer be read. Back both keys up with the volumes they protect.

### 2. Provision TLS certificates

Place your certificate and key in `infra/certs/`:

```
infra/certs/server.crt   # Full-chain PEM certificate
infra/certs/server.key   # Private key (chmod 600)
```

**Let's Encrypt (recommended for internet-facing deployments):**

```bash
certbot certonly --standalone -d yourdomain.example.com
cp /etc/letsencrypt/live/yourdomain.example.com/fullchain.pem infra/certs/server.crt
cp /etc/letsencrypt/live/yourdomain.example.com/privkey.pem   infra/certs/server.key
```

**Self-signed (local/staging only):**

```bash
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout infra/certs/server.key \
  -out infra/certs/server.crt \
  -subj "/CN=localhost"
```

### 3. Start all services

```bash
docker compose -f infra/docker-compose.yml up -d
```

Compose runs the database and object-store services in a fixed order (steps 5 and 6). The
`backend` service starts only after `object-store-init` and `db-migrate` have completed
successfully, and `celery-worker` and `celery-beat` only after `db-migrate`. A rejected key or an
unhealthy store keeps the backend and the reverse proxy down (`up` exits non-zero and reports the
failed dependency); PostgreSQL, Redis and the frontend still start. Read the failed service's log
(`docker compose -f infra/docker-compose.yml logs object-store-preflight object-store-init db-migrate`).

#### Draining the e-mail queue before an upgrade from a version older than TASK-251

The e-mail tasks now expect field-encrypted arguments. A message queued by the older version (plain
token, code or address) is logged at ERROR and dropped, and the retrieval code of an erasure that
already committed is never stored, so a dropped erasure message cannot be recovered. A task waiting
for a retry is held by the worker in Redis's `unacked` hash, not in the `celery` list, so
`llen celery` alone can answer `0` while a message is pending. Drain both:

1. Stop what enqueues: `docker compose -f infra/docker-compose.yml stop backend celery-beat`.
2. Wait until both counters answer `0`, leaving the worker running:
   `docker compose -f infra/docker-compose.yml exec redis redis-cli llen celery` and
   `docker compose -f infra/docker-compose.yml exec redis redis-cli hlen unacked`.
   The worst case is about 17 minutes (about 10 minutes of commit re-checks of an erasure e-mail plus its
   three SMTP retries of 60, 120 and 240 s).
3. Only then stop the worker (`stop celery-worker`) and upgrade.

A message still pending when you stop the worker or upgrade is dropped; an erasure code in it cannot be
recovered.

### Trusted proxy and the Compose subnet

The backend takes the caller's address from `X-Forwarded-For` only when the request comes from
the reverse proxy (SR-042, ADR-0019). Compose therefore gives the `medhub` network a fixed
subnet (`10.77.77.0/24`, dynamic addresses from `10.77.77.128/25`), the `reverse-proxy` the
fixed address `10.77.77.2`, and sets the backend's `TRUSTED_PROXIES` to that one address in
`environment:` (a value in `infra/.env` does not override it). Gunicorn is started with an empty
`--forwarded-allow-ips=`, so the server never rewrites the peer.

The subnet is outside Docker's default address pools (`172.16.0.0/12` and `192.168.0.0/16`),
on purpose: the `object-store` network and the networks of other Compose projects take their
subnets from those pools, so none of them can overlap it (PRB-076). An earlier revision of this change (never released) used
`172.28.77.0/24`, inside the pool. Docker could give the project's `object-store` network
`172.28.0.0/16` first, and `up` then failed with `failed to create network <project>_medhub: Error
response from daemon: cannot create network … conflicts with network …: networks have overlapping IPv4`
(the other containers did not start).

**Upgrading a stack that ran that revision, or any release before the fixed subnet.** Run `docker compose -f infra/docker-compose.yml down` (no `-v`)
before the first `up` of this release, so Compose creates the `medhub` network again with the new
subnet. Volumes are kept.

**If `up` fails with an overlapping-network message.** Something on the host or another project
already uses `10.77.77.0/24` (a VPN or a custom `default-address-pools` in the Docker daemon
configuration are the usual cause; `docker network ls -q | xargs docker network inspect --format
'{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}'` lists the subnets in use). Pick a free
range and change the lines below. Then run `down` and `up -d` again; nothing is lost.

If the subnet collides with a host network, change these lines in `infra/docker-compose.yml`
together, keeping the proxy address inside `subnet` and outside `ip_range`:

1. `networks.medhub.ipam.config`: `subnet` and `ip_range`;
2. `reverse-proxy.networks.medhub.ipv4_address`;
3. `backend.environment.TRUSTED_PROXIES`: the same address as in 2.

`infra/tests/test_compose_trusted_proxy.py` checks that the three agree. A wrong value does not
stop the start: every request then appears to come from the proxy.

### Threads, connection pools and request limits

The API runs its blocking calls (database, Redis, object store) in worker threads, so the thread limit
and the database connection pool are sized together ([ADR-0022](../docs/design/adr/0022-blocking-io-off-the-event-loop-with-matched-pools.md)).
Four settings, read by the `backend` service (`infra/docker-compose.yml`; `infra/.env` overrides the
Compose default):

| Setting | Code default | Deployed value (Compose and `.env.example`) | Meaning |
|---|---|---|---|
| `API_THREADPOOL_SIZE` | 15 | 20 | Threads the API worker runs blocking calls in; also the Redis pool size |
| `DB_POOL_SIZE` | 5 | 20 | Pooled database connections |
| `DB_MAX_OVERFLOW` | 10 | 20 | Extra connections opened above the pool under load |
| `DB_POOL_TIMEOUT` | 30 (seconds) | 10 | How long a request waits for a connection before it fails with 500 |

**Start-up invariant:** `API_THREADPOOL_SIZE` must not exceed `DB_POOL_SIZE + DB_MAX_OVERFLOW`. The
backend refuses to start otherwise, with a message naming the settings (the surplus threads would queue
for a connection until `DB_POOL_TIMEOUT` and then fail with 500). The threads, pool and timeout values
must be at least 1 and the overflow at least 0. The code defaults (15 against 5 + 10) satisfy the
invariant; the deployed values (20 against 20 + 20) were approved by the human from the load test of
SR-026 AC 5 (CR-006 D-24, D-25).

If you change a value: keep the invariant; check that PostgreSQL's `max_connections` (100 by default)
covers `DB_POOL_SIZE + DB_MAX_OVERFLOW` of every API worker, plus 10 for the independent audit pool
(5 + 5, fixed, ADR-0016) of every API worker, plus the Celery worker, beat and `db-migrate`; recreate
`backend`. The invariant bounds threads, not requests: a connection belongs to the request, so one
worker serves about threads + connections requests at the same time (about 60 with the deployed
values), and a request beyond that waits `DB_POOL_TIMEOUT` and answers 500 (PRB-081, open).

**Attachment size.** The reverse proxy accepts request bodies up to `client_max_body_size 151m` on
`/api/` (`infra/reverse-proxy/nginx.conf`): the 150 MiB attachment maximum
(`ATTACHMENT_MAX_BYTES=157286400`) plus the multipart framing. Do not raise `ATTACHMENT_MAX_BYTES`
above 150 MiB without raising that value, and the other way round. A larger body is refused by nginx and
answered as the API's own 400 `validation-error`.

An upload body is written to disk in two containers before it is stored: the reverse proxy (nginx) buffers
the request body in its client-body temporary directory (`/var/cache/nginx/client_temp` in the
`nginx:alpine` image used here; `nginx.conf` does not change it), and the API container spools an uploaded
file above 1 MiB to a temporary file in its own temporary directory (`/tmp` unless `TMPDIR` is set). Both
copies exist until the request ends. Provide about 300 MiB free for each maximum-size upload the site
expects at the same time where the two directories share a disk (the usual Docker data root on one host),
or about 150 MiB in each otherwise. Neither the application nor Compose limits the number of concurrent
uploads, mounts a volume for either directory or checks the free space, so monitor it.

When the API container's directory is full, the upload answers HTTP 503 `application/problem+json`
(`upload-storage-unavailable`) with `Retry-After: 30`, the upload form shows that the server could not
receive the file, nothing is stored in the object store or the database, and the user can retry. The API
writes one ERROR log line with the HTTP method, the route template and the errno (for example `ENOSPC`),
and no path, file name or clinical data; the 503 also shows in the proxy access log. A malformed body is
still a 400. When the proxy's directory is full, nginx answers its own 500 before the API sees the request
and logs at `crit` in the proxy error log. Other requests that need either directory may fail while it is
full (RISK-007, PRB-092).

### 4. Verify the stack

```bash
bash infra/smoke-test.sh
```

Expected output: all checks PASS.

**The session store** (SR-041 AC 7): the smoke test proves, on the started stack, that an
unauthenticated `PING` and `SET session:probe` are refused with `NOAUTH`, that the proxy, the frontend
and PostgreSQL cannot open a connection to `redis:6379`, that the backend, the worker and the scheduler
can, and that the password is in no process argument. To look by hand, from the `redis` container, with
the container's own `REDISCLI_AUTH` (never `-a`):

```bash
docker compose -f infra/docker-compose.yml exec redis redis-cli ping                       # PONG
docker compose -f infra/docker-compose.yml exec redis env -u REDISCLI_AUTH redis-cli ping  # NOAUTH Authentication required.
```

**Module manifests.** At start-up the backend discovers installed modules (entry-point group
`medhub.modules`). A module whose manifest is invalid (a `module_key` not matching
`^[a-z][a-z0-9_-]{0,63}$`, an empty name, a version that is not a complete semantic version, or
`required_permissions` that is not a list) is skipped, and the only trace is a WARNING in the
`backend` log (`Manifest rejected: ...`, showing at most 80 characters of the offending value). Read
the log after installing or upgrading a module:
`docker compose -f infra/docker-compose.yml logs backend | grep "Manifest rejected"`.

**The backend can then fail to start.** When at least one module is valid, the registry sync deletes
the registry row of every module that is no longer discovered: one whose manifest is now rejected, and
one that was uninstalled. That delete fails with a foreign-key error
(`fk_group_module_enablement_module_id`, no `ON DELETE`) whenever any group has an enablement row for
the module, enabled or not. Disabling the module for the groups does not help: it only sets
`enabled=false` and keeps the row. The lifespan then logs `Module registry sync failed at startup` and
re-raises, so the backend does not start. Remedy: fix the manifest, or reinstall the previous version
of the module, then restart the backend. This is a known defect (PRB-075).

**The DICOM viewer module.** The module is part of the backend image; there is nothing to install. Being in the image does not enable it: a system administrator enables it per group. Per-frame decoding (`?frame=`) supports Implicit VR Little Endian, Explicit VR Little Endian, Deflated Explicit VR Little Endian, Explicit VR Big Endian and RLE Lossless. Every other transfer syntax (JPEG, JPEG-LS, JPEG 2000, HTJ2K, video) is refused there with `dicom_transfer_syntax_unsupported`; such an object stays downloadable whole (without `frame`).

**What the in-app viewer shows.** The viewer in the browser decodes the whole stored object and shows nine transfer syntaxes (`frontend/src/modules/dicom-viewer/transferSyntaxes.ts`): the five of the per-frame path above plus JPEG Lossless (`1.2.840.10008.1.2.4.57` and `.4.70`), JPEG-LS Lossless (`.4.80`) and JPEG 2000 Lossless Only (`.4.90`). A lossy or any other syntax is refused in the viewer with a message naming its UID and stays downloadable from the entry. The viewer needs a browser with WebGL 2; without it, it says so and shows no image. Nothing needs installing: the viewer code, its decode worker and its WebAssembly codecs are part of the frontend image and are loaded from the same origin, never from a CDN.

**Headers the frontend must keep.** The viewer runs only under the SPA's `Content-Security-Policy`, which allows `'wasm-unsafe-eval'` for scripts (WebAssembly), `worker-src 'self'` and `img-src 'self' blob:`, and a `Referrer-Policy`. They are set by `frontend/nginx.conf` and repeated by `infra/reverse-proxy/nginx.conf`, which hides the frontend's copy so one of each reaches the browser. If you put another proxy or CDN in front, let these headers through unchanged and add no stricter policy of its own: it would block the decode worker or the codecs and the viewer would fail to load. The frontend nginx must serve `.wasm` files as `application/wasm` (the nginx image's `mime.types` does; verified in TASK-102 and, through the reverse proxy, in TASK-247). `infra/tests/test_spa_csp.py` checks that the configuration files carry the same policy.

### First system administrator and first login

A new installation has no account, and every way to create one through the application needs a
system administrator, so one host command creates the first (SR-032 AC 8). No default or built-in
administrator or password exists: you choose the password when you run it. Run it once, when
step 3 has started the stack (`backend` is up and `db-migrate` has exited 0):

```bash
docker compose -f infra/docker-compose.yml run --rm backend python -m app.identity.bootstrap_sysadmin
```

- It asks for the **first name**, **surname** and **e-mail address**, then for the **password**
  twice (typing is hidden). All four are mandatory. The password must meet SR-025: at least 12
  characters, with an upper-case letter, a lower-case letter, a digit and a special character, and
  not containing the e-mail address. A rejected value is named by rule ("TOO_SHORT",
  "MISSING_DIGIT", ...), the password is never shown, and nothing is written.
- It needs a terminal. `docker compose run` gives it one: do not add `-T`, and do not pipe or
  redirect its input (a password is never read from an argument, an environment variable or a
  file, so it cannot be scripted, and it stays out of the process list and the shell history).
  Without a terminal it prints a message and exits with code 2.
- It runs only on the host, inside a one-off `backend` container with the runtime database role
  (`DATABASE_URL`, ADR-0017). It publishes no port and there is no HTTP route for it.
- It creates one account of type system administrator, already **active** (so it can sign in at
  once), with its password history and any group set to receive system administrators
  automatically, and writes the audit entry `ACCOUNT_CREATED` with no acting user. The audit entry
  names the new account's identifier, never the e-mail address or the password. It prints that
  identifier.
- Exit code 0: created. Exit code 1: refused, and nothing was changed: a system administrator
  account already exists (in any state, a deleted one included), the e-mail address is already
  registered or malformed, a field is empty, the passwords differ, or the password does not meet
  the policy. Exit code 2: no terminal, or you interrupted it. Run it again after a refusal for a
  value; it can run again at any time, and two runs at once create one account (the second is
  refused).

**Keep at least two system administrators.** The command refuses while any system administrator
account exists, whatever its state. The application refuses to deactivate or erase the last active
system administrator (SR-034 AC 9), so that cannot happen from the screens or the API. Two
administrators are still needed: if the only one loses its password (there is no administrator
password reset), no one can sign in as a system administrator, no account, group or
module can be managed through the application, and the command still refuses because the account
exists. There is then no supported way to get an administrator back; it takes direct work on the
database by someone with the owner credentials, outside this guide. Create a second system
administrator from the application (SR-032 AC 5) as soon as the first works.

**First login.** Open `https://<your host>/` and sign in with the e-mail address and password you
just typed (a self-signed certificate from step 2 makes the browser show a warning; accept it only
for local or staging use). To check from a shell without the browser, the password stays off the
command line when it is typed at a hidden prompt and piped (bash; replace `localhost` with your host):

```bash
read -r -p "E-mail: " EMAIL; read -rs -p "Password: " PW; echo
printf '%s' "$PW" | python3 -c 'import json, sys; print(json.dumps({"email": sys.argv[1], "password": sys.stdin.read()}))' "$EMAIL" | \
  curl -sk -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' \
       --data-binary @- https://localhost/api/v1/auth/login
unset PW
```

A JSON encoder (`python3`, any version 3) builds the body, so a password with `"` or `\` is sent as
typed; it reads the password from standard input, so the password stays out of the process list.

`200` is a successful sign-in; `401` means the credentials were not accepted. Create the other
accounts from the application; each new account is inactive and receives an activation e-mail
(SR-033), so `SMTP_HOST` must be reachable from the `celery-worker`.

### Monitoring

Nothing here is a separate service; these are the checks the stack offers.

| What | Command | Healthy |
|---|---|---|
| Containers | `docker compose -f infra/docker-compose.yml ps -a` | `postgres`, `redis`, `object-store`, `backend`, `frontend`, `reverse-proxy`, `celery-worker` and `celery-beat` running (healthy where a health check exists); `db-migrate`, `object-store-preflight` and `object-store-init` exited with code 0 |
| Liveness through the proxy | `curl -sk https://localhost/healthz` | `{"status":"ok"}` (the API process answers; it does not check the database) |
| Whole stack | `bash infra/smoke-test.sh` | every check passes; run it after each start, upgrade or change of `infra/.env`. Its section 16 (the sign-in limit per client address) is skipped unless `SMOKE_LOGIN_LIMIT=1` is set; **never set it on a production stack**: it writes 20 `LOGIN_FAILURE` rows and one `LOGIN_RATE_LIMITED` row into the audit log and clears the sign-in counters of two addresses. Use it on a throwaway or test stack only |
| Logs | `docker compose -f infra/docker-compose.yml logs --tail 200 backend celery-worker` | application lines are JSON (Gunicorn's own start-up lines are not); look for `"level": "ERROR"`. The logs hold identifiers, never passwords, tokens or e-mail addresses (SR-043) |
| Audit | the `audit_log` table, read with the owner user, for example `docker compose -f infra/docker-compose.yml exec postgres psql -U medhub -d medhub -c "SELECT timestamp, action, outcome FROM audit_log ORDER BY timestamp DESC LIMIT 20"` | the row of the first administrator is `ACCOUNT_CREATED` with no actor. `LOGIN_FAILURE` rows that repeat point to a guessing attempt |
| Disk | free space under Docker's data root | see "Attachment size" for the upload spool; the volumes (`postgres_data`, `redis_data`, the object-store volume) grow with use and are what a backup must cover |

### 5. Check the object store

There is nothing to create by hand: the bucket is created by the stack. The object store is
SeaweedFS 4.51, pinned by tag and digest in `infra/docker-compose.yml` (ADR-0015, SOUP-036). It
has no console or admin UI, no host port, and sits on its own `object-store` network (below).

| Service (one-shot unless noted) | What it does |
|---|---|
| `object-store-preflight` | Checks the two credentials and the SSE key (rules in "Generate the object-store keys" and "Secret settings") with no network; exits non-zero, naming the setting, when one is rejected |
| `object-store` (long-running) | The S3 server. Healthy only when its S3 endpoint answers |
| `object-store-init` | Waits for a healthy store; creates the bucket `OBJECT_STORE_BUCKET` (default `medhub`) if missing, sets AES256 default encryption, reads it back, checks the bucket has no policy, and reads the first byte of the first stored object (a wrong SSE key for the volume fails here). Exits non-zero on any failure |

Re-run the initialiser at any time (it is safe to repeat):

```bash
docker compose -f infra/docker-compose.yml run --rm object-store-init
```

It prints `object-store init ok: bucket <name> private, AES256` on success and one line on
stderr naming the failed step otherwise. Do not create buckets or set policies by other means:
a bucket policy makes the initialiser fail.

#### Bucket administration

There is no console and no `mc`. Administer the bucket with scripted S3 calls (boto3) from the
backend image, which already holds the endpoint and keys in its environment. Example, with the
stack running: show the default encryption and how many objects the bucket holds. It prints no
key names, because a key contains the patient id and the file name:

```bash
docker compose -f infra/docker-compose.yml exec -T backend python - <<'PY'
import os, boto3
s3 = boto3.client("s3", endpoint_url=os.environ["OBJECT_STORE_ENDPOINT"],
                  aws_access_key_id=os.environ["OBJECT_STORE_ACCESS_KEY"],
                  aws_secret_access_key=os.environ["OBJECT_STORE_SECRET_KEY"],
                  region_name="us-east-1")
bucket = os.environ["OBJECT_STORE_BUCKET"]
print(s3.get_bucket_encryption(Bucket=bucket)["ServerSideEncryptionConfiguration"]["Rules"])
pages = s3.get_paginator("list_objects_v2").paginate(Bucket=bucket)
print(sum(p.get("KeyCount", 0) for p in pages), "objects")
PY
```

The backend container can reach the store because it is one of three services on the
`object-store` network (below). The store's S3 credentials are the only identity it has.

#### Network and component

- Network `object-store` is `internal: true`: no egress and no published port. Only
  `object-store`, `object-store-init` and `backend` join it. The reverse proxy, frontend,
  PostgreSQL, Redis, `db-migrate`, the Celery worker and `celery-beat` cannot reach the store
  (checked by `infra/smoke-test.sh` for the services it lists).
- Inside the container the master, volume server and filer listen on loopback only; only S3 (8333,
  and its gRPC port 18333) listens on the container address.
- `infra/compose.ci-object-store.yml` is for the CI job `object-store-integration` only. It
  publishes the S3 port on the runner's loopback. Never use it on a deployment.

#### Keeping the component current

SeaweedFS ships fixes only in its latest release and has had critical advisories, so the
maintainer reads its advisories **every month** (PLAN-002, "Items with rolling releases"; the
sources are named in `docs/soup/SOUP-036-seaweedfs.md`). A fix for a hazard-relevant advisory
reaches a deployment as a reviewed change of the pinned image digest in
`infra/docker-compose.yml`, with the SOUP-036 record updated, then a restart of the stack.

### 6. Database migrations and roles

`db-migrate` is a one-shot service and the only process that migrates. In one run, as the owner
user `medhub` (`DATABASE_OWNER_URL`), it (1) checks the secret settings, (2) runs
`alembic upgrade head`, and (3) runs `python -m app.db.roles`, which creates or updates the
runtime role named in `DATABASE_URL` (`medhub_app`: no superuser, no ownership, no membership,
SCRAM password) and grants it the statements the application needs. The role can read and insert
`audit_log` rows but cannot `UPDATE`, `DELETE` or `TRUNCATE` them (SQLSTATE `42501`, SR-023 AC 8),
and cannot write `alembic_version`. A table added by a later migration is granted by the same run
that creates it. `backend`, `celery-worker` and `celery-beat` connect as the runtime role and
start only after `db-migrate` exits 0. Do not run `alembic` in any other container.

```bash
docker compose -f infra/docker-compose.yml up --build --exit-code-from db-migrate db-migrate   # re-run at any time; it is idempotent
```

Always run it with both flags. `--build` rebuilds the image from the current source: without it
Compose reuses the image of the previous release, which has none of the new migrations, and the run
ends with exit code 0 and `database roles applied` while the database stays where it was (PRB-062).
`--exit-code-from db-migrate` makes the command return the container's exit code: a plain `up` returns 0
even when `db-migrate` refused and exited 1. The smoke test also fails when `alembic_version` is not
the head revision of the tree.

`db-migrate` refuses a runtime role that already exists as a superuser, as a member of another
role, or as an owner of objects, and a `DATABASE_URL` that names the owner's user or password.

The Celery worker (`celery-worker`) and the scheduler (`celery-beat`, which runs the retention
sweep on `RETENTION_SWEEP_CRON`) are separate containers started from the same image. Run exactly
one `celery-beat`: a second one sends every scheduled task twice. Compose cannot forbid
`--scale celery-beat=2`, so `bash infra/smoke-test.sh` (section 12) fails unless exactly one
`celery-beat` container is running.

No service reads `infra/.env` as a whole (there is no `env_file`). Compose fills each service's
settings from `infra/.env` or the shell by interpolation, and each service lists only the settings
it reads, so the owner password (`POSTGRES_PASSWORD`, `DATABASE_OWNER_URL`) reaches `postgres` and
`db-migrate` only. The smoke test checks this by value: it reads the owner password from the
`postgres` container and fails when it appears in the environment of any other running container.
A new setting for a service must be added to that service's `environment:` in
`infra/docker-compose.yml`; a line in `infra/.env` alone does not reach it. The API container gets no
SMTP credential (only the worker sends mail), and the beat container gets the secret settings only
because the start-up rule checks them all.

### Migrations 0011, 0012 and 0015: index builds block writes

Migration 0011 (authorization lookup indexes) and migration 0012 (the two remaining lookups) create
plain btree indexes with `CREATE INDEX`, **not** `CREATE INDEX CONCURRENTLY`. Each statement takes a
`SHARE` lock on its table: writes (insert, update, delete) wait until the index is built, reads
continue. Nothing else is locked, and each lock is released when its statement ends. The builds are fast
at the current data size, but run them on an existing database only in a maintenance window and with the
operator's go-ahead, with the application not taking writes (stop `backend` and `celery-worker`, or
accept that requests wait).

| Migration | Index | Table (column) | Locked against writes while building |
|---|---|---|---|
| 0011 | `ix_appointment_scheduled_at` | `appointment` (`scheduled_at`) | `appointment` |
| 0011 | `ix_consent_grant_appointment_id` | `consent_grant` (`appointment_id`) | `consent_grant` |
| 0011 | `ix_clinical_entry_patient_id` | `clinical_entry` (`patient_id`) | `clinical_entry` |
| 0011 | `ix_attachment_patient_id` | `attachment` (`patient_id`) | `attachment` |
| 0012 | `ix_attachment_clinical_entry_id` | `attachment` (`clinical_entry_id`) | `attachment` |
| 0012 | `ix_consent_grant_doctor_id_active` | `consent_grant` (`doctor_id`, `active`) | `consent_grant` |

So 0011 locks four tables one after another and 0012 locks `attachment` and `consent_grant`. A new
database (empty tables) is not affected. `alembic downgrade` of either drops its indexes (a drop takes
an exclusive lock for an instant). Run `db-migrate` as in section 6, with both flags.

Migration 0015 (one active manual consent grant per patient and doctor, PRB-118) differs in two ways.
It takes `LOCK TABLE consent_grant IN SHARE MODE` first and holds that lock until `db-migrate`'s
transaction commits (the upgrade runs in one transaction): writes to `consent_grant` wait for the
whole migration, reads continue, and no duplicate can slip in before the unique index is built (apply
it with `db-migrate` before `backend` starts, as section 6 does). And it **changes data**: for every
(patient, doctor) pair with more than one active MANUAL grant it keeps the oldest (`created_at`, then
`id`) and sets the others inactive with `revoked_at` = now. The doctor's access does not change, because
one active grant stays; nothing is deleted. **No audit row is written**, because no person revoked
anything and the audit log records actions of people. `alembic downgrade` drops the index only; the
deactivated rows stay deactivated. Before upgrading, run this on the existing database and keep the
result with the deployment record (a zero means 0015 changes no data):

```sql
SELECT count(*) AS pairs, coalesce(sum(n - 1), 0) AS rows_to_deactivate
FROM (SELECT patient_id, doctor_id, count(*) AS n FROM consent_grant
      WHERE active AND source_type = 'MANUAL'
      GROUP BY patient_id, doctor_id HAVING count(*) > 1) AS duplicates;
```

### Upgrading an installation that connects as the owner

For a host that ran the stack before `db-migrate` existed (`DATABASE_URL` is the owner's
connection). Applies PRB-005, PRB-007 and PRB-061. Do not merge, tag or deploy this change to a
shared database until you have rehearsed these steps on a copy of your data.

1. Back up: stop the stack and keep a copy of the `postgres_data` volume and a `pg_dump -Fc`
   (see "Migrating from MinIO", step 1, for read-only volume copies).
2. In `infra/.env`: move the current `DATABASE_URL` value to the new `DATABASE_OWNER_URL`
   (the owner connection, password `POSTGRES_PASSWORD`), then set `DATABASE_URL` to
   `postgresql://medhub_app:<new password>@postgres:5432/medhub` with a password generated by
   `openssl rand -hex 24`. Remove no other setting. **If the object store holds attachments written
   under `AT_REST_ENCRYPTION_KEY` (every release before this one), also make the `infra/.env` edits of
   "Separating the object-store SSE key" now (step 3 there): this release's Compose file needs
   `OBJECT_STORE_SSE_KEY` for every command, including the next one. Then run steps 1 to 3 here,
   skip step 4, and continue with that section** (its step 7 starts the stack).
3. `docker compose -f infra/docker-compose.yml up --build --exit-code-from db-migrate db-migrate`. Expect the migrations since your
   version (0009 drops the `audit_log` rules that turned `UPDATE` and `DELETE` into silent no-ops)
   and the line `database roles applied for runtime role medhub_app`; exit code 0. Until this
   step has run, an owner connection can still alter `audit_log` after 0009 (the window accepted
   in CR-004 D-4); the stack is never started on the old settings in between.
4. `docker compose -f infra/docker-compose.yml up -d --build`, then `bash infra/smoke-test.sh`
   (not while attachments are still under the old key: see step 2 and "Separating the object-store SSE key").
5. Roll back by restoring the volume copy from step 1 and the previous `infra/.env`; the previous
   release's entrypoint migrates as the owner. **Every row written after the upgrade is lost**
   (the restore returns the database to step 1). Roles are cluster-wide, not part of one database,
   so `medhub_app` is not removed by restoring a `pg_restore` dump into the upgraded server: the
   role survives it. Only restoring the step-1 volume copy (which predates the role) removes it.
   Leaving the role in place is harmless (it can log in only with its own password and no
   application uses it). To remove it, run `DROP OWNED BY medhub_app; DROP ROLE medhub_app;` as the
   owner.

Rehearsal result (TASK-191, 2026-11-01, scratch Compose projects, removed afterwards): the
previous release (migrations through 0008, the `audit_log` rules in place, 5015 `audit_log` rows,
two accounts, one clinical entry with an attachment) was upgraded in this way. `db-migrate` took
about 3 seconds; table row counts and a checksum of the 5015 pre-existing `audit_log` rows were
unchanged; an attachment written before the upgrade downloaded byte-identical through the reverse
proxy; the runtime role was refused `UPDATE`, `DELETE` and `TRUNCATE` on `audit_log` with
`42501`; the smoke test passed (59 checks). The full record is in TS-009 and TASK-191.

### Converting existing field values (migration 0010)

Applies to a database that holds `clinical_entry.description` values written before the key
identifier existed (the only field-encrypted column). Migration 0010 re-encrypts each of them
under the key in `AT_REST_ENCRYPTION_KEY`, as `mh1:<AT_REST_ENCRYPTION_KEY_ID>:...`. Run it
as part of the upgrade, and rehearse it first on a restored copy of your data.

1. Back up as in step 1 above (volume copy and `pg_dump -Fc`). Migration 0010 changes every
   description, so the backup is the only way back from a mistake you find later.
2. In `infra/.env` add `AT_REST_ENCRYPTION_KEY_ID` (for example `k1`; the id you pick for the key
   already in `AT_REST_ENCRYPTION_KEY`, which stays unchanged) and, if you have none,
   `AT_REST_ENCRYPTION_RETIRED_KEYS=` empty. The key must be the one that wrote the existing values.
3. `docker compose -f infra/docker-compose.yml up --build --exit-code-from db-migrate db-migrate`.
   **Use both flags** (section 6): without `--build` Compose runs the previous `db-migrate` image, which
   does not contain 0010 and exits 0 without converting anything; without `--exit-code-from` a refusal
   (exit 1) is reported as exit code 0. Expect the line `migration 0010 upgrade: N clinical_entry.description
   value(s) converted` and exit code 0 (check `echo $?` right after the command).
4. `docker compose -f infra/docker-compose.yml up -d --build`, then `bash infra/smoke-test.sh`.
   If the object store still holds attachments under the old key, skip this step and continue with
   "Separating the object-store SSE key" (step 4 there).

Behaviour: the table is locked against writes while the migration runs (readers continue); all
values are checked first and nothing is written if one fails; then they are converted in batches of
500 in one transaction. If any value does not decrypt with the current key (a wrong
`AT_REST_ENCRYPTION_KEY`, or a damaged value) the migration stops with exit code 1 (with `--exit-code-from`), the message
`migration 0010 upgrade refused: N clinical_entry.description value(s) do not decrypt with the
current key` and the row ids (first 100), and the database is unchanged. Values and ciphertext are
never printed. Fix the key (or the rows, see "A row that does not decrypt") and run it again; a second run converts nothing that is
already converted and changes no `mh1:` value. A value that already starts with `mh1:` is never
touched, whichever key it names (rotation is a separate procedure: "Field-encryption key rotation").

Roll back: restore the step-1 backup. The migration also has a `downgrade` (it writes the unprefixed
format back under the current key and stops, changing nothing, if any value names another key), which
is tested but not part of this procedure and was not rehearsed on a stack.

### A row that does not decrypt (migration 0010 refused)

The same procedure applies when the rotation command (`python -m app.db.reencrypt`, see "Field-encryption
key rotation") refuses with `value(s) do not decrypt`: it names the same row ids and changes nothing.
Where this section says "run the `db-migrate` command again", run the command that refused again
(`--check` or `--apply`). A value under a retired key that the command reports as `do not decrypt`
while the retired key is configured is damaged in the same sense; one that reports `name key id
'<id>', which is not configured` is not damaged, its key is missing: put the key back first.

`db-migrate` printed `migration 0010 upgrade refused: N clinical_entry.description value(s) do not
decrypt with the current key` and row ids, and exited 1. Nothing was changed. While it refuses, `backend`,
`celery-worker` and `celery-beat` do not start (they wait for `db-migrate` to complete), so the
application cannot be used to repair or annotate anything. This is a manual procedure: the repository
has no tool for it, and the SQL below is run with `psql` as the owner. **Direct SQL is not written to
`audit_log`**, which only the application writes.

**Never `DELETE` a `clinical_entry`.** The application has no path that deletes one (SR-012 AC 4,
SR-024 AC 4), a delete is not audited, and it fails for an entry that has attachments.

1. Back up first (volume copy and `pg_dump -Fc`) and keep the `db-migrate` output. It lists the first
   100 ids; if N is larger, fix those and run again to get the next ones.
2. **Check the key settings before suspecting the rows.** A wrong or swapped `AT_REST_ENCRYPTION_KEY`
   makes every unconverted row fail, so N equal to the number of unconverted rows points at the key.
   Compare with the key that was in `infra/.env` when the rows were written (an old copy of `.env`, a
   secret store). With the right key, run the `db-migrate` command again.
3. If only some rows are named, the stored value was damaged after it was written (a partial restore, a
   manual edit, a disk fault). **Open a problem report (PRB, IEC 62304 §9) for every damaged row.** Record
   in it the row id, the `db-migrate` output, the cause if known, the decision taken, and **every manual
   change** you make (each `UPDATE`, with the date, who ran it and the old and new value's SHA-256),
   because `audit_log` does not see them.
4. Then, in this order:
   - **(a) Restore the value from a backup taken before the damage.** Restore that backup to a scratch
     database, copy that one value into the live row (`UPDATE clinical_entry SET description = '<value>'
     WHERE id = '<id>'`), note it in the PRB, and run `db-migrate` again. The value may be in either
     format (the migration converts the earlier one; a value in `mh1:` form must name a configured key),
     and it must decrypt with the key of step 2. **A value in `mh1:` form is skipped by migration 0010,
     so `db-migrate` exiting 0 does not prove that it decrypts.** Once the stack is up, open that
     clinical entry through the API (as a doctor with consent for the patient) and confirm the text is
     readable; if it is not, the value is still damaged, or names a key that is not configured (the
     key-id check of `db-migrate` catches the second case, not the first). Note the result in the PRB.
   - **(b) No good copy exists: stay on, or roll back to, the previous release** (restore the step-1
     volume copy if the new release has already changed data) until the responsible person decides what
     to do. Do not continue the upgrade meanwhile.
   - **(c) Only if the responsible person decides in writing to go on without the text** (record the
     decision in the PRB):
     1. Keep the damaged stored value outside the application schema. For example, write it to a file in
        the backup set: `docker compose -f infra/docker-compose.yml exec -T postgres sh -c 'psql -U
        "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT id, description FROM clinical_entry"' | grep
        '^<id>|' > damaged-<id>.txt`. **Treat that file as PHI**: it is ciphertext, but it can be read if
        the right key is found, and it is the only copy of the original value. Create it with `umask 077`
        in force (`(umask 077; docker compose ... > damaged-<id>.txt)`), write it into the backup location
        (the same access control as the backup set), never into the repository or a ticket, and record its
        SHA-256 (`shasum -a 256 damaged-<id>.txt`) in the PRB, not its content. Do **not** create a table for it in `public`: the next
        `db-migrate` grants the runtime role access to every table there, and erasure (SR-024) does not
        know the table.
     2. Produce a placeholder encrypted under the current key (it prints one `mh1:<id>:...` line):
        `docker compose -f infra/docker-compose.yml run --rm --no-deps -T --entrypoint python db-migrate
        -c "from app.db.crypto import encrypt; print(encrypt('[Original text unreadable since <date>;
        see <PRB id>]'))"`.
     3. `UPDATE clinical_entry SET description = '<that line>' WHERE id = '<id>'`, and note it in the PRB.
     4. Run the `db-migrate` command again. It skips values that start with `mh1:`, so the row, its
        attachments and its place in the patient's history are kept, and the application shows the
        placeholder text.
5. Once the stack is up, a doctor with consent for that patient can add a clinical note about the lost
   text if it is needed. An operator cannot do that.

Rehearsed (TASK-194 round 3, scratch project `task194c`, removed afterwards): a stack at 0010 with two
entries, one of them with an attachment; that entry's `description` set to a non-envelope value and
`alembic_version` set to 0009. `db-migrate` exited 1 naming that one row and no value; the damaged
value was written to a file; the placeholder command printed one `mh1:k1:` line; after the `UPDATE`,
`db-migrate` exited 0 and left both rows, the API returned the placeholder text for the entry, the
attachment downloaded byte-identical, the other entry was unchanged, and the smoke test passed (65
checks). The export command of 4(c) step 1 was run in the form shown against a scratch PostgreSQL (the full run used an equivalent `docker exec psql`). Steps 4(a) and 4(b) were not run on a stack.

Rehearsal result (TASK-194, 2026-11-01, scratch Compose projects `task194` and `task194r`, removed
afterwards): the layout of commit `284e7e6` (migrations through 0009) was seeded through the API
with 1100 clinical entries (unicode, 25 to about 500 characters). After the steps above, `db-migrate`
converted all 1100 in about 8 seconds including the image build; a SHA-256 of each row's decrypted
plaintext, computed by a separate script, was identical before and after for all 1100; the API read
the same descriptions; a new entry was stored as `mh1:k1:`; a second `db-migrate` run left the
column byte-identical (same MD5 over id and stored value); the smoke test passed (64 checks). On a
restored `pg_dump` copy, a run with a wrong `AT_REST_ENCRYPTION_KEY` exited 1 naming 1100 rows
and left the column unchanged, and the run with the right key then converted all 1100. The full
record is in TASK-194 and TS-008.

### Separating the object-store SSE key

For a host whose object store was written under `AT_REST_ENCRYPTION_KEY` (every release before
TASK-196 used it as the store's SSE key). SR-041 AC 5, ADR-0018, RISK-011, RISK-007. A host with no
attachments needs none of this: set `OBJECT_STORE_SSE_KEY` (a new value) and start the stack. A new
installation sets it from the start. This procedure changes no database row.

**Order on an installation that comes from a release before this one.** Compose reads the whole
file, so once this release's files are in place every `docker compose` command needs
`OBJECT_STORE_SSE_KEY`, and the stack cannot be started on a store that holds attachments under the
old key until step 7 (the initialiser refuses it, as designed). The copy tool also needs the runtime
database role that `db-migrate` creates. So the sections run in this order, in one maintenance window:

1. Take the `pg_dump` first (it needs a running `postgres`), then stop the stack once, with
   `docker compose down` from the old release's directory and files (step 1; no `-v`), and take the other backups of the other upgrade sections (the `postgres_data` copy and the `pg_dump`)
   together with steps 1 and 2 of this section. `down` is needed, not only `stop`: a release before the
   fixed subnet (`10.77.77.0/24`; see "Trusted proxy and the Compose subnet") leaves a `medhub` network
   that this release cannot attach the reverse proxy's fixed address to, and `up` then fails with `user
   specified IP address is supported only when connecting to networks with user configured subnets`.
2. Edit `infra/.env` as in step 3 of this section **first**: `OBJECT_STORE_SSE_KEY` (new),
   `OBJECT_STORE_VOLUME` (`$NEW_VOL`) and the temporary `SOURCE_SSE_KEY`; then make the edits the
   other sections ask for (owner and runtime connection, `AT_REST_ENCRYPTION_KEY_ID`).
3. Run "Upgrading an installation that connects as the owner" steps 1 to 3 and "Converting existing field
   values" steps 1 to 3, that is, up to and including their `db-migrate` command (one run does both,
   so do them in this order and **stop there**). Skip their `up -d` and smoke-test steps: they fail
   while the attachments are under the old key.
4. Steps 4 to 7 of this section. Step 7 starts the stack; the smoke test runs after it.

An installation that already has the earlier changes (migrated, `AT_REST_ENCRYPTION_KEY_ID` set) starts
at step 1 of this section.

Why a copy. SeaweedFS has one SSE key per volume and cannot re-key an object in place (SOUP-036 F-4),
and it cannot tell which key an object was written under: reading with the wrong key fails with
HTTP 500. So the key of an object is the key of the volume it is on, and the attachments are moved by
**copying** every object from a store running on a copy of the old volume under the old key to the
stack's store running on a new volume under the new key
(`backend/scripts/migrate_object_store.py`, the tool of "Migrating from MinIO"). For each attachment
row the tool reads the object from the source, compares its SHA-256 with `attachment.checksum`,
writes it to the target, reads it back and compares again. The source is only read, nothing is
deleted anywhere, the run can be repeated (an object that is already on the target with the right
checksum is skipped), and any object that is missing, mismatched or cannot be read is listed by
attachment id (never by storage key, which holds the patient id and the file name) with exit code 1.

Variables used in every command below (one project name throughout):

```bash
P=infra                              # Compose project of the stack (the default is the directory name)
BK=/secure/path/outside/the/repo     # holds the tar of the old volume; must not be inside a Docker volume
BKENV=/other/secret/store/path       # holds the copy of the old .env; NOT the same place as $BK
HELPER=alpine@sha256:ee16d92f96db08d9d2d07da48555a27f3a69d8f0759021dbc601195ed0d2b5bd   # any image pinned by digest
OLD_VOL=${P}_object_store_data       # the volume of the running stack: backed up, never changed
SRC_VOL=${P}_object_store_data_src   # a copy of it; the store that reads the old key runs on this
NEW_VOL=${P}_object_store_data_sse   # new; Compose creates it empty in step 4; the stack's store runs on it under the new key
```

If you upgrade the code and start the stack before doing this, nothing is lost and nothing is written
under the wrong key: Compose stops naming `OBJECT_STORE_SSE_KEY` while it is unset; the preflight
refuses it while it equals `AT_REST_ENCRYPTION_KEY`; with a new key on the old volume `object-store-init`
exits 1 (`... OBJECT_STORE_SSE_KEY is not the key this volume was written with`) and the backend stays down.

#### 1. Stop the stack and back up (read-only)

```bash
docker compose -p "$P" -f infra/docker-compose.yml down     # run with the files and .env of the release you are leaving; no -v: removes containers and networks, keeps every volume
( umask 077; mkdir -p "$BK" "$BKENV"; cp infra/.env "$BKENV/env.before-sse" )
docker run --rm --network none -v "$OLD_VOL":/src:ro -v "$BK":/out "$HELPER" sh -c \
  'tar -C /src -cf /out/object_store_data.tar . && cd /out && sha256sum object_store_data.tar > SHA256SUMS-sse && chmod 400 object_store_data.tar SHA256SUMS-sse'
```

The tar holds the attachments encrypted under the old key, and `env.before-sse` holds that key (it is
`AT_REST_ENCRYPTION_KEY`): **together they are the attachments in plain text.** Keep them in
different places, both with restricted access (the commands above create them mode 077 / 400), and never
copy `env.before-sse` into `$BK`.

Also take the PostgreSQL backup of the section you used for the upgrade; this procedure reads the
database but does not change it.

#### 2. Restore the backup into the copy

```bash
docker volume create "$SRC_VOL"
docker run --rm --network none -v "$SRC_VOL":/dst -v "$BK":/in:ro "$HELPER" \
  tar -C /dst -xpf /in/object_store_data.tar
```

#### 3. Configure

In `infra/.env` add:

- `OBJECT_STORE_SSE_KEY=` a new value from `openssl rand -base64 32`, a command of its own.
- `OBJECT_STORE_VOLUME=` the value of `$NEW_VOL` (the store now runs on the new volume).
  **Once set, never clear it and never change it.** It is part of the `.env` you back up. An empty value
  falls back to `$OLD_VOL`, and a mistyped one names a volume that does not exist: Compose creates it
  empty, the store starts, the initialiser passes (an empty bucket is valid) and every attachment
  answers 500 while new uploads go to the wrong volume. The smoke test compares the objects in the bucket
  with the attachment rows and fails in that case. A change of this setting alone does not recreate
  `object-store` under Compose 2.20.2, so the mistake would surface at a later restart.
- `SOURCE_SSE_KEY=` the current value of `AT_REST_ENCRYPTION_KEY`: the key the old volume was written
  under. Temporary; step 7 removes it. Only the migration file below reads it.

`AT_REST_ENCRYPTION_KEY` itself stays as it is.

#### 4. Start the new store on the new volume (uploads stay blocked)

```bash
docker compose -p "$P" -f infra/docker-compose.yml up -d postgres
docker compose -p "$P" -f infra/docker-compose.yml up -d --build --force-recreate object-store-init
docker wait "$(docker compose -p "$P" -f infra/docker-compose.yml ps -a -q object-store-init)"   # prints the initialiser's exit code: 0
docker inspect "$(docker compose -p "$P" -f infra/docker-compose.yml ps -a -q object-store)" --format '{{range .Mounts}}{{.Name}}{{end}}'   # prints $NEW_VOL
```

This runs the preflight (it must exit 0: a value equal to the field key is refused here), recreates
`object-store` on `$NEW_VOL` (`--force-recreate`, so the new volume is mounted even if only
`OBJECT_STORE_VOLUME` changed), and creates the empty bucket. `up -d` returns before the one-shot
initialiser has finished, so `docker wait` is how you see its exit code; anything but 0 means stop and
read `docker compose -p "$P" -f infra/docker-compose.yml logs object-store-preflight object-store-init`.
Do not start the reverse proxy or the backend yet, so no upload can reach the new store before
verification passes.

#### 5. Start the source store on the copy and copy

```bash
export OBJECT_STORE_NETWORK=${P}_object-store DATABASE_NETWORK=${P}_medhub SOURCE_STORE_VOLUME="$SRC_VOL"
rekey() { docker compose -p "${P}-rekey" -f infra/migration/compose.sse-source.yml --env-file infra/.env "$@"; }
rekey up -d object-store-source
rekey run --rm --build migrate; echo "exit=$?"
```

`rekey` is a shell function, so it works in bash and in zsh. The file `infra/migration/compose.sse-source.yml`
starts the same pinned SeaweedFS image on `$SRC_VOL` with `SOURCE_SSE_KEY`, on an internal network
that only the migration container joins. The tool prints six counts: `copied`,
`already-present-and-matching`, `missing-in-source`, `checksum-mismatch`, `read-or-write-error`,
`orphans-in-source`, then one `MISSING`, `MISMATCH`, `ERROR` or `ORPHAN` line per exception.

- **Exit 0**: every attachment row is on the new store with the recorded checksum.
- **Exit 1**: do not go on. `ERROR` lines on every row mean the source could not decrypt: check
  that `SOURCE_SSE_KEY` is the key the old volume was written with. `MISSING` or `MISMATCH` name rows
  whose object is absent or damaged in the source: the old volume and the backup are untouched, so
  investigate before any further step. Fix the cause and run the command again; it copies only what is
  not yet on the target. `ORPHAN` lines are objects in the old volume that no row refers to: they are
  reported and never copied.
- The tool needs the runtime database role to read `attachment`; it changes nothing in the database.

#### 6. Verify

1. Run the `rekey run --rm --build migrate` command again: `copied: 0`, every row
   `already-present-and-matching`, exit 0.
2. Start the backend only (still no proxy): `docker compose -p "$P" -f infra/docker-compose.yml up -d --build backend celery-worker celery-beat`.
   `object-store-init` has read an object back by now. Download every attachment through
   `GET /api/v1/attachments/<id>` as its owner (the way the section "Migrating from MinIO", step 5, does
   it) and compare the SHA-256 of each response with `attachment.checksum`; the application also refuses
   a stored-checksum mismatch with 502.
3. Search the new volume read-only for a plaintext marker from one of the documents (a phrase you
   know is inside a stored file). It must find nothing:
   `docker run --rm --network none -v "$NEW_VOL":/src:ro "$HELPER" grep -rlaF 'a phrase from a stored file' /src`.

The smoke test is not part of this step: the reverse proxy and the frontend are not running yet, so
several of its checks (login through the proxy, the probe tools in `reverse-proxy` and `frontend`, the
`frontend` container and image, the single-page app) would fail (five did in the rehearsal). It runs after
step 7.

#### 7. Retire the source store, open the stack and run the smoke test

Step 7 works in a new shell: define the variables at the top of this section again, then

```bash
export OBJECT_STORE_NETWORK=${P}_object-store DATABASE_NETWORK=${P}_medhub SOURCE_STORE_VOLUME="$SRC_VOL"
rekey() { docker compose -p "${P}-rekey" -f infra/migration/compose.sse-source.yml --env-file infra/.env "$@"; }
rekey --profile migrate down        # no -v: the volumes stay; it still needs SOURCE_SSE_KEY in infra/.env
# now remove SOURCE_SSE_KEY from infra/.env
docker compose -p "$P" -f infra/docker-compose.yml up -d --build
COMPOSE_PROJECT_NAME="$P" bash infra/smoke-test.sh
```

Without the shell function the first command is `docker compose -p "${P}-rekey" -f infra/migration/compose.sse-source.yml --env-file infra/.env --profile migrate down`.
The smoke test must report 0 failed. It checks that the store's SSE key differs from the field key and
is in no container but the store, and that **the bucket holds at least as many objects as there are
`attachment` rows** (a store on a wrong or empty volume fails it).

Uploads are accepted from this point and exist only on `$NEW_VOL`. Keep `$OLD_VOL`, `$SRC_VOL`, the
tar and `env.before-sse` until the owner of the data releases them; nothing here deletes them.
**They hold the attachments under the old key, which is also your field key**, and the tar with
`env.before-sse` is those attachments in plain text. Until they are deleted, rotating the field key does
not protect those copies. Delete them (the volumes, the tar, `env.before-sse` and any other copy of the old
`.env`) as soon as the owner agrees. Deleting them also deletes for good any `ORPHAN` object (an object
that no attachment row refers to, normally the remains of a failed upload): the tool reports orphans and
never copies them, so they exist only on `$OLD_VOL`, `$SRC_VOL` and the tar. Decide about them first.

#### Rollback

Only before step 7's `up -d`, while uploads are blocked. The path depends on where the installation came from.
After uploads have been accepted on `$NEW_VOL` they exist nowhere else; **rolling back loses them**. The tool
copies in one direction only (swapping the roles of the two stores is possible but has not been rehearsed), so
after that point fix forward. The current release cannot run on `$OLD_VOL`: a key equal to the field key is refused.

**(a) From `f7d79fc`, an installation that already had the earlier changes** (the owner/runtime roles, the key
identifier). `docker compose -p "$P" -f infra/docker-compose.yml down` (no `-v`), check out the last release before
TASK-196 in a second tree (`git worktree add ../medhub-pre-task196 f7d79fc`), put `$BKENV/env.before-sse` back as its
`infra/.env` and start it; `$OLD_VOL` was never changed, and it is the volume that release mounts.

**(b) From a release before CR-004** (`4d57094`, the owner connection as `DATABASE_URL`, no key identifier).
`env.before-sse` is that release's `.env`, which `f7d79fc` cannot start with, and `db-migrate` has already taken the
database to migration 0010 (descriptions are `mh1:k1:…`), which the old release cannot read. So:
1. `docker compose -p "$P" -f infra/docker-compose.yml down` (no `-v`), with this release's files.
2. Restore the `postgres_data` copy taken in step 1 of "Upgrading an installation that connects as the owner" (or
   the `pg_dump` into an empty volume). Without it the old release meets a database it cannot read.
3. Check out the release you came from in a second tree (`git worktree add ../medhub-pre-cr004 4d57094`) and put
   `$BKENV/env.before-sse` back as its `infra/.env`.
4. Start it (`docker compose -p "$P" -f infra/docker-compose.yml up -d --build` in that tree): it mounts `$OLD_VOL`.
5. Verify: the backend is healthy, every attachment downloads with the status and SHA-256 it had before the upgrade,
   and the clinical descriptions read as before.

QA ran path (b) on 2026-11-02 (scratch project, from `4d57094`): backend healthy, the store on the original volume,
5 of 5 downloads with the status and SHA-256 of before the upgrade, 3 of 3 descriptions identical. The role note of
"Upgrading an installation that connects as the owner", step 5, applies: restoring the volume copy removes
`medhub_app`; a `pg_restore` does not.

A later change of `OBJECT_STORE_SSE_KEY` is the same procedure with this section's roles: the source is
a copy of the volume under the current `OBJECT_STORE_SSE_KEY` (`SOURCE_SSE_KEY` is that value) and the
target a new volume under the new one.

#### Rehearsal result

TASK-196, 2026-11-01 and 2026-11-02, scratch Compose project `task196` (images, volumes and networks created
for it and removed afterwards, `infra/.env` untouched).

**Path from the release before CR-004 (round 2, the reference path).** Commit `4d57094` with its own layout:
the owner as the application's database user (`DATABASE_URL`), `env_file`, no key identifier, the store's SSE key
equal to `AT_REST_ENCRYPTION_KEY`, a leftover `SESSION_SIGNING_KEY`, a fixed-subnet-less `medhub` network.
Seeded through the API with 30 clinical entries and 16 attachments on 12 of them: 0, 1, 17, 300, 1,023, 1,920,
4,096, 5,000, 65,537, 70,000, 999,999, 1,048,576, 3,145,728, 8,388,608, 25,165,824 and 50,331,648 bytes
(89,228,277 bytes in all; one holds a plaintext marker; two have file names outside Latin-1, see PRB-063). The
sections were followed in the order of this section's introduction:
- Order 1: live `pg_dump -Fc` (39,147 bytes), `docker compose down` (no `-v`), tar of the object volume (sha256
  `7b924c81…5ab2`) with mode 400 in `$BK`, `env.before-sse` in `$BKENV` with mode 600; the file-by-file hash of the
  original volume (67 files) equals that of the restored copy `$SRC_VOL`.
- Order 2 and 3: the `infra/.env` edits (SSE key, volume, `SOURCE_SSE_KEY`, owner and runtime URLs,
  `AT_REST_ENCRYPTION_KEY_ID=k1`), then one `up --build --exit-code-from db-migrate db-migrate`: exit 0, 10.7 s,
  `Running upgrade 0008 -> 0009`, `0009 -> 0010`, 30 values converted, `database roles applied for runtime role
  medhub_app`, `key ids verified; ... k1=30`. Nothing else was started.
- Step 4: `object-store-init` exit code 0 (`docker wait`), the store on `$NEW_VOL`.
- Step 5: `copied: 16`, every other count 0, exit 0 (24 s with the image build). Step 6.1: `copied: 0`,
  `already-present-and-matching: 16`.
- Step 6.2 and 6.3: 16 of 16 downloads with the status and SHA-256 they had on the old release (14 with status 200
  and the SHA-256 of the uploaded bytes; the two names outside Latin-1 answer 500 before and after, PRB-063; the
  tool compared their bytes); the marker in 0 files of the new volume and of the copy. The smoke test before step 7:
  64 passed, 5 failed (login through the proxy, the probe tools in `reverse-proxy` and `frontend`, the `frontend`
  container, the SPA through the proxy), as the text says.
- Step 7 in a new shell: `rekey --profile migrate down`, `SOURCE_SSE_KEY` removed, `up -d --build`, then the smoke test:
  **75 passed, 0 failed**, including "the object store holds every attachment" and, for each running container,
  that the SSE key is in the store's environment only. 16 of 16 downloads identical again. The original volume's
  file-by-file hash is unchanged.
- Earlier in the round a first run used `up -d` (without `--build`) and `docker stop` in step 1: the reverse proxy
  could not start (`user specified IP address is supported only when connecting to networks with user configured
  subnets`, the old `medhub` network has no fixed subnet) and the frontend image was the old one. That is why step 1
  uses `docker compose down` and step 7 uses `up -d --build`.
- A mistyped `OBJECT_STORE_VOLUME` (one character added) with the store force-recreated: the store started on an
  empty new volume, 0 of 16 attachments downloaded, and the smoke test reported **74 passed, 1 failed** (`the
  database has 16 attachment rows, the bucket 0 objects`); with the setting restored: 75 passed, 0 failed, 16 of 16
  identical.

**Path from the last commit before TASK-196 (round 1).** The old layout was the tree of commit `f7d79fc`, seeded
with 30 clinical entries and 15 attachments (0 B to 50,331,648 B). Steps 1 to 7 were run as written then:

- Refusals, each before the store started (`docker compose up` of the preflight only): `OBJECT_STORE_SSE_KEY`
  empty (Compose: `OBJECT_STORE_SSE_KEY must be set`), equal to `AT_REST_ENCRYPTION_KEY`, equal to a
  retired field key, `change-me-to-a-random-32-byte-key!`, 31 bytes and 48 bytes: exit 1 with the messages
  above and no value. A new key on a copy of the old volume (the upgrade without this procedure): the store
  started, `object-store-init` exited 1 with `an object in the bucket cannot be read (InternalError):
  OBJECT_STORE_SSE_KEY is not the key this volume was written with`, and the backend was not started. (The
  first version of that check read the first listed object; that object had size 0 and a range read on it
  answers `InvalidRange` before any decryption, so the check passed. An empty object is now read whole,
  and the smallest object of the first page is the one read.)
- Step 5: `copied: 15`, others 0, exit 0. With the source store started under a wrong key the tool listed all 15
  attachment ids as `ERROR`, copied nothing and exited 1; with the right key again it exited 0.
- Step 6: 15 of 15 downloads identical to the old ones; the marker in 0 files of the new volume and of the copy (and in
  1 file of a control volume holding it in plain text). The smoke test passed (74) after the stack was open.
- Rollback: the stack was taken down, the `f7d79fc` tree was started with `env.before-sse`, the
  PostgreSQL dump and the original volume: 15 of 15 downloads equal to the first ones.
- The field-key rotation after the separation is rehearsed at the end of "Field-encryption key rotation".

### Field-encryption key rotation

Replaces the key that encrypts `clinical_entry.description` (and any later `EncryptedString`
column) without making a stored value unreadable (SR-022 AC 8, ADR-0018, RISK-011). The tool is
`python -m app.db.reencrypt`, run from the `db-migrate` image as the database owner. Rotate when a
key may have been exposed, when someone who held it leaves, or on the schedule your site sets.
Rehearse it first on a restored copy of your data; the rehearsal result is at the end of this section.

**Precondition (met by the shipped Compose file).** The object store's SSE key is its own setting,
`OBJECT_STORE_SSE_KEY`, and the stack refuses to start when it equals `AT_REST_ENCRYPTION_KEY` or a
retired field key (`object-store-preflight`, rendered Compose test `infra/tests/test_compose_object_store.py`).
Replacing the field key therefore does not touch the key that encrypts the attachments: step 4 may
restart `object-store` (Compose restarts it with the preflight it depends on), and it comes back with
the same `WEED_S3_SSE_KEY` on the same volume. An installation that still has attachments under the old shared key first
completes "Separating the object-store SSE key": the shipped stack cannot be started on such a volume
(the initialiser refuses), so this rotation cannot be reached by mistake.

How the keys work: every stored value starts with `mh1:<key id>:` and is decrypted with the key of
that id. `AT_REST_ENCRYPTION_KEY` (id `AT_REST_ENCRYPTION_KEY_ID`) is the current key and encrypts
every new value. Keys in `AT_REST_ENCRYPTION_RETIRED_KEYS` (`id:key,id:key`) only decrypt. A rotation
makes the new key current, keeps the old one retired, re-encrypts every stored value under the new
key, and only then drops the old one. An id names one key for ever: never give a used id to a different
key, and never put two keys under one id. (Rotating back to an earlier key, as in "Rolling back",
uses its own id again; that is the same key.)

The command (all of them print counts, key ids, table and column names and row ids; never a value,
a ciphertext or a key):

| Option | What it does | Exit code |
|---|---|---|
| `--check` | Read only. Decrypts every value and counts them per key id | 0 every value is readable and under the current key; 3 readable, but some are under a retired key (rotation pending); 1 some value names a key id that is not configured, or does not decrypt: the row ids are listed |
| `--apply [--batch-size N]` | Re-encrypts every value not under the current key. First checks everything as `--check` does and, if anything is unreadable, stops with the counts and row ids before writing a single row. Then converts in batches of 500 (or N). Each batch is one transaction: lock the table against writers (the lock migration 0010 uses; readers continue), decrypt, encrypt under the current key, decrypt the new value and compare it with the plaintext, update, read the rows back from the database and compare again, commit. Any difference or error rolls that batch back and stops | 0 done (or nothing to do); 1 refused or failed, the failing batch was rolled back |
| `--verify-key-ids` | Read only, does not decrypt. Refuses if a stored value names a key id that is not configured. `db-migrate` runs it as its last step | 0 / 1 |

Run it as `docker compose -f infra/docker-compose.yml run --rm --no-deps --build -T --entrypoint python db-migrate -m app.db.reencrypt --check`
(`--apply`, `--verify-key-ids` likewise). `--build` makes Compose use the current source, not the
image of the previous release (PRB-062); `run` returns the command's exit code, so check `echo $?`
right after it. Each batch commits on its own: if the command is interrupted (a crash, a lost
connection, `Ctrl-C`) every row is readable under the current or a retired key; run it again and
it continues, and a run with nothing left to convert writes nothing. If it cannot get the table lock
within 10 seconds (a long write transaction) it stops. For the first batch that leaves the database
unchanged; after it, the batches already done stay committed and every row is readable under the
current or a retired key. The instruction is the same either way: run it again (see "If `--check` or
`--apply` exits 1").

**The application does not need to be stopped.** The lock is held for one batch at a time and a
write that arrives meanwhile waits for it. After step 4 the backend and worker write under the new
key, so a running application never creates work for the command. It must be restarted first
(step 4), because a process still running with the old key would keep writing values under the old
id; if one did, `--check` shows it (exit 3) and `--apply` converts it.

1. **Back up.** The values under the old key exist only in the database, and a restored backup is
   readable only with the key it was written with.
   - **Mandatory:** a live `pg_dump -Fc` (the stack stays up):
     `docker compose -f infra/docker-compose.yml exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > backup-before-rotation.dump`.
     Check that the file is not empty.
   - Optional, and only with the stack stopped: a copy of the `postgres_data` volume, as in
     "Upgrading an installation that connects as the owner", step 1. Skip it to rotate with the
     application up.
   - There is no automated backup: the dump is the minimum (see "Backup and restore" for a full backup set).
   - Copy the current `infra/.env` to your secret store. It holds the old key and its id.
   - Run `--check` and keep the output (the count per key id before you start). Expect exit 0.
2. **Generate the new key and a new id.**
   `openssl rand -base64 32` (run on its own, never reuse a value). The id is new: `[a-z0-9-]`, 1 to
   32 characters, different from every id this installation has used (for example `k2` after `k1`).
3. **Edit `infra/.env`.** Move the old key to the retired list and set the new key and id:
   ```
   AT_REST_ENCRYPTION_RETIRED_KEYS=<old id>:<old AT_REST_ENCRYPTION_KEY value>   # append with a comma to an existing list
   AT_REST_ENCRYPTION_KEY=<the new key>
   AT_REST_ENCRYPTION_KEY_ID=<the new id>
   ```
   No spaces or line breaks around the id, and the new key must differ from every retired key; the
   settings are checked when each service starts and on every `db-migrate` run.
4. **Restart.** `docker compose -f infra/docker-compose.yml up -d --build`. `db-migrate` runs
   first (its key-id check passes because the old id is retired), then `backend`, `celery-worker`
   and `celery-beat` are recreated with the new settings. Confirm the services use the new id:
   `docker compose -f infra/docker-compose.yml exec -T backend printenv AT_REST_ENCRYPTION_KEY_ID`.
   Reading an entry still works: old values are decrypted with the retired key.
5. **Re-encrypt.** `… run --rm --no-deps --build -T --entrypoint python db-migrate -m app.db.reencrypt --apply`.
   Expect `clinical_entry.description before: <old id>=N`, `converted: N value(s) in B batch(es)`,
   `after: <new id>=N (current)` and exit 0. Then run `--check`: **it must exit 0 and list only the
   new id. A count under the old id means the old key is still needed.** If it exits 3, run `--apply` again.
6. **Only then remove the retired key.** First make sure no queued message still carries the old key id:
   `docker compose -f infra/docker-compose.yml exec redis redis-cli llen celery` and
   `docker compose -f infra/docker-compose.yml exec redis redis-cli hlen unacked` both answer `0` (or at
   least 20 minutes have passed since step 4; a pending erasure e-mail can wait about 17 minutes). The
   `--check` of step 5 covers the database, not the queue, and a message under a removed key id is logged
   at ERROR and dropped, an erasure code with it. Then delete the `<old id>:<old key>` entry from
   `AT_REST_ENCRYPTION_RETIRED_KEYS` in `infra/.env` (leave the variable empty if that was the only
   entry) and run `docker compose -f infra/docker-compose.yml up -d --build` again. If a stored value
   still names the removed id, `db-migrate` prints `stored values need a key that is not
   configured` with the count and the row ids, exits 1, and `up` ends with `service "db-migrate"
   didn't complete successfully: exit 1`. Nothing in the database was changed. **The application is
   down while that is so**: Compose stops `backend`, `celery-worker`, `celery-beat` and
   `reverse-proxy` before it recreates `db-migrate` and does not start them again. Put the entry
   back in `infra/.env`, run `up -d --build` again (about 40 seconds with `--wait`; the
   application returns with its data intact), and go back to step 5. Keep the old key in your secret store for as long as you
   keep any backup made before step 3: restoring such a backup needs it (set it in
   `AT_REST_ENCRYPTION_RETIRED_KEYS` for the restore, then run step 5 again).
7. **Verify.** `bash infra/smoke-test.sh`, then open a clinical entry in the application (a doctor
   account) and read one that existed before the rotation.

**If `--check` or `--apply` exits 1.** Read the first line it printed.
- A *refusal* (`refused, nothing was changed`, or `--check` listing problems) changes nothing:
  - `value(s) name key id '<id>', which is not configured`: the key of that id is missing from the
    settings. Put it back in `AT_REST_ENCRYPTION_RETIRED_KEYS` (from your secret store or the backup
    of the old `.env`), restart, run the command again. Nothing is lost; the data was never touched.
  - `value(s) do not decrypt`: the stored value is damaged or the key under that id is not the one
    that wrote it. Check the key first; then follow "A row that does not decrypt".
- A *failure after `--apply` started* (`reencrypt failed: <Class>`, or a batch message ending
  `batch rolled back`) leaves the batches that were already committed in place and rolls back only
  the failing one. The table then holds a mix of old and new keys, all readable, and nothing is
  lost. Find the cause (`<Class>` is the database or Python error class; the database log has the
  rest: a lost connection, a lock that could not be had within 10 seconds, a full disk), fix it,
  and run `--apply` again; it continues where it stopped. Then `--check`.
- `values remain under another key after apply` means the run finished its batches but `--check`'s
  scan still finds values not under the current key (an old process wrote one meanwhile, or a
  value was damaged). Nothing was lost. Run `--check`: exit 3 means run `--apply` again, exit 1
  names the rows (see the two cases above). Do not remove the retired key until `--check` exits 0.

**Rolling back.**
- *Before step 5, or if step 5 converted nothing:* restore the `.env` copy from step 1 and run
  `up -d --build`. The database was not changed.
- *During or after step 5, without losing anything written since:* rotate back. Make the old key
  current again with its original id and retire the new one (`AT_REST_ENCRYPTION_KEY=<old key>`,
  `AT_REST_ENCRYPTION_KEY_ID=<old id>`, `AT_REST_ENCRYPTION_RETIRED_KEYS=<new id>:<new key>`),
  restart as in step 4 and run `--apply`: every value moves back under the old key. Then run
  `--check` (it must exit 0 and list only the old id) and finish with step 6, removing the
  now-retired new key, and step 7.
- *Last resort:* restore the step-1 backup and the `.env` copy. Every row written after the backup is lost.

Rehearsal result (TASK-195, 2026-11-01, scratch Compose projects `task195` and `task195r`, removed
afterwards, `infra/.env` untouched): a stack at the layout of this tree was seeded through the API
with 1100 clinical entries under key `k1` (unicode, 25 to about 500 characters) and six attachments.
That rehearsal used a scratch copy of `docker-compose.yml` whose object store had a separate SSE key,
because the shipped file shared the field key; the rehearsal on the shipped file (TASK-196) follows the
steps below. Steps 1 to 7 were run
as written, with the application up the whole time:
- Step 1: `pg_dump -Fc` (493 KB) and the `.env` copy; `--check` exit 0, `k1=1100`.
- Step 4: all three Python services reported `k2`; `--check` exit 3, `k1=1100`; the API returned
  all 1100 descriptions with the same SHA-256 as before (old values read through the retired key).
- **Step 6 run too early** (before step 5): `db-migrate` exit 1, `1100 value(s) name key id 'k1',
  which is not configured` with the first 100 row ids, `up` ended with `service "db-migrate" didn't
  complete successfully: exit 1`, the application was down (as warned), the database unchanged; with the entry put
  back, `up -d --build` took 19 seconds (40 with `--wait`) and the API again returned the same 1100 hashes.
- Step 5: 8 API writes (a background writer started with the command; they were committed before its first scan, so they
  were already under `k2`), then `--apply --batch-size 200`: `k1=1100, k2=8` before,
  `converted: 1100 value(s) in 6 batch(es)`, `k2=1108` after, exit 0; `--check` exit 0 listing only `k2`.
- Step 6 (in order): `db-migrate` exit 0 (`key ids verified; ... k2=1108`), services without any retired key.
  A SHA-256 of every row's plaintext, computed in a backend container with `AESGCM` and the keys
  from the environment (so with `k2` only), was identical to the one taken before the rotation for
  all 1100 pre-existing rows; the API list was identical for the same 1100; all six attachments
  downloaded with their original SHA-256.
- Step 7: `bash infra/smoke-test.sh` from a copy of the tree, 65 passed, 0 failed.
- Not rehearsed on a stack: the volume copy of step 1, rollback by rotating back, a power loss during `--apply`
  (tested with injected faults in `backend/tests/db/test_reencrypt.py`).
- On a **restored backup copy** (`task195r`: the step-1 dump restored into a new project, new key
  only): `db-migrate` exit 1 naming the 1100 values under `k1` (a backup taken before a rotation
  needs the old key); with `k1:<key>` retired, exit 0 and `--check` exit 3; `--apply` converted 1100
  in 3 batches, a second `--apply` converted 0 (exit 0); `--check` exit 0; with the retired key
  removed again `db-migrate` exit 0; all 1100 plaintext hashes equal to the ones taken on the first stack before the rotation.
- Why the shared key had to go (before TASK-196): on the first stack the object store's SSE key was
  changed to another value and the store restarted; all six attachment downloads then returned HTTP 500.
  Putting the key back restored them.

Rehearsal result on the shipped Compose file (TASK-196, 2026-11-01, project `task196`, removed
afterwards): after "Separating the object-store SSE key", with 30 clinical entries and 15 attachments (the
set described there), k1 was rotated to k2 as written, steps 1 to 7, with the application up:
- Step 1: `pg_dump -Fc` (42,743 bytes) and the `.env` copy; `--check` exit 0, `k1=30`.
- Step 4: `up -d --build` took 20 seconds; `backend`, `celery-worker` and `celery-beat` reported `k2`;
  `object-store` was recreated by Compose (it depends on the preflight, whose settings changed) and came
  back with the same `WEED_S3_SSE_KEY`; **all 15 attachments downloaded with the same status and SHA-256
  as before the rotation**.
- Step 5: a new 2.5 MB attachment was uploaded under `k2` first; `--apply`: `k1=30` before, `converted: 30
  value(s) in 1 batch(es)`, `k2=30 (current)` after, exit 0; `--check` exit 0. All 15 old attachments
  and the new one downloaded identically.
- Step 6: `db-migrate` alone exit 0 (`key ids verified; ... k2=30`), `up -d --build` 20 seconds; all 16
  attachments identical again; the SHA-256 of every clinical description returned by the API equal to
  the one taken before the rotation (30 of 30).
- Step 7: `bash infra/smoke-test.sh` 74 passed, 0 failed.
- With the shipped file, rotation of the field key therefore leaves the attachments readable at every
  step (TASK-195, on the earlier file, ended with six HTTP 500).

## Backup and restore

Commands only: nothing here runs by itself, and no schedule is installed (PRB-057, UN-008,
RISK-007, RISK-008, RISK-011). A backup is a **dump of the database**, an **archive of the
object-store volume** taken in the same window, and the **keys** that open both, kept elsewhere.
There is no point-in-time recovery, no WAL archive and no replication: the stack does not set them
up. Rehearse the restore on a copy before you rely on it; the rehearsal result is at the end of this
section.

**What you get back (the recovery point).** A restore returns the system to the moment the backup
ran. Everything written after the last backup that completed is lost: clinical entries,
attachments, accounts, consents, appointments and their audit rows, so the audit log has a gap.
Back up as often as the data you can afford to lose; the interval you choose is your recovery point
(the last backup, and nothing newer). The recovery time is not stated: it is the time of the
restore steps below plus the transfer of the archive.

**Revocations come back too.** The restore is also a return to the *settings* of that moment, and
the change that made someone safer after the backup is as lost as a new entry. Restored as they were
at the backup: a consent a patient revoked is active again (a doctor can read that patient's record
again); an account a system administrator deactivated is active again; a password changed after a
suspected compromise is the old password again (and the history of earlier passwords with it); a
doctor removed from a group, or a module disabled, is back. A lock-out after failed sign-ins is not
restored (it lives in Redis, which is not backed up), and an erasure is the case treated in "The
erasure rule". Redis is empty, so every session is gone: users sign in again. "Review revocations
before reopening" below says how to find and redo them.

**What a backup holds and what it does not.**

| Part | Where | In the backup set |
|---|---|---|
| Database (`postgres_data`) | `pg_dump -Fc` of `medhub` | `medhub.dump` |
| Attachments (the object-store volume, files encrypted under `OBJECT_STORE_SSE_KEY`) | tar of the volume | `object_store_data.tar` |
| Row counts, release and key id at that moment | text | `MANIFEST`, `row-counts.txt` |
| Erasure list | text | a copy, `erasures.txt` |
| **Keys and settings** | the secret store, **not** the backup set | never |
| Redis (`redis_data`: sessions, the Celery queue) | not backed up | users sign in again; queued tasks are lost (below) |
| TLS certificate and key (`infra/certs/`) | operator's own | not needed to read the data |

### Keys: where they are kept and why apart

A backup is unreadable without these, and a backup set that holds them gives its finder every record
(RISK-011). They are kept **apart from the backup set**, in a secret store with its own access
control, in at least two copies that do not fail together (neither on the host that runs the stack,
neither where the backup sets are). The unit to keep is the whole `infra/.env` as it was when the
backup ran:

- `AT_REST_ENCRYPTION_KEY` with `AT_REST_ENCRYPTION_KEY_ID`: decrypts `clinical_entry.description`.
  Without it the dump is unreadable and nothing can recover it.
- `AT_REST_ENCRYPTION_RETIRED_KEYS`: a value written before a rotation still names its old key.
  Keep a retired key for as long as any backup made before the rotation exists (the rule at the end
  of "Field-encryption key rotation", step 6, applies to backups too).
- `OBJECT_STORE_SSE_KEY`: the key of the volume. With another value every attachment answers HTTP
  500 and `object-store-init` refuses to open the stack.
- The rest of `infra/.env` (bucket name, `OBJECT_STORE_VOLUME`, the database and object-store
  credentials, SMTP): not tied to the data, except the bucket name, which must be the same. The dump
  holds the account password hashes and the password history, but no database credential;
  `db-migrate` creates the runtime role from `DATABASE_URL`, so other credentials should work, but a
  restore with them was not rehearsed: keep the whole file.

A restore with the `infra/.env` of the backup puts that file's keys back in service. If the
current key at the time of the backup has been retired since (for example after a compromise),
**rotate again after the restore** ("Field-encryption key rotation"): a key that was retired
because it was exposed must not stay in service because an old `infra/.env` brought it back.

Write down, next to each backup set, the date, the release (git tag or commit) and the key id it
needs. Take a new copy of `infra/.env` into the secret store at every change of any key setting, and
before the first backup after it.

### The erasure rule: a restore brings erased people back

A backup made before an erasure still holds the person's account, clinical entries and files. After
a restore they are there again, readable, although the person was told the data was erased
(SR-024, RISK-008). Three things keep this bounded:

1. **Bound the age of the backups you keep.** Choose a maximum age (a number of days: your decision as
   controller, with the legal review of record retention that decision D-2 of CR-012 leaves open) and
   delete every backup set older than that, together with a copy of the keys that only it needed.
   Until that review is done, treat the system as not for real patient data.
2. **Keep an erasure list outside the database**: a text file, one line per erased account, `<account
   id> <date UTC>` (for example `2f0c6c1e-... 2026-12-12`). It holds no name and no address. Keep the
   master in your operations records (not on the stack's host, not only inside a backup set), and a
   copy in each backup set.
   An erasure is made through the application by a system administrator or by the account's owner
   for themself (`DELETE /api/v1/accounts/<id>`), so **update the list from the audit log**, which is
   the complete record while the database lives, at least as often as you back up and at the start of
   every backup (step 2 below; `dc`, `BK` and `ERASURES` are defined in "Back up"):
   ```bash
   printf "SELECT target_id || ' ' || to_char(\"timestamp\" AT TIME ZONE 'UTC', 'YYYY-MM-DD') FROM audit_log WHERE action = 'ACCOUNT_DELETED' AND outcome = 'SUCCESS' ORDER BY \"timestamp\";\n" | \
     dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' > "$BK/erasures-now.txt"
   cat "$ERASURES" "$BK/erasures-now.txt" | sort -u -k1,1 > "$ERASURES.new" && mv "$ERASURES.new" "$ERASURES"
   ```
   An erasure made after the last update of the list and before a loss of the host is not in it
   and is not re-applied by this procedure: the list is only as current as its last update, so
   update it more often than you back up (the mail relay's log of "your account has been erased"
   messages is a second source). When a system administrator erases an account by hand, add the line
   that day.
3. **After every restore, re-apply every erasure on the list before the system reopens** ("Re-apply
   the erasures" below). The restore steps keep the reverse proxy stopped until then.

### Back up

Variables used in every command below (bash; one project name throughout):

```bash
P=infra                                  # Compose project of the stack (the default is the directory name)
dc() { docker compose -p "$P" -f infra/docker-compose.yml "$@"; }
BK=/secure/path/outside/the/repo/backup-$(date -u +%Y%m%dT%H%M%SZ)   # this backup set; never inside a Docker volume
ERASURES=/path/in/your/operations/records/erasures.txt              # the erasure list, outside the stack's host
HELPER=alpine@sha256:ee16d92f96db08d9d2d07da48555a27f3a69d8f0759021dbc601195ed0d2b5bd   # any image pinned by digest
```

1. **Keys.** Check the secret store holds the current `infra/.env` (see above); do not start without it.
2. **Update the erasure list.** Create the set and the list if this is the first backup (`mkdir -p
   "$BK" && chmod 700 "$BK"; touch "$ERASURES"`), run the two commands of the erasure rule, then `cp "$ERASURES" "$BK/erasures.txt"`.
3. **Stop what writes, and let the queue empty.** Stop the proxy (no new requests), the API and the
   scheduler. Redis is not backed up, so a task still queued would be lost with it: wait until both
   counters answer `0` with the worker still running, then stop the worker.
   ```bash
   dc stop reverse-proxy backend celery-beat
   dc exec redis redis-cli llen celery
   dc exec redis redis-cli hlen unacked
   dc stop celery-worker
   ```
   The worst case is about 17 minutes (see "Draining the e-mail queue before an upgrade from a
   version older than TASK-251"). A task waiting for a retry is in `unacked`, not in `celery`. If the
   counters do not reach `0` (the mail relay is down), fix the relay first: a message dropped with
   the queue is not sent after a restore, and **the retrieval code of an erasure that already
   committed cannot be recovered**. `postgres` and `object-store` keep running; `pending_object_deletion`
   rows left by an erasure are in the dump and are worked off after a restore (below).
4. **Dump the database** and record what it holds. The dump is complete only when the command exits 0:
   ```bash
   dc exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$BK/medhub.dump"; echo "exit=$?"
   dc exec -T postgres pg_restore --list < "$BK/medhub.dump" | tail -n 3        # not empty
   printf "SELECT table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %%I.%%I', table_schema, table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1;\n" | \
     dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' > "$BK/row-counts.txt"
   ```
5. **Archive the object-store volume** while the store is stopped (a running store writes files; an
   archive of a running one can be torn):
   ```bash
   dc stop object-store
   OBJ_VOL=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$(dc ps -aq object-store)")
   docker run --rm --network none -v "$OBJ_VOL":/src:ro -v "$BK":/out "$HELPER" tar -C /src -cf /out/object_store_data.tar .
   ```
   `OBJ_VOL` is read from the container because an installation that went through "Separating the
   object-store SSE key" keeps the attachments on the volume named by `OBJECT_STORE_VOLUME`, not on
   `<project>_object_store_data`.
6. **Start the stack again, write the manifest and the checksums, and protect the set.**
   ```bash
   dc up -d
   { date -u +%FT%TZ; git rev-parse HEAD; dc exec -T backend printenv AT_REST_ENCRYPTION_KEY_ID; \
     printf "SELECT version_num FROM alembic_version;\n" | dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'; } > "$BK/MANIFEST"
   [ "$(grep -c . "$BK/MANIFEST")" -eq 4 ] && \
     ( cd "$BK" && shasum -a 256 medhub.dump object_store_data.tar row-counts.txt MANIFEST erasures.txt > SHA256SUMS && chmod a-w * ) \
     && echo "set complete" || echo "MANIFEST incomplete or checksum failed: this set is not usable; fix the cause and write it again"
   ```
   `MANIFEST` has four lines: time (UTC), git commit, current key id, migration head. A command that
   failed inside the braces leaves a line out and the shell goes on, so the set is checksummed and
   made read-only only when all four are there. Move the set to the place the backups are kept (not
   the secret store).

A dump and an archive are one set: **never restore a dump with an archive from another set**. A
newer archive leaves files that no row names (kept for ever, and they can hold an erased person's
data); an older one leaves rows whose file is missing.

### Restore

Into an **empty** stack, on **a new host**, or on the host of the lost stack after its containers,
network and volumes were removed (`docker volume ls` shows none of its names, and neither does the
`OBJECT_STORE_VOLUME` of the `infra/.env` you restore). Never restore over a database or a volume
that holds data. A second stack beside a running one on the same host is **not** a restore this
guide supports: the `medhub` network has a fixed subnet and `ip_range` ("Trusted proxy and the
Compose subnet"), the proxy takes ports 80 and 443, and a set `OBJECT_STORE_VOLUME` in the backup's
`infra/.env` names the running stack's volume. (The rehearsal below did it with another subnet,
other ports and no `OBJECT_STORE_VOLUME`, which is a test set-up, not a procedure.) That is why the
unpack in step 3 runs only after the empty check has passed.

1. **Release and keys.** Check out the release named in `MANIFEST` or a later one (a later one
   migrates the restored database when it starts; an earlier one cannot read it). Put the `infra/.env` of the
   backup (from the secret store, not from the backup set) and `infra/certs/` in place, and set
   the variables of "Back up" (`P`, `dc`, `BK` = the set to restore, `ERASURES`, `HELPER`).
   Verify the set: `( cd "$BK" && shasum -a 256 -c SHA256SUMS )`; every line must say `OK`.
2. **Restore the database.** Start only PostgreSQL (`--wait` returns when it is healthy), restore in one
   transaction (an error leaves nothing) without the grants (the runtime role does not exist yet;
   `db-migrate` creates it and grants every table), and compare the row counts before anything runs:
   ```bash
   dc up -d --wait postgres
   dc exec -T postgres sh -c 'pg_restore --single-transaction --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$BK/medhub.dump"; echo "exit=$?"
   printf "SELECT table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %%I.%%I', table_schema, table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1;\n" | \
     dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' | diff - "$BK/row-counts.txt" && echo "row counts equal"
   ```
   `exit=0` and `row counts equal`. A difference means the dump is not what the backup counted: stop
   and use another set.
3. **Restore the attachments** into the store's volume before the store starts. `create` makes the
   volume without starting the store; the store image puts one empty directory (`filerldb2`) in it, so
   the check is for files. The archive is unpacked only when the volume is empty (the second command
   runs after `&&`); a volume that holds files is left as it was:
   ```bash
   dc create object-store
   OBJ_VOL=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$(dc ps -aq object-store)")
   docker run --rm --network none -v "$OBJ_VOL":/dst "$HELPER" sh -c 'test -z "$(find /dst -type f)"' \
     && docker run --rm --network none -v "$OBJ_VOL":/dst -v "$BK":/in:ro "$HELPER" tar -C /dst -xpf /in/object_store_data.tar \
     && echo "attachments restored" || echo "STOP: volume $OBJ_VOL is not empty (or the unpack failed): do not go on"
   ```
   `attachments restored` is required. After `STOP`, find out why the volume holds files (an old
   installation, or `OBJECT_STORE_VOLUME` naming one) and start again in a stack that is empty.
4. **Start the stack closed to users.** `db-migrate` (migrates to the head, creates the runtime role,
   and refuses with `stored values need a key that is not configured` when a key is missing),
   `object-store-init` (refuses when `OBJECT_STORE_SSE_KEY` is not the volume's key), the API and the
   worker. Not the proxy and not the scheduler:
   ```bash
   dc up -d --build backend celery-worker
   dc ps -a
   ```
   `db-migrate`, `object-store-preflight` and `object-store-init` exited 0; `backend` healthy. As soon
   as the API starts it deletes the files of every `pending_object_deletion` row restored with the
   dump (erasures that were committed before the dump, whose files were not yet deleted; a file that
   is already gone counts as deleted).
5. **Re-apply the erasures** (next section).
6. **Review revocations** ("Review revocations before reopening", after the next section).
7. **Check** ("Checks after a restore"), then **reopen**: `dc up -d --build`, `bash infra/smoke-test.sh`.

### Re-apply the erasures

The erasure list holds every account erased since the oldest backup you keep. Restored as it was,
such an account is **active, with its name, address, password, clinical entries, files and
consents**: the restore did not erase it. The erasure is made again through the application, exactly
as the first time (`DELETE /api/v1/accounts/<id>`, system administrator): it needs an active
system administrator account (the restored ones are, with their passwords) and the confirmation of
the account's address and type, which the command below reads from the database, so no address is
copied by hand. The command skips an id that is already erased in the restored database and an id
that does not exist in it (an account created and erased after the backup).

What each re-applied erasure does: the account is erased and its clinical entries are re-keyed into a
**new** anonymized dataset with a new retrieval code, e-mailed to the address on the restored account
by the worker (the mail relay must work: the code is not stored anywhere else). The code the person
received at the first erasure no longer exists (its dataset was lost with the data after the
backup), so the new e-mail replaces it. Retention (5 years) runs from the new erasure. The original
entries are deleted, the files are deleted by the API (within about a minute), and the audit log
gets `ACCOUNT_DELETED` and `DATA_ANONYMIZED` rows with the system administrator as actor.

Run it from the host, while the proxy is stopped. It talks to the API inside the `backend`
container, so nothing is exposed and no user can reach the system. The password is typed hidden and
passed on standard input (never in the process list or the shell history):

```bash
read -r -d '' REAPPLY <<'PY'
import http.cookies, json, sys, urllib.error, urllib.request
from sqlalchemy import text
from app.db.repositories.session import get_engine

BASE = "http://localhost:8000/api/v1"
admin, ids = sys.argv[1], sys.argv[2:]
password = sys.stdin.readline().rstrip("\n")

def call(method, path, body=None, jar=None):
    headers = {"Content-Type": "application/json"}
    if jar:
        headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in jar.items())
        headers["X-CSRF-Token"] = jar["medhub_csrf"]
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        response = urllib.request.urlopen(request, timeout=120)
    except urllib.error.HTTPError as error:
        response = error
    return response.status, response.headers.get_all("Set-Cookie") or []

status, cookies = call("POST", "/auth/login", {"email": admin, "password": password})
if status != 200:
    sys.exit(f"sign-in refused: HTTP {status}")
jar = {name: morsel.value for line in cookies for name, morsel in http.cookies.SimpleCookie(line).items()}
failed = 0
with get_engine().connect() as connection:
    own = connection.execute(
        text("SELECT id::text FROM account WHERE lower(email) = lower(:e)"), {"e": admin}
    ).scalar()
    ids.sort(key=lambda account_id: account_id.lower() == own)  # own id last: its erasure ends this session
    for account_id in ids:
        row = connection.execute(
            text("SELECT email, user_type, status FROM account WHERE id = :id"), {"id": account_id}
        ).first()
        if row is None:
            print(account_id, "not in this database: nothing to do")
        elif row.status == "DELETED":
            print(account_id, "already erased: nothing to do")
        else:
            status, _ = call("DELETE", f"/accounts/{account_id}", {
                "confirmEmail": row.email, "confirmAccountType": row.user_type}, jar)
            print(account_id, "erased" if status == 200 else f"FAILED: HTTP {status}")
            failed += status != 200
call("POST", "/auth/logout", None, jar)
sys.exit(1 if failed else 0)
PY
read -r -p "System administrator e-mail: " SYSADMIN; read -rs -p "Password: " PW; echo
printf '%s\n' "$PW" | dc exec -T backend python -c "$REAPPLY" "$SYSADMIN" $(awk '{print $1}' "$ERASURES"); echo "exit=$?"
unset PW
```

The signed-in administrator's own id, if it is on the list, is processed last: erasing it ends the
session, and every id after it would answer 401. Exit 0 means every listed account is erased in the
restored database. Otherwise read the line that
says `FAILED` (HTTP 404: the id is not an account; 503: the e-mail could not be queued, nothing was
changed, retry), fix the cause and run it again: it skips what is done. Then check that the files
are gone: `SELECT count(*) FROM pending_object_deletion` answers `0` (the API works the rows off
within about a minute), and the count of objects in the bucket (the script in "Bucket
administration") equals `SELECT count(*) FROM attachment`.

### Review revocations before reopening

The audit rows written after the backup are gone with the database, so the restored system cannot
say what was revoked, deactivated or changed after the recovery point. **An empty result from the
restored database proves nothing**: its audit log ends at the backup. Find it from, in this order:
the audit log of the lost database if it can still be read (a copy of its `postgres_data` volume or
disk, started as its own Compose project with its own compose file, never over the restored stack),
the operators' own records and tickets, and the users: ask every system administrator and every
patient who was told a consent was revoked.

On the old database, this lists the changes after the `MANIFEST` time (replace the time). Note that
it does **not** use `dc`, which is the restored stack: `OLD` is the old project's name and
`OLD_COMPOSE` the compose file it was started from:

```bash
OLD=<old project name>; OLD_COMPOSE=/path/to/the/old/infra/docker-compose.yml
printf "SELECT to_char(\"timestamp\" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI'), action, actor_id, target_id FROM audit_log WHERE \"timestamp\" > '2026-12-12T16:18:10Z' AND outcome = 'SUCCESS' AND action IN ('CONSENT_REVOKED', 'ACCOUNT_DEACTIVATED', 'PASSWORD_CHANGED', 'USER_TYPE_CHANGE', 'GROUP_MEMBER_REMOVE', 'MODULE_DISABLE') ORDER BY \"timestamp\";\n" | \
  docker compose -p "$OLD" -f "$OLD_COMPOSE" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

Then redo each one through the application, before reopening where the application allows it:

- **Deactivated accounts**: a system administrator deactivates them again (account list,
  **Deactivate**; `POST /api/v1/accounts/<id>/deactivate`). Deactivation is enforced by the server:
  the account's sessions are ended and its sign-in is refused.
- **Passwords changed after a suspected compromise**: **deactivate the account** (above) and keep
  it deactivated until the legitimate user can take it back. The restored password is the old one,
  the one the attacker may know, and **reactivating makes it valid again**: reactivate only with
  the user present, who changes the password at once (the change asks for the current password,
  so the user types the old one and chooses a new one; the new one cannot be in the restored
  history). There is no administrator password reset in the application.
- **Passwords changed for any other reason**: the users sign in with the restored password and
  change it again. To prompt every user to do it, age the stored date; the web application then asks
  for a new password at the next sign-in. **This is not a barrier**: the API only reports the
  expiry, the change asks for the current password, and so anyone who knows the old password still
  signs in and can complete it. Use it as a prompt for honest users, never for a compromised account:
  ```bash
  printf "UPDATE account SET password_changed_at = now() - interval '181 days' WHERE status = 'ACTIVE' AND email IN ('a@example.org', 'b@example.org');\n" | \
    dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
  ```
  (Drop the `AND email IN (...)` for every active account.) It is a direct update of one column,
  not an application function; it writes no audit row, so note it in the operations records.
- **Group members and modules**: removed again from the groups administration (`DELETE
  /api/v1/groups/<id>/members/<account_id>`, `PUT /api/v1/groups/<id>/modules/<key>`).
- **Revoked consents**: only the patient can revoke a consent; no administrator function does it. The
  patient revokes it again after the system reopens, and until then the doctor can read the record.
  When that is not acceptable for a patient, deactivate the doctor's account first (above) and
  reactivate it once the patient has revoked. Deactivating a doctor blocks that doctor for **every**
  patient until then, an availability cost (RISK-007) to weigh against the exposure; the account is
  not otherwise changed (no consent or appointment is touched). Ask the patient to revoke again
  as soon as the system reopens, so the doctor is back the same day.

If nothing can be found (no old database, no records), treat every revocation since the backup as
possibly lost: tell the users that a consent they revoked and a change they made after the recovery
point must be made again, and deactivate any account whose password you cannot vouch for until its
user is present.

### Checks after a restore

Run these before reopening. None of them prints a value, a key or a file name.

**1. Row counts** equal the backup's: step 2 of the restore, done before the erasures are re-applied
(the re-applied erasures then change the tables of the erased people, as expected).

**2. Every stored field value decrypts** with the keys now configured. Exit 0 (all under the current
key) or 3 (readable, rotation pending) passes; exit 1 names a key id that is missing (put the retired
key back) or a value that does not decrypt (the wrong `AT_REST_ENCRYPTION_KEY`):

```bash
dc run --rm --no-deps -T --entrypoint python db-migrate -m app.db.reencrypt --check; echo "exit=$?"
```

**3. Every attachment's file exists and its SHA-256 equals the stored checksum.** The last line is
`N attachments, 0 bad`; a wrong `OBJECT_STORE_SSE_KEY` makes every line `ClientError`:

```bash
dc exec -T backend python - <<'PY'
import hashlib
from sqlalchemy import text
from app.core.object_storage import ObjectStorageClient
from app.db.repositories.session import get_engine

store, bad, total = ObjectStorageClient(), 0, 0
with get_engine().connect() as connection:
    rows = connection.execute(text("SELECT id, storage_key, checksum FROM attachment")).all()
for attachment_id, key, checksum in rows:
    total += 1
    try:
        ok = hashlib.sha256(store.get_object(key)).hexdigest() == checksum
    except Exception as error:
        ok = False
        print(attachment_id, type(error).__name__)
    if not ok:
        bad += 1
        print(attachment_id, "does not match")
print(total, "attachments,", bad, "bad")
raise SystemExit(1 if bad else 0)
PY
```

**4. The erasures are done**: the re-apply command exited 0 and `pending_object_deletion` is empty.
Revocations were reviewed and redone, or the decision not to is in the operations records.

**5. After reopening**: `bash infra/smoke-test.sh`, then a doctor opens a clinical entry and an
attachment that existed before the backup. Write down the recovery point (the time in `MANIFEST`),
tell the users that anything entered after it must be entered again, and open a problem report if
the loss touches patient care (IEC 62304 section 9).

### Rehearsal result (TASK-254, 2026-12-12)

Two throwaway Compose projects (`t254a` for the source, `t254b` for the restore), throwaway secrets
generated outside the repository, synthetic data only: five accounts (one system administrator, one
doctor, three patients), five clinical entries and three PDF attachments of about 400 KB, created
through the API. The commands above were run as written (substitutions in TASK-254: no registry, so
the images already on the host; `--build` left out). One patient (B) was erased before the backup,
with the object store stopped, so its file was still in the volume and its `pending_object_deletion`
row was in the dump.

- **Backup** (steps 2 to 6): `pg_dump` exit 0 (38,218 bytes), archive 1,289,216
  bytes, `SHA256SUMS` written, 15 tables in `row-counts.txt` (5 accounts, 5 clinical entries, 2
  attachments, 49 audit rows, 1 pending file deletion).
- **After the backup**, on the source: patient C was erased (system administrator, `DELETE`), line
  added to the erasure list, and a new clinical entry written for patient A. Then the source was
  stopped.
- **Restore** into the empty project: checksums `OK`; `pg_restore` exit 0; **row counts equal** (no
  difference in 15 tables); `empty-check exit=0`; `db-migrate`, `object-store-preflight` and
  `object-store-init` exit 0; the API deleted the restored pending file (`Pending file deletions: 1
  deleted, 0 failed`), so the bucket held 2 objects.
- **Readable**: through the API as the doctor, patient A's three entries gave the same SHA-256 over
  their sorted texts as before the backup (the entry written after the backup is gone: the recovery
  point), and its attachment downloaded with the SHA-256 of the file that was uploaded. Check 2
  (`--check`) exit 0, check 3 `1 attachments, 0 bad` after the re-apply, `bash infra/smoke-test.sh`
  75 passed, 0 failed.
- **Wrong field key**: `--check` with another `AT_REST_ENCRYPTION_KEY` exited 1 naming every row
  (2 datasets, 3 entries); a second API container with the wrong key answered `500` for the entry
  list (the right key: `200`, 3 entries) and still downloaded the attachment, because the object
  store has its own key. Not rehearsed again: a wrong `OBJECT_STORE_SSE_KEY` (the initialiser's
  refusal is rehearsed in "Separating the object-store SSE key").
- **Erasure re-apply**: before it, patient C was `ACTIVE` with its two entries (5 entries in the
  database); the command printed `already erased: nothing to do` for B and `erased` for C, exit 0;
  C became `DELETED`, the entries went from 5 to 3, `pending_object_deletion` was 0 within 5
  seconds, the bucket held 1 object (patient A's), a second anonymized dataset existed, and the
  mail relay received one message (the new retrieval code). C's entries and attachment answered
  empty and `404` through the proxy after reopening.
- A second backup taken from the restored stack ran with the same commands, output kept (both counters `0`, dump
  exit 0, erasure list merged from the audit log: two ids).

## Data Residency Note

All PHI (Protected Health Information) is stored exclusively in:

- **PostgreSQL** — `postgres_data` named volume on the host running Docker
- **Object store (SeaweedFS)** — `object_store_data` named volume with SSE-S3 AES256 at rest
  (SR-016, SR-022)

No PHI is transmitted outside the stack's two Docker networks (`medhub`, and `object-store`,
which is the only one with `internal: true`: no egress) except
through the reverse proxy over TLS 1.2+ (SR-008). Verify your host's data
residency requirements before deploying to a cloud region.

## Migrating from MinIO

For a host that still holds attachments in the old MinIO volume (CR-002 AC-11, TASK-178). A host
with no attachments needs none of this: start the stack, and the new store is empty and ready.

Principles. MinIO writes to any data directory it runs on (starting and stopping it on a restored
copy deleted housekeeping files, no objects), so **the old volume is never given to MinIO**: step 1
backs it up through a read-only mount, step 2 restores the backup into a new volume, and the legacy
MinIO runs only on that copy, which its Compose file also mounts read-only. The old volume, the
backup tars and the dump are never deleted by this procedure. The rehearsal record is in
`docs/design-outputs/tasks/TASK-178-migrate-objects-to-new-store.md`; rehearse on a restored copy
of your own data before the real run.

Output of the migration script names rows by attachment id and orphans by a short hash, never by
storage key (a key holds the patient id and the file name). Still treat the output as operational
data and keep it out of tickets and chats.

Variables used in every command below (one project name throughout):

```bash
P=infra                              # Compose project of the stack (the default is the directory name)
BK=/secure/path/outside/the/repo     # backup directory; must not be inside a Docker volume
HELPER=alpine@sha256:ee16d92f96db08d9d2d07da48555a27f3a69d8f0759021dbc601195ed0d2b5bd
# HELPER is any image pinned by digest. This one is the alpine:3.21 digest used in the rehearsal
# (arm64 host). On another host take yours from `docker buildx imagetools inspect alpine:3.21`.
OLD_VOL=${P}_minio_data              # the old MinIO volume: backed up, never run on
PG_VOL=${P}_postgres_data
COPY_VOL=${P}_minio_data_copy        # restored copy: the only volume the legacy MinIO runs on
```

### 1. Stop the stack and back up (read-only)

Stop every container of the old stack so the copies are consistent and no upload happens. Keep the
old `.env` too: rollback needs it. (`xargs -r` means "do nothing when no container runs". It is a
GNU option; the BSD `xargs` of macOS already does nothing on empty input and accepts `-r` as a
no-op, so the line is the same on Linux and macOS.)

```bash
docker ps -q --filter "label=com.docker.compose.project=$P" | xargs -r docker stop
mkdir -p "$BK" && ( umask 077; cp infra/.env "$BK/env.before" )
docker run --rm --network none -v "$OLD_VOL":/src:ro -v "$BK":/out "$HELPER" \
  tar -C /src -cf /out/minio_data.tar .
docker run --rm --network none -v "$PG_VOL":/src:ro -v "$BK":/out "$HELPER" \
  tar -C /src -cf /out/postgres_data.tar .
( cd "$BK" && shasum -a 256 *.tar > SHA256SUMS && chmod a-w *.tar )
```

Also take a logical dump (`pg_dump -Fc`) from a PostgreSQL container started on a restored scratch
copy of `postgres_data.tar` (never on `$PG_VOL`), and keep it in `$BK`.

### 2. Restore the old volume into a copy

```bash
docker volume create "$COPY_VOL"
docker run --rm --network none -v "$COPY_VOL":/dst -v "$BK":/in:ro "$HELPER" \
  tar -C /dst -xpf /in/minio_data.tar
```

### 3. Configure and start the new store (uploads stay blocked)

In `infra/.env`:

- `OBJECT_STORE_ENDPOINT=http://object-store:8333`. A host that ran MinIO has it pointing at
  `minio`, and the backend, the initialiser and the migration all read it. Remove the line to take
  the default.
- New `OBJECT_STORE_ACCESS_KEY` and `OBJECT_STORE_SECRET_KEY` (see "Generate the object-store
  keys"). Keep the old pair as `LEGACY_ACCESS_KEY` and `LEGACY_SECRET_KEY`.
- `AT_REST_ENCRYPTION_KEY` stays: it encrypts field values and is what the old MinIO volume was
  written under. The new store has a key of its own: add `OBJECT_STORE_SSE_KEY` (a new value, see
  "Generate the object-store keys"). Add `LEGACY_KMS_KEY` only if the MinIO volume was written under a
  different key. `MINIO_KMS_SECRET_KEY` is no longer used by the stack.

Start the data services and the backend only. Do not start the reverse proxy yet, so no upload can
reach the new store before verification passes.

```bash
docker compose -p "$P" -f infra/docker-compose.yml up -d --build postgres redis object-store-init backend
```

### 4. Start the legacy store on the copy and migrate

The legacy file lives in `infra/migration/`, so give it the same env file and the names of the
networks and database of the project:

```bash
export OBJECT_STORE_NETWORK=${P}_object-store DATABASE_NETWORK=${P}_medhub
export LEGACY_MINIO_VOLUME="$COPY_VOL"
export MIGRATION_DATABASE_URL='postgresql://<user>:<password>@postgres:5432/medhub'
legacy() { docker compose -p "${P}-legacy" -f infra/migration/compose.minio-legacy.yml --env-file infra/.env "$@"; }
legacy up -d minio-legacy
legacy run --rm migrate; echo "exit=$?"
```

`legacy` is a shell function, so it works in bash and in zsh (a variable holding the command line
does not split into words in zsh). Define it in the same shell session as the later steps.

The pinned MinIO image is arm64 only and cannot be pulled (SOUP-022); the file sets
`pull_policy: never`, so the host needs the cached image. MinIO logs rename errors on the read-only
mount; they concern its housekeeping files.

For each attachment row the script reads the object from MinIO (which decrypts it), compares its
SHA-256 with the recorded checksum, writes it to the new store with `ServerSideEncryption=AES256`,
reads it back and compares again. It prints four counts (copied, already-present-and-matching,
missing-in-source, checksum-mismatch) and lists source objects with no row (orphans, reported only,
never copied). Exit 0: every row is on the new store. Exit 1: an object is missing or mismatched,
or the database has no attachment rows while the source holds objects (usually the wrong
`MIGRATION_DATABASE_URL` or project name). Do not go on after exit 1; fix the cause and run again
(the script can be re-run and copies nothing that is already present and correct).

### 5. Verify

1. Run the `migrate` command again: it must report every row as already present and copy nothing.
2. With the backend running (and still no proxy), log in as the owner of an attachment written
   before the change and download it through `GET /api/v1/attachments/<id>` (for example with
   `docker compose -p "$P" exec backend python` and `urllib`, keeping the session and CSRF cookies).
   The bytes must equal the original and the response must be 200; a stored-checksum mismatch is
   answered with 502 and never served.
3. Search the new store's volume (`${P}_object_store_data`) read-only for a plaintext marker from one
   of the documents. It must find nothing.

### 6. Open the stack and retire the legacy store

```bash
docker compose -p "$P" -f infra/docker-compose.yml up -d
legacy --profile migrate down   # no -v: the volumes stay
```

Uploads are accepted from this point and exist only on the new store. Keep `$OLD_VOL`, `$COPY_VOL`,
the tars, the dump and `env.before` until the owner of the data decides to delete them; nothing in
this procedure deletes them.

### Rollback

`infra/migration/compose.minio-legacy.yml` is for migration only. The application cannot use it,
because it sits on an internal network of its own and the current `infra/docker-compose.yml` has no
MinIO service. To go back to MinIO:

1. Stop the new stack: `docker compose -p "$P" -f infra/docker-compose.yml down` (no `-v`).
2. Check out the last release before CR-002 in a second tree
   (`git worktree add ../medhub-pre-cr002 b1d0b78`; this repository's last commit before CR-002).
3. Put the old `.env` back (`$BK/env.before`, mode 600) for that tree.
4. The original volume `$OLD_VOL` was never run on, so it is the one the old Compose file mounts
   (`minio_data` of project `$P`). If it is lost, restore it first from `$BK/minio_data.tar` with the
   restore command of step 2, naming `$OLD_VOL`.
5. Start that release: `docker compose -p "$P" -f ../medhub-pre-cr002/infra/docker-compose.yml up -d --build`.

Uploads made after step 6 exist only on the new store. They would have rows in PostgreSQL and no
object in MinIO, so their downloads fail. The script copies in one direction only, so there is no
reverse copy. Roll back only before step 6, while uploads are blocked; after that, fix forward.
Rolling back after step 6 is not supported and has not been rehearsed.

## Stopping Services

```bash
docker compose -f infra/docker-compose.yml down
# To also remove volumes (DESTROYS all data):
docker compose -f infra/docker-compose.yml down -v
```
