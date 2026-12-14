---
id: "TASK-270"
type: task
title: "Add a group member by e-mail address and show why an addition fails"
status: approved
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
links:
  - target: "SR-014"
    relation: implements
  - target: "SR-027"
    relation: implements
  - target: "PRB-114"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-114", "backend", "frontend"]
---

# TASK-270 — Add a group member by e-mail address and show why an addition fails

- **Software item / unit:** SI-GROUPS (ADD-009) `AddMemberRequest`, `add_member` route, `GroupService.add_member`; web app `GroupMembers`
- **Implements:** SR-014 AC 3; SR-027 AC 3, AC 4
- **Mitigates:** none (PRB-114 is not safety-relevant; no RISK link)
- **Resolves:** PRB-114, through CR-012
- **Depends on:** TASK-111 approved. Independent of the other CR-012 tasks (can run in parallel with TASK-263 to TASK-269 if a second developer is available).
- **Size:** M (contract change: schema, OpenAPI, generated types)

## Objective

The member field does what its label says: an administrator adds a member by account id or by e-mail address, and any failure shows a clear message.

## Defect (from PRB-114)

`GroupMembers.tsx` sends what is typed as `accountId`; `AddMemberRequest.account_id` is a UUID, so an address gives 400 (`Input should be a valid UUID`); the mutation has no `onError`, so nothing is shown.

## Design decision (Architect)

- `AddMemberRequest` takes exactly one of `accountId` (UUID) or `email` (string); both or neither is 422. The service resolves the address with `AccountRepository.get_by_email` (same normalisation as login) and then applies the same rules as for an id. An unknown address is 404 `account-not-found` ("No account has this e-mail address."). The audit row names the account id only, never the address (SR-023).
- The web app sends `email` when the value contains `@`, else `accountId`; it shows the problem detail of any failure (SR-027 AC 3) and keeps the typed value.
- Alternatives: relabel the field "Account ID" (rejected: the account list does not show ids, so an administrator cannot complete the task from on-screen guidance, SR-027 AC 4); an account picker fed by the account list (rejected for now: larger UI change, depends on TASK-266 paging; a possible later improvement).
- No SR change.

## Files likely touched

- `backend/app/api/schemas/groups.py`, `backend/app/api/routers/groups.py`, `backend/app/groups/service.py`
- `backend/tests/groups/`, `backend/tests/api/`
- `backend/openapi/openapi.json`, `frontend/src/api/generated/openapi.ts`, `types.ts` alias if needed (regenerated per CLAUDE.md)
- `frontend/src/api/client.ts`, `frontend/src/core/admin/groups/GroupMembers.tsx` and its test
- `frontend/tests/e2e/profile.pw.ts` (remove the PRB-114 `test.fail`)

## Acceptance criteria

- [x] AC 1 — Reproduction first: a web test types an e-mail address, presses Add member and asserts the request body carries `email` and that a failure shows its message (fails before the fix: `accountId` sent, no message). In `profile.pw.ts` the `test.fail` of "a member can be added by e-mail address, as the field says (PRB-114)" is removed and the spec passes on three engines.
- [x] AC 2 — API: adding by e-mail and by id both add the member (204, real PostgreSQL); an unknown address is 404 with a clear detail; both or neither field is 422; the audit row has the account id and no address (log and audit assertions).
- [x] AC 3 — The OpenAPI export and `openapi.ts` are regenerated and committed; `npm run typecheck` passes with no hand-written request type.

## Verification

```
cd backend && uv run pytest -q tests/groups tests/api -k "group"
cd backend && uv run python -m app.export_openapi --output openapi/openapi.json && cd ../frontend && npm run generate:types
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/admin/groups
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts profile.pw.ts   # Node 20, started stack
```

Then every CI test set on Node 20 (`backend-quality`, `backend-tests`, `frontend-quality`, `frontend-tests`, `openapi-lint`, `image-pins`) and the five workflow specs on three engines. `traceability-check` on TASK-270, PRB-114, CR-012, TS-005, SR-014, SR-027: 0 errors.

## Record updates in this task

- **TS-005:** the SR-014 AC 3 case adds the e-mail path, the 404 and the message. QA re-approves.
- **ADD-009:** the request shape.
- **PRB-114:** Resolution filled; `investigating → resolved` when QA approves.

## Developer notes (handoff to QA)

- Backend: `AddMemberRequest` (`account_id: UUID | None`, `email: str | None`); `GroupService.add_member(actor, group_id, account_id=None, email=None)` refuses both or neither with the new `UnprocessableError` (422, after the authorisation check), resolves an address with `AccountRepository.get_by_email(email.strip().lower())` (the login normalisation) and raises the new `AccountNotFoundError` (404, type `account-not-found`) for an unknown id or address. The rest (idempotence, audit `group_id:account_id`) is unchanged; the existing endpoint has no rule on the account type, so none was added.
- The app maps every request-validation failure to 400, so the 422 is raised by the service, not by a Pydantic validator. OpenAPI shows both fields as optional.
- Frontend: `AddMemberRequest` alias in `types.ts`; `apiClient.addGroupMember(groupId, member)`; `GroupMembers.tsx` sends `email` when the value has `@`, shows the problem detail in an `Alert` and keeps the typed value.
- Reproduction first: the two new `GroupsPage.test.tsx` cases and seven API cases failed before the fix.
- Records: TS-005 1.8 (TC-005.9), TS-012 1.8 (TC-012.7 without PRB-114), ADD-009 1.3, PRB-114 1.3 (Resolution; still `investigating`), all `in_review`.

## QA review — round 1 (2026-12-14): APPROVED

Reviewed on HEAD 8f9f55f plus the task's uncommitted changes. No CRITICAL or HIGH finding.

- **M-1 (MEDIUM, carried) A value with no `@` that is not an account id gets a message that does not say what is wrong** — `frontend/src/core/admin/groups/GroupMembers.tsx:105-110`. A name ("Carol Doctor"), an address missing its `@` ("carol.example.com") or one with a full-width `＠` is sent as `accountId` and answered 400 `validation-error`. The page shows only the problem's `detail`, "Request validation failed." (QA web probe and real-PostgreSQL API probe). The account list shows no ids, so for an administrator every such value is a mistake, and SR-027 AC 3 asks for a message "identifying the problem". The e-mail path itself is correct. → Before sending, check the value: if it has no `@` and is not UUID-shaped, show "Enter the account's e-mail address or its account id." and send nothing. Or show the `errors[]` messages (`problemToMessage`) under the detail. Add one `GroupsPage.test.tsx` case. QA suggests the orchestrator fixes this before the commit or raises a minor PRB.
- **L-1 (LOW) The 422 detail says "not both" when neither field is sent** — `backend/app/groups/service.py:107`. `{}` and `{"accountId": null, "email": null}` get "Give either an account id or an e-mail address, not both." → Use "Give an account id or an e-mail address, but not both." or two details.
- **L-2 (LOW) The contract change is not documented beyond the schema** — `backend/app/api/routers/groups.py:101` and `docs/design/12-interfaces.md`. The route's OpenAPI `responses` has no `404`, although `account-not-found` is now a named type that the page relies on. TASK-263 (409) and CR-006 (503) documented theirs with `responses=`. arc42 §8/§12 have no row for: `email` added, `accountId` no longer required, new types `account-not-found` (404) and `unprocessable-entity` (422, the project's first 422), and an unknown id changed from `not-found` to `account-not-found`. The schema description also uses the Python names ``account_id``/``email``. → Add `responses={404: ...}` to the route (regenerate both files), a §12 row for CR-012, and the description in camelCase. Can go to the CR-012 documentation pass.
- **L-3 (LOW) Two claims in the notes and TS-005 are not tested.**
  - Mutant B7 moved the 422 check before the authorisation and was not caught. A test where a doctor posts `{}` and gets 403 would close it. Today a non-administrator gets 403 before the body is examined, and the only thing a caller learns earlier is a 400 for a malformed field (Pydantic, same as before).
  - Mutant B3e logged the upper-cased address and was not caught: `test_audit_row_has_the_account_id_and_no_address` checks `caplog` for the exact-case address only. QA probe with `"  PROBE.Person@Example.COM  "` and an unknown padded address found no form of the address in the log or the audit row. The audit row is pinned exactly: `target_id == "<group>:<account>"`. → Lower-case `caplog.text` before the check, and post a padded, mixed-case address in that test.
- **L-4 (LOW) TS-005 TC-005.9 Expected gives the e-mail detail for an unknown id too** — `TS-005` TC-005.9. The detail for an unknown id is "Account <id> not found.". → Quote the e-mail detail for the address case only.

**Developer's judgement points:**

1. **The 422 in the service, after the authorisation.** In this project, every request-validation failure and every cross-field mismatch is 400 `validation-error`: password and confirmation (`auth.py:149`, `activation.py:62`) and the appointment checks. This 422 is the first in the API. It follows the human-approved design (D-16) and the api-designer house rule, and `openapi.py` already lists 422 on every state-changing operation, so the contract stays valid. QA records the inconsistency as an observation for the architect, not as a finding. An unauthorised caller learns nothing about accounts: the order is authorisation (403), group (404), then 422/404 (the B9 mutant, no authorisation, is caught).
2. **No account-type rule.** SR-014 AC 3: "A system administrator can manually add or remove *a user*". ADD-009 `U-GRP-Membership` has no type rule, and the id path never had one. As intended.
3. **`not-found` to `account-not-found`.** `AccountNotFoundError` subclasses `NotFoundError`, so `except NotFoundError` still works. No client, spec or test matches the old type for this route: `seed.ts` sends `accountId` and expects 204, and `problemToMessage` and the page use `detail`.
4. **`@` routing.** The frontend trims the value before routing. An address with `@` and padding or mixed case is normalised by the server. A UUID never contains `@`. Every misroute goes to the `accountId` path (M-1).

**Enumeration:** `groups:manage_members` is granted only to SYSADMIN (`authz/service.py:294`). A SYSADMIN already holds `account:list`, whose `AccountResponse.email` lists every address. The 404 therefore reveals nothing new. The enumeration controls of SR-002 and SR-029 cover unauthenticated sign-in, which this route is not. Not a finding.

**What QA ran:**

- **AC 1, test first.** On a scratch copy of HEAD 8f9f55f (`git archive`) plus the two test files:
  - `test_group_member_by_email.py`: 7 failed, 1 passed (`test_add_by_account_id`, a characterisation test).
  - `GroupsPage.test.tsx`: the 2 new cases failed, the 7 others passed.
  - With the fix, all pass.
- **AC 2, real PostgreSQL (testcontainers).** 8 of 8 pass.
  - API probe: padded and mixed-case address gives 204; unknown address gives 404 `account-not-found`; `""` gives 404; nulls give 422; `{"email": 5}` gives 400.
  - The audit row is `(actor, GROUP_MEMBER_ADD, group_membership, <group>:<account>, SUCCESS, ip)`, with no address.
- **AC 3, contract.** A fresh `export_openapi` is byte-identical to `backend/openapi/openapi.json`, and `openapi-typescript` from it is byte-identical to `openapi.ts`. The `AddMemberRequest` alias in `types.ts` is a `components["schemas"]` alias. There is no hand-written request type.
- **Mutants:** 18 run, 16 caught (scratch copies `qa270m`). The two survivors are B3e and B7 (L-3).
  - Caught: case-sensitive lookup; no strip; address in `target_id`, in `target_type`, upper-cased in `target_id`, and logged as typed; both fields accepted; neither accepted; unknown address ignored; old `not-found` type; 422 changed to 400; no authorisation; frontend always sends `accountId`; detail not shown; no alert; field cleared on error.
- **e2e:** project `qa270e`, a fresh stack, cached `infra-*` images, backend `app` mounted from the working tree, a fresh `vite build`, under `caffeinate -dimsu`.
  - Five specs, Chromium, Firefox, WebKit and prb113: **142 expected, 0 unexpected, 0 flaky, 3 skipped**, 243 s.
  - "a member can be added by e-mail address (PRB-114)" passed on all three engines.
  - The expected failures are only the `test.fail`s of PRB-115, 116, 117, 119, 120 and 121.
  - `pmset` shows no sleep during the run. `down -v` ran; no container or volume is left.
- **CI sets (frontend on Node 20.19.0):**

  | Check | Result |
  |---|---|
  | `pytest --cov=app --cov-fail-under=85` | 1978 passed, 13 skipped, 96.04 % (`groups/service.py` 96 %, `errors.py` 100 %) |
  | `modules/dicom_viewer/tests` | 91 passed |
  | `infra/tests` | 189 OK |
  | `check_image_pins.py` | 0 |
  | `uv lock --check`, `ruff check .`, `black --check .`, `mypy app` | 0 |
  | `ruff format --check` on the 5 changed Python files | 0 |
  | `npm run lint`, `npm run typecheck` | 0 |
  | `npm test -- --run` | 899 passed, 24 skipped |
  | Prettier | `client.ts` and `GroupsPage.test.tsx` differ only in lines that differ identically at HEAD (pre-existing). The task's hunks are clean. `GroupMembers.tsx`, `types.ts` and `profile.pw.ts` are clean |

- **`traceability-check`** (TASK-270, PRB-114, CR-012, TS-005, TS-012, ADD-009, SR-014, SR-027; 169 records in scope): **0 errors**, 75 warnings (74 W5 status-of-target, 1 W6 pre-existing on CR-008).
- **Records:**
  - TASK-270, TS-005 1.8 and TS-012 1.8 are `approved`. TS-012 TC-012.7 drops PRB-114 from the expected-failure list, which matches the spec.
  - PRB-114 1.4 is `resolved`.
  - ADD-009 1.3 stays `in_review` for the human. Its request shape matches the code.

## Developer notes — QA follow-up

- **M-1:** `GroupMembers.tsx` checks the trimmed value before sending: no `@` and not UUID-shaped shows "Enter the account's e-mail address or its account id." and sends nothing (the typed value stays; typing clears the message). Tests in `GroupsPage.test.tsx`: three values (a name, `carol.example.com`, a full-width `＠`) failed before the check (3 failed, 10 passed) and pass; an account id is sent as `accountId`. The earlier add-by-id test now types a UUID instead of `a3`.
- **L-1:** the 422 detail is "Give an account id or an e-mail address, but not both." (`test_422_detail_fits_both_cases`).
- **L-2:** the route lists a `404` response (`account-not-found`); the schema description uses `accountId`; section 12 of arc42 has a new table "API contract changes of CR-012"; `openapi.json` and `openapi.ts` regenerated.
- **L-3:** `test_authorisation_comes_before_the_422` (a doctor posts `{}`: 403); the no-address test posts `"  PROBE.Person@Example.COM  "` and searches the log and the audit row in lower case.
- **L-4:** TS-005 1.9 (`in_review`) quotes "Account <id> not found." for an unknown id.

## QA follow-up check (2026-12-14): APPROVED

M-1 and L-1 to L-4 are fixed and verified. Nothing new to report above LOW.

- **M-1:** `handleAddSubmit` refuses a trimmed value with no `@` that is not UUID-shaped. It shows the message, sends nothing and keeps the value; typing clears the message.
  - The regex accepts the only form the API returns: lower-case, hyphenated, as `str(uuid)` gives it. The `/i` flag also accepts upper case.
  - The 32-hex, braced and `urn:` forms that Pydantic also parses are refused on the page with the message. Ids are never shown in those forms.
  - The two older tests were not weakened. The GroupsPage add-by-id test and `useMyModules.test.tsx` changed only the typed value, from `a3`/`a9` to a UUID. They keep every assertion, and the GroupsPage test still asserts the exact request body.
- **L-1:** the 422 detail is now "Give an account id or an e-mail address, but not both." (`test_422_detail_fits_both_cases`).
- **L-2:** the route lists `404`, the schema description says `accountId`, and arc42 §12 has a CR-012 table. A fresh export is byte-identical to `openapi.json`, and `openapi-typescript` output is byte-identical to `openapi.ts`.
- **L-3:** both survivors are now caught. B7 (422 before authorisation) is caught by `test_authorisation_comes_before_the_422`; B3e (upper-cased address logged) by the lower-cased `caplog` check.
- **L-4:** TS-005 1.9 quotes "Account <id> not found.".
- **Mutants (scratch `qa270m`), 8 run:** caught are F1 to F5 (F5 removes the pre-send check), B3e and B7. Two extra LOW probes survive, and are not findings: a case-sensitive regex and an unanchored regex. No test types an upper-case UUID, or a UUID embedded in other text.
- **CI sets (Node 20.19.0):**

  | Check | Result |
  |---|---|
  | `pytest --cov=app --cov-fail-under=85` | 1980 passed, 13 skipped, 96.04 % |
  | `ruff check`, `black --check`, `mypy app` | 0 |
  | `ruff format --check` on the 5 changed files | 0 |
  | frontend lint, typecheck | 0 |
  | frontend tests | 903 passed, 24 skipped |
  | Prettier | `GroupMembers.tsx` and `useMyModules.test.tsx` are clean. `GroupsPage.test.tsx` and `client.ts` differ only in the lines that differ identically at HEAD |

- **e2e:** project `qa270e`, a fresh stack, cached images, a fresh `vite build`, run under `caffeinate -dimsu`. "a member can be added by e-mail address (PRB-114)" gave 3 of 3 passed (Chromium, Firefox, WebKit). `down -v` ran; no container or volume is left.
- **`traceability-check`** on TASK-270, TS-005 and PRB-114: 0 errors.
- **Records:** TS-005 1.9 is `approved`. PRB-114 stays `resolved`, with its Resolution updated.

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-114, CR-012 plan row 10h, GitHub sancharly/medhub#30. `draft`.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-16), with the architect's choice: group members added by e-mail address. `draft`.
- 1.2 (2026-12-14) — Implemented (Software Developer role); handed to QA. `in_review`.
- 1.2 (2026-12-14) — QA review round 1: APPROVED (M-1 and L-1 to L-4 carried, see QA review). `approved` (status only; content unchanged).
- 1.2 (2026-12-14, QA follow-up) — QA round 1 findings M-1, L-1 to L-4 fixed by the Software Developer role; see "Developer notes — QA follow-up". Still `approved`.
- 1.2 (2026-12-14) — QA follow-up check: M-1 and L-1 to L-4 verified. Stays `approved` (status only; content unchanged).
