---
id: "PRB-116"
type: problem-report
title: "The Delete Account dialog does not put the keyboard focus on Cancel"
status: resolved
version: "1.4"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-15"
criticality: minor
links:
  - target: "SR-027"
    relation: relates_to
  - target: "SR-024"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
  - target: "RISK-008"
    relation: relates_to
tags: ["frontend", "usability", "hazard:data-loss", "found-in:TASK-111"]
---

# PRB-116 — The Delete Account dialog does not put the keyboard focus on Cancel

## Observed

Found by the TASK-111 end-to-end specs in a real browser on a started stack (2026-12-14). Opening Delete on an account row in a real browser leaves the focus on the dialog, not on Cancel (Playwright: Cancel is not focused). SR-027 AC 5 requires the focus to start on the cancel action of the confirmation of a destructive action.

## Impact

Enter or Space on opening does not delete (the focus is not on Delete either), but the requirement is not met for the irreversible erasure dialog.

## Investigation

`frontend/src/core/admin/accounts/DeleteConfirmDialog.tsx` is its own dialog, not `ConfirmDialog`, and its Cancel button has no `autoFocus`; PRB-031 was closed on `ConfirmDialog` only.

## Safety evaluation

Safety-relevant through RISK-008: the dialog is the confirmation of an irreversible erasure and its safe default (the focus on Cancel, SR-027 AC 5) is missing. Enter or Space on opening does not delete, because the focus is not on Delete either. Criticality proposed `minor`; the human sets the final value.

## Resolution

Corrected by TASK-269 in CR-012 (plan row 10g, D-14). `DeleteConfirmDialog.tsx` sets `autoFocus` on its Cancel button, so the keyboard focus starts on the cancel action of the irreversible erasure dialog (SR-027 AC 5, RISK-008); the dialog keeps its content (address, type, retrieval-code warning). `AccountsPage.test.tsx` opens Delete and asserts that Cancel has the focus and that Enter closes the dialog with no request (it failed before the change), and the `test.fail` of the TASK-111 spec `profile.pw.ts: opens the deletion confirmation with the focus on Cancel (PRB-116)` is removed, so the spec must pass on Chromium, Firefox and WebKit.

## Version history

- 1.0 (2026-12-14) — Raised during TASK-111. `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-14) — TASK-111 QA round 1: safety evaluation rewritten with the RISK it contributes to (or why it is not safety-relevant), Resolution states what the specs really do, criticality proposed in the frontmatter and the body agree.
- 1.2 (2026-12-14) — Records chore after TASK-111 landed (CR-012 plan row 10g): `open` to `investigating`; Resolution names the planned correction (TASK-269). Criticality unchanged, for the human.
- 1.3 (2026-12-15) — TASK-269 (CR-012 plan row 10g): Resolution filled with the correction and its verification. Status and criticality unchanged.
- 1.4 (2026-12-15) — QA approved TASK-269: `investigating` to `resolved`. Criticality unchanged; closing is the human's, in MedTrace.
