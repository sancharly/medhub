---
id: "PRB-125"
type: problem-report
title: "The clinical entries page of a patient with 500 entries is complete after 6 s, over the 3 s budget"
status: resolved
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-12-19"
updated: "2026-12-19"
criticality: minor
links:
  - target: "SR-026"
    relation: relates_to
  - target: "TASK-112"
    relation: relates_to
tags: ["performance", "frontend", "found-in:TASK-112"]
---

# PRB-125 — The clinical entries page of a patient with 500 entries is complete after 6 s, over the 3 s budget

## Observed

TASK-112 run of 2026-12-18 (SR-026 AC 9 load: 50 clients, 10.1 requests/s, one API worker, Docker at 4 CPU and 8 GB; Playwright on Chromium, 20 loads of the page by address). The page `/patients/<id>/clinical-entries` of a patient with 500 entries:

| Metric (ms) | p50 | p95 | max |
|---|---|---|---|
| The 500 entries are shown (`listedMs`) | 319 | 389 | 405 |
| Every request of the page has finished (`completeMs`) | 5859 | 6147 | 6336 |

The other three pages (profile, patients, appointments) complete in at most 0.28 s. A first run of the same group (11 of its 20 loads, cut by the test timeout) gave the same 5.6 to 6.3 s, and a dry run with 2 loads and the same data 5.4 to 5.6 s. No request of the page was slow on the server: the API calls of the load test (list clinical entries, p95 0.085 s) and the list of the 500 entries itself answer in tens of milliseconds; the 6 s are the waiting of the page's own requests.

## Impact

SR-026 AC 1: page navigation and data-listing operations of the clinical entries complete within 3 seconds under normal load, and AC 9 gives the patient 500 entries. The descriptions of the 500 entries are on screen after 0.4 s; the attachments of each entry (file names, "Open in viewer" and "Download" links) appear one after the other until about 6 s. A user who looks for a study to open waits for its link up to the 6 s. Whether the budget applies to the descriptions alone or to the page with its attachments is for the human to decide; TASK-112 measured the second, which is the pessimistic reading.

## Investigation

Mechanism (from the code, not yet confirmed by a change): `ClinicalEntryList` renders one `EntryAttachments` per entry (`frontend/src/core/clinical/ClinicalEntryList.tsx`, lines 13 to 26 and 38 to 54), and each runs its own query `apiClient.listAttachments(entryId)`: one `GET /clinical-entries/<id>/attachments` per entry, 500 requests on opening the page. A browser keeps six connections to a host, so the 500 requests wait in turns of six; at the 60 to 70 ms each takes through the proxy and a worker whose thread pool is also serving the load, 500 / 6 x 70 ms is about 6 s. `slowestApiMs` of the page loads was 6104 (the wait of the last request in the browser's queue). `ClinicalEntriesPage` also mounts one `AttachmentUpload` per entry for a doctor. Root cause not tested: no change was made and no run without the load or with a batched attachment list exists.

## Safety evaluation

No effect on data integrity, on a clinical decision or on RISK-003 (image rendering): the data shown is correct and complete once loaded. The effect is the time a clinician waits for the attachment links of a large record (RISK-007, response time). Proposed criticality `major` (a budget of SR-026 is missed at the stated normal load on a page the clinician uses every day); the human set it to `minor` on 2026-12-19 (CR-012 D-21). No released version is in use, so no notification applies.

## Resolution

Fixed by TASK-271 (CR-012 D-21, D-22), verified by the TASK-112 rerun of 2026-12-19; `resolved` by QA on approving TASK-271 (2026-12-19).

- **Change:** a new read endpoint `GET /patients/{patient_id}/attachments` (`backend/app/api/routers/attachments.py`, `AttachmentService.list_patient_attachments`, `AttachmentRepository.list_for_clinical_entries`, `ClinicalRepository.ids_for_patient`) returns the existing `AttachmentResponse` list for all of a patient's entries under the same `clinical:read` decision as the per-entry list; one `AUTHZ_ALLOWED` and one `ATTACHMENT_ACCESS` row (new target type `patient`, `backend/app/audit/service.py`) per allowed call. `ClinicalEntryList.tsx` runs one query (`["attachments", "patient", patientId]`) and groups the result by entry; `AttachmentUpload.tsx` invalidates that key. The per-entry endpoint (the viewer's) and its audit rows are unchanged. OpenAPI and `openapi.ts` regenerated.
- **Why this approach:** the page's cost was 500 requests queued six at a time and about 1000 audit writes; one request bounds both. The access decision and the data returned are those of the per-entry list (union test), so who may see what does not change.
- **Verification:** `backend/tests/attachments/test_patient_attachment_list.py` (real PostgreSQL: access matrix, union and order, audit rows for 0, 1 and 50 entries, denied call, failed commit, constant statement count, `EXPLAIN` on both indexes) and `frontend/src/core/clinical/ClinicalEntryList.test.tsx` (1 and 50 entries: one patient request, no per-entry request; each entry shows its own attachments); full backend suite (2064 passed, coverage 96.1 %), full frontend suite, the five workflow specs twice on Chromium, Firefox and WebKit (144 passed each time). TASK-112 rerun under the SR-026 AC 9 load (50 clients, 10.1 requests/s, 1080 s, no 5xx): the 500-entry page is complete in 234 ms p50, 329 ms p95, 362 ms max (before: 5859, 6147, 6336 ms) with exactly 1 attachment request per load (before: about 500); the other pages complete within 107 ms p95; the budget of 3 s is unchanged.

## Version history

- 1.0 (2026-12-19) — Raised from the TASK-112 run. `open`; criticality proposed.
- 1.1 (2026-12-19) — Criticality set to `minor` by the human; to be fixed in CR-012 (D-21), which carries the `resolves` link. `open`.
- 1.2 (2026-12-19) — Resolution written after TASK-271 and the TASK-112 rerun (500-entry page complete p95 329 ms, one attachment request). Status left `open`: QA sets `resolved` when it approves TASK-271.
- 1.3 (2026-12-19, QA) — TASK-271 and the TASK-112 rerun approved by QA: `open → resolved` (CR-012 `resolves` PRB-125). Closing is for the human in MedTrace after the merge.
