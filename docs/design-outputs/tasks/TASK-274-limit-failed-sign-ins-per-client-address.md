---
id: "TASK-274"
type: task
title: "Limit failed sign-in attempts per originating client address"
status: in_review
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
links:
  - target: "SR-042"
    relation: implements
  - target: "SR-029"
    relation: relates_to
  - target: "SR-023"
    relation: relates_to
  - target: "RISK-005"
    relation: mitigates
  - target: "RISK-007"
    relation: mitigates
  - target: "ADD-006"
    relation: relates_to
  - target: "TS-016"
    relation: relates_to
  - target: "PRB-134"
    relation: relates_to
  - target: "TASK-272"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-134", "backend", "frontend", "security", "control:protective"]
---

# TASK-274 — Limit failed sign-in attempts per originating client address

- **Software item / unit:** SI-AUTH (ADD-006) new `U-AUTH-LoginRateLimit`, `U-AUTH-Login`; SI-AUDIT (ADD-013) new action `LOGIN_RATE_LIMITED`; web app SI-FE-AUTH (ADD-019) `LoginPage`
- **Implements:** SR-042 AC 6, AC 7 (drafted in 1.1, `in_review`); AC 1 to AC 3, AC 5 reused
- **Unchanged and re-verified:** SR-029 AC 1 to AC 6 (per-account lockout), SR-002 (generic failure)
- **Mitigates:** RISK-005 (password spraying), RISK-007 (Argon2id load)
- **Resolves:** PRB-134 (`major`), through CR-012 (D-23)
- **Depends on:** SR-042 1.1 and ADD-006 1.6 re-approved by the human (the limit, 20 failures per 900 s, is the architect's proposal in SR-042 AC 6); TASK-272 (the started-stack checks run against the password-protected Redis).
- **Size:** M

## Objective

One client cannot try passwords against many accounts without bound, and cannot keep the API busy with password hashing.

## Defect (from PRB-134)

`POST /auth/login` has no per-client limit. The lockout counts per account, so one password tried against many accounts is never stopped, and each attempt runs one Argon2id verification (also for an unknown address, to keep timing equal).

## Design decision (Architect)

- **Counter.** `rate:login_failed:<address>` in Redis, keyed on the originating client address of SR-042 AC 1 to AC 3 (`client_address(request)`), incremented with `EXPIRE NX 900` in one `MULTI`/`EXEC`, as `_check_rate_limit` of the retrieval route does. The shared part (increment-and-expire on a key) moves to one helper used by both routes; each keeps its own key and numbers.
- **Order in `login`.** Read the counter first. At 20 or more: answer 429 `rate-limited` ("Too many failed sign-in attempts from this network. Try again later."), with `Retry-After` set to the key's remaining TTL, before any account lookup, password hash or lockout update, and identical for every account name. Otherwise evaluate as today; on a failed attempt (wrong password, unknown address, locked or inactive account: every outcome SR-029 treats as a failure) increment the counter; on success do not. A request with no originating address is refused, as for the retrieval route.
- **Audit.** The first refusal of an address in a window writes one `LOGIN_RATE_LIMITED` FAILURE row on the independent path (ADR-0016) with the address, no actor and no attempted username: `SET rate:login_refused:<address> 1 NX EX <ttl of the counter>` decides whether to write. Later refusals in the window write nothing (SR-042 AC 7). Evaluated attempts keep their SR-029 and SR-023 rows.
- **Numbers.** 20 failures per 900 s: above what one clinic behind one address produces (each account locks at 5), bounds spraying to 80 tries per address per hour. Both are constants beside the retrieval ones, not settings: no requirement asks for them to vary, and the e2e specs make fewer than 20 failed sign-ins per stack.
- **Web app.** `LoginPage` shows the 429 detail as an error, the same way it shows the 503 of a busy session cap, and keeps the e-mail field.
- **Alternatives:** counting every attempt (rejected: a clinic's normal sign-ins at the start of a shift would use up the limit); a CAPTCHA (rejected: a new third-party service and an accessibility cost); a limit in nginx `limit_req` (rejected: it cannot tell a failure from a success and would count per proxy-seen address before SR-042's rule).

## Files likely touched

- `backend/app/api/routers/auth.py`, `backend/app/api/routers/anonymized_data.py` (shared helper), a small module for the helper (e.g. `backend/app/core/rate_limit.py`), `backend/app/audit/actions.py`
- `backend/tests/auth/test_login_rate_limit.py` (new, real Redis), `backend/tests/api/test_auth_router.py`, `backend/tests/api/test_anonymized_retrieve.py` (unchanged behaviour)
- `frontend/src/auth/LoginPage.tsx`, `LoginPage.test.tsx`
- `infra/smoke-test.sh` (started-stack check through the proxy), `docs/design/08-cross-cutting-concepts.md`, `docs/design/11-risks-and-technical-debt.md` (login rate limiting no longer open), `docs/design/12-interfaces.md` (429 on `POST /auth/login`)

## Acceptance criteria

- [ ] AC 1 — Test first (real Redis, ASGI app): 20 failed attempts from one address against 20 different accounts, then the 21st attempt with a valid password is 429 and no password hash is computed (the hasher spy is not called) and no lockout counter changes; the same 21st attempt from a second address through the same trusted proxy is evaluated and succeeds (SR-042 AC 5); a success does not count (19 failures, a success, then a failure is still evaluated); after the window the address is evaluated again; the 429 body is the same for an existing, a locked and an unknown account. The tests fail before the change.
- [ ] AC 2 — Audit (real PostgreSQL): the first refusal of a window writes exactly one `LOGIN_RATE_LIMITED` FAILURE row with the address and no actor or username; 50 further refusals write none; evaluated failures keep their `LOGIN_FAILURE` and lockout rows; the retrieval route's limit and tests are unchanged.
- [ ] AC 3 — Web: on a 429 the login page shows the message and keeps the e-mail; `LoginPage.test.tsx` covers it; the login workflow spec passes on three engines.
- [ ] AC 4 — Started stack (`smoke-test.sh`, through the reverse proxy): 21 failed sign-ins from the test client end in 429; a sign-in sent through the proxy from a second client address (a throwaway container on the `medhub` network, whose address the proxy forwards) is still evaluated.
- [ ] AC 5 — The CI test sets on Node 20, the hosted end-to-end run and the five workflow specs on three engines pass (no spec reaches 20 failures on one stack); `traceability-check` on TASK-274, PRB-134, SR-042, ADD-006, TS-016, RISK-005, CR-012: 0 errors.
- [ ] AC 6 — The security review `docs/security/security-review-mvp.md` is updated for this change before the human signs TASK-113: PRB-134 marked resolved with the commit, the SR-029, SR-042 and SR-002 rows re-checked.

## Verification

```
cd backend && uv run pytest -q tests/auth tests/api/test_auth_router.py tests/api/test_anonymized_retrieve.py tests/audit
cd frontend && npm run lint && npm run typecheck && npx vitest run src/auth
infra/smoke-test.sh                       # started stack
frontend/tests/e2e/run-ci.sh <group>      # Node 20
```

## Record updates in this task

- **TS-016:** cases for SR-042 AC 6 and AC 7 (title gains "and sign-in"). **TS-001:** the lockout cases still pass with the limit in place. QA re-approves.
- **ADD-006:** remove the "planned" marker of `U-AUTH-LoginRateLimit`; **ADD-013:** nothing (the action set is in arc42 §8.4, updated here). `in_review`.
- **RISK-005:** planned verification of the new row replaced by the tests that ran.
- **PRB-134:** Resolution filled; `resolved` when QA approves.

## Risks

| Risk | Mitigation |
|---|---|
| A clinic behind one public address is locked out by an attacker sharing that address | 15 minutes at most; successes do not count; recorded in RISK-005 "Risks introduced by controls"; the human approves the numbers in SR-042 |
| The load test or the e2e seed signs in many accounts from one address | Successes do not count; AC 5 runs the e2e groups; TASK-112's `perf` group seeds with valid passwords |
| A wrong trusted-proxy setting puts every user in one bucket | SR-042 AC 3 and its started-stack test (TS-016) already guard it; AC 4 adds the second-address check |

## Version history

- 1.0 (2026-12-21) — Created (Software Architect role) for PRB-134, CR-012 D-23, plan row 13c, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
