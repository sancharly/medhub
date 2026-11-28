---
id: "TASK-245"
type: task
title: "arc42 and design records for the DICOM viewer phase"
status: draft
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-28"
links:
  - target: "SR-016"
    relation: implements
  - target: "SR-017"
    relation: implements
  - target: "SR-018"
    relation: implements
  - target: "ADD-021"
    relation: relates_to
  - target: "ADD-022"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "records", "document-writer"]
---

# TASK-245 — arc42 and design records for the DICOM viewer phase

- **Role:** Document Writer (`arc42` skill), after TASK-100 to TASK-103, TASK-248, TASK-242, TASK-243 and
  TASK-247 are implemented, before TASK-246.
- **Implements:** SR-016, SR-017, SR-018 (documentation of the built design; class B §5.3, §5.4.1).
- **Why a separate task:** ADD-021 and ADD-022 describe the registry and the viewer units as not built
  (PRB-091, CR-008), and §12.2 plans a contract that ADR-0026 changes; they must describe what exists, as
  TASK-201, TASK-225 and TASK-238 did for earlier changes. Doing it once after the code avoids four
  approval cycles on the same records.
- **Depends on:** TASK-100, TASK-101, TASK-102, TASK-103, TASK-248, TASK-242, TASK-243, TASK-247.
- **Size:** S (records only).

## Steps

- **ADD-021** (approved 1.5 → 1.6, approval record removed, `in_review`): `U-FEM-Registry` and
  `U-FEM-NavGate` built (files, ADR-0026); `useMyModules` consumers; `relates_to` unchanged.
- **ADD-022** (approved 1.1 → 1.2, approval record removed): units built, the ADR-0025 decisions
  summarised by reference, the identity panel and series assembly; governing decisions add ADR-0025,
  ADR-0026; links `relates_to` → SOUP-038 to SOUP-043 and SOUP-045 to SOUP-047 (and SOUP-044 if TASK-102
  created it), RISK-001.
- arc42: `docs/design/05-building-blocks.md` (SI-FE-MODREG, SI-MOD-DICOM-FE units),
  `06-runtime-views.md` (open a study: action → gate → route → module endpoint → loader → viewport;
  series progressive load), `08-cross-cutting-concepts.md` (module contract, client allow-list, cache
  purge, worker/WASM assets, the SPA Content-Security-Policy of TASK-247 and where it is set),
  `12-interfaces.md` §12.2 (contract of ADR-0026, "Planned" removed).
- **ADD-026** (approved → next version, approval record removed, `in_review`): the SPA
  Content-Security-Policy and where it is set (TASK-247, CR-009).
- `docs/design/adr/README.md`: ADR-0025 and ADR-0026 status as decided at the Plan gate.
- `infra/DEPLOY.md`: the in-app viewer shows the nine transfer syntaxes of `transferSyntaxes.ts` (the
  five frame-path syntaxes plus JPEG Lossless .4.57 and .4.70, JPEG-LS Lossless .4.80, JPEG 2000 Lossless
  .4.90); lossy and other syntaxes are refused in-app and stay downloadable (operator information,
  mirrors CR-008 P-2).

## Verification

- Review against the code on the branch head; every file path named exists.
- `traceability-check` on ADD-021, ADD-022 and the SOUP records: 0 errors, every SOUP item has an
  inbound `relates_to` from ADD-022.

## Acceptance criteria

- [ ] ADD-021, ADD-022 and arc42 05, 06, 08, 12 describe the built design; no "not built" statement left
      for units that exist.
- [ ] ADD-022 links every viewer SOUP item.

## Version history

- 1.0 (2026-11-27) — Draft (viewer phase Plan stage, Software Architect role).
- 1.1 (2026-11-27) — Plan-stage decisions: SOUP-045 to SOUP-047 definite (H-2 (b)); TASK-247 (SPA CSP,
  H-4) a dependency and an §8 topic; DEPLOY.md lists the nine in-app syntaxes. Stays `draft`.
- 1.2 (2026-11-28) — TASK-248 (PRB-100, CR-011: the viewer under the dev server) added to the
  dependencies, in phase order after TASK-103 (Software Architect role). Stays `draft`.
