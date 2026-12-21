---
id: "TASK-271"
type: task
title: "List the attachments of a patient's clinical entries in one request"
status: approved
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-12-19"
updated: "2026-12-19"
links:
  - target: "SR-026"
    relation: implements
  - target: "SR-013"
    relation: implements
  - target: "RISK-007"
    relation: mitigates
  - target: "SR-006"
    relation: relates_to
  - target: "SR-007"
    relation: relates_to
  - target: "SR-023"
    relation: relates_to
  - target: "RISK-006"
    relation: relates_to
  - target: "ADD-012"
    relation: relates_to
  - target: "PRB-125"
    relation: relates_to
  - target: "TASK-112"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-125", "backend", "frontend", "performance", "control:design"]
---

# TASK-271 — List the attachments of a patient's clinical entries in one request

- **Software item / unit:** SI-ATTACH (ADD-012) new unit `U-ATT-List` (`GET /patients/{patient_id}/attachments`, `AttachmentService.list_patient_attachments`, `AttachmentRepository.list_for_clinical_entries`); web app SI-FE-CORE (ADD-020) `U-FEC-ClinicalEntries` (`ClinicalEntryList`, `AttachmentUpload`), SI-FE-APICLIENT (ADD-023) `apiClient`
- **Implements:** SR-026 AC 1 (with AC 9's 500-entry patient), AC 6 (the new lookups are served by indexes); SR-013 AC 3 (an authorized user reaches the attachments of the entries they may view)
- **Unchanged and re-verified:** SR-006 AC 2, AC 3; SR-007 AC 2, AC 3; SR-023 AC 2, AC 7, AC 9, AC 10
- **Audit trail:** deliberately changed for the new list only (CR-012 D-22): one `ATTACHMENT_ACCESS` row per call, targeting the patient; the per-entry list keeps its rows
- **Mitigates:** RISK-007 (the SR-026 control "performance budgets so routine operations stay usable")
- **Resolves:** PRB-125, through CR-012 (D-21)
- **Depends on:** nothing unfinished (TASK-111 and TASK-255 are approved). TASK-112 is rerun after this task is approved; TASK-113 (security review, `draft`) must include the new endpoint.
- **Size:** M (contract change: one new path, OpenAPI and generated types regenerated; no new schema)

## Objective

The clinical entries page asks for the attachments of all the patient's entries in one request, so the number of attachment requests does not grow with the number of entries, and the 500-entry page of SR-026 AC 9 is complete within 3 s p95 under normal load. Who may see what does not change. The page's listing is audited as one access to the patient's attachments per call instead of one per entry (D-22).

## Defect (from PRB-125)

`ClinicalEntryList` mounts one `EntryAttachments` per entry, each running `apiClient.listAttachments(entryId)`: one `GET /clinical-entries/{id}/attachments` per entry, 500 for the AC 9 patient. The browser runs six at a time, so the last links appear after about 6 s (TASK-112 run of 2026-12-18: `completeMs` p95 6147 ms; the entries themselves at 389 ms). Each of those requests also commits its own `AUTHZ_ALLOWED` row on the independent audit pool (ADR-0016), so the page costs about 1000 audit writes.

## Design decision (Architect)

**Chosen: one read endpoint per patient, `GET /patients/{patient_id}/attachments`**, in the attachments router (SI-ATTACH), returning `list[AttachmentResponse]` (the existing schema, which already carries `clinicalEntryId`), ordered by clinical entry, then `createdAt`, then `id`.

Service `AttachmentService.list_patient_attachments(actor, patient_id)`:

1. **Authorization, as today.** One `authorize(actor, "clinical:read", Resource(resource_type="attachment", owner_id=None, patient_id=patient_id))`: the same action and resource the per-entry list builds from `entry.patient_id`. A patient is allowed for their own id only; a doctor only with an active consent; every other caller and a denied decision get the same 403 and the same `AUTHZ_DENIED` row as the per-entry list. One decision per request, so one `AUTHZ_ALLOWED` row (SR-023 AC 7: one decision, one entry).
2. **Rows read through the entries, as today.** The patient's entry ids by the indexed lookup by patient (`clinical_entry.patient_id`), then the attachments with `clinical_entry_id IN (...)` by the indexed lookup by clinical entry (both already in SR-026 AC 6; same pattern as `ErasureRepository.entries_with_attachments`). The result is by construction the union of what the per-entry list returns for each of the patient's entries; the denormalised `attachment.patient_id` is not relied on.
3. **Audit: one access row per call (D-22).** One `ATTACHMENT_ACCESS` SUCCESS row per call, `target_type="patient"`, `target_id=<patient id>`, written in the request transaction after the read, so it is committed before the response (SR-023 AC 10). With the `AUTHZ_ALLOWED` row of step 1, an allowed call writes two audit rows whatever the number of entries, instead of about 1000. A patient with no entries gets an empty list and the same two rows (an access to the patient's attachment list did happen). A denied call writes the same `AUTHZ_DENIED` row as today and no `ATTACHMENT_ACCESS` row.
   - **Target `patient`, a new member of the closed `target_type` set** (one UUID, the existing shape), in `backend/app/audit/service.py` and arc42 §8.4. Reusing `attachment` would put a patient id where every other `ATTACHMENT_ACCESS` row has an entry or attachment id; reusing `clinical_entry` (as `CLINICAL_ACCESS` of the entries list does) carries the same ambiguity. A distinct type makes "who listed patient P's attachments" one query and keeps the per-entry rows unambiguous.
   - **What the row records, against the audit SRs.** SR-023 AC 2 asks for actor, target patient and timestamp for an access to clinical data: the row holds exactly these, plus outcome and source address (AC 6). AC 7 asks for one entry per authorization decision: one decision, one `AUTHZ_ALLOWED` row. AC 9 fixes the fields to typed shapes: the row needs no new field.
   - **Reconstructing what was listed (RISK-006 hazard: "recorded without the information needed to reconstruct them").** The response lists metadata only (names, types, sizes, links), never content; opening or downloading a file is still audited per attachment by `U-ATT-Fetch`. Clinical entries and attachments are never updated, moved or deleted by the application except by erasure, which removes all of a patient's entries and attachments at once. So, for the list a call returned, every attachment a call returned has a `created_at` before the row's timestamp, so the candidates are the patient's attachments created up to that timestamp. `created_at` is PostgreSQL `now()`, the start of the upload's transaction, which `AttachmentService.store` opens before it streams the file (up to 150 MiB) to the object store, while the row's timestamp is taken by the API after the read. The candidates can therefore also include any upload that was in progress during the read (started before it, committed after it): possible extra items over a window as long as one upload, never a missing item, as long as the database and the API share one clock (one host, ADR-0010). After an erasure, the per-entry rows of today would point at deleted entries as well; nothing is lost relative to today.
   - **Not chosen:** entry ids in the row (a list does not fit the one-UUID shape; it would need a free-form field of up to about 18 kB per call, against the typed-field control of SR-023 AC 9); the count of entries or attachments (a new `target_id` shape for a number the database already gives as above).
   - The per-entry endpoint keeps its audit behaviour exactly: one `AUTHZ_ALLOWED` row and one `ATTACHMENT_ACCESS` row targeting the entry per call.

An unknown or erased patient id behaves as `GET /patients/{id}/clinical-entries` does for the same caller (403 or an empty list, decided by the same policy); it never reveals more than that route.

Web app: `ClinicalEntryList` takes `patientId` and runs one query, key `["attachments", "patient", patientId]`, `apiClient.listPatientAttachments(patientId)`; it groups the result by `clinicalEntryId` and passes each entry its list (`AttachmentItem` unchanged). `AttachmentUpload` also invalidates the new key, so a file attached on the page appears as it does today. While the query loads, or if it fails, the entries are shown without links, as today. `ClinicalEntriesPage` (and through it `MyRecordsPage`) passes the patient id.

The per-entry `GET /clinical-entries/{entry_id}/attachments` stays as it is: the DICOM viewer (`useMedHubPatient.ts`) uses it for one entry.

**Alternatives considered**

| Option | Why not |
|---|---|
| Attachments embedded in each entry of `GET /patients/{id}/clinical-entries` | Couples SI-CLIN to SI-ATTACH and changes the entries contract; the entries list writes only `CLINICAL_ACCESS`, so the attachment trail would change or the clinical service would have to write attachment audit rows. Saves one request only. |
| Load attachments only for the entries on screen (virtualised list or intersection observer) | Still one request per entry, so the count grows as the user scrolls; adds a virtualised list and changes find-in-page and keyboard behaviour; the 500 audit decisions per full scroll remain. |
| One `ATTACHMENT_ACCESS` row per entry of the patient (the 1.0 plan: the per-entry rows of today, written by the one call) | Keeps a query by entry id working, but writes up to 500 rows per page load in the request transaction, the cost that could still miss the budget; the human chose one row per call at the plan gate (D-22). |
| Raise the browser's parallelism (HTTP/2 at nginx) | Leaves 500 requests and 1000 audit writes per page; does not bound the count. |
| Change the 3 s budget or read it as "entries shown" only | Excluded by D-21. |

**Records:** no SR change: SR-026 AC 1 and AC 6 already state the budget and name both lookups; SR-013 has no audit criterion for listing; SR-023 AC 2, AC 7 and AC 9 are met by the per-call row as stated above and do not fix a per-entry granularity. ADD-012 1.11 (`in_review`) describes `U-ATT-List` with the per-call row, marked "planned". ADD-013 needs no change: it states the closed set and points to arc42 §8.4 for the shapes, which this task updates. RISK-006 1.10 (`in_review`) records the changed granularity in its CR-012 change analysis and in "Risks introduced by controls" (scores unchanged, 2 x 2, acceptable). RISK-007 needs no content change now: its SR-026 row is re-evidenced by the TASK-112 rerun and re-scored in TASK-258. No ADR: a read endpoint in the existing pattern, no new technology; the audit granularity is a human decision recorded as D-22. No SOUP change.

## Files likely touched

- `backend/app/api/routers/attachments.py`, `backend/app/attachments/service.py`, `backend/app/db/repositories/attachment_repo.py`, `backend/app/audit/service.py` (`patient` in `_TARGETS`) (entry ids from `ClinicalRepository.list_for_patient` or an id-only variant)
- `backend/tests/attachments/test_patient_attachment_list.py` (new, real PostgreSQL), `backend/tests/api/test_attachments_router.py`
- `backend/openapi/openapi.json`, `frontend/src/api/generated/openapi.ts` (regenerated per CLAUDE.md; `Attachment` alias in `types.ts` already exists)
- `frontend/src/api/client.ts`, `frontend/src/core/clinical/ClinicalEntryList.tsx`, `ClinicalEntriesPage.tsx`, `AttachmentUpload.tsx`, `ClinicalEntriesPage.test.tsx` (or a new `ClinicalEntryList.test.tsx`)
- `docs/design/12-interfaces.md` (CR-012 contract table: the new path); `docs/design/08-cross-cutting-concepts.md` §8.4 (`patient` in the typed-field list); `docs/design/06-runtime-views.md` if a view shows the page's attachment requests

## Acceptance criteria

- [x] AC 1 — Bounded requests, test first: a web test renders the clinical entries page for a patient with 1 entry and with 50 entries (MSW) and counts the attachment requests: exactly one `GET /patients/{id}/attachments` in both cases and no `GET /clinical-entries/{id}/attachments` (fails before the fix: 1 and 50 per-entry requests). Each entry shows its own attachments ("Open in viewer" and "Download" links) and only its own; an entry without attachments shows none; an attachment uploaded on the page appears after the upload (the new key is invalidated).
- [x] AC 2 — Access control unchanged (real PostgreSQL): the patient gets their own attachments and 403 for another patient's id; a doctor with an active consent gets them; a doctor without consent, or whose consent was revoked, gets 403; an administrator and a system administrator get 403, as on the per-entry list; unauthenticated is 401. For a seeded patient with several entries, some without attachments, the result equals the union of the per-entry lists, in the stated order, and contains no attachment of another patient.
- [x] AC 3 — Audit as decided in D-22 (real PostgreSQL): an allowed call writes exactly one `AUTHZ_ALLOWED` row (target `attachment`, the patient id) and exactly one `ATTACHMENT_ACCESS` SUCCESS row (target `patient`, the patient id, the actor, the source address), for a patient with 0, 1 and 50 entries; both are committed before the response (a failing commit serves nothing, SR-023 AC 10). A denied call writes one `AUTHZ_DENIED` row and no `ATTACHMENT_ACCESS` row. The writer accepts `patient` with a UUID and refuses it with any other shape (SR-023 AC 9). The per-entry endpoint still writes one `AUTHZ_ALLOWED` and one `ATTACHMENT_ACCESS` row targeting the entry, and its tests are unchanged.
- [x] AC 4 — Indexed and constant: the call issues a fixed number of queries whatever the number of entries (query count for 1 and 50 entries equal); `EXPLAIN` of the two lookups on a seeded database uses `ix_clinical_entry_patient_id` and `ix_attachment_clinical_entry_id`, no sequential scan (SR-026 AC 6).
- [x] AC 5 — Contract: `openapi.json` and `openapi.ts` regenerated and committed; `npm run typecheck` passes with no hand-written type; `openapi-lint` green.
- [x] AC 6 — No regression end to end: the five workflow specs pass on Chromium, Firefox and WebKit, including the three `clinical.pw.ts` cases that open a study from an entry (doctor after upload, patient, patient from the navigation).
- [x] AC 7 — Then TASK-112 is rerun under SR-026 AC 9 load (its `perf` group, same host rules): the 500-entry page is complete (`completeMs`) within 3 s p95, the page issues one attachment request per load, and the other pages and AC 2, AC 3 stay within budget. The result is recorded in TASK-112 and TS-018 TC-018.13. A miss stays a PRB (PRB-125 reopened as `investigating`), not a change of the budget.

## Verification

```
cd backend && uv run pytest -q tests/attachments tests/api/test_attachments_router.py tests/authz
cd backend && uv run python -m app.export_openapi --output openapi/openapi.json && cd ../frontend && npm run generate:types
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/clinical
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts clinical.pw.ts   # Node 20, started stack
frontend/tests/e2e/run-ci.sh perf   # TASK-112 rerun, after QA approval of this task
```

Then every CI test set on Node 20 (`backend-quality`, `backend-tests`, `frontend-quality`, `frontend-tests`, `openapi-lint`, `image-pins`) and the five workflow specs on three engines. `traceability-check` on TASK-271, PRB-125, CR-012, ADD-012, TS-007, TS-018, SR-026: 0 errors.

## Record updates in this task

- **TS-007:** a case for the patient attachment list (access matrix of AC 2, union equivalence). QA re-approves.
- **TS-009:** a case for the per-call audit rows of AC 3 and the `patient` target shape. QA re-approves.
- **TS-018:** a case for the bounded request count (AC 1) and the query count and plan (AC 4); TC-018.13 carries the TASK-112 rerun.
- **ADD-012:** remove the "planned" marker of `U-ATT-List` (1.11 drafted at the plan stage) once implemented as described; `in_review` for the human.
- **arc42 §12:** row for the new path in the CR-012 contract table. **arc42 §8.4:** `patient` added to the one-UUID target types, with the reconstruction rule.
- **RISK-006:** its planned verification (1.10) replaced by the tests that ran.
- **PRB-125:** Resolution filled; `open → investigating` when the task starts, `resolved` only after the TASK-112 rerun meets the budget.

## Risks

| Risk | Mitigation |
|---|---|
| An investigator expects per-entry rows for the page's listing and misses the per-patient row | D-22 records the change; RISK-006 and arc42 §8.4 describe the `patient` target and how to reconstruct the list; the per-entry rows of the viewer and the per-attachment download rows are unchanged. |
| The page's other requests (entries list, viewer module, upload widgets) still exceed 3 s after the fix | AC 7 records `slowestApiMs` and the request count; a remaining miss is reported with its cause, not hidden. |
| A cache key mismatch leaves a newly uploaded file invisible until reload | AC 1 upload case and the `clinical.pw.ts` doctor workflow. |
| The new path widens what a caller can learn | Same policy decision as the per-entry list on the same patient; AC 2 access matrix; TASK-113 reviews the endpoint. |

## QA review — round 1 (2026-12-19): APPROVED

Every acceptance criterion is met; no CRITICAL or HIGH finding. Checked: the decision is the per-entry list's (`clinical:read`, resource `attachment`, the patient's id, the same `Resource` as `ClinicalService.list_entries` builds); one `AUTHZ_ALLOWED` row (independent pool) and one `ATTACHMENT_ACCESS` row (`patient`, request transaction, committed by `get_db` before the response); a denied call leaves only `AUTHZ_DENIED`; the result is read through the patient's entry ids, so it is the union of the per-entry lists; the OpenAPI diff is the new path and its operation only, and a re-export and `generate:types` reproduce both files byte for byte; the viewer reads the per-entry list under its own key (`["dicomViewerAttachments", entryId]`, `useMedHubPatient.ts`), so no reader of the removed `["attachments", entryId]` key is left. Eight backend mutants (target type, actor id as patient, no access row, all entries, no `order_by`, `patient` dropped from `_TARGETS`, one query per entry, lookup by `attachment.patient_id`) are each killed by `test_patient_attachment_list.py`; invalidating the old key in `AttachmentUpload` fails three upload tests of `ClinicalEntriesPage.test.tsx`. Probe (real PostgreSQL, in process, unloaded): 500 entries with 0, 1 and 3 attachments each answer in 15, 25 and 54 ms p50 (0, 174 kB and 522 kB of JSON).

Carried, not blocking:

- **M-1 (MEDIUM) — reconstruction window understated.** `attachment.created_at` is PostgreSQL `now()`, the start of the upload's transaction, which `AttachmentService.store` opens (`clinical_repo.get`) before the file is streamed to the store; the `ATTACHMENT_ACCESS` timestamp is the API's clock after the read. So the "created up to the row's timestamp" rule can add any upload that was in progress when the list was read (started before, committed after), a window as long as an upload of up to 150 MiB, not "an upload committed in the same instant". "Never a missing one" holds while the database and the API share one clock (one host, ADR-0010). The conclusion (extra, never missing) stands; the wording does not. Fix the sentence in arc42 §8.4 ("Patient attachment list"), ADD-012 `U-ATT-List` and design step 3 above, and have the record owner fix RISK-006 1.10 ("Risks introduced by controls", CR-012 D-22 paragraph) before the human approves it.
- **M-2 (MEDIUM) — RISK-006 1.10 still says "Planned verification" for this change** (§7.4 change analysis, CR-012 D-22 paragraph: "Planned verification: TS-009 … (TASK-271 AC 3)"). The record-updates list of this task asks for it to be replaced by the tests that ran: TS-009 TC-009.16, all passing on 2026-12-19. RISK is the human's record; the owner edits it before approval.
- **L-1 (LOW)** — arc42 §12.1 now has two "API contract changes of CR-012" sections (TASK-271 and TASK-270); merge them into one table.
- **L-2 (LOW)** — the new path documents only 200 and 422 in OpenAPI, as the per-entry list does (project convention; 401 and 403 are described in §12.1).

## Version history

- 1.0 (2026-12-19) — Created (Software Architect role) for PRB-125, CR-012 D-21, plan row 12a, GitHub sancharly/medhub#30. Handed to the human plan gate: `in_review`.
- 1.1 (2026-12-19) — Plan approved by the human at the plan gate with one change (CR-012 D-22): the patient list writes one `ATTACHMENT_ACCESS` row per call targeting the patient (new closed-set target type `patient`), not one per entry. Design step 3, AC 3, alternatives, records, files, risks and record updates revised; link to RISK-006. `in_review`.
- 1.2 (2026-12-19) — Implemented (Software Developer role): endpoint, service, two repository methods, `patient` audit target, `ClinicalEntryList` with one query, OpenAPI and types regenerated; TS-007 (TC-007.19), TS-009 (TC-009.16), TS-018 (TC-018.14, TC-018.13), ADD-012 marker removed, arc42 §8.4 and §12 updated; the TASK-112 rerun meets the budget (500-entry page complete p95 329 ms, 1 attachment request). RISK-006 not edited (its planned verification text is left for the architect). `in_review` for QA.
- 1.2 (2026-12-19, QA) — QA review round 1: APPROVED (two MEDIUM, two LOW findings carried, see "QA review"). Acceptance criteria ticked. `approved` (status only; implementation unchanged).
- 1.3 (2026-12-19) — QA M-1 (Software Architect role): design step 3 states the reconstruction window (an upload in progress during the read can appear as an extra item) and the one-clock condition. Wording only, no change to design or acceptance criteria. Stays `approved`.
