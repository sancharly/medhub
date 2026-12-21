---
id: "PRB-134"
type: problem-report
title: "POST /auth/login has no per-client rate limit, so password spraying and Argon2id load are unbounded"
status: resolved
version: "1.5"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
criticality: major
links:
  - target: "SR-031"
    relation: relates_to
  - target: "SR-029"
    relation: relates_to
  - target: "SR-042"
    relation: relates_to
  - target: "NFR-007"
    relation: relates_to
  - target: "RISK-005"
    relation: relates_to
  - target: "RISK-007"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
tags: ["security", "found-in:TASK-113", "github:sancharly/medhub#30"]
---

# PRB-134 — POST /auth/login has no per-client rate limit, so password spraying and Argon2id load are unbounded

## Observed

Retrospective security review of 2026-12-21 (TASK-113). `POST /auth/login` has no per-client rate limit. The lockout counts failures per account (`backend/app/auth/lockout.py`), so an attacker who tries one password against many accounts is never locked out, and a client can send attempts without bound. Every attempt of an unauthenticated caller runs one Argon2id verification, also for an unknown address (`backend/app/auth/login.py:80-96`, the dummy hash that keeps the response time equal). `docs/design/11-risks-and-technical-debt.md:43` and ADR-0016 list login rate limiting as still open; no open PRB tracks it (PRB-058 is resolved). SR-042 gives the per-client address rule and the anonymized-data endpoint uses it; the login endpoint does not.

## Impact

Password spraying across accounts is unbounded, so a weak password on any account can be found. Each attempt costs one Argon2id hash, so a client can also keep the API workers busy (availability, RISK-007). The 30-minute lockout of a targeted account is itself a lever for locking a clinician out.

## Investigation

Mechanism: the per-client counter of SR-042 AC 4 was built for the retrieval endpoint only and not applied to login. Not fixed here. Direction: the same per-client counter on `POST /auth/login` using the originating address, with a limit above normal use and the response unchanged.

## Safety evaluation

Affects account takeover (RISK-005, then RISK-001 and RISK-002 through the stolen session) and availability (RISK-007). Strong passwords (SR-025) and the per-account lockout lower the probability. Proposed `major`: the control is absent, listed as open in the design, and is the usual first defence against spraying. Not `critical`: it needs a weak password to succeed and nothing in the code skips authentication. No released version is in use, so no notification applies. The criticality is proposed by the reviewer; the human sets it.

## Resolution

Fixed in TASK-274 (CR-012 D-23), in the commit of that task. `POST /auth/login` now counts failed sign-in attempts per originating client address (the address rule of SR-042 AC 1 to AC 3) in Redis, `rate:login_failed:<address>`: 20 failures in a fixed 900-second window that starts at the first failure. `LoginRateLimit.reserve` runs first in `login` (`backend/app/auth/login_rate_limit.py`) and counts the attempt before it is evaluated, so attempts in flight at the same time cannot get past the limit: past 20 it answers 429 `rate-limited` with `Retry-After` before any account lookup, password hash or lockout update, with the same body for an existing, a locked and an unknown account; an evaluated failure (wrong password, unknown address, locked or inactive account) stays counted and a success takes its count back. The first refusal of an address in a window writes one `LOGIN_RATE_LIMITED` FAILURE audit row (address only; later refusals write none). The counting step is shared with the retrieval limit (`backend/app/core/rate_limit.py`), whose limit and tests are unchanged. The login page shows the 429 message and keeps the e-mail.

Verification: `backend/tests/auth/test_login_rate_limit.py` (17 tests, real Redis with a password and real PostgreSQL, among them 19 failures then 20 concurrent attempts evaluate exactly one; negative controls fail the named tests), `LoginPage.test.tsx` (429 case), the full backend suite (2119 passed, coverage 96.5 %), `infra/smoke-test.sh` section 16 on a started stack through the reverse proxy (20 failed sign-ins 401, the 21st 429, a second client address still evaluated), and the e2e workflow specs on chromium, firefox and webkit (144 passed, 3 skipped as before) with the `prb113` project (1 passed). TS-016 TC-016.6 to TC-016.9. The security review `docs/security/security-review-mvp.md` section 4c records the change. QA sets the status to `resolved`; the human closes it in MedTrace.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3 (QA round 1). `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `major` by the human (CR-012 D-23). `open`.
- 1.2 (2026-12-21) — TASK-274 (CR-012 D-23, software-developer role): Resolution written. Still `open`: QA sets `resolved` when it approves TASK-274.
- 1.3 (2026-12-21) — TASK-274 QA round 1: Resolution updated (the attempt is counted before it is evaluated). Still `open`.
- 1.4 (2026-12-21) — QA approved TASK-274 (round 2): `open → resolved`. The human closes it in MedTrace.
- 1.5 (2026-12-21) — Test count in the Resolution corrected to 2119 passed (QA round 2 LOW 3). `resolved`.
