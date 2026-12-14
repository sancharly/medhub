---
id: "PRB-119"
type: problem-report
title: "A patient has no way on the page to reach their clinical entries"
status: resolved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-14"
criticality: major
links:
  - target: "SR-007"
    relation: relates_to
  - target: "SR-027"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
  - target: "RISK-007"
    relation: relates_to
tags: ["navigation", "frontend", "usability", "found-in:TASK-111"]
---

# PRB-119 — A patient has no way on the page to reach their clinical entries

## Observed

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). The patient's navigation offers Profile, Appointments and Consent. The route `/patients/{id}/clinical-entries` exists for patients, but nothing links to it; it is reached only by typing the address with the patient's own account id, which no page shows to the patient except in the appointment list.

## Impact

SR-007 AC 2 (the patient can view their own clinical entries and files) and SR-027 AC 4 (core task from on-screen guidance) are not met on the page.

## Investigation

`frontend/src/core/nav/navConfig.ts` has no entry for the clinical entries; `routeRoles` allows PATIENT on the route.

## Safety evaluation

Safety-relevant through RISK-007 (clinical information unavailable when needed): the patient cannot reach their own entries and files from the page, which also fails SR-007 AC 2 and the right of access (NFR-004). Criticality proposed `major`; the human sets the final value.

## Resolution

The TASK-111 spec that states the correct behaviour (`clinical.pw.ts: the patient reaches the clinical entries from the navigation`) carried `test.fail` naming this PRB until the fix; the annotation is removed with it (TASK-267).

Corrected by TASK-267 (CR-012 plan row 10e): the patient's navigation offers "My records", which opens `/my-records`, a PATIENT-only route (`routeRoles`, guarded like every route) that renders the existing clinical entries view for the signed-in account's id, read-only, through the existing API (no backend change). The `test.fail` of `clinical.pw.ts` is removed; the spec now opens the entries and an attached file in the viewer from the menu. Failing first: `AppNavigation.test.tsx` (entry, keyboard, absent for the other roles), the route matrix of `App.test.tsx` and `MyRecordsPage.test.tsx` failed before the change; the spec failed on Chromium on the previous code. Verified by QA (TASK-267 round 2, 2026-12-14, freshly reset throwaway stack): the spec passed 5 of 5 on each of Chromium, Firefox and WebKit (`--repeat-each 5`), and the five workflow specs gave 142 expected, 3 skipped, 0 unexpected on the three engines and `prb113`. With the patient's session, the API answered 200 for the patient's own entries and 403 for three other patients, the doctor's id and a random id; a `POST` of an entry or an attachment on the patient's own record answered 403 and created nothing.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10e): `open` to `investigating`; Resolution names the planned correction (TASK-267). Criticality unchanged, for the human.
- 1.3 (2026-12-14) — TASK-267: Resolution filled (the fix and its tests). Status stays `investigating` until QA approves the task.
- 1.4 (2026-12-14) — QA approved TASK-267 (round 2): verification evidence recorded in the Resolution. Status: `investigating` to `resolved` (CR-012 `resolves` it). Criticality unchanged, for the human; closing is the human's, in MedTrace.
