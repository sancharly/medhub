---
id: "PRB-134"
type: problem-report
title: "POST /auth/login has no per-client rate limit, so password spraying and Argon2id load are unbounded"
status: open
version: "1.1"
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

Not fixed. Found by the retrospective security review `docs/security/security-review-mvp.md`, which does not change code.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3 (QA round 1). `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `major` by the human (CR-012 D-23). `open`.
