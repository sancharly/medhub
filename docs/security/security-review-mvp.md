# Security review of the MVP release candidate

Retrospective review of the authentication, session, authorization, identity, audit and erasure code
(TASK-113, CR-012, SR-031 AC 6, PRB-103).

| | |
|---|---|
| Commit reviewed | `1618db3` (branch `enabler/phase-9-system-testing`) |
| Review date | 2026-12-21 |
| Reviewer | software-developer agent, for the human's signature |
| Status | Draft for signature. Not signed. |
| Records | TASK-113, PRB-103 (the deviation: the review was not done before the merge, CR-012 D-6), PRB-126 to PRB-135 (findings) |
| Updated | 2026-12-21, TASK-272: PRB-126 resolved (section 4a); SR-041 and SR-030 rows re-checked (section 3, section 4a). 2026-12-21, TASK-273: PRB-130 resolved (section 4b); SR-026 AC 6 and SR-033 rows re-checked. 2026-12-21, TASK-274: PRB-134 resolved (section 4c; count-before-evaluation after QA round 1); SR-002, SR-029 and SR-042 rows re-checked. 2026-12-21, TASK-275: PRB-132 partly resolved (section 4d; `adm-zip` waits for the Cornerstone task of CR-012 D-25); `npm audit` re-run on the new lock (section 5) |

## 1. Scope and method

Reviewed, by reading the code and running the tests named below against `1618db3`:

- Authentication: `backend/app/auth/` (login, password policy, lockout, session, cookies, CSRF),
  `backend/app/api/routers/auth.py`, `me.py`, `backend/app/api/deps.py`.
- Session and transport: `backend/app/core/security_middleware.py`, `client_address.py`, `config.py`,
  `logging.py`, `backend/app/api/errors.py`, `infra/reverse-proxy/nginx.conf`, `infra/docker-compose.yml`,
  both Dockerfiles, `frontend/nginx.conf`, the frontend `src/auth/` and `src/api/`.
- Authorization: `backend/app/authz/` (decision service, consent, admin projection) and every router under
  `backend/app/api/routers/` (each operation called without a session; see SR-031 AC 5).
- Identity: `backend/app/identity/` (account service, activation, lifecycle, sysadmin guard, erasure,
  bootstrap), `backend/app/groups/service.py`.
- Audit: `backend/app/audit/`, `backend/app/db/repositories/audit_repo.py`, `backend/app/db/roles.py`.
- Encryption: `backend/app/db/crypto.py`, `core/secret_settings.py`, `core/object_store_credentials.py`,
  `core/object_store_init.py`.
- Code new in CR-012: TASK-264 lifecycle state checks (`identity/lifecycle.py`), TASK-266 account paging
  (`AccountRepository.list_page`), TASK-268 clinic time (`core/clinic_time.py`), TASK-270 group member by
  e-mail (`groups/service.py:84-138`), TASK-271 `GET /patients/{patient_id}/attachments` and its audit row
  (`attachments/service.py:352-378`, `api/routers/attachments.py:138-149`).

Method: code read in full for the files above; every unauthenticated operation of the OpenAPI document was
called; four probes were run on temporary test files (removed afterwards, working tree clean) and one on a
throwaway Redis and an nginx container (removed afterwards). Not run: the Docker-based infra and end-to-end
suites (their names are cited, not re-executed), and a penetration test.

Tests run on `1618db3` (from `backend/`, `uv run pytest ... -p no:cacheprovider`):

- `tests/auth`, `tests/api/test_csrf_enforcement.py`, `tests/api/test_security_headers.py`,
  `tests/test_log_redaction.py`: 287 passed.
- `tests/audit`, `tests/authz`, `tests/identity`, `tests/api`, `tests/groups`,
  `tests/attachments/test_patient_attachment_list.py`, `tests/test_logging.py`: 920 passed.

## 2. Checklist

Verdicts: met, partly, not met. A "met" row carries a code reference and a test reference that were read.
Test paths are under `backend/tests/` unless they begin with `infra/` or `frontend/`.

### SR-001 Browser-accessible web application over HTTPS

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `frontend/Dockerfile`, `infra/reverse-proxy/nginx.conf:60-128` | `frontend/tests/e2e/auth.pw.ts:23` (sign in from the browser) | met |
| 2 | `nginx.conf:19-25` (`return 301 https://`), `:36-42` (TLS 1.2/1.3, HSTS) | `infra/smoke-test.sh:94-108`; probe: plain HTTP got 301, TLS 1.1 refused (2026-12-21, nginx 1.31.8 with the repository `nginx.conf`) | met |
| 3 | `frontend/src/auth/LoginPage.tsx`, `RequireAuth.tsx` | `LoginPage.test.tsx:41`, `auth.pw.ts:23` | met |

### SR-002 E-mail and password authentication

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `auth/login.py:125-144`, `api/routers/auth.py:54-98` | `auth/test_login_service.py:80` | met |
| 2 | `auth/login.py:28` (`_GENERIC_FAILURE`), `:80-93` (dummy hash for an unknown account) | `test_login_service.py:151,160`; `LoginPage.test.tsx:62,83` | met |
| 3 | `api/deps.py:56-91`; 34 of 39 operations answer 401 without a session, the other 5 are public by design (SR-031 AC 5) | `api/test_auth_router.py`; `frontend/src/auth/RequireAuth.test.tsx:33` | met |
| 4 | `auth/password.py:37` (Argon2id), `:40` (dummy hash); passwords are never passed to a logger (`core/logging.py` redaction as well) | `auth/test_password_service.py:42,220`; `test_login_service.py:194` | met |

Re-checked after TASK-274 (PRB-134): AC 2 (a generic failure that does not say which part was wrong) is unchanged. The new 429 depends on the client address only, never on the account name, so it tells an attacker nothing about an account (`api/routers/auth.py`, `auth/login_rate_limit.py`; `auth/test_login_rate_limit.py::test_the_refusal_is_the_same_for_an_existing_a_locked_and_an_unknown_account`). Verdict unchanged: met.

### SR-022 Encryption in transit and at rest

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `nginx.conf:19-42` (80 only redirects) | `infra/tests/test_proxy_access_log.py:42`; probe as SR-001 AC 2 | met |
| 2 | Field encryption covers `clinical_entry.description` and `anonymized_dataset.clinical_entries` (`db/crypto.py`, `db/models/anonymized_dataset.py:22`). Attachment bytes: SSE (AC 4, 5). Plaintext in PostgreSQL: name, date of birth, e-mail, appointments, `notification.message`, audit rows, and health data in `attachment.filename` and `attachment.dicom_metadata` (`attachments/dicom_validation.py:33-37`); `docker-compose.yml` mounts a plain `postgres_data` volume and `infra/DEPLOY.md` has no volume-encryption step, while `db/crypto.py` (docstring) and `docs/design/07,08` rely on an encrypted volume | `db/test_crypto.py:49-55,275` (the encrypted columns only) | partly (PRB-131) |
| 3 | Keys are required settings with no default (`docker-compose.yml:74,188,319,364`, `:?` guards of the services that use the keys; `core/secret_settings.py:132-160`) | `core/test_secret_settings.py:48-160`, `infra/tests/test_compose_secrets.py:54` | met |
| 4 | `core/object_store_init.py` (AES256 default, bucket private); `docker-compose.yml:285-305` | `core/test_object_store_init.py:52-161`; `integration/test_object_store_sse.py:74,81` | met |
| 5 | Stored object reports AES256 | `integration/test_object_store_sse.py:65,88` (real store) | met |
| 6 | `db/crypto.py` (`mh1:<kid>:` envelope, current key for new values, no fallback to another key) | `db/test_crypto.py:71,80,91,103,126,140` | met |
| 7 | Migration to the identified envelope | `db/test_migration_0010_key_id.py:125,141,152,172,202` | met |
| 8 | `infra/DEPLOY.md:1021` (Field-encryption key rotation), re-encryption command | `db/test_reencrypt.py` (TC-008.11); the rehearsal itself is a manual record, not re-run in this review | met |

### SR-023 Audit logging of security-relevant events

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `auth/login.py:99-144`, `audit/service.py:103-147` | `audit/` writer tests; `test_login_service.py:129,182` | met |
| 2 | `attachments/service.py:352-378`, `clinical/service.py`, `authz/service.py:113-146` | `attachments/test_patient_attachment_list.py:231,250`; `audit/test_authz_decision_audit.py` | met |
| 3 | `authz/consent.py:60-70,100-107,125-132` (CONSENT_GRANTED / CONSENT_REVOKED, actor, target) | `api/test_consents_router.py` | met |
| 4 | `identity/lifecycle.py:47-148`, `groups/service.py:84-138` | `identity/test_lifecycle.py`; `api/test_group_member_by_email.py:155` | met |
| 5 | `db/roles.py:84-85` (SELECT, INSERT only), `audit/service.py:34-49,80-96` (closed shapes, scrub) | `db/test_audit_append_only_privileges.py`; `audit/test_audit_no_secrets.py` | met |
| 6 | `core/client_address.py`, `audit/service.py:103-147` | `audit/test_audit_client_address.py` | met |
| 7 | `authz/service.py:113-146` audits every decision. `DELETE /accounts/{id}` looks the target up and checks the confirmation before the decision (`api/routers/lifecycle.py:134-141`), so a 404 or 400 produces no decision row | `audit/test_authz_decision_audit.py`; probe 2026-12-21 (finding 4) | partly (PRB-129) |
| 8 | `db/roles.py:52-107` | `db/test_audit_append_only_privileges.py` (real database) | met |
| 9 | `audit/service.py:34-49` (no e-mail, token or secret field exists) | `audit/test_audit_no_secrets.py`, `identity/test_erasure.py:374` | met |
| 10 | `api/deps.py` (`get_db` commits before the response), `audit/service.py:22` (independent rows) | `db/test_request_commit_order.py`; `attachments/test_patient_attachment_list.py:278` | met |

### SR-025 Password complexity policy

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `auth/password.py:93-134` (MIN_LENGTH 12) | `auth/test_password_service.py:75` | met |
| 2 | `password.py:106-124` | `test_password_service.py:86-110` | met |
| 3 | `password.py:93-134` | `test_password_service.py:121,129` | met |
| 4 | `password.py:136` (`record_history`), depth 12. `identity/activation.py:61-114` never calls it, so the activation password is not in history | `test_password_service.py:153`; probe on the integration stack: after activation, P0 to P0 on `POST /auth/password` returned 204 | partly (PRB-128) |
| 5 | Enforced on change (`api/routers/auth.py:137-205`) and activation (`identity/activation.py`). There is no administrator-initiated reset, so that path does not exist (PRB-109) | `api/test_auth_router.py`, `identity/test_activation.py` | partly (PRB-109) |
| 6 | `auth.py:87`, `me.py:41` only report `mustChangePassword`; the only gate is the frontend (`ForcedPasswordGate.tsx`). The server lets such a session call any operation, and no temporary-password flow exists | `ForcedPasswordGate.test.tsx`; (no server-side test, none possible) | not met (PRB-109) |
| 7 | `password.py:143` (`is_expired`), 180 days, forced change at next login in the web app only. `PasswordService.expires_within` (`password.py:150`) has no caller: no 14-day notice | `test_password_service.py:189,203` (the helper only) | partly (PRB-127, PRB-109) |

### SR-029 Account lockout

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `auth/lockout.py:19-20,60-88`; same path for unknown e-mail (key by SHA-256 of the address) | `auth/test_lockout.py:28,80,93`; `api/test_lockout_integration.py:79` | met |
| 2 | `lockout.py:19-20` (1800 s) | `test_lockout.py:126`; `test_lockout_integration.py:79` | met |
| 3 | `lockout.py:94-117`, `api/routers/accounts.py` (unlock, sysadmin) | `test_lockout.py:55,68,110`; `test_lockout_integration.py:177,206` | met |
| 4 | `lockout.py:90`, `login.py:125-144` | `test_lockout.py:45`; `test_login_service.py:276`; `test_lockout_integration.py:150` | met |
| 5 | `lockout.py:80-88` audits ACCOUNT_LOCKOUT with the account id, the source address and the time, for a known account only. The closed audit fields cannot hold the attempted username, and a lockout of an unknown address is not audited | `test_lockout.py:126` | partly (PRB-133) |
| 6 | `login.py:99-108` (locked and wrong password give the same response) | `test_login_service.py:151`; `test_lockout_integration.py:79` | met |

Re-checked after TASK-274 (PRB-134): AC 1 to AC 6 are unchanged. A refused attempt never reaches `LockoutService` (no counter changes: `auth/test_login_rate_limit.py::test_the_21st_attempt_is_refused_before_any_hash_or_lockout_update`), an evaluated failure counts and locks as before, and the lockout and unlock tests pass (`auth/test_lockout.py`, `api/test_lockout_integration.py`; full backend suite 2114 passed). The per-address limit of 20 is above the lockout of 5, so one account still locks first. PRB-133 (AC 5) is unchanged.

### SR-030 Session management

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `auth/session.py:23-32,80-83` (900 s), `:167-215` (no request, no slide for `GET /me/modules`, `api/deps.py:82-91`) | `auth/test_session_service.py:73,265`; `test_session_no_slide.py:42` | met |
| 2 | `session.py:23-32` (1800 s) | `test_session_service.py:82` | met |
| 3 | `session.py:183` (28800 s absolute) | `test_session_service.py:318,378,389` | met |
| 4 | `frontend/src/auth/roleTimeouts.ts` (warning lead 2 min), `useIdleTimer.ts:18-47`, `SessionActivityProvider.tsx` | `useIdleTimer.test.ts`, `IdleWarningDialog.test.tsx`, `SessionActivityProvider.test.tsx` | met |
| 5 | `session.py:217` (`invalidate`), `api/routers/auth.py:101-121` | `test_session_service.py:256`; `api/test_auth_router.py` | met |
| 6 | `auth/cookies.py:13-24` (HttpOnly, Secure from `SESSION_COOKIE_SECURE`, default true, SameSite strict) | `auth/test_cookies.py:15` | met |
| 7 | `session.py:109-165` (WATCH/MULTI cap of 3), `auth/login.py` reports the eviction | `test_session_service.py:94,113,206,223`; `auth/test_session_cap_concurrency.py`; `LoginPage.test.tsx:143` | met |
| 8 | `frontend/.../SessionActivityProvider.tsx` (deadline from `sessionExpiresInSeconds`), `api/queryClient.ts:5` (401 ends the session) | `SessionActivityProvider.test.tsx`; `useIdleTimer.test.ts` | met |

Re-checked after TASK-272 (PRB-126): the session record is a plain `session:<id>` entry in Redis, so AC 1 to AC 8 hold only while no other process can write it. After TASK-272 Redis refuses unauthenticated commands (`NOAUTH`, `integration/test_redis_password.py`, `smoke-test.sh` section 10b) and sits on the `internal` `session-store` network that only `backend`, `celery-worker` and `celery-beat` join. The SR-030 code and tests above are unchanged and still pass (backend suite, TASK-272 run); the started-stack round trip (sign-in, `GET /me`, `POST /auth/session/extend`) passed through the proxy in `infra/log-secrets-check.sh`.

### SR-031 Web vulnerability mitigations

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | Repositories use SQLAlchemy expressions; no string-built SQL found by reading the repositories and routers | `db/test_no_raw_sql.py:16,37,50` (a heuristic; PRB-053 says it can miss forms) | met |
| 2 | `nginx.conf:72,103,124` and `frontend/nginx.conf:14`, `core/security_middleware.py:25` | `infra/tests/test_spa_csp.py`; `api/test_security_headers.py` | met |
| 3 | `core/security_middleware.py:51-114` (`CsrfEnforcementMiddleware`, exact exempt list), SameSite strict cookie | `api/test_csrf_enforcement.py`; `auth/test_cookies.py:78-147` | met |
| 4 | `security_middleware.py:26-28`; `nginx.conf:45-46,67-69,101-104,122-125` (duplicate headers through the proxy: PRB-101) | `api/test_security_headers.py` | met |
| 5 | `api/deps.py:56-106`; `authz/service.py` deny by default; 34 of 39 operations answer 401 unauthenticated; the frontend gates are display only (`RequireRole.tsx`) | `authz/test_decision_table.py`, `authz/test_no_role_decisions_outside_authz.py:267`; route sweep 2026-12-21. The forced password change after a temporary or expired password is a frontend gate only (SR-025 AC 6, 7) | partly (PRB-109) |
| 6 | This document | Signature of the human, section 8 | partly (until signed; PRB-103) |

### SR-040 Object store deployment hardening

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `docker-compose.yml:250-270` (`-s3` only, no console, no host port) | `infra/tests/test_compose_object_store.py:133` | met |
| 2 | `docker-compose.yml:228-247` (preflight, `:?` guards), `core/object_store_credentials.py` | `core/test_object_store_credentials.py:26-69`; `infra/tests/test_compose_object_store.py:228,235` | met |
| 3 | `docker-compose.yml:26-28` (`object-store` network, `internal: true`), `:285-305` | `test_compose_object_store.py:154` | met |
| 4 | `docker-compose.yml:272-278` (healthcheck), `:285-305` (initialiser waits), `core/object_store_init.py` | `test_compose_object_store.py:76,203`; `core/test_object_store_init.py:91,100` | met |
| 5 | Tests run on the deployment definition; a started-stack run belongs to the CI jobs, not re-run here | `infra/tests/`, `infra/smoke-test.sh` | met |

### SR-041 Deployment secrets and non-root containers

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `backend/Dockerfile:20` (`USER medhub`), `frontend/Dockerfile:20` (`USER nginx`) | `infra/tests/test_images_non_root.py:47,51,55,68` | met |
| 2 | `docker-compose.yml` (`${NAME:?...}`), every secret, `REDIS_PASSWORD` included after TASK-272 | `infra/tests/test_compose_secrets.py` (`REDIS_PASSWORD` in `SECRETS`, `BUILT_URLS`); `test_compose_redis.py` | met |
| 3 | `core/secret_settings.py` (`enforce()` in the lifespan, `main.py`; `REDIS_URL` joined `SECRET_SETTINGS` in TASK-272) | `core/test_secret_settings.py` (Redis cases at 100-125, and the parametrised placeholder cases) | met |
| 4 | `infra/.env.example` (empty secrets, `REDIS_PASSWORD=`), `infra/DEPLOY.md` (generation command, upgrade note) | `backend/tests/test_env_example.py:37,71,94`; `infra/tests/test_compose_redis.py` (template) | met |
| 5 | `core/secret_settings.py:162-185` | `core/test_secret_settings.py:389,401`; `infra/tests/test_compose_object_store.py:242` | met |
| 6 | Deployment definition, images, preflight | as AC 1 to 5 (the started-stack job not re-run) | met |
| 7 | `docker-compose.yml:33-37` (`session-store`, `internal: true`), `:225-250` (`redis`: `requirepass` from a file in a `tmpfs`, no argument, `REDISCLI_AUTH` health check, `session-store` only), `:90,205,358,404` (`REDIS_URL` built from the guarded `REDIS_PASSWORD`), `core/secret_settings.py:27,55,205` (`REDIS_URL` refused without a real password) | `infra/tests/test_compose_redis.py` (definition, rendered config, no password in arguments); `core/test_secret_settings.py:100-125`; `test_lifespan.py`, `test_celery_start_up.py` (API, worker and beat refuse); `integration/test_redis_password.py` (real Redis: `-NOAUTH`, wrong password, the application signs in); started stack `infra/smoke-test.sh` section 10b and `infra/log-secrets-check.sh` (section 4a) | met (after TASK-272; was not met at `1618db3`, PRB-126) |

### SR-042 Client address and per-client rate limiting

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `core/client_address.py:1-112` | `core/test_client_address.py:14,26,35` | met |
| 2 | same | `core/test_client_address.py:53`; `api/test_client_address_middleware.py:44` | met |
| 3 | `docker-compose.yml:56,95` (`TRUSTED_PROXIES: 10.77.77.2`, fixed proxy address) | `infra/tests/test_compose_trusted_proxy.py:36,61,76`; `test_client_address.py:60` | met |
| 4 | `api/routers/anonymized_data.py:28-47` | `api/test_anonymized_retrieve.py:134,149,180` | met |
| 5 | same | `api/test_anonymized_retrieve.py:140` | met |
| 6 (added by CR-012 D-23, SR-042 1.1, met after TASK-274) | `auth/login_rate_limit.py` (`LoginRateLimit`, 20 failures per address in 900 s), `core/rate_limit.py` (`count_attempt`), `api/routers/auth.py` (`login`: the check first, the count after an evaluated failure, never after a success) | `auth/test_login_rate_limit.py` (`TestFailedSignInsAreLimitedPerAddress`); started stack: `infra/smoke-test.sh` section 16 | met |
| 7 (as AC 6) | `auth/login_rate_limit.py` (`SET rate:login_refused:<address> NX EX`, one `LOGIN_RATE_LIMITED` FAILURE row with the address and no actor or username), `audit/actions.py` | `auth/test_login_rate_limit.py` (`TestTheRefusalIsAuditedOncePerAddressAndWindow`) | met |

### SR-043 Personal data excluded from application logs

| AC | Code | Test | Verdict |
|---|---|---|---|
| 1 | `core/logging.py` (field names redacted), audit and worker logs hold ids only (`workers/email_tasks.py:140-170`) | `test_log_redaction.py:78,95,254`; `workers/test_email_tasks_logging.py:73,84` | met |
| 2 | `core/logging.py` `RedactionFilter` on every handler | `test_log_redaction.py:47,54,112,190` | met |
| 3 | worker success and failure paths | `workers/test_email_tasks_logging.py:73,110,128` | met |
| 4 | `api/errors.py` (route template, not the path), `nginx.conf` (allow-list format, activation paths redacted, error log `crit`) | `api/test_error_logging.py:32,83`; `infra/tests/test_proxy_access_log.py:50,57,64,79` | met |

### SR-033 AC 9 and SR-034 AC 8 (current text, version 1.3 and 1.6)

| AC | Code | Test | Verdict |
|---|---|---|---|
| SR-033 AC 9 | link sent: `workers/email_tasks.py:159` (`ACTIVATION_LINK_SENT`, account id); completion, expiry and resend: `identity/activation.py:61-166`; no address is stored | `identity/test_activation.py`; `workers/test_email_tasks_logging.py:84` | met |
| SR-034 AC 8 | `identity/lifecycle.py:47-148` (actor, account id, operation), `identity/erasure.py` | `identity/test_lifecycle.py`, `identity/test_erasure.py:150` | met |

### Counts

| Verdict | Criteria |
|---|---|
| met | 68 (65 at `1618db3` plus SR-041 AC 7 (met after TASK-272) and SR-042 AC 6 and AC 7 (met after TASK-274), all added by CR-012 D-23) |
| partly | 8 (SR-022 AC 2, SR-023 AC 7, SR-025 AC 4, AC 5, AC 7, SR-029 AC 5, SR-031 AC 5, AC 6) |
| not met | 1 (SR-025 AC 6) |
| Total | 77 (75 criteria of the 12 SRs, plus SR-033 AC 9 and SR-034 AC 8) |

## 3. The code new in CR-012

- TASK-264: `deactivate` takes the row lock (`get_by_id_for_update`), deactivates only an ACTIVE account, and
  refuses the last system administrator; `reactivate` accepts only DEACTIVATED. A refusal writes a failure
  row. Sessions are ended with `invalidate_all`. No finding.
- TASK-266: `AccountRepository.list_page` is parameterised and ordered; the operation sits behind
  `account:list`. No finding.
- TASK-268: `core/clinic_time.py` only formats and validates a time zone. No finding.
- TASK-270: `add_member` by e-mail is system administrator only; the audit row names the account id and the
  group id (`api/test_group_member_by_email.py:155`). An unknown address gives 404 to the system
  administrator, which is acceptable for that role. No finding.
- TASK-271: the new operation uses the same `clinical:read` decision as the per-entry list (union test
  `test_patient_attachment_list.py:204`, access matrix `:169`), writes one decision row and one
  `ATTACHMENT_ACCESS` row with target type `patient` and the patient id only (`:231`, `:296`). A denied call
  writes no access row (`:250`). One observation: the decision row uses target type `attachment` with a
  patient id, which is not wrong but is a label the human may want aligned.

- TASK-272 (PRB-126, after the commit reviewed): Redis requires `REDIS_PASSWORD`, read from a `tmpfs` file the
  container writes at start (no command-line argument); the clients get `REDIS_URL` with the password, built in
  Compose and refused without one by the start-up rule; Redis is on the `internal` network `session-store` with
  `backend`, `celery-worker` and `celery-beat` only. Reviewed by reading `infra/docker-compose.yml`,
  `core/secret_settings.py` and `infra/smoke-test.sh`, and by the probes in section 4a. No new finding. The
  password is in the `redis` container's environment (`REDISCLI_AUTH`), so anyone who can run `docker inspect`
  or `docker exec` on the host reads it; that is the same exposure as every other secret of the stack
  (`POSTGRES_PASSWORD`, the object-store keys), which SR-041 does not forbid.

## 4. Findings

Each finding has a PRB (status open). Criticality is proposed; the human sets it. One finding is proposed
`critical`: PRB-126 (Redis without a password). A process on the Docker network can write a session for any
account and act as a doctor or a system administrator, which touches data integrity and clinical decisions
(RISK-002, RISK-005). It has the same reachability as PRB-043, which the human rated `critical`. It needs a
foothold on the Docker network and nothing is published to the host. AC 2 of TASK-113 stays unticked until the
human sets the criticality; an open `critical` PRB blocks the release gate. No other finding looks critical.

| PRB | Finding | Proposed | SR |
|---|---|---|---|
| PRB-126 | Redis has no password and shares the `medhub` network with the proxy and the frontend (`infra/docker-compose.yml:211-221`). Sessions are plain JSON records and CSRF is a double-submit cookie, so a process on that network can write a session for any account (ids are in `account_sessions:*`) and act as a doctor or administrator: clinical entries, consent, erasure. Probed on a throwaway container with the pinned image: `SET` and `KEYS` from a second container succeeded | critical (major is the alternative) | SR-002, SR-029, SR-030 |
| PRB-127 | No 14-day password-expiry notice: `PasswordService.expires_within` is never called, no API field or screen uses it | minor | SR-025 AC 7 |
| PRB-128 | The password set at activation is not recorded in history; a first change can reuse it and restart its age | minor | SR-025 AC 4 |
| PRB-129 | `DELETE /accounts/{id}` answers 404, 400 or 403 before the authorization decision, so any signed-in user can test whether an account id exists and whether an e-mail and type match; no decision row for the 404 and 400 | minor | SR-023 AC 7, SR-031 AC 5 |
| PRB-130 | `GET /activation/{token}` loads every account to find the token (`api/routers/activation.py:43-51`): an unauthenticated, unthrottled full-table scan. PRB-022 was rejected after looking only at `identity/activation.py`. SR-026 AC 6 (a token validation reads at most one account row) is not met for the GET route; TC-018.6 tests only `ActivationService.activate` | major | SR-026 AC 6, SR-031, SR-033 |
| PRB-131 | Only the clinical entry description and the anonymized dataset are field-encrypted. Names, dates of birth, e-mail, appointments, notification text, and health data in attachment file names and DICOM metadata are plain text, and the volume encryption the design relies on is neither configured nor required by the deployment guide | major | SR-022 AC 2 |
| PRB-132 | `npm audit --omit=dev` reports 19 advisories (8 high), among them `react-router-dom` 7.18.0 (direct, fix 7.18.5); `adm-zip` through `dcmjs` has no fix. Dev-only: 5 critical (section 5). Overlaps TASK-257 | minor | SR-031; partly resolved by TASK-275 (section 4d), `adm-zip` by the Cornerstone task of CR-012 D-25 |
| PRB-133 | The lockout audit row cannot carry the attempted username (closed fields), and a lockout of an unknown address is not audited | minor | SR-029 AC 5 |
| PRB-134 | `POST /auth/login` has no per-client rate limit: password spraying across accounts is unbounded and each attempt costs an Argon2id hash (`auth/login.py:80-96`); `docs/design/11-risks-and-technical-debt.md:43` lists it as open | major | SR-031, SR-042, RISK-005; resolved by TASK-274, section 4c |
| PRB-135 | Test isolation: `tests/audit/test_authz_decision_audit.py::test_allowed_deletion_of_own_account_writes_one_row` returns 503 when `tests/identity/test_activation.py` runs before it (`uv run pytest tests/identity/test_activation.py tests/audit/test_authz_decision_audit.py`). Not a product defect | minor | none |

Already open PRBs that bear on this checklist and are not duplicated: PRB-109 (SR-025 AC 6 and 7 enforced in
the web app only, no administrator reset), PRB-053 (raw-SQL test is a heuristic), PRB-101 (duplicate security
headers through the proxy), PRB-079, PRB-081, PRB-107, PRB-110, PRB-073, PRB-051, PRB-057.

Observations that are not findings: `/api/v1/openapi.json` is public and CSRF-exempt by design; CORS is not
applied (same origin); the `SESSION_*` timeouts can be overridden by the operator (compose defaults are the
required values); `ACCOUNT_UNLOCK` is audited with no actor; `remove_member` writes an audit row when there
was no membership; `RequireAuth` redirects with `?next=` which `LoginPage` ignores, so there is no open
redirect.

### 4a. Update after TASK-272: PRB-126 resolved

PRB-126 (Redis without a password) is resolved by TASK-272 (CR-012 D-23). The change was made on top of
`1618db3` (HEAD `0e138f9` when it was written), in the commit of TASK-272. A commit cannot name its own hash,
so this document names the task; the human's sign-off of TASK-113 (section 8) records the hash of the commit
signed, which contains TASK-272. PRB-126 stays `open` in its record until QA approves
TASK-272 and `resolved` then; the human closes it in MedTrace. The SR-041 table (AC 2, AC 3, AC 4, AC 7) and the
SR-030 note in section 2 were re-checked against that commit's tree.

Probes on a started stack (Compose project of its own, generated secrets, the pinned Redis image):

| Probe | Result |
|---|---|
| `PING` and `SET session:probe` without the password, from the `redis` container and over the network from the backend container | refused, `NOAUTH Authentication required.` |
| TCP connection to `redis:6379` from `reverse-proxy`, `frontend` and `postgres` | none: the name does not resolve (`NXDOMAIN`) |
| The same from `backend`, `celery-worker` and `celery-beat` | connects; the backend writes and reads a key with the password from `REDIS_URL` |
| `docker top` and `/proc/*/cmdline` of `redis`, `backend`, `celery-worker`, `celery-beat` searched for the password | not found (the check was shown to fail when the password was placed in an argument) |
| The configuration file in the `tmpfs` | mode 0600, owned by `redis` |
| Sign-in through the proxy, `GET /me`, `POST /auth/session/extend`, an erasure whose e-mail task the worker consumed | as before; `infra/log-secrets-check.sh`: neither the password nor the URL in the log of any of seven services |

Residual points: one password serves all three clients (no ACL user per service) and the connection is not TLS;
both were left out of TASK-272 on purpose (the network is internal and joined by three services of the same
image). The existing `infra/.env` of a deployment must gain `REDIS_PASSWORD` before the next start (Compose stops
and names it otherwise; `infra/DEPLOY.md`).

### 4b. Update after TASK-273: PRB-130 resolved

PRB-130 (`GET /activation/{token}` read every account) is resolved by TASK-273 (CR-012 D-23), made on top of
`ec89eb3`, in the commit of TASK-273. A commit cannot name its own hash, so this document names the task; the
human's sign-off of TASK-113 (section 8) records the hash of the commit signed, which contains TASK-273. PRB-130
stays `open` in its record until QA approves TASK-273 and `resolved` then; the human closes it in MedTrace.
The handler no longer iterates `repo.list()`: it calls `ActivationService.find_account_for_token`
(`identity/activation.py`), which uses `AccountRepository.get_by_activation_token_hash` (one `SELECT ... WHERE
activation_token_hash = :h`, served by the partial index `ix_account_activation_token_hash` of migration 0016) and
the same `_validate_token` rule as the POST. The two rows below were re-checked against that commit's tree.

| Criterion | Code | Test | Verdict |
|---|---|---|---|
| SR-026 AC 6 (a token validation reads at most one account row) | `api/routers/activation.py` (`validate_token`), `identity/activation.py` (`find_account_for_token`), `db/repositories/account_repo.py` (`get_by_activation_token_hash`), `db/alembic/versions/0016_account_activation_token_hash_index.py` | `identity/test_activation_one_row.py::test_get_activation_reads_one_account_row` (1 and 1 001 accounts: same statements, one row; it failed on the previous route with `assert 1001 == 1`) and `::test_negative_control_a_scan_fails_the_get_check`; `db/test_migration_0016_index.py` (`EXPLAIN` uses the index with no `Seq Scan` on 10 000 accounts; a `Seq Scan` at revision 0015) | met for the GET and the POST |
| SR-033 AC 1, AC 2, AC 5, AC 7 (an expired, used or wrong link is refused; the POST activates and invalidates the link) | `identity/activation.py` (`_validate_token`, unchanged; used by both routes) | `api/test_activation_router.py` (valid, unknown, expired, used, other-hash: the same `valid: false` body), `identity/test_activation.py` | met, answers unchanged |

The route is still public and not rate-limited (D-23): a call costs one index probe, as an unauthenticated
`GET /healthz` does. A per-client limit on the activation routes stays possible under SR-042.

### 4c. Update after TASK-274: PRB-134 resolved

PRB-134 (`POST /auth/login` had no per-client rate limit) is resolved by TASK-274 (CR-012 D-23), made on top of
`a3cdd1b`, in the commit of TASK-274. A commit cannot name its own hash, so this document names the task; the
human's sign-off of TASK-113 (section 8) records the hash of the commit signed, which contains TASK-274. PRB-134
stays `open` in its record until QA approves TASK-274 and `resolved` then; the human closes it in MedTrace.
The SR-002, SR-029 and SR-042 rows (section 2) were re-checked against that commit's tree.

`LoginRateLimit` (`auth/login_rate_limit.py`) is called first in `login`; it counts the attempt before it is evaluated (the hash is slow, so a count taken afterwards let attempts in flight through: QA measured 39 evaluated against a limit of 20), and a success takes its count back. Redis key `rate:login_failed:<address>`,
the address from `client_address(request)` (SR-042 AC 1 to AC 3, so a forged `X-Forwarded-For` from an untrusted
peer counts against the peer). At 20 failures in a 900-second window, which starts at the first failure and is
not extended, every further attempt from the address is answered 429 `rate-limited` with `Retry-After`, before
the account lookup, any Argon2id verification or any lockout update. Wrong password, unknown address, locked or
inactive account count as failures; a success and a busy session cap (503) do not; a request that fails with a server error stays counted. A request with no peer address is refused. The first
refusal of an address and window writes one `LOGIN_RATE_LIMITED` FAILURE row (address only, no actor, no
username); later refusals write none, so a flood adds one audit row, not one per request.

| Probe | Result |
|---|---|
| 20 failed sign-ins against 20 accounts from one address, then a valid password | 429; the password hasher is not called; no `lockout:*` key changes (real Redis with a password, real PostgreSQL) |
| 429 for an existing, a locked and an unknown account | the same body and status |
| The same attempt from a second address through the same trusted proxy | evaluated and succeeds |
| 19 failures, a success, a failure | the success is not counted; the next attempt is still evaluated, the one after is refused |
| After the window; later failures inside the window | the address is evaluated again; the window is not extended |
| 19 failures, then 20 simultaneous attempts | exactly one evaluated, 19 refused, one `LOGIN_RATE_LIMITED` row (`auth/test_login_rate_limit.py::TestAttemptsInFlightCannotGetPastTheLimit`) |
| The audit write of the first refusal fails | the refusal mark is deleted; the next refusal writes the row |
| 50 further refusals | no further audit row; no `LOGIN_FAILURE` row for a refused attempt |
| Started stack through the reverse proxy (`infra/smoke-test.sh` section 16 with `SMOKE_LOGIN_LIMIT=1`, project `rds274`, generated secrets; the section removes only the counters of the two addresses it used, a counter of another address survived two runs) | 20 failed sign-ins 401, the 21st and 22nd 429; a sign-in from the backend container, a second client address, 401; the database holds one `LOGIN_RATE_LIMITED` row, FAILURE, with the address, no actor, no target |
| e2e workflow specs on chromium, firefox and webkit, and `prb113` | 144 passed, 3 skipped as before, 1 passed; no `LOGIN_RATE_LIMITED` row (12 `LOGIN_FAILURE` rows on that stack) |

Residual points: smoke section 16 writes audit rows, so it is opt-in (`SMOKE_LOGIN_LIMIT=1`) and `infra/DEPLOY.md` says never to set it on a production stack. The bucket is per exact address; the proxy listens on IPv4 only, and if IPv6 is ever enabled the bucket must be the /64 prefix (ADD-006, arc42 section 11). A clinic whose users share one public address can be locked out of sign-in for up to 15 minutes
by someone failing 20 times from that address (a success never counts, each account still locks at 5); this is
recorded in RISK-005 "Risks introduced by controls" and the numbers are the human's to approve in SR-042 AC 6.
Counting is in Redis, so a flush of Redis (or its loss) resets the counters. A Redis outage makes sign-in fail
with a server error, as it already did for the lockout and the session store. The activation routes stay
unthrottled (section 4b).

### 4d. Update after TASK-275: PRB-132 partly resolved

PRB-132 (production npm advisories) is partly resolved by TASK-275 (CR-012 D-23), in the commit of TASK-275. A commit cannot
name its own hash, so this document names the task; the human's sign-off of TASK-113 (section 8) records the hash of
the commit signed, which contains TASK-275. PRB-132 stays `open` in its record until the Cornerstone task of CR-012 D-25 is done too
(QA decision at TASK-275); the human closes it in MedTrace.

`react-router-dom` and `react-router` went from 7.18.0 to 7.18.8 (`^7.18.8`; the seven advisories OSV lists for 7.18.0
are fixed in 7.18.2 to 7.18.5, none for 7.18.8). `npm audit fix --omit=dev` without `--force` refreshed `postcss`,
`nanoid`, `source-map-js`, `js-yaml` and `brace-expansion` inside their majors, and `set-cookie-parser` followed
`react-router`. No source file changed. Section 5 gives the audit re-run. SOUP-027, 038, 039, 040, 041 and 043 carry the
version, the dated anomaly review and the reachability of each remaining advisory. `adm-zip` is the one advisory with a fix in major 5 that this task does not take: Cornerstone 5.27 and later (5.29.8 on 2026-12-21) no longer depend on `dcmjs`, and `dcmjs` 0.53.0 drops `adm-zip`; the upgrade is taken in a separate task (CR-012 D-25). Until then `adm-zip` is not reachable: no source map or built asset references it. PRB-132 is resolved in full only after that task.

| Check | Result |
|---|---|
| `npm audit --omit=dev` (npm 10.8.2, 2026-12-21) | before 19 (11 moderate, 8 high); after 12 (11 moderate, 1 high, 0 critical) |
| `npm ci` from the new lock | reproducible on Node 20.19.0 and Node 24.22.2 (npm 11.19.1); lock unchanged |
| lint, typecheck, `npx vitest run` (Node 20.19.0) | 0 errors; 64 files passed, 4 skipped; 957 tests passed, 24 skipped |
| `npm run build` | initial JavaScript 163.16 kB gzip, budget 165 kB |
| `run-ci.sh production`, chromium, firefox, webkit (project `medhub-t275`) | five workflow specs 144 passed, 3 skipped as before; `prb113` 1 passed; viewer controls and csp 6 passed; 150-slice series 9 passed |

## 5. Dependency audit

Date 2026-12-21 (about 07:10 UTC). Tools: uv 0.11.23; pip-audit 2.10.1 (run through `uvx`, it is not in the
backend environment) against the PyPI vulnerability source, reachable; Node v18.17.1 and npm 9.6.7 (CI uses
Node 24); the npm registry was reachable.

Backend, `uv export --frozen --no-hashes --no-emit-project` into a requirements file, then pip-audit:

- Runtime set (167 lines, `--no-deps --disable-pip`): "No known vulnerabilities found", exit 0.
- Runtime plus dev set (244 lines): exit 1, 3 vulnerabilities in 2 packages, both development tools:
  `black` 26.5.1 (CVE-2026-114134, fixed in 26.10.1) and `certifi` 2026.6.17 (PYSEC-2026-4320, fixed in
  2026.10.18).
- The editable local module `modules/dicom_viewer` was skipped by pip-audit (no version to deduce); it is
  first-party code.

Frontend:

- `npm audit --omit=dev`, commit reviewed: 19 vulnerabilities (11 moderate, 8 high, 0 critical) of 174 production
  packages: `react-router` and `react-router-dom` 7.18.0 (direct, high, fix 7.18.5; most advisories concern server
  rendering, two concern library mode: path-matching ReDoS and a `redirect()` open redirect, the app
  navigates only to fixed paths), `postcss`, `nanoid`, `source-map-js`, `js-yaml`, `brace-expansion` (high,
  fixes available, build-time or transitive), `adm-zip` through `dcmjs` 0.52.2 (high, no fix; not imported by
  the build and not in `dist/assets`), and moderate items in `@cornerstonejs/*`, `@kitware/vtk.js`, `fflate`,
  `glob`, `shelljs`, `uuid` (no fix). The `adm-zip` fix in Cornerstone 5.27 and later was found later (next item).
- `npm audit --omit=dev` re-run on the lock of TASK-275 (section 4d): 12 vulnerabilities (11 moderate, 1 high, 0
  critical). The high one is `adm-zip` 0.5.17 (its parents are `dcmjs` and the `@cornerstonejs/*` packages). It has a fix inside Cornerstone major 5: Cornerstone 5.27 and later (5.29.8 on 2026-12-21) no longer depend on `dcmjs`, and `dcmjs` 0.53.0 drops `adm-zip`; the upgrade is taken in a separate task (CR-012 D-25). Until then `adm-zip` is not reachable: no source map or built asset references it. The other advisories left are
  the moderate ones: `fflate`, `glob`, `shelljs`, `uuid` and the packages that depend on them. None of those has a fix
  inside the pinned versions, and none is in the built bundle or reachable (the package list of a source-mapped
  build holds none of `adm-zip`, `uuid`, `shelljs`, `glob`; `fflate` only through `decompressSync`); the reasoning is
  in the anomaly review of SOUP-038, 039, 040, 041 and 043.
- Full `npm audit`: 40 vulnerabilities (26 moderate, 9 high, 5 critical); 35 (26 moderate, 4 high, 5 critical) after TASK-275. The 5 critical are development
  tools: `vite` <= 6.4.5, `vitest`, `@vitest/coverage-v8`, `tinypool`, `cross-spawn` (Windows). They do not
  run in the deployed image. The raw outputs were not kept in the repository.

## 6. SR-033 AC 9 and SR-034 AC 8 against SR-023 AC 9

TASK-113 asked for a comparison because those two criteria once required the audit log to hold the account
e-mail address. After CR-012 D-10 they say "account identifier" and "the log does not contain the email
address" (SR-033 version 1.3, SR-034 version 1.6). The code agrees with the current text: the audit service has
closed shapes for action, target type and target id, no field holds an e-mail address, and the rows name the
account UUID (`audit/service.py:34-49`; the activation row `workers/email_tasks.py:159`; the group-member row
`api/test_group_member_by_email.py:155`). The type is read from the account record, which survives erasure.
There is no gap between those two criteria and SR-023 AC 9.

The one remaining gap in this family is SR-029 AC 5, which still asks for the "username (or attempted
username)" in the lockout row (PRB-133). The human decides whether SR-029 AC 5 follows the same rule as D-10
(identifier only, the attempted address is never logged) or whether the attempt is kept in another form (for
example a hash).

## 7. Decisions for the human

1. Criticality of PRB-126 to PRB-135 (the proposals above; PRB-126 `critical` or `major`), and whether PRB-126
   (Redis password), PRB-130 (activation scan, which breaks the approved SR-026 AC 6 while TC-018.6 reports it
   verified) and PRB-134 (login rate limit) are fixed before the release or released as known anomalies.
2. SR-022 AC 2 (PRB-131): field-encrypt more columns (names, date of birth, e-mail, appointments,
   `notification.message`, `attachment.filename`, `attachment.dicom_metadata`), or declare host or volume
   encryption a deployment prerequisite, document it in `infra/DEPLOY.md` and correct `docs/design/07`, `08`
   and `db/crypto.py`.
3. SR-025 AC 6 and 7 with PRB-109: the direction (server-side enforcement or an accepted deviation).
4. SR-029 AC 5: align the text with D-10 or keep the attempted username in some form (PRB-133).
5. The PRBs are not yet linked from CR-012 (`resolves`; PRB-134 and PRB-135 included). That edit is for the human; this review changed no
   CR, SR, RISK or ADD record and did not change PRB-103.
6. Signature below. A later change to the reviewed code needs the review repeated (TASK-113).

## 8. Signature

I have read this review. I accept the findings and decisions recorded for the commit named below.

Name: ______________________________  Date: ______________  Signature: ______________________________

Commit reviewed: ______________________________ (the commit that holds the CR-012 fixes; the human enters it when signing)
