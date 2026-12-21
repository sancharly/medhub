---
id: "TASK-274"
type: task
title: "Limit failed sign-in attempts per originating client address"
status: approved
version: "1.6"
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
- **Order in `login`.** Reserve first: count the attempt (`count_attempt`, window fixed by `EXPIRE NX`) before any account lookup, password hash or lockout update. Past 20 in the window: answer 429 `rate-limited` ("Too many failed sign-in attempts from this network. Try again later."), with `Retry-After` set to the key's remaining TTL, identical for every account name. Otherwise evaluate as today; on success, or on a 503 busy session cap, release the reserved count (decrement, delete at 0), so the counter holds failures plus attempts in flight; every outcome SR-029 treats as a failure, and a server error, stays counted. A request with no originating address is refused, as for the retrieval route. (Round-2 order, QA round 1 finding; as in ADD-006 1.8.)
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

- [x] AC 1 — Test first (real Redis, ASGI app): 20 failed attempts from one address against 20 different accounts, then the 21st attempt with a valid password is 429 and no password hash is computed (the hasher spy is not called) and no lockout counter changes; the same 21st attempt from a second address through the same trusted proxy is evaluated and succeeds (SR-042 AC 5); a success does not count (19 failures, a success, then a failure is still evaluated); after the window the address is evaluated again; the 429 body is the same for an existing, a locked and an unknown account. The tests fail before the change.
- [x] AC 2 — Audit (real PostgreSQL): the first refusal of a window writes exactly one `LOGIN_RATE_LIMITED` FAILURE row with the address and no actor or username; 50 further refusals write none; evaluated failures keep their `LOGIN_FAILURE` and lockout rows; the retrieval route's limit and tests are unchanged.
- [x] AC 3 — Web: on a 429 the login page shows the message and keeps the e-mail; `LoginPage.test.tsx` covers it; the login workflow spec passes on three engines.
- [x] AC 4 — Started stack (`smoke-test.sh`, through the reverse proxy): 21 failed sign-ins from the test client end in 429; a sign-in sent through the proxy from a second client address (a throwaway container on the `medhub` network, whose address the proxy forwards) is still evaluated.
- [x] AC 5 — The CI test sets on Node 20, the hosted end-to-end run and the five workflow specs on three engines pass (no spec reaches 20 failures on one stack); `traceability-check` on TASK-274, PRB-134, SR-042, ADD-006, TS-016, RISK-005, CR-012: 0 errors.
- [x] AC 6 — The security review `docs/security/security-review-mvp.md` is updated for this change before the human signs TASK-113: PRB-134 marked resolved with the commit, the SR-029, SR-042 and SR-002 rows re-checked.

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

## QA review — round 1 (2026-12-21, uncommitted on HEAD a3cdd1b)

**Verdict: CHANGES REQUESTED** (2 MEDIUM, 3 LOW). The concurrent `ci.yml`, `infra/tests/test_ci_compose_env.py` and TASK-272 edits are out of scope.

What holds:

- **Sequential limit.** Refusal happens before `svc.login`, so a refused attempt computes no hash and does not touch the per-account lockout. The 429 body is the same for every account. `Retry-After` is the counter's TTL (at least 1). No peer address means a refusal and no key.
- **Address.** It cannot be spoofed. nginx appends `$remote_addr` (`$proxy_add_x_forwarded_for`), and the backend takes the right-most entry that is not a trusted proxy (SR-042 AC 1 and AC 2, unchanged). A client therefore can neither dodge its own bucket nor fill another address's bucket.
- **Audit row.** `LOGIN_RATE_LIMITED`, FAILURE, the address, no actor, no target: it holds no username or e-mail, which fits SR-023 AC 9. The retrieval limit is unchanged apart from sharing `count_attempt`. The switch to fakeredis in `test_auth_router.py` is sound.
- **Backend and OpenAPI.** `pytest --cov`: 2119 passed, 13 skipped, 96.49 % (round 2). `ruff`, `black` and `ruff format` on the 8 changed files: clean. `mypy app`: clean. OpenAPI export: no diff; `generate:types` gives the committed 429 entry.
- **Frontend (Node 20.19.0).** Lint 0, typecheck 0, vitest 957 passed. Prettier reports `LoginPage.tsx` and `LoginPage.test.tsx`, but every reported line is outside the task's hunks (pre-existing).
- **Infra and records.** Infra `unittest`: OK. Records check on TASK-274, PRB-134, SR-042, ADD-006, TS-016, TS-001, RISK-005 and CR-012: 0 errors.

Findings:

1. **MEDIUM — concurrent attempts get past the limit** (`backend/app/api/routers/auth.py:74-83`, `auth/login_rate_limit.py`). The check reads the count before evaluation, and the failure is counted only after `svc.login` returns, which is after the Argon2id verification. Every attempt in flight while the count is below 20 is evaluated. QA probe: `LoginRateLimit` with fakeredis, 19 sequential failures, then 20 concurrent attempts, each holding 150 ms as the hash would. **39 failures were evaluated in one window (limit 20)**, and the counter ended at 39. The API serves login on a 20-thread pool per gunicorn worker, so each window can allow about 20 + 19 × workers. SR-042 AC 6 says that "every further sign-in attempt from that address is refused" once there are 20 failures; RISK-005 and TS-016 state the same. The retrieval limit avoids this by counting before it evaluates and has a concurrency test (`test_concurrent_attempts_from_one_address_evaluate_exactly_five`). **Fix:** reserve before evaluating. `count_attempt` first; refuse when the count is over 20; undo the reservation with `DECR` only for a `LoginSuccess`. Add a real-Redis concurrency test: 19 failures, then N concurrent attempts, and exactly 1 of them evaluated. This also settles LOW 1.
2. **MEDIUM — smoke section 16 resets every address's limit on the stack it runs on** (`infra/smoke-test.sh`, `clear_login_counters`, `scan_iter("rate:login_*")`). `infra/DEPLOY.md:456` tells operators to run the smoke test "after each start, upgrade or change of `infra/.env`", which includes production. There it deletes the counters and refusal marks of every client, so an attacker who is being limited gets a fresh window. It also writes 20 `LOGIN_FAILURE` rows and one `LOGIN_RATE_LIMITED` row into the append-only audit log. **Fix:** delete only the two keys of the addresses the check used (`rate:login_failed:<a>`, `rate:login_refused:<a>` for the smoke client, as the backend sees it, and for the backend container). Also make the section opt-in (for example `SMOKE_LOGIN_LIMIT=1`, which CI and the rehearsal set), or say in DEPLOY.md that it must not run on a production stack.
3. **LOW — a request where `svc.login` raises is not counted** (developer's point 1). A password is verified, but an exception afterwards (for example the `LOGIN_FAILURE` audit write failing) gives a 500 with nothing counted, so an attacker who can provoke those errors guesses without limit. The fix of finding 1 closes this: the attempt is counted before evaluation.
4. **LOW — the refusal mark is set before the audit row** (developer's point 2). If `audit_svc.record` raises, that request answers 500 instead of 429, and the window's row is lost while the mark stays. **Fix:** on an exception from `record`, delete the mark (`self._redis.delete(_refused_key(address))`) and re-raise. The next refusal then tries the row again.
5. **LOW (observation) — IPv6.** The bucket is per exact address. The proxy listens on IPv4 only today (`listen 443 ssl`). If IPv6 is ever enabled, one client holds a whole /64 and can rotate addresses inside it. Record this in ADD-006 or arc42 §11: bucket by /64 if IPv6 is enabled.

Not checked again by QA: the started-stack smoke section 16 (developer: 3/3) and the three-engine workflow spec (developer: 144/3). AC 5's hosted run waits for the push.

## QA review — round 2 (2026-12-21, uncommitted on HEAD a3cdd1b)

**Verdict: APPROVED** (4 LOW, none blocking). AC 1 to AC 4 and AC 6 are ticked. AC 5 stays open until the hosted CI run after the push.

Round-1 findings:

- **MEDIUM 1, concurrency: fixed.** `reserve` counts the attempt before `svc.login` runs (`count_attempt`, refusal past 20), and `release` takes the count back after a success or a 503. `TestAttemptsInFlightCannotGetPastTheLimit::test_after_19_failures_exactly_one_of_20_concurrent_attempts_is_evaluated` uses real Redis with a password. A 20-thread barrier sends 20 attempts after 19 failures; the test asserts exactly one 401 and nineteen 429s, 20 `LOGIN_FAILURE` rows and 1 `LOGIN_RATE_LIMITED` row. The test is meaningful: QA put the round-1 order back as a mutant (a read-only pre-check, the count taken after a failed evaluation, no release), and this test failed. 5 repeat runs of the class: 4/4 passed each time.
- **MEDIUM 2, smoke on production: fixed.** Section 16 now runs only when `SMOKE_LOGIN_LIMIT=1` is set, and `DEPLOY.md` says never to set it on production. The section deletes only the `rate:login_failed` and `rate:login_refused` keys of the two addresses it used. QA started a stack from a scratch copy (project `qa274s`, subnet 10.79.79.0/24, generated secrets, `down -v`, images removed). Results: 108 passed and 0 failed with the flag, section 16 3/3. A planted third address (`rate:login_failed:203.0.113.9` = 17 with its refusal mark) and a `rate:retrieval:qa` key survived a run with the flag. Without the flag, section 16 printed `[SKIP]`: 105 passed, 0 failed. Audit rows: one `LOGIN_RATE_LIMITED` row per flagged run, FAILURE, address only (no actor, no target).
- **LOW 3 (500 not counted): fixed.** The attempt is counted before it is evaluated (`test_a_request_that_fails_with_a_server_error_is_still_counted`).
- **LOW 4 (mark before row): fixed.** If the audit write fails, the mark is deleted (`test_a_refusal_whose_audit_write_fails_is_retried_by_the_next_refusal`).
- **LOW 5 (IPv6): recorded** in ADD-006 1.8 and arc42 §11.

The coordinator's questions:

- **Counting refusals against D-24 (20 failures per 900 s).** A user notices no difference. `EXPIRE NX` keeps the window fixed from its first attempt, so a counted refusal does not lengthen it. The address is refused until the window ends, and `Retry-After` is the remaining TTL, as before. The counter goes above 20 (40 in the QA probe), but only Redis sees that value. One difference is a stricter result, not a looser one: while a success is in flight it holds a slot, so with 19 failures already counted, a failure that arrives at the same moment can be refused.
- **Abuse of `release`.** It cannot keep the counter low. Every success first adds 1 (`reserve`) and then subtracts 1 (`release`), so the counter always equals the failures plus the attempts still in flight. QA probe with real Redis: one valid account of the attacker alternated with wrong passwords against 30 other accounts from one address. Exactly 20 failures were evaluated, then every request was 429, including the valid sign-ins. A success therefore never resets or reduces the attacker's failures. Small edge cases are listed in LOW 1 below.
- **Mutants** (scratch copy, real Redis and PostgreSQL, `test_login_rate_limit.py` + `test_auth_router.py`). Every one fails a named test: round-1 order; no release after a success; no release after a 503; no delete in `release`; mark without `NX`; mark not deleted after a failed audit write; mark without a TTL; `<` instead of `<=`; `Retry-After` fixed at 1.

CI sets rerun by QA: `pytest --cov`: 2119 passed, 13 skipped, 96.49 %. `ruff check`, `black --check` and `ruff format --check` on the 8 changed backend files: clean. `mypy app`: clean. OpenAPI export: identical to the committed file. Infra `unittest`: 226 OK, including the 3 tests of `test_smoke_login_limit_opt_in.py`. `bash -n infra/smoke-test.sh`: OK. Frontend on Node 20.19.0: lint 0, typecheck 0, `vitest src/auth` 57 passed (no frontend change in round 2). Records check on TASK-274, PRB-134, SR-042, ADD-006, TS-016, TS-001, RISK-005 and CR-012: 0 errors.

Findings (LOW, not blocking; for a later task or the human):

1. **LOW — `release` decrements and deletes in two steps** (`backend/app/auth/login_rate_limit.py`, `release`). Between `DECR` returning 0 and the `DELETE`, another attempt can `INCR` the key, and the delete then erases that count. Also, a success reserved in one window and released after the window ended takes one count from the next window. The gain is bounded: the delete happens only when no failure was counted in the window, so failures already counted are never erased. **Fix (optional):** run the decrement and the conditional delete as one Lua script (`local v = redis.call('DECR', KEYS[1]) if v <= 0 then redis.call('DEL', KEYS[1]) end`).
2. **LOW — the task's "Design decision — Order in login" bullet still describes the round-1 order** ("Read the counter first … on a failed attempt increment the counter"). The code, ADD-006 1.8, arc42 §5, PRB-134 and the security review describe the round-2 order (reserve, then release). **Fix:** reword the bullet to the round-2 order, as in ADD-006 1.8.
3. **LOW — PRB-134's Resolution says "2114 passed"**, but the suite now gives 2119 passed and 13 skipped. **Fix:** correct the count.
4. **LOW — smoke section 16 depends on the order of `/etc/hosts`** (`infra/smoke-test.sh`, `OTHER_ADDR`). `socket.gethostbyname(socket.gethostname())` returns the first `/etc/hosts` entry. The backend has three networks. On the real stack the first entry was the `medhub` address (10.79.79.131) and the check passed. In a probe container with the same three network names, the first entry was not the `medhub` address in 3 of 3 starts. If that happens on a stack, the check fails openly ("the two client addresses … can be told apart"); it never passes falsely. **Fix:** take the second address from the counter change after `login_from_other` alone (snapshot the counters between the two probe sign-ins) instead of from `gethostbyname`.

## Version history

- 1.0 (2026-12-21) — Created (Software Architect role) for PRB-134, CR-012 D-23, plan row 13c, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
- 1.1 (2026-12-21) — Built (software-developer role). `in_review` for QA; no box ticked. Records updated here: TS-016 1.2 (TC-016.6 to TC-016.9; `approved → in_review`), TS-001 1.13 (TC-001.3 note; `approved → in_review`), ADD-006 1.7 ("planned" marker removed), RISK-005 1.16 (planned verification replaced by the tests that ran), PRB-134 1.2 (Resolution written, still `open` for QA), `docs/security/security-review-mvp.md` (section 4c, SR-002, SR-029 and SR-042 rows, counts), arc42 05, 08, 11, 12.

## Verification results (software-developer, 2026-12-21)

- **Tests first.** `backend/tests/auth/test_login_rate_limit.py` (12 tests, real Redis with a password from the pinned image, real PostgreSQL) was written before `app/auth/login_rate_limit.py` existed (it failed on import); `LoginPage.test.tsx` 429 case failed before the page change. Negative controls on the finished code, each failing the named tests: the check removed from `login` (8 fail), a success counted (9 fail), the refusal mark ignored (`test_first_refusal_writes_one_row_and_later_ones_none`), `EXPIRE` without `NX` (`test_the_window_starts_at_the_first_failure_and_is_not_extended`).
- **Backend.** `uv run pytest --cov=app --cov-fail-under=85`: 2119 passed, 13 skipped, 96.49 % (round 2). `ruff check`, `black --check`, `mypy app`, `ruff format --check` on the changed files, `uv lock --check`, `infra/check_image_pins.py` (exit 0), `modules/dicom_viewer` 91 passed, `infra/tests` 223 passed.
- **Contract.** `openapi.json` gains the documented 429 on `POST /auth/login`; `openapi.ts` regenerated (7 lines, the same response entry); no schema or enum change (`AuditAction` is a plain set of strings, not a database enum: no migration).
- **Frontend (Node 20.19.0).** `npm run lint`, `typecheck`, full `npx vitest run` (957 passed, 24 skipped), Prettier on the changed hunks, `npm run build`: initial JavaScript 162.58 kB gzip against the 165 kB budget.
- **Started stack** (`infra/smoke-test.sh` section 16, project `rds274`, generated secrets, `down -v`): 3 passed (20 failed sign-ins 401, the 21st and 22nd 429, a second client address 401); one `LOGIN_RATE_LIMITED` row, FAILURE, address only. The whole script: 95 passed, 1 failed ("built services found in the Compose file": an artifact of the scratch Compose file, which has no `build:` sections).
- **End to end** (`run-ci.sh` with a `workflow` group on chromium, firefox, webkit, project `rds274e`, `caffeinate`, `down -v`): 144 passed, 3 skipped (the same menu case on each engine, as before), `prb113` 1 passed; no stack reached 20 failed sign-ins (12 `LOGIN_FAILURE` rows, no refusal).
- Not run here: the hosted CI run and the five specs on the hosted runners (AC 5), `traceability-check` by QA.
- 1.2 (2026-12-21) — QA round 1: CHANGES REQUESTED (2 MEDIUM, 3 LOW; see QA review). `in_review → draft`.
- 1.3 (2026-12-21) — QA round 1 addressed (software-developer role). `in_review`; no box ticked.
  1. MEDIUM concurrency: `login` now calls `LoginRateLimit.reserve` (count first, `count_attempt`; refuse past 20) before `svc.login`, and `release` (DECR, key deleted at 0 or below) after a success or a busy session cap (503); a request whose evaluation raises stays counted (LOW 3 closed). Tests: `TestAttemptsInFlightCannotGetPastTheLimit` (19 failures then 20 concurrent attempts: exactly 1 evaluated, 19 refused; a 500 is still counted; a 503 and a success are not counted; no stray key after a window ends). The round-1 order, put back as a mutant, fails the first two.
  2. MEDIUM smoke section 16: opt-in with `SMOKE_LOGIN_LIMIT=1`; it finds the two addresses it used (the change in Redis after one probe sign-in from each) and deletes only their `rate:login_failed` and `rate:login_refused` keys, before and after (a counter of a third address survived two runs); `infra/DEPLOY.md` says never to set it on a production stack; new `infra/tests/test_smoke_login_limit_opt_in.py` (3 tests). Note: no CI workflow or `run-ci.sh` group runs `smoke-test.sh` today, so nothing sets the flag automatically; whoever runs the started-stack check on a throwaway stack sets it (`ci.yml` is another developer's file and was not touched).
  3. LOW 4: when the audit write of the first refusal fails, the mark is deleted and the error re-raised (`test_a_refusal_whose_audit_write_fails_is_retried_by_the_next_refusal`).
  4. LOW 5 (IPv6 /64 bucket) recorded in ADD-006 1.8 and arc42 section 11.
  Records: TS-016 1.3, RISK-005 1.17, PRB-134 1.3 (still `open`), ADD-006 1.8, security review section 4c, arc42 05 and 11.
  Verification: backend suite 2119 passed, 13 skipped, 96.49 %; ruff, black, mypy, `ruff format --check` clean; infra tests 226 passed; `check_image_pins` exit 0; smoke section 16 with the flag on project `rds274`: 3 of 3 passed (95 passed, 1 failed as before, a scratch-Compose artifact), skipped without the flag; e2e workflow specs on chromium, firefox, webkit, project `rds274e`: 144 passed, 3 skipped as before, `prb113` 1 passed, no refusal row (12 `LOGIN_FAILURE`). Frontend not touched in round 2.
- 1.4 (2026-12-21) — QA round 2: APPROVED (4 LOW, see QA review — round 2). AC 1 to AC 4 and AC 6 ticked; AC 5 waits for the hosted run after the push. `in_review → approved`. TS-016 and TS-001 approved; PRB-134 resolved.
- 1.5 (2026-12-21) — Design bullet "Order in login" reworded to the round-2 order (QA round 2 LOW 2). Wording only; `approved` stands.
- 1.6 (2026-12-21) — QA: AC 5 ticked on the evidence of hosted CI run 50816329471 (https://github.com/sancharly/medhub/actions/runs/50816329471, push on 7d5e7ad, which contains ec89eb3 TASK-272, a3cdd1b TASK-273, 1c0cad1 TASK-274 and the CI follow-up 7d5e7ad): all 9 jobs succeeded, Backend Tests and Frontend Tests among them. End-to-end Tests ran `run-ci.sh` `production` (workflow specs 192 passed, 4 skipped on chrome, msedge, firefox and webkit, so on the Blink, Gecko and WebKit engines; `prb113` 1 passed; controls/csp 8 passed; ct150 12 passed), `verify` (122 passed, 2 skipped: the WebKit-Linux narrow references excluded under PRB-124) and `purge` (4 passed); no stack reached the sign-in limit (no 429 failed a spec). Traceability: 0 errors (QA round 2). Status stays `approved`.
