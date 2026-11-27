---
id: "TASK-242"
type: task
title: "Show patient and study identity beside the DICOM image"
status: draft
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-27"
links:
  - target: "SR-017"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "RISK-002"
    relation: mitigates
  - target: "TASK-102"
    relation: relates_to
  - target: "ADD-022"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "frontend", "control:information"]
---

# TASK-242 — Show patient and study identity beside the DICOM image

- **Software item / unit:** SI-MOD-DICOM-FE `U-DICOMFE-Viewport` (identity panel).
- **Implements:** SR-017 AC 12 (identity of the displayed object beside the image, "not in file" for
  absent values, the MedHub patient labelled distinctly next to it, nothing of a previous study shown;
  SR-017 1.8, decision H-1 of 2026-11-27). This is the RISK-003 information-for-safety control
  "Metadata (patient, study, series) displayed alongside the image so a mismatch is visible".
- **Mitigates:** RISK-003 (wrong study displayed is visible to the clinician), RISK-002 (an attachment
  under the wrong patient becomes visible at viewing time, through the DICOM patient shown next to the
  MedHub patient).
- **Why a separate task:** this is the information-for-safety control the issue asks to verify ("patient/
  study identity shown next to the image"); it has its own acceptance and tests and must not be lost
  inside the TASK-102 rendering work.
- **Depends on:** TASK-102. Parallel with TASK-103 and TASK-243.
- **Size:** S (M if the MedHub-patient lookup needs more than the existing calls; see below).

## Objective

A panel always visible next to (not over) the image, in the same view, with no user action. Exactly the
SR-017 AC 12 values, each labelled with its name, read from the displayed object's own data set through
the Cornerstone metadata provider (the adapter), never from MedHub records or a default:

- Patient's Name (0010,0010), Patient ID (0010,0020) and Patient's Birth Date (0010,0030) (a valid DA
  value shown as YYYY-MM-DD, any other value shown as stored; no age computed).
- Study Date (0008,0020) and Study Description (0008,1030).
- Series Number (0020,0011) and Series Description (0008,103E).
- Laterality: Image Laterality (0020,0062), else Laterality (0020,0060).
- Patient-orientation markers on the image edges, derived from Image Orientation (Patient) (0020,0037),
  or from Patient Orientation (0020,0020) when the object has no (0020,0037).
- A value absent from or empty in the object shows "not in file", never blank, and never a value from
  another object, the MedHub record or a default.

**MedHub patient (AC 12, labelled distinctly, e.g. "MedHub patient"):** the name of the MedHub patient
whose clinical entry holds the attachment, shown next to the DICOM values so a mismatch is visible. It is
taken from server data only, never from the URL or router state (a wrong URL must not produce a false
match):

1. `patientId` of the opened attachment from `GET /api/v1/clinical-entries/{entryId}/attachments`
   (`AttachmentResponse.patientId`, server-derived; TASK-243 already calls this list). If the opened
   `attachmentId` is not in the list, the viewer refuses to display (no image) rather than show an
   unverified pairing.
2. The name: for a `PATIENT` user, `GET /api/v1/me` (`firstName`, `surname`) when `me.id` equals that
   `patientId`; for a `DOCTOR`, the matching `PatientSummaryResponse` from
   `GET /api/v1/clinical-entries/patients` (consented patients).
3. Not resolvable (no match, request failed, another role) → "MedHub patient: unknown", never a guess.
   If the developer finds a role that can open a study but cannot resolve the name with these calls, stop
   and return it to the architect (a backend field would be a contract change, not part of this task).

No automatic DICOM-to-MedHub match check is implemented: the side-by-side display is the control
(SR-017 AC 12 as written).

**No carry-over (AC 12, last sentence):** the panel is keyed by the rendered image id and the attachment
id; on study change it is cleared before B's metadata is read, so it shows only B's values. Image, slice
index and viewport state are covered by TASK-102 (purge, new viewport) and TASK-103 (initial viewport
state); this task asserts the identity part and the combined A-then-B case.

## Files

`frontend/src/modules/dicom-viewer/IdentityPanel.tsx`, `identity.ts` (tag extraction via the adapter,
DICOM Person Name formatting `^` → ", "), `orientation.ts` (markers from (0020,0037) or (0020,0020)),
`useMedHubPatient.ts` (steps 1 to 3 above, existing `ApiClient` methods only), `Viewport.tsx` (layout),
tests.

## Tests (write first)

- Every AC 12 attribute shown, labelled, from a fixture's metadata; each absent or empty one says
  "not in file" (one case per attribute, Patient's Birth Date (0010,0030) included).
- Patient's Birth Date: a DA value `19700131` shows `1970-01-31`; a malformed value is shown as stored,
  never reinterpreted or replaced by a date from MedHub; absent or empty → "not in file".
- Laterality: (0020,0062) preferred over (0020,0060); only (0020,0060) present; neither → "not in file".
- Orientation markers for axial, sagittal, coronal and oblique (0020,0037) fixtures; from (0020,0020)
  when (0020,0037) is absent; "not in file" when both are absent.
- MedHub patient: shown with its distinct label for a `DOCTOR` and for a `PATIENT`; "unknown" when not
  resolvable; an attachment id missing from the entry's list → refusal, no image; nothing read from the
  route other than the two ids (MSW records every request).
- Study change A → B (different patients and birth dates): the panel shows B's values (B's birth date
  included) and B's MedHub patient, and no A value remains in the DOM at any render after B is requested (RISK-003, wrong study; RISK-002).
- Person Name formatting with components and with an empty name ("not in file").

## Verification records

- **TS-020**: TC-020.7 (identity panel, `verifies` SR-017 AC 12; RISK-003 information control, RISK-002).

## Verification

- Node 24.22.2 (as CI): `cd frontend && npm ci && npm run lint && npm run typecheck && npm test -- --run
  && npm run build`; then the same `npm test -- --run` on Node 20.19.0 as a compatibility run.
- Manual check on a started stack with two studies of different patients opened one after the other, and
  one object whose Patient's Name differs from the MedHub patient; screenshots in the task record.
- `traceability-check` on TASK-242 and TS-020: 0 errors.

## Acceptance criteria

- [ ] Exactly the SR-017 AC 12 values, labelled, beside the image for every study; absent ones show
      "not in file" (SR-017 AC 12).
- [ ] The MedHub patient, from server data only and labelled distinctly, shown next to them (SR-017 AC 12;
      RISK-002).
- [ ] Nothing of a previous study shown after a study change (SR-017 AC 12; RISK-003); TC-020.7 written.

## Version history

- 1.0 (2026-11-27) — Draft (viewer phase Plan stage, Software Architect role).
- 1.1 (2026-11-27) — Decision H-1 applied: implements SR-017 AC 12 (SR-017 1.8); the field list is
  exactly AC 12's (birth date, sex, accession number and modality removed, Patient Orientation fallback
  added); the MedHub patient, from server data only, added to scope; no automatic mismatch check. Stays
  `draft`.
- 1.2 (2026-11-27) — Plan gate follow-up (Software Architect role): SR-017 AC 12 gains Patient's Birth
  Date (0010,0030) (the product owner is editing SR-017; the field is planned here ahead of that edit):
  added to the field list, the per-attribute "not in file" case, a date-format case and the A-then-B
  case. Stays `draft`.
