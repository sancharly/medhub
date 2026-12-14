---
id: "PRB-119"
type: problem-report
title: "A patient has no way on the page to reach their clinical entries"
status: investigating
version: "1.2"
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

The TASK-111 spec that states the correct behaviour (`clinical.pw.ts: the patient reaches the clinical entries from the navigation`) carries `test.fail` naming this PRB; it is expected to fail until the fix, and the annotation is removed with it.

Planned resolution: Corrected by TASK-267 in CR-012 (plan row 10e, D-14).

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10e): `open` to `investigating`; Resolution names the planned correction (TASK-267). Criticality unchanged, for the human.
