---
id: "TASK-272"
type: task
title: "Require a Redis password and keep Redis on a network of its own"
status: in_review
version: "1.0"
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

- [ ] AC 1 — Deployment definition, test first (`infra/tests`): Redis has no default and a `:?` guard for `REDIS_PASSWORD`; its command line holds no password; it joins only `session-store`; `session-store` is `internal: true` and joined by exactly `redis`, `backend`, `celery-worker`, `celery-beat`; no `REDIS_URL` default remains. The tests fail on the current Compose file.
- [ ] AC 2 — Secret rule (unit): an unset, empty or placeholder `REDIS_PASSWORD` or a `REDIS_URL` without a password is refused at API, worker and beat start-up with a message naming the setting and not the value.
- [ ] AC 3 — Started stack (smoke test and a real-Redis integration test): an unauthenticated `PING` or `SET session:probe` is refused with `NOAUTH`; from the `reverse-proxy`, `frontend` and `postgres` containers a TCP connection to `redis:6379` fails (name not resolvable or unreachable); the backend signs in, resolves a session and enqueues a task; the worker consumes it; `docker top` and `ps` in the container show no password; `log-secrets-check.sh` finds neither the password nor the URL in any log.
- [ ] AC 4 — The CI test sets on Node 20 and the hosted end-to-end run (`run-ci.sh`, five browsers, every group including `perf` start-up) pass with the generated password; the five workflow specs pass on three engines.
- [ ] AC 5 — `infra/DEPLOY.md`: how to generate `REDIS_PASSWORD`, the upgrade note, every `redis-cli` command with `REDISCLI_AUTH`; `traceability-check` on TASK-272, PRB-126, SR-041, ADD-026, TS-015, RISK-005, CR-012: 0 errors.
- [ ] AC 6 — The security review `docs/security/security-review-mvp.md` is updated for this change before the human signs TASK-113: PRB-126 marked resolved with the commit, and the SR-041 and SR-030 checklist rows re-checked at that commit.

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

## Version history

- 1.0 (2026-12-21) — Created (Software Architect role) for PRB-126, CR-012 D-23, plan row 13a, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
