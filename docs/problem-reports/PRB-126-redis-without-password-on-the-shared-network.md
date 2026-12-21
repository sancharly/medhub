---
id: "PRB-126"
type: problem-report
title: "Redis has no password and is reachable from every container on the medhub network"
status: resolved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
criticality: critical
links:
  - target: "SR-002"
    relation: relates_to
  - target: "SR-029"
    relation: relates_to
  - target: "SR-030"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "RISK-001"
    relation: relates_to
  - target: "RISK-005"
    relation: relates_to
  - target: "RISK-002"
    relation: relates_to
  - target: "PRB-043"
    relation: relates_to
  - target: "PRB-074"
    relation: relates_to
tags: ["security", "found-in:TASK-113", "github:sancharly/medhub#30"]
---

# PRB-126 — Redis has no password and is reachable from every container on the medhub network

## Observed

Retrospective security review of 2026-12-21 (TASK-113, commit 1618db3). `infra/docker-compose.yml:211-221` starts Redis with `redis-server --appendonly yes`: no `requirepass`, no ACL user. The service is on the `medhub` network, which the reverse proxy and the frontend also join. Probe with the pinned image `redis:7.4.12-bookworm` started with the same command on a throwaway network: from a second container, `SET session:probe` returned `OK` and `KEYS session:*` listed the key.

## Impact

Redis holds the session records (SR-030), the lockout counters (SR-029) and the Celery broker queue. A session is a plain JSON record `session:<id>` (`backend/app/auth/session.py`, `resolve` at 167-215) and the CSRF check only compares the cookie with the header (`core/security_middleware.py:93-114`). So a process on the `medhub` network can write a session for any active account and act as it. Account ids are readable from the existing `account_sessions:*` keys. As a doctor it can create clinical entries and grant consent; as a system administrator it can erase accounts. It can also delete sessions, reset lockout counters, and read or inject queued tasks (the credential arguments are encrypted since TASK-251, the task names and ids are not). Nothing is published to the host and the network is not reachable from outside, so an attacker needs a foothold inside the Docker network first.

## Investigation

Mechanism: the compose definition never sets a Redis password, and the backend and worker settings carry no Redis credential (`core/config.py`). Not fixed here. Direction for the human: `requirepass` (a required secret like the others, with the `:?` guard and a `secret_settings` rule), the password in the Redis URL of the backend and the worker, and a network that only the backend, the worker and Redis share.

## Safety evaluation

This affects data integrity and clinical decisions, not only confidentiality. A forged doctor session can write clinical entries, attribute them to a real doctor and patient (RISK-002, clinical information attributed to the wrong patient or author) and grant consent, so an unauthorized disclosure follows (RISK-001); the harm named in RISK-005 is "falsified clinical records". The audit log would show the forged actor, so RISK-006 is also weakened.

Comparison. PRB-043 (the object store reachable on the internal network, no host port) had the same reachability ("needs a foothold on the internal network") and the human rated it `critical` on 2026-10-22. PRB-074 (credentials and e-mail in Celery task arguments in Redis) was rated `major`; it was a disclosure through the same Redis, whereas this finding is a write path to every account. On that precedent the reviewer proposes `critical`. `major` is the option if the human judges that the probability stays remote because nothing is published and no component is known to be exposed. The human decides.

An open `critical` PRB blocks the release gate of `iec62304-sdlc` until it is closed or rejected. No released version is in use, so no notification applies. The criticality is proposed by the reviewer.

## Resolution

Fixed in CR-012 by TASK-272 (D-23), approved by QA on 2026-12-21 (round 2); `resolved`. The human closes it in MedTrace after the release.

- Redis requires the new secret setting `REDIS_PASSWORD` (`openssl rand -hex 32`, a `:?` guard in `infra/docker-compose.yml`, empty in `infra/.env.example`). The `redis` container writes a configuration file with the `requirepass` line into a `tmpfs` (mode 0600) and starts the server from it, so the password is in no command line, `ps` or `docker top`; the health check and `docker compose exec redis redis-cli` authenticate through `REDISCLI_AUTH`.
- `backend`, `celery-worker`, `celery-beat` and `db-migrate` get a `REDIS_URL` that carries the password, built in the Compose file; the default URL is removed. `REDIS_URL` joined `SECRET_SETTINGS` (`backend/app/core/secret_settings.py`): the API, the worker and beat refuse a URL without a real password at start-up, naming the setting and never the value.
- Redis left the `medhub` network for a new `internal: true` network `session-store`, joined by `redis`, `backend`, `celery-worker` and `celery-beat` only.
- Verification (TS-015 TC-015.5): `infra/tests/test_compose_redis.py` and the secret-rule tests (written first and failing on the old definition), a real-Redis integration test (`-NOAUTH`), and a started stack with generated secrets: `PING` and `SET session:probe` refused with `NOAUTH`; no name resolution from `reverse-proxy`, `frontend` and `postgres`; the password in no process argument or log (`infra/smoke-test.sh` section 10b, `infra/log-secrets-check.sh`). The same probe that succeeded on the old definition (a `SET` from a second container) now fails.
- Upgrade: an existing `infra/.env` must gain `REDIS_PASSWORD` before the next start (`infra/DEPLOY.md`). Security review `docs/security/security-review-mvp.md`, section 4a, records the update.
- Not done, by design: an ACL user per service and TLS to Redis.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3. `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `critical` by the human (CR-012 D-23). `open`.
- 1.2 (2026-12-21) — Wording (TASK-113 QA LOW): the release gate is blocked until the PRB is closed or rejected, not resolved. To be fixed in CR-012 (D-23). `open`.
- 1.3 (2026-12-21) — TASK-272: Resolution filled (fix described, verification named). Status stays `open` until QA approves TASK-272. Criticality unchanged.
- 1.4 (2026-12-21) — QA approved TASK-272 (round 2): `open → resolved`. Criticality unchanged (`critical`); it blocks the release gate until it is closed.
