# 12 - Interfaces between Software Items

This section defines the interfaces between software items, as required by the software development plan. Two interface classes exist:

- **External interfaces** (system ↔ outside world) — specified in [`../specifications/api-design.md`](../specifications/api-design.md) (HTTP/JSON, OpenAPI 3.1) and section 03.
- **Internal interfaces** (item ↔ item, in-process) — specified here as method-level contracts. Items are Python packages; interfaces are abstract service classes injected via FastAPI DI. Frontend item interfaces are TypeScript module boundaries.

## 12.1 Internal backend interfaces

| Provider item | Interface                 | Consumers                                                            | Contract (key operations)                                                                                                                      |
|---------------|---------------------------|----------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------|
| SI-AUTHZ      | `AuthorizationService`    | SI-API, SI-CLINICAL, SI-ATTACH, SI-APPT, SI-MOD-DICOM-BE, SI-MODHOST | `authorize(actor, action, resource) -> Decision` (raises on deny); `decide(...) -> Decision` (allow plus basis, audited); `appointment_scope(actor)`; `effective_access(doctor_id, patient_id) -> bool` (union of grants, SR-036). Actions include the account, activation, module, consent and roster actions of section 8.2 |
| SI-AUTHZ      | `ConsentService`          | SI-APPT, SI-API (consent endpoints)                                  | `grant(patient_id, doctor_id, source)`, `revoke(grant_id|source)`, `list_grants(patient_id)` (SR-008, SR-036)                                  |
| SI-AUTHZ      | `ModuleAccessGuard`       | SI-MODHOST, SI-API                                                   | `is_module_enabled(account_id, module_key) -> bool` (SR-015)                                                                                   |
| SI-AUTH       | `SessionService`          | SI-API, SI-IDENTITY (lifecycle), SI-WORKER                           | `create_session(account)`, `resolve(session_id, slide=True) -> Session?` (`slide=False` validates without extending, used by `GET /me/modules`), `remaining_seconds(session) -> int` (relative seconds before the session ends; feeds `sessionExpiresInSeconds` and `expiresInSeconds`), `invalidate(session_id)`, `invalidate_all(account_id)` (SR-030, SR-034)          |
| SI-AUTH       | `PasswordService`         | SI-IDENTITY, SI-API                                                  | `validate_policy(account, password)`, `hash(password)`, `verify(hash, password)` (SR-025, SR-002)                                              |
| SI-AUDIT      | `AuditService`            | all security-relevant items                                          | `record(actor, action, target_type, target_id, outcome, ip)` append-only; `ip=None` uses the request's originating address; raises `AuditFieldError` for a value outside the closed shapes of section 8.4 (SR-023)                                                              |
| SI-CLINICAL   | `ClinicalDataService`     | SI-API, SI-MOD-DICOM-BE (via PlatformServices)                       | `list_entries(patient_id)`, `create_entry(...)` — all calls pre-authorized (SR-012, SR-006)                                                    |
| SI-ATTACH     | `AttachmentService`       | SI-API, SI-MOD-DICOM-BE, SI-CLINICAL                                 | `store(entry_id, file) -> Attachment` (chunked, refuses over `attachment_max_bytes`), `open_stream(...)` (router path: checksum pass, then a second read bound by `If-Match`; section 6.12), `open(actor, attachment_id, max_bytes=None) -> (bytes, content_type, filename)` (module path; with `max_bytes` refuses from the stored size before reading) (SR-013, SR-017 AC 6)                                                   |
| SI-IDENTITY   | `AccountService`          | SI-API, SI-AUTH                                                      | `create(creator, data)`, `activate(token, password)`, `deactivate/reactivate/delete(account_id)`, `erase(account_id)` (SR-032/033/034/024)     |
| SI-GROUPS     | `GroupService`            | SI-API, SI-AUTHZ                                                     | `create_group`, `membership(...)`, `set_module_enabled(group_id, module_key, bool)`, `groups_of(account_id)` (SR-014, SR-015)                  |
| SI-APPT       | `AppointmentService`      | SI-API                                                               | `create(...)`, `confirm(id, patient)`, `decline(id, patient)`, `list_for(actor)` (SR-010, SR-035)                                              |
| SI-PERSIST    | repositories              | all data items                                                       | typed repository methods, parameterized queries (SR-031.1)                                                                                     |
| SI-WORKER     | task interface            | SI-IDENTITY, SI-APPT, SI-AUTH                                        | `send_activation_email(account_id, <encrypted token>)`, `send_erasure_code_email(<encrypted address>, <encrypted code>, dataset_id)`, `send_appointment_notification(...)`, `propagate_session_kill(account_id)` (SR-033/035/034)                      |
| SI-MODHOST    | `PlatformServices` facade | all modules (SI-MOD-DICOM-BE, future)                                | bundles `authorization`, `clinical`, `attachments`, `audit` — the **only** way a module touches PHI (SR-016.3). `attachments.open(actor, id, max_bytes=...)` is the call the DICOM module uses for the stored-size bound                                 |
| SI-MODHOST    | `RouterRegistry`          | all modules                                                          | `mount(module_key, APIRouter)` under `/api/v1/modules/{key}` (SR-016)                                                                          |

### Module contract (provider: SI-MODHOST; implementer: each module)

```python
class ModuleManifest:
    module_key: str
    name: str
    version: str
    required_permissions: list[str]
    def register(self, registry: RouterRegistry, services: PlatformServices) -> None: ...
```

Invariants (verified in module integration tests):

- A module **must not** import another item's internals or access `SI-PERSIST` directly for core entities.
- A module imports from the platform only the names on the allow-list kept in `backend/tests/modules/test_module_boundary.py` (`ALLOWED_PLATFORM_NAMES`), by name and by defining module: `app.modules.contract` (`AuditOutcome`, `PlatformServices`, `RouterRegistry`), `app.api.deps` (`get_current_user`, `get_platform_services`), `app.api.errors` (`AuthorizationError`, `ProblemDetail`, `ValidationProblem`), `app.audit.actions` (`AuditAction`) and `app.modules.module_settings`. A new name needs a design decision (ADD-014); any other `app` import, `from app import x`, `import app...` or string constant naming `app` is refused. The static check does not see a non-literal dynamic import (stated limit).
- A module reads a platform setting only through `app.modules.module_settings` (`U-MH-ModuleSettings`): one accessor per setting, today `dicom_max_stored_bytes()` and `dicom_max_decoded_bytes()`. It never imports `app.core.config` (SR-016 AC 3).
- All PHI access goes through `PlatformServices`, so SR-005 authorization and SR-023 audit always apply (SR-016.3).

### Operational interfaces (CR-004)

| Interface | Provider | Consumers | Contract |
|-----------|----------|-----------|----------|
| `python -m app.db.roles` | SI-PERSIST (`U-PER-Roles`) | `db-migrate` | Creates or refreshes the runtime role named in `DATABASE_URL`; exit non-zero for an unsafe existing role |
| `python -m app.db.reencrypt --check`, `--apply [--batch-size N]`, `--verify-key-ids` | SI-PERSIST (`U-PER-Crypto`) | operator, `db-migrate` | Exit 0 ready; 3 rotation pending (`--check`); 1 refused or failed; prints counts, key ids, table and column names and row ids, never a value |
| `app.core.secret_settings.enforce()` / `check` | SI-DEPLOY (`U-DEP-SecretRule`) | API lifespan, `worker_init`, `beat_init`, `db-migrate`, `object-store-preflight` | Raises or exits with a message naming the setting |
| `app.core.client_address.current_client_address()` | SI-API (`U-API-ClientAddress`) | SI-AUDIT, `U-API-RateLimit` | Originating address of the current request, `None` outside a request |

### Settings (environment)

Complete list and generation commands: `infra/DEPLOY.md`, "Secret settings", and `infra/.env.example`.

| Setting | Status | Note |
|---------|--------|------|
| `DATABASE_OWNER_URL` | new | Owner connection, `db-migrate` only; required; its user and password must differ from `DATABASE_URL`'s |
| `DATABASE_URL` | changed | Now names the unprivileged runtime role (`medhub_app`), not the owner |
| `TRUSTED_PROXIES` | new | Comma-separated addresses or CIDR blocks; empty trusts nothing; set to `10.77.77.2` in Compose |
| `AT_REST_ENCRYPTION_KEY_ID` | new | Required, not secret; 1 to 32 characters of `a-z`, `0-9`, `-` |
| `CLINIC_TIME_ZONE` | new (CR-012) | Required, not secret; IANA `Region/City` name of the clinic's time zone; the start-up refuses an empty, unknown, fixed-offset or abbreviated value; appointment times are typed, shown and mailed in it |
| `AT_REST_ENCRYPTION_RETIRED_KEYS` | new | Optional `id:key,id:key`, decryption only |
| `OBJECT_STORE_SSE_KEY` | new | Required by the object store and preflight; base64 of 32 bytes; must differ from the field keys |
| `OBJECT_STORE_VOLUME` | new | Optional; set only by the SSE-key copy procedure |
| `CORS_ORIGINS` | changed | An empty value now means no CORS (`[]`) |
| `SESSION_SIGNING_KEY` | removed | Sessions are opaque tokens (PRB-018); a leftover value is ignored |
| `SMTP_PASSWORD` | changed | Required only when `SMTP_USER` is set |

### Settings added by CR-006

| Setting | Code default | Deployed (Compose) | Note |
|---------|--------------|--------------------|------|
| `API_THREADPOOL_SIZE` | 15 | 20 | AnyIO thread limit and Redis pool size; must not exceed `DB_POOL_SIZE + DB_MAX_OVERFLOW` (start-up refuses otherwise) |
| `DB_POOL_SIZE` | 5 | 20 | SQLAlchemy pool |
| `DB_MAX_OVERFLOW` | 10 | 20 | Extra connections |
| `DB_POOL_TIMEOUT` | 30 | 10 | Seconds to wait for a connection |
| `ATTACHMENT_MAX_BYTES` | 157286400 | 157286400 | 150 MiB; the proxy allows 151m |
| `DICOM_MAX_STORED_BYTES`, `DICOM_MAX_DECODED_BYTES` | 157286400, 1073741824 | same | Read by the DICOM module through `module_settings` |

### Problem response added by CR-012 (TASK-274)

| Status | Problem type | When | Notes |
|--------|--------------|------|-------|
| `429` | `rate-limited` | `POST /auth/login`: the originating client address has 20 failed sign-in attempts in the current 900-second window, or the request has no peer address | `Retry-After` is the seconds left in the window; the same body for any account name; the credentials are not evaluated. Additive: the 429 is documented on the operation, so `openapi.json` and `openapi.ts` gain a response entry and no schema changes |

### Problem responses added by CR-004

| Status | Problem type | When | Notes |
|--------|--------------|------|-------|
| `503` | `session-cap-contention` | `POST /auth/login` could not apply the session cap after 20 attempts | `Retry-After: 1`; no session stored; the client may retry at once |
| `400` | `validation-error`, rule `filename_max_bytes` | Attachment upload with a file name over 255 UTF-8 bytes | Never truncated; nothing written. A name with dot segments still answers 500 (PRB-073, open) |
| `502` | `attachment-integrity-failure` | Attachment content does not match the stored SHA-256 | Existing; audited as FAILURE |

### API contract changes of CR-006

Checked against `backend/openapi/openapi.json` (regenerated; `frontend/src/api/generated/openapi.ts` follows from it).

| Endpoint | Change | Contract |
|----------|--------|----------|
| `GET /api/v1/me` | New required field | `MeResponse.sessionExpiresInSeconds` (integer): seconds left in the session when the response is sent; the client adds it to the time it received the response |
| `POST /api/v1/auth/session/extend` | New required field | `SessionExtendResponse.expiresInSeconds` (integer) beside `expiresAt` |
| `POST /api/v1/auth/password` | Status change | A wrong current password answers `400` `validation-error` with `errors[]` entry `field: currentPassword`, `rule: CURRENT_PASSWORD_INCORRECT`; it was `401`. The documented responses are 204, 400, 401, 403, 422. A mismatch of the new password and its confirmation is also 400 |
| `GET /api/v1/me/modules` | Behaviour only | The session is validated but not extended; every other authenticated route still slides it. Response unchanged |
| `DELETE /api/v1/accounts/{id}` | New response | `503` `erasure-notification-unavailable` with `Retry-After: 30`: the retrieval-code e-mail could not be queued, the erasure was rolled back and nothing changed. Additive (documented in the OpenAPI `responses`) |

Everything else is unchanged: the attachment routes keep their signatures (the upload still takes `UploadFile`), so CR-006 did not alter the OpenAPI document for them. A `2xx` now means the change is committed (section 8.6).

### Module endpoint of CR-008

The table lists the responses CR-008 added or changed, and the unchanged `401`, `403` and `404` of every module route.

Provider `SI-MOD-DICOM-BE`, mounted under `/api/v1/modules/dicom-viewer` when the module is installed (section 7). The module router is not part of the core OpenAPI export (`backend/openapi/openapi.json`), so no generated type changes; the route's `responses=` documents it. Layout and rules: ADD-015.

| Endpoint | Response | Contract |
|----------|----------|----------|
| `GET /api/v1/modules/dicom-viewer/studies/{attachment_id}` | `200` `application/dicom` | Without `frame`: the stored object, byte for byte, for any transfer syntax |
| `GET /api/v1/modules/dicom-viewer/studies/{attachment_id}?frame=N` | `200` `application/octet-stream` | The samples of frame N (`ndarray.tobytes()`, no header); byte layout in ADD-015 "Frame response". Frame decoding supports five lossless transfer syntaxes (ADD-015); `frame` is a non-negative integer |
| same | `400` `dicom_transfer_syntax_unsupported` | Added by CR-008: a transfer syntax outside the allow-list, or none declared; the problem names the UID when it is well formed. The object stays downloadable whole |
| same | `400` other rules | `dicom_stored_size_exceeded` (150 MiB), `dicom_decoded_size_exceeded` (inflated or declared size over 1 GiB), `dicom_decode_failed` (not decodable, or not matching the header's frame shape and count); a frame number out of range |
| same | `401`, `403`, `404` | As for every module route, not changed by CR-008: `401` no valid session; `403` the module is not enabled for the user, or the user may not open the attachment; `404` the attachment or its stored object does not exist |
| same | `502` | Stored object failed its checksum verification |

### API contract changes of CR-012 (TASK-270, PRB-114; TASK-271, PRB-125)

Checked against `backend/openapi/openapi.json` (regenerated; `frontend/src/api/generated/openapi.ts` follows from it).

| Endpoint | Change | Contract |
|----------|--------|----------|
| `POST /api/v1/groups/{group_id}/members` | Request changed | `AddMemberRequest` takes exactly one of `accountId` (UUID) or `email` (string); both are optional in the schema. The address is trimmed and lower-cased as at sign-in. The audit row `GROUP_MEMBER_ADD` names `group_id:account_id`, never the address |
| same | New response | `422` `unprocessable-entity`: both fields or neither; checked after the authorisation, so a caller without `groups:manage_members` gets `403` first. The first `422` problem of the API (request-validation failures stay `400`) |
| same | New response, type changed | `404` `account-not-found`: no account has the address ("No account has this e-mail address.") or the id ("Account <id> not found."). An unknown id answered `404` `not-found` before; `account-not-found` is a subtype with the same status, so `404` handling is unchanged. An unknown group stays `404` `not-found` |
| `GET /api/v1/patients/{patient_id}/attachments` | New endpoint | `200` a list of `AttachmentResponse` (the existing schema, with `clinicalEntryId`) for all of the patient's entries, ordered by entry, then `createdAt`, then `id`; metadata only. Same decision as `GET /clinical-entries/{entry_id}/attachments` on that patient (`clinical:read`): `403` `AUTHZ_DENIED` for another patient, a doctor without an active consent, an administrator and a system administrator; `401` unauthenticated. One `AUTHZ_ALLOWED` and one `ATTACHMENT_ACCESS` row per allowed call (section 8.4). The per-entry endpoint is unchanged |

### API contract changes of CR-007

Checked against `backend/openapi/openapi.json` (regenerated; `frontend/src/api/generated/openapi.ts` follows from it).

| Endpoint | Change | Contract |
|----------|--------|----------|
| `POST /api/v1/clinical-entries/{entry_id}/attachments` | New response | `503` `upload-storage-unavailable` with `Retry-After: 30`: the upload body could not be spooled to temporary storage; logged, nothing stored. Additive (documented in the OpenAPI `responses`); no schema, parameter or request-body change |

The successful login response always carries `evictedSession` (boolean, camelCase); it is `true` when the login evicted the oldest session (SR-030 AC 7).

## 12.2 Internal frontend interfaces

| Provider item   | Interface         | Consumers                       | Contract                                                                                               |
|-----------------|-------------------|---------------------------------|--------------------------------------------------------------------------------------------------------|
| SI-FE-APICLIENT | typed `ApiClient` | SI-FE-AUTH, SI-FE-CORE, modules | hand-written methods; request/response types generated from OpenAPI; attaches session cookie + CSRF (SR-031.3) |
| SI-FE-AUTH      | `useMe()`         | SI-FE-SHELL, SI-FE-AUTH, SI-FE-CORE | the only reader of `GET /me` (query key `queryKeys.me`, no retries); exposes `sessionExpiresInSeconds` to the idle timer (SR-030 AC 8) |
| SI-FE-MODREG    | `useMyModules()`  | `ModuleGate`, `AttachmentItem`, `AppNavigation` | the only reader of `GET /me/modules`; polls every 50 s while the tab is visible, refetches on focus and mount, keeps the last list on error; admin module and membership mutations invalidate it (SR-015 AC 5) |
| SI-FE-APICLIENT | `ProblemError` type | SI-FE-AUTH, SI-FE-CORE | derived from the generated `ProblemDetail` schema in `frontend/src/api/problem.ts`; uploads use the shared `request()` |
| SI-FE-SHELL     | `ShellServices`   | SI-FE-CORE, modules             | navigation, confirmation dialog, error toast, layout slots (SR-027)                                    |
| SI-FE-SHELL     | `routeRoles` (`frontend/src/core/nav/routeRoles.ts`) and `RequireRole` | SI-FE-SHELL (`navConfig.ts`, `App.tsx`) | role table per route path, the only source for both the navigation and the route guard (SR-005, SR-009; defence in depth) |

**Frontend module contract (built; [ADR-0026](adr/0026-frontend-module-contract-routes-and-attachment-actions.md), amends ADR-0005).** Provider `SI-FE-MODREG` (`frontend/src/modules/registry/types.ts`); implementer each frontend module (today `SI-MOD-DICOM-FE`); consumers `SI-FE-SHELL` (`moduleRoutes()` in `App.tsx`, `AppNavigation`) and `SI-FE-CORE` (`AttachmentItem`).

```ts
interface FrontendModule {
  moduleKey: string;                  // equals the backend manifest key
  routes: ModuleRoute[];              // mounted under /modules/<moduleKey>/
  attachmentActions?: AttachmentAction[];
  navItem?: NavItem;                  // optional global entry; the DICOM viewer has none
}
interface ModuleRoute {
  path: string;                       // relative; never absolute, never containing ".."
  lazyComponent: () => Promise<{ default: React.ComponentType }>;
}
interface AttachmentAction {
  label: string;
  appliesTo: (a: Attachment) => boolean;
  to: (a: Attachment, ctx: { entryId: string }) => string; // in-app route, never an API URL
}
interface ModuleRegistry {
  register(module: FrontendModule): void;   // invalid or duplicate moduleKey, or a bad route path, throws
  list(): readonly FrontendModule[];
}
```

- `register` does not load module code; the only caller of `register` is `registerModules.ts`, run from `main.tsx` before the first render (SR-016 AC 1).
- A route is served at `/modules/<moduleKey>/<path>` behind `ModuleGate`; an attachment action and a `navItem` are shown only when the key is in `useMyModules()` (SR-015 AC 3, AC 5; SR-016 AC 2). Roles are not part of the contract, and module routes have no entry in `routeRoles`.
- The viewer descriptor (`frontend/src/modules/dicom-viewer/descriptor.ts`): key `dicom-viewer`, route `entries/:entryId/studies/:attachmentId`, action "Open in viewer" for content type `application/dicom`.
- The viewer takes the study only from `ApiClient.getDicomStudy` (the module endpoint of section 12.1, whole object, no `frame`; SR-017 AC 11). To name the MedHub patient next to the image it also reads `listAttachments` of the entry (the patient the server returns for the attachment), `useMe()` and, for a doctor, `apiClient.listPatients()` (`useMedHubPatient.ts`; SR-017 AC 12). Its one outward library boundary is `cornerstone.ts` (section 8.16).

## 12.3 Item dependency rules (enforced in review)

1. Data items (SI-CLINICAL, SI-ATTACH, SI-APPT, SI-IDENTITY, SI-GROUPS) **must** call `AuthorizationService` before returning protected data; they never re-implement access checks (SR-005, deny-by-default).
2. Security-relevant operations **must** call `AuditService` (SR-023).
3. Only SI-PERSIST talks to PostgreSQL; only SI-ATTACH talks to object storage; only SI-AUTH/SI-WORKER talk to Redis.
4. Modules depend **only** on `PlatformServices` (backend) and `ModuleRegistry` (frontend; ADR-0026) — never on other items directly (SR-016).
5. All cross-item interfaces are typed; the external contract is the OpenAPI document, expected to pass lint in CI (NFR-006).

> The machine-readable external contract (`/api/v1/openapi.json`) plus this section together constitute the "definition of interfaces between software items" output of the Architecture design activity.
