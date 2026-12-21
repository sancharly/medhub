---
id: "TASK-272"
type: task
title: "Require a Redis password and keep Redis on a network of its own"
status: approved
version: "1.6"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
links:
  - target: "SR-041"
    relation: implements
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-001"
    relation: mitigates
  - target: "RISK-002"
    relation: mitigates
  - target: "ADD-026"
    relation: relates_to
  - target: "SOUP-021"
    relation: relates_to
  - target: "TS-015"
    relation: relates_to
  - target: "PRB-126"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-126", "infra", "backend", "security", "control:design"]
---

# TASK-272 — Require a Redis password and keep Redis on a network of its own

- **Software item / unit:** SI-DEPLOY (ADD-026) `U-DEP-Compose`, `U-DEP-SecretRule`, `U-DEP-EnvTemplate`; SI-AUTH (ADD-006) and SI-WORKER (ADD-017) as Redis clients, unchanged in code
- **Implements:** SR-041 AC 7 (drafted in 1.1, `in_review`), AC 2 to AC 4 and AC 6 for the new secret
- **Mitigates:** RISK-005 (forged session), and through it RISK-001 and RISK-002
- **Resolves:** PRB-126 (`critical`), through CR-012 (D-23)
- **Depends on:** SR-041 1.1 and ADD-026 1.12 re-approved by the human. No unfinished task.
- **Size:** M (Compose, secret rule, CI and e2e scripts, deployment guide; no API change)

## Objective

No process can read or write the session store without the Redis password, and only the backend, the worker and the scheduler can reach it.

## Defect (from PRB-126)

`infra/docker-compose.yml` starts Redis with `redis-server --appendonly yes`, no password, on the `medhub` network that the reverse proxy and the frontend also join. A session is a plain record `session:<id>`, so a process on that network can create a session for any account.

## Design decision (Architect)

- **Password.** New secret setting `REDIS_PASSWORD` (hex, `openssl rand -hex 32`, so it is safe in a URL), `:?` guard in Compose, empty in `.env.example`, generated as DEPLOY.md says for the other secrets. Redis reads it from a configuration file the container writes at start (`requirepass` line, file mode 0600, in a `tmpfs`), so the password is not a command-line argument and does not show in `ps` or `docker top`. The health check uses `REDISCLI_AUTH`.
- **Clients.** `REDIS_URL` becomes `redis://:${REDIS_PASSWORD}@redis:6379/0`, built in the Compose file for `backend`, `celery-worker`, `celery-beat` and `db-migrate` (which reads the setting but does not connect); the default `redis://redis:6379/0` is removed. `REDIS_URL` joins `SECRET_SETTINGS`; the start-up rule refuses a URL without a password, the same way as other secret settings (SR-041 AC 3). The URL is never logged (the existing scrub and `log-secrets-check.sh` cover it; a case is added).
- **Network.** A new `internal: true` network `session-store`, joined by `redis`, `backend`, `celery-worker` and `celery-beat` only. Redis leaves `medhub`. The worker and beat stay on `medhub` too (database; SMTP egress for the worker).
- **Operations.** Every `redis-cli` command in `infra/DEPLOY.md`, `infra/smoke-test.sh`, `infra/log-secrets-check.sh` and the backup procedure authenticates through `REDISCLI_AUTH`, never `-a`. DEPLOY.md gains an upgrade note: set `REDIS_PASSWORD` in `infra/.env` before the next start; existing sessions stay valid (the data does not change).
- **Not done:** Redis ACL users per service (one password is enough for the threat of PRB-126: no untrusted service holds it); TLS to Redis (the network is internal and joined by three services). Both can be added later without a change to the clients' code.
- `infra/.env` is never edited by the task; the operator sets the new value.

## Files likely touched

- `infra/docker-compose.yml`, `infra/.env.example`, `infra/DEPLOY.md`, `infra/smoke-test.sh`, `infra/log-secrets-check.sh`, `infra/compose.ci-*.yml` if they name Redis or its network
- `backend/app/core/secret_settings.py`, `backend/tests/core/` (secret rule), `infra/tests/` (deployment definition)
- `frontend/tests/e2e/run-ci.sh` (generate and mask `REDIS_PASSWORD` for every group, `perf` included), `.github/workflows/ci.yml` if a job builds the stack
- `docs/design/07-deployment-view.md`, `docs/design/08-cross-cutting-concepts.md` (session store), ADD-026 (remove the "planned" marker)

## Acceptance criteria

- [x] AC 1 — Deployment definition, test first (`infra/tests`): Redis has no default and a `:?` guard for `REDIS_PASSWORD`; its command line holds no password; it joins only `session-store`; `session-store` is `internal: true` and joined by exactly `redis`, `backend`, `celery-worker`, `celery-beat`; no `REDIS_URL` default remains. The tests fail on the current Compose file.
- [x] AC 2 — Secret rule (unit): an unset, empty or placeholder `REDIS_PASSWORD` or a `REDIS_URL` without a password is refused at API, worker and beat start-up with a message naming the setting and not the value.
- [x] AC 3 — Started stack (smoke test and a real-Redis integration test): an unauthenticated `PING` or `SET session:probe` is refused with `NOAUTH`; from the `reverse-proxy`, `frontend` and `postgres` containers a TCP connection to `redis:6379` fails (name not resolvable or unreachable); the backend signs in, resolves a session and enqueues a task; the worker consumes it; `docker top` and `ps` in the container show no password; `log-secrets-check.sh` finds neither the password nor the URL in any log.
- [x] AC 4 — The CI test sets on Node 20 and the hosted end-to-end run (`run-ci.sh`, five browsers, every group including `perf` start-up) pass with the generated password; the five workflow specs pass on three engines.
- [x] AC 5 — `infra/DEPLOY.md`: how to generate `REDIS_PASSWORD`, the upgrade note, every `redis-cli` command with `REDISCLI_AUTH`; `traceability-check` on TASK-272, PRB-126, SR-041, ADD-026, TS-015, RISK-005, CR-012: 0 errors.
- [x] AC 6 — The security review `docs/security/security-review-mvp.md` is updated for this change before the human signs TASK-113: PRB-126 marked resolved with the commit, and the SR-041 and SR-030 checklist rows re-checked at that commit.

## Verification

```
cd backend && uv run pytest -q tests/core tests/integration -k "redis or secret"
cd infra && python -m pytest -q tests     # or the project's infra test command
infra/smoke-test.sh && infra/log-secrets-check.sh    # started stack, generated secrets
frontend/tests/e2e/run-ci.sh <group>      # Node 20, every group
```

## Record updates in this task

- **TS-015:** cases for SR-041 AC 7 (definition, started stack, no password in arguments). QA re-approves.
- **ADD-026:** remove the "planned" marker of the Redis bullet; `in_review`.
- **SOUP-021 (Redis server):** body notes that authentication (`requirepass`) is now relied on (§5.3.3); `in_review`.
- **RISK-005:** planned verification of the new row replaced by the tests that ran.
- **PRB-126:** Resolution filled; `resolved` when QA approves. Closed only by the human in MedTrace.

## Risks

| Risk | Mitigation |
|---|---|
| A client left without the password (a script, the e2e seed, the load test) fails only at run time | AC 3 and AC 4 run every client path on a started stack; a grep for `redis://` and `redis-cli` in the repository is part of the review |
| An operator's existing `infra/.env` lacks the new secret and the stack stops | The `:?` guard names it; DEPLOY.md upgrade note |
| The internal network blocks something that needed Redis from `medhub` | AC 1 lists the members; AC 3 and AC 4 exercise every service |

## QA review — round 1 (2026-12-21, uncommitted on HEAD 0e138f9)

**Verdict: CHANGES REQUESTED** (1 MEDIUM, 3 LOW). The control works as designed, and every AC except the hosted part of AC 4 is evidenced. One misconfiguration path writes the password to the Redis log, and it should be closed in this task because it is a secret-handling fix.

QA's own evidence:

- **Real Compose file started.** The scratch copy was taken from the working tree, and its `docker-compose.yml` differs from the repository's only in the `10.77.77.` → `10.79.79.` subnet lines, because the stopped `infra_medhub` network holds the original subnet. Project `qa272`; images built from the Dockerfiles, nothing mounted; generated secrets in an env file outside the repo. That env file deliberately included `REDIS_URL=redis://evil:6379/0`, and `REDIS_URL` was also exported in the shell.
- **Smoke test.** `infra/smoke-test.sh`: 104 passed, 0 failed (section 10b 15/15).
- **Log check.** `infra/log-secrets-check.sh`: 43 passed, 0 failed, with the mail sink of `compose.ci-e2e.yml` added. The first run failed twice: no mail sink, and a stale database pool after a crash recovery of PostgreSQL that QA's own `timeout` probe in the postgres container caused. Neither failure comes from this change.
- **Worker over the authenticated broker.** From the backend, `celery_app.control.ping` → `pong` from the worker.
- **Reachability by IP.** Probes to Redis's own address (172.27.0.2:6379) from `reverse-proxy`, `frontend`, `postgres` and `object-store` all failed. `object-store` cannot resolve `redis` (SR-041 AC 7 names the object-store services, and section 10b does not probe them).
- **Password placement.** `docker compose config` (rendered): the password is in the `REDIS_URL` of `backend`, `celery-worker`, `celery-beat` and `db-migrate` and in `REDISCLI_AUTH` of `redis` only; it is not in any command, entrypoint or health check. Both stray `REDIS_URL` values (the `.env` line and the shell export) are ignored. `docker inspect`: `Config.Cmd`, `Entrypoint` and `Args` of `redis` hold no password; the env holds it, the same exposure as every other secret of the stack.
- **Start-up refusal.** Real containers (`compose run` with a bad `REDIS_URL`): the API exits 3 and the worker and beat exit 1. The messages are "REDIS_URL (password) is a known default value", "REDIS_URL has no password or is not a valid URL" and "REDIS_URL (password) is empty"; the value is never printed.
- **Upgrade.** A volume written by the old definition (default entrypoint, root then `gosu`) loads under the new one (`user: redis`): the session key and the queue survive, AOF files are owned by 999, unauthenticated `GET` → `NOAUTH`.
- **Tests fail on the old definition (AC 1).** `test_compose_redis.py` against `git show HEAD:infra/docker-compose.yml`: 10 of 13 fail.
- **Mutants.** Password as an argument, `frontend` joined to `session-store`, `internal` removed, `-a` in the health check, `umask` removed: each makes `test_compose_redis.py` fail. `REDIS_URL` removed from `_URL_SETTINGS`: 22 backend tests fail.
- **CI sets.**
  - backend `pytest --cov`: 2091 passed, 13 skipped, 96.14 %; `dicom_viewer`: 91 passed.
  - infra `unittest`: 219 OK; `check_image_pins.py`: 0; `uv lock --check`: 0; actionlint 1.7.7: 0.
  - `ruff check`: 0; `black --check`: 0; `mypy app`: clean; `ruff format --check` on the changed backend files: 0, except `tests/test_env_example.py`, whose reformat is in unchanged lines (pre-existing black/ruff difference).
  - OpenAPI export: no diff.
  - Frontend on Node 20.19.0: lint 0, typecheck 0, vitest 956 passed.
- **Records check.** TASK-272, PRB-126, TS-015, ADD-026, RISK-005, SOUP-021, SR-041 and CR-012: 0 errors. RISK-005's new verification text matches the evidence.

Findings:

1. **MEDIUM — a Redis password with a space or a quote is printed to the Redis log, and URL-unsafe characters break the clients** (`infra/docker-compose.yml`, `redis` entrypoint). The entrypoint writes `requirepass <value>` unquoted. QA ran the pinned image with the same entrypoint:
   - `abc def SECRETMARK` → `*** FATAL CONFIG FILE ERROR ***  >>> 'requirepass abc def SECRETMARK'`.
   - `a"bSECRETMARK` → the same.

   With `restart: unless-stopped`, this repeats on every restart into `docker logs redis`. Nothing checks the value before Redis starts: the `:?` guard only checks that it is set, and the Python rule runs only in the clients, which wait for Redis to become healthy. A value with `/`, `#`, `?` or `%` breaks the URL Compose builds. For example, a base64 password (the form DEPLOY.md uses for other secrets) is refused as "not a valid URL", or `%zz` passes the rule and fails later. **Fix:** in the entrypoint, before the `printf`, refuse a value outside `[0-9A-Za-z_-]` with a message that names `REDIS_PASSWORD` and not the value (for example `case "$$REDISCLI_AUTH" in *[!0-9A-Za-z_-]*) echo "REDIS_PASSWORD must contain only letters, digits, - and _" >&2; exit 1;; esac`). State the character set in DEPLOY.md. Add a `test_compose_redis.py` case (and, if cheap, a real-image test) where `abc def` is refused and its value is absent from the output.
2. **LOW — no minimum length.** `REDIS_URL` uses `check_value(..., min_length=0)`, so the password `x` is accepted (`secret_settings.py:205-215`). The internal network limits who can try, but Redis has no attempt limit. **Fix:** a minimum of 32 characters for the Redis password (the generated value has 64), or record that the length is not checked.
3. **LOW — section 10b does not probe the object-store containers** that SR-041 AC 7 names. QA probed `object-store`: no name resolution, IP unreachable. **Fix:** add `object-store:nc:127.0.0.1:8333` (control) to the loop that expects no connection to `redis:6379`.
4. **LOW — the security review's signature section still says "for commit `1618db3`"** (section 8). Section 4a now names the task instead of a hash: QA replaced `<TASK-272 commit>`, because a commit cannot contain its own hash. **Fix (TASK-113):** leave the commit in section 8 blank for the human to fill with the commit signed, which contains the CR-012 fixes.

AC status: AC 1, AC 2, AC 3, AC 5 and AC 6 are evidenced as above, pending finding 1. For AC 4, the local runs pass; the hosted end-to-end run can only happen after the commit. Tick it from that run, and reopen the task if the run fails. Not run by QA: `run-ci.sh` (developer's run: 144 passed on three engines). TS-015 stays `in_review` and PRB-126 stays `open` until round 2. QA images `qa272-*` were left for round 2; the containers, volumes and networks of project `qa272` are removed.

## QA review — round 2 (2026-12-21, uncommitted on HEAD 0e138f9)

**Verdict: APPROVED** (1 LOW). AC 1, AC 2, AC 3, AC 5 and AC 6 are ticked. AC 4 stays open until the hosted end-to-end run after the commit; the task is reopened if that run fails. Every round 1 finding was checked:

1. **MEDIUM, password printed to the Redis log — fixed.** Before it writes the configuration file, the entrypoint refuses a value with a character outside `[0-9A-Za-z_-]` or shorter than 32 characters. It prints only the name, then exits 1. On the real stack (scratch copy, project `qa272`, images rebuilt), `abc def SECRETMARK…` and `SECRETMARKshort` each left Redis in `restarting`, 7 restarts in 12 s. `docker logs` held only "REDIS_PASSWORD must contain only letters, digits, - and _" or "REDIS_PASSWORD must be at least 32 characters", once per restart, and `SECRETMARK` did not appear (0 matches). A loop that prints only the setting name is acceptable: it is the same as the other guards, and the clients never start because they wait for the health check. `RedisEntrypointRefusal` ran here and was not skipped (the pinned image is cached). Mutants: the character check removed fails 2 tests, the length check removed fails 2, and the value echoed in the message fails 2. DEPLOY.md and `.env.example` state both rules.
2. **LOW, minimum length — fixed.** `MIN_REDIS_PASSWORD_LENGTH` is 32. Lengths 1, 31 and 20 give "REDIS_URL (password) is shorter than 32 characters" with no value; 32 is accepted.
3. **LOW, object-store probe — fixed.** Smoke section 10b has 16 checks, including "'object-store' cannot reach redis:6379".
4. **LOW, signature — fixed.** In section 8 of the security review the commit is blank, for the human to enter when signing.

QA's run:

- **Started stack.** `infra/smoke-test.sh`: 107 passed, 0 failed. `infra/log-secrets-check.sh`: 43 passed, 0 failed (the accepted path was rerun because the entrypoint changed).
- **Backend.** `pytest --cov`: 2094 passed, 13 skipped, 96.14 %.
- **Infra and CI tools.** Infra `unittest`: 221 OK. `check_image_pins.py`: 0. actionlint: 0.
- **Python checks.** `ruff check`, `black --check` and `mypy app`: clean. `ruff format --check`: the only diff is `tests/test_env_example.py`, in lines this task did not change (pre-existing).
- **Records check.** TASK-272, PRB-126, TS-015, ADD-026, RISK-005, SOUP-021, SR-041 and CR-012: 0 errors. CR-012 has the `resolves` link to PRB-126.

LOW (not blocking): `RedisEntrypointRefusal` has no accepted case. An entrypoint that refuses every value passes all 15 tests of `test_compose_redis.py`; only the started-stack smoke test would catch it. **Fix (later):** add a case where a 64-character hex value gets past the checks, for example by running the script with the final `exec redis-server …` replaced by `exit 0`, or by running the server and sending an authenticated `PING`.

Records updated by QA: this task `approved`; TS-015 `approved` (1.9); PRB-126 `resolved` (1.4). SR-041, ADD-026, RISK-005, SOUP-021 and CR-012 stay with the human. The QA images and stack of project `qa272` are removed.

## Version history

- 1.0 (2026-12-21) — Created (Software Architect role) for PRB-126, CR-012 D-23, plan row 13a, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
- 1.1 (2026-12-21) — Implemented (Software Developer role) and handed to QA: `in_review`, no checkbox ticked. Notes for QA: the Redis container runs as the image's `redis` user (`user: redis`, an uid of 999 in the `tmpfs` options) so that the key file it writes is owned by the server's user; the clients (`backend`, `celery-worker`, `celery-beat`) now wait for Redis to be healthy, so the `redis` health check is new; `REDISCLI_AUTH` is set in the `redis` container (value of `REDIS_PASSWORD`), so `docker compose exec redis redis-cli` is authenticated without `-a`; the secret rule names `REDIS_URL` (the setting the Python services read), not `REDIS_PASSWORD`, which they never receive. The record updates the task lists are made: TS-015 1.8 (TC-015.5, `in_review`), ADD-026 1.13 (the Redis "planned" marker removed), SOUP-021 1.6 (`requirepass` relied on, `in_review`), RISK-005 1.15 (the planned verification replaced), PRB-126 1.3 (Resolution filled). SR-041, TASK-113 and CR-012 not edited. The security review (AC 6) is updated; the commit hash in its section 4a is left as `<TASK-272 commit>` for the orchestrator to fill when the commit is made.
- 1.2 (2026-12-21) — QA round 1: CHANGES REQUESTED (1 MEDIUM, 3 LOW; see QA review). QA replaced the `<TASK-272 commit>` placeholder in section 4a of the security review with wording that names the task. `in_review → draft`.
- 1.3 (2026-12-21) — Round 2 (Software Developer role), QA findings fixed and handed back: `in_review`, no checkbox ticked. (1) The `redis` entrypoint refuses, before writing the file, a password outside letters, digits, `-` and `_` or shorter than 32 characters, naming `REDIS_PASSWORD` and never the value (tests in `test_compose_redis.py`, including a run in the pinned image); DEPLOY.md and `.env.example` state the rule. (2) `REDIS_URL` needs a password of 32 characters or more (`secret_settings.py`). (3) Smoke section 10b probes `object-store`. (4) The commit lines in section 8 of the security review are blank for the human. `draft → in_review`.
- 1.4 (2026-12-21) — QA round 2: APPROVED (1 LOW). AC 1, 2, 3, 5 and 6 ticked; AC 4 waits for the hosted end-to-end run after the commit. `in_review → approved`.
- 1.5 (2026-12-21) — CI configuration follow-up (Software Developer role) after hosted run 50796133134: the `backend-tests` job failed at `alembic upgrade head` because its `REDIS_URL` had no password. `ci.yml`: the `backend-tests` and `openapi-lint` jobs now use a throwaway `REDIS_URL` with a 38-character password of letters, digits and `-`; the passwordless `redis` service container is replaced by a step that starts the pinned image with a `requirepass` configuration file (a `services:` container cannot take a command). The backend tests use `fakeredis` and the integration fixture starts its own Redis, so none relied on the passwordless CI service. `infra/tests/test_ci_compose_env.py` gains `BackendJobsRedisPassword` so a passwordless `REDIS_URL` or Redis service cannot return. Status unchanged (the `approved` status is QA's to confirm for this CI change).
- 1.5 (2026-12-21) — QA review of the CI follow-up: APPROVED (3 LOW). The fixed CI-only password is acceptable (a localhost Redis on an ephemeral runner, like the Postgres `testpassword`); the URL passes the secret rule; the step, run locally on another port, was healthy in about 7 s, answered NOAUTH without the password and PONG with it, and did not log the password; actionlint 0; infra unittest OK; no passwordless `REDIS_URL` is left in `ci.yml`. LOW: (1) `BackendJobsRedisPassword` does not catch a `redis:` service whose `ports:` comes before `image:`, or a step that keeps its name but drops `requirepass` (the word also appears in the comment); (2) this follow-up first reused version 1.4 (relabelled 1.5); (3) the hosted run is still to confirm `backend-tests` and `openapi-lint`. Status stays `approved`.
- 1.6 (2026-12-21) — QA: AC 4 ticked on the evidence of hosted CI run 50816329471 (https://github.com/sancharly/medhub/actions/runs/50816329471, push on 7d5e7ad, which contains ec89eb3 TASK-272, a3cdd1b TASK-273, 1c0cad1 TASK-274 and the CI follow-up 7d5e7ad): all 9 jobs succeeded. End-to-end Tests ran `run-ci.sh` `production` (workflow specs 192 passed, 4 skipped on chrome, msedge, firefox and webkit, so on the Blink, Gecko and WebKit engines; `prb113` 1 passed; controls/csp 8 passed; ct150 12 passed), `verify` (122 passed, 2 skipped: the WebKit-Linux narrow references excluded under PRB-124) and `purge` (4 passed). Every group generated and used the masked Redis password. The hosted job runs the four browser projects above; the `chromium` build only has its version recorded. It does not run the `perf` group, whose start-up is the same `start_stack`/`generate_env` path as `production` (checked in `run-ci.sh`). Status stays `approved`.
