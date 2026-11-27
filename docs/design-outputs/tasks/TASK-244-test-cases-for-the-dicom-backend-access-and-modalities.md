---
id: "TASK-244"
type: task
title: "Test cases for the DICOM backend's access gate and modalities (TASK-073 coverage of SR-017)"
status: approved
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-27"
links:
  - target: "SR-017"
    relation: implements
  - target: "TASK-073"
    relation: relates_to
  - target: "TS-019"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "backend", "records"]
---

# TASK-244 — Test cases for the DICOM backend's access gate and modalities (TASK-073 coverage of SR-017)

- **Software item / unit:** SI-MOD-DICOM-BE `U-DICOMBE-Studies` (ADD-015). No code change expected.
- **Implements:** SR-017 AC 5 (backend half: only an enabled and authorized user gets the study) and
  AC 2 (CT, MR and X-ray objects are served), as built by TASK-073 (approved). TS-019 1.8 says "SR-017
  AC 1 to AC 5 ... have no test case here yet"; the backend tests exist but no TS records them.
- **Why a separate task:** issue #29 "Done when" 3 asks for it; it is backend-only and independent of the
  frontend tasks, so it can run first, in parallel with TASK-100.
- **Depends on:** none.
- **Size:** XS (records; a test is added only if a case below has none).

## Steps

1. Run the module suite and confirm the tests below exist and pass:
   `backend/modules/dicom_viewer/tests/test_studies_endpoint.py`
   (`test_authorized_returns_dicom_bytes`, `test_authorized_returns_bytes_from_attachments_service`,
   `test_enabled_but_unauthorized_returns_403`, `test_audit_emitted_on_authorization_failure`,
   `test_audit_event_emitted_on_success`, `test_ct_modality_streams_successfully`,
   `test_mri_modality_streams_successfully`, `test_xr_modality_streams_successfully`),
   `test_audit_module_key.py::test_denied_module_gate_returns_403_with_one_authz_denied_row`,
   `test_failure_audit_persistence.py::test_dicom_study_read_failure_persists_after_403`.
2. If no test shows "module disabled for every group of an authorized user → 403, no bytes" through the
   real `ModuleAccessGuard`, add it (that is SR-017 AC 5 with SR-015 AC 4).
3. **TS-019** (approved 1.8 → 1.9, `in_review`, approval record removed): add **TC-019.14** (SR-017 AC 5:
   enabled + authorized → 200; enabled + not authorized → 403 audited; not enabled → 403 audited; no
   bytes on 403) and **TC-019.15** (SR-017 AC 2: CT, MR and X-ray objects served byte-identical). Update
   the Scope sentence so that only AC 1, AC 3 and AC 4 are left to the frontend TS-020. Negative control
   recorded: remove the `AuthorizationError` branch's re-raise and TC-019.14 fails.

## Verification

- `cd backend && uv run pytest modules/dicom_viewer/tests -q` (with `--import-mode=importlib` from the
  project config), Black and Ruff clean if a test is added.
- `traceability-check` on TS-019 and TASK-244: 0 errors.

## Acceptance criteria

- [x] TC-019.14 and TC-019.15 recorded with passing tests and a negative control.
- [x] TS-019 Scope states what is left to TS-020.

## Implementation record (Software Developer, 2026-11-27)

- Step 1: all listed tests exist and pass. `test_audit_module_key.py` and `test_failure_audit_persistence.py` run on a
  real PostgreSQL (testcontainers).
- Step 2: no test sent a user whose groups all lack the module through the real `RouterRegistry.mount` gate,
  `ModuleAccessGuard` and `AuthorizationService` to the DICOM studies route (the existing gate test uses a
  probe route and a user in no group; `test_module_gating.py` patches `is_module_enabled`). Added
  `TestModuleGateOnStudiesRoute` in `backend/modules/dicom_viewer/tests/test_studies_endpoint.py` (3 tests:
  module disabled, only another module enabled, module enabled; repositories patched, no database).
- The TASK-073 modality tests (`test_ct/mri/xr_modality_streams_successfully`) mock `stream_dicom` and carry no
  modality, so they cannot show "byte-identical". Added
  `test_frame_decode.py::test_ct_mr_and_xray_objects_are_served_byte_identical_and_decode` (Modality CT, MR, DX,
  CR; 4 cases, real decode) for TC-019.15.
- TS-019 1.8 to 1.9 (`in_review`): TC-019.14, TC-019.15, Scope sentence, Verification results, version history.
- Negative controls: router returning an empty 200 instead of re-raising `AuthorizationError`: 2 tests fail
  (`test_enabled_but_unauthorized_returns_403`, `test_dicom_study_read_failure_persists_after_403`);
  `is_module_enabled` returning `True`: both disabled-module cases fail; router returning `result[:-1]`: 35 tests
  fail, including the 4 modality cases. All reverted.
- Verification (from `backend`): `uv run pytest modules/dicom_viewer/tests -q` 91 passed (was 84);
  `uv run ruff check .`, `uv run black --check .`, `uv run mypy app` clean.

## QA review, round 1 (QA Engineer, 2026-11-27): CHANGES REQUESTED

Verified independently from `backend/`: module suite 91 passed (no skips; the two PostgreSQL tests ran);
`ruff check .`, `black --check .` and `mypy app` clean; traceability-check on TASK-244 and TS-019: 0 errors,
16 expected warnings. Every test TC-019.14 and TC-019.15 cite exists and asserts what the TS states. QA mutants
(pytest plugins, no source change): `ModuleAccessGuard.is_module_enabled` returning `True`, and
`RouterRegistry.mount` without the gate dependency, each make both
`test_module_disabled_for_every_group_returns_403_and_no_bytes` cases fail.

- **QA-1 [HIGH] `ruff format` violation in new lines**: `backend/modules/dicom_viewer/tests/test_studies_endpoint.py`
  lines 220-221 and 242-243. `pyproject.toml` has `[tool.ruff]`, so `project-style` checks
  `ruff format --check`; it fails on the two implicitly concatenated patch targets
  `"app.db.repositories.module_repo.ModuleRepository" ".enabled_module_keys_for_groups"` (the file at HEAD
  passes). Fix: write each as one literal,
  `"app.db.repositories.module_repo.ModuleRepository.enabled_module_keys_for_groups",` (99 columns; QA checked
  that the joined form passes Black, Ruff check and `ruff format --check`).
- **QA-2 [LOW] TS-019 Preconditions now inaccurate**: TS-019 "Preconditions and environment" still says "No
  database, Redis or object store is needed: the repository is a mock", but TC-019.14 cites
  `test_audit_module_key.py` and `test_failure_audit_persistence.py`, which run on PostgreSQL via
  testcontainers (Docker). Fix: add a sentence that TC-019.14's two persistence tests need Docker for a
  testcontainers PostgreSQL.
- **QA-3 [LOW] "one AUTHZ_DENIED audit event" asserted only as "last call"**:
  `test_studies_endpoint.py` `test_module_disabled_for_every_group_returns_403_and_no_bytes` checks
  `record.call_args` (the last call) only. QA confirmed the count is 1 today. Fix: add
  `record.assert_called_once()` before the action check, so the test matches TC-019.14's "one" wording.
- **QA-4 [LOW] no unit acceptance criteria for TC-019.14 and TC-019.15**: TS-019 "Acceptance criteria (class B
  unit level)" has a "From 1.x" paragraph per change, but nothing for 1.9. Fix: add a "From 1.9 (TASK-244)"
  sentence: the module gate runs before the router (no `attachments.open` call when not enabled), an
  `AuthorizationError` from `AttachmentService.open` is a 403 with a `DICOM_STUDY_READ` failure event, and the
  router has no modality-specific branch.

Pre-existing (not blocking): TS-019 Preconditions names branch `bug/dicom-module-install`; `ruff format --check .`
fails on 4 other untouched files (CI runs Black, not `ruff format`).

## QA review, round 2 (QA Engineer, 2026-11-27): APPROVED

QA-1 to QA-4 verified fixed: both patch targets are single strings (`ruff format --check` on the two changed
test files: exit 0); `record.assert_called_once()` precedes the `AUTHZ_DENIED` check; TS-019 Preconditions names
Docker for the two PostgreSQL tests of TC-019.14; TS-019 has the "From 1.9 (TASK-244)" unit acceptance paragraph.
Re-run from `backend/`: module suite 91 passed; `ruff check .`, `black --check .`, `mypy app` clean; the
`is_module_enabled`-returns-`True` mutant still fails both disabled-module cases. traceability-check on TASK-244
and TS-019: 0 errors, 16 expected warnings (W5 approved records on `in_review`/`draft` SR-017, RISK-003, TS-019,
TS-010; W6 CR-008 to obsolete ADD-004). Observation, not blocking: the round-1 fixes are recorded only in this
QA section, not in a developer implementation record.
