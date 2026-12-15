---
id: "TASK-268"
type: task
title: "Store the appointment time that was typed and show it with its time zone"
status: approved
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-12-14"
updated: "2026-12-15"
links:
  - target: "SR-010"
    relation: implements
  - target: "SR-035"
    relation: implements
  - target: "RISK-009"
    relation: mitigates
  - target: "PRB-117"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "prb:PRB-117", "frontend", "backend", "time-zone", "control:design"]
---

# TASK-268 — Store the appointment time that was typed and show it with its time zone

- **Software item / unit:** web app appointments (SI-FE-CORE, ADD-020: `CreateAppointmentForm`, `AppointmentList`); SI-APPT (ADD-010) appointment schema and notification text
- **Implements:** SR-010 AC 1, AC 3 (the time given is the time stored and retrieved); SR-035 AC 2, AC 3 (the notification states the scheduled date and time)
- **Mitigates:** RISK-009 (in effect a wrong time communicated to the patient)
- **Resolves:** PRB-117, through CR-012
- **Depends on:** **SR-010 1.1 and SR-035 1.3 re-approved by the human in MedTrace** (both `in_review` since 2026-12-14, CR-012 D-15); TASK-265 (same file `appointments/service.py`); TASK-111 approved
- **Size:** M

## Objective

The time a user types for an appointment is read as clock time in the clinic's time zone and stored as that instant, and every place that shows it (list, in-app notification, e-mail) shows the same clock time in the clinic's time zone with the zone named. The API refuses a date-time with no zone.

## Defect (from PRB-117)

`CreateAppointmentForm.tsx` sends the `datetime-local` value without an offset; the API (`AppointmentCreate.scheduled_at: datetime`) reads a naive value as UTC; `AppointmentList.tsx` shows `new Date(scheduledAt).toLocaleString()` (browser zone, no label); the e-mail and the in-app notification say `%H:%M UTC` (`backend/app/workers/email_tasks.py:342`). In a Europe/Madrid browser 09:30 is stored as 09:30Z, listed as 11:30 and mailed as "09:30 UTC".

## Decision D-15 (human, 2026-12-14): option A, the clinic's time zone

The options weighed were A (clinic zone, a new setting), B (UTC everywhere) and C (browser zone, which needs a stored zone per account for the mail). The human chose **A** at the CR-012 plan gate:

- The typed time is wall-clock time in the clinic's zone, given by a new **required** setting `CLINIC_TIME_ZONE` (an IANA zone name, e.g. `Europe/Madrid`); the form sends it with its offset.
- The page, the in-app notification and the e-mail show the time in that zone, always labelled with the zone (e.g. "09:30 CET").
- The API **rejects a date-time without an offset** (422), so no client can repeat the defect; storage stays `timestamptz`.
- A user in another zone sees clinic time, labelled.

**Requirement changes (made 2026-12-14, waiting for re-approval in MedTrace):**
- SR-010 AC 1 (1.1): "An authorized user can create an appointment specifying a doctor, a patient, and a date and time. The date and time are entered in, and shown on every page that displays the appointment in, the clinic's configured time zone, with the zone named next to the time. The system stores the appointment time as an unambiguous instant: a request whose date and time does not state its time zone (a UTC offset) is rejected and no appointment is created."
- SR-035 AC 2 (1.3): the notification states "the scheduled date and time stated in the clinic's configured time zone with the zone named (the same clock time and zone that the appointment pages show, SR-010 AC 1)", in the in-app notification and the e-mail.

### The setting `CLINIC_TIME_ZONE`

- **Where it is read:** `backend/app/core/config.py` (pydantic settings), as a required field with no default, validated with `zoneinfo.ZoneInfo`. The API process and the Celery worker both load it (the worker renders the mail).
- **Where it is configured:** `infra/.env.example` gets the key, with a comment and an example value, among the non-secret site settings (it is not a secret, SR-041); `infra/docker-compose.yml` passes it explicitly to the API and worker services (the file lists each service's variables; no `env_file`), with no default (`${CLINIC_TIME_ZONE:?…}` so Compose itself stops with a message when it is unset).
- **Where it is documented:** `infra/DEPLOY.md` §1 "Configure the environment" lists it among the settings to fill in for the site, says it must be the IANA name of the zone where appointments take place, that changing it later changes the clock time shown for every existing appointment (the stored instants do not move), and what start-up does when it is wrong. ADD-026 records the rule (configuration validated at start-up).
- **How start-up fails:** a missing, empty or unknown zone name makes settings validation fail when the process starts: the API and the worker exit with a non-zero status before serving or consuming anything, and log one line naming the setting and the reason ("CLINIC_TIME_ZONE is required" / "CLINIC_TIME_ZONE 'Europe/Madird' is not a known IANA time zone"), without other settings' values. A fixed offset such as `+01:00` or an abbreviation such as `CET` is refused as well: only IANA names carry the daylight-saving rules.

## Implementation detail

- Backend: `CLINIC_TIME_ZONE` in `app/core/config.py` (validated with `zoneinfo`; required), exposed read-only to the web app (e.g. in the existing public config or session response; regenerate the OpenAPI schema and types); `AppointmentCreate.scheduled_at` uses `AwareDatetime`; the e-mail and in-app text format the instant in that zone with its abbreviation.
- Web: the form interprets the typed wall time in the clinic zone and sends an ISO string with offset (`Intl.DateTimeFormat` with `timeZone` to compute the offset; no new dependency unless the conversion proves fragile, then the human approves a SOUP addition); the list and any other appointment view format with `timeZone` and `timeZoneName: "short"`.
- Infra: `infra/.env.example`, `infra/docker-compose.yml` (API and worker), `infra/DEPLOY.md` §1; the e2e and CI stacks set `CLINIC_TIME_ZONE=Europe/Madrid` so the DST and label cases are real.

## Files likely touched

- `backend/app/core/config.py`, `backend/app/api/schemas/appointments.py`, `backend/app/workers/email_tasks.py`, the config/session schema that carries the zone
- `frontend/src/core/appointments/CreateAppointmentForm.tsx`, `AppointmentList.tsx` (and any other `scheduledAt` display), a small time-format helper
- `infra/.env.example`, `infra/docker-compose.yml`, `infra/DEPLOY.md`, `infra/tests/` (the setting is passed and has no default); CI workflow environment for the stack
- `frontend/tests/e2e/appointments.pw.ts` (remove the PRB-117 `test.fail`)
- Tests in `backend/tests/appointments/`, `backend/tests/workers/`, `frontend/src/core/appointments/`; OpenAPI and generated types

## Acceptance criteria

- [x] AC 1 — Reproduction first: a web test with the browser zone set to a zone other than the clinic's (clinic `Europe/Madrid`, browser `America/New_York`) types 09:30 and asserts the request carries `09:30` with the Madrid offset of that date; a backend test posts a date-time with no offset and asserts 422 and no appointment row. Both fail before the fix. (SR-010 AC 1)
- [x] AC 2 — The stored instant equals the typed wall time in `CLINIC_TIME_ZONE` (real PostgreSQL), including on dates either side of a DST change (late March, late October). (SR-010 AC 1, AC 3)
- [x] AC 3 — The appointment list, the in-app notification and the e-mail show the same clock time in the clinic's zone with the zone named, whatever the browser's zone (unit tests of the formatter, of the list and of the rendered mail). (SR-010 AC 1, SR-035 AC 2)
- [x] AC 4 — Start-up: with `CLINIC_TIME_ZONE` unset, empty, unknown (`Europe/Madird`), a fixed offset or an abbreviation, building the settings fails with a message naming the setting, and the API and worker entry points exit non-zero (backend tests); `infra/tests` check that Compose passes the setting to the API and worker with no default and that `infra/.env.example` lists it; `infra/DEPLOY.md` documents it.
- [x] AC 5 — In `appointments.pw.ts` the `test.fail` of "is shown as it was typed (PRB-117)" is removed and the spec passes on three engines with the browser in a zone other than the clinic's; it also checks the time and zone label in the mail captured by the mail sink.

## Verification

```
cd backend && uv run pytest -q tests/appointments tests/workers tests/core
cd frontend && npm run lint && npm run typecheck && npx vitest run src/core/appointments
cd frontend && npx playwright test -c tests/e2e/playwright.config.ts appointments.pw.ts   # Node 20, started stack with the zone set
```

Then every CI test set on Node 20 (`backend-quality`, `backend-tests`, `frontend-quality`, `frontend-tests`, `openapi-lint`, `image-pins` and `infra/tests` for the new setting; `object-store-integration` if affected). `traceability-check` on TASK-268, PRB-117, CR-012, TS-006, RISK-009, SR-010, SR-035: 0 errors.

## Record updates in this task

- **TS-006:** cases for the offset rule (SR-010 AC 1), DST, the zone label in page and mail (SR-035 AC 2) and the start-up refusal. QA re-approves.
- **RISK-009:** control row "Appointment time stored as an unambiguous instant and shown with its zone in the page, the notification and the mail (CR-012, PRB-117)" — Design — SR-010 AC 1, SR-035 AC 2; TASK-268 — TS-006. The human re-approves.
- **ADD-010** (appointment time as an instant in the clinic zone) and **ADD-026** (the required, start-up-validated setting).
- **PRB-117:** Resolution filled; `investigating → resolved` when QA approves.

## Implementation notes (Software Developer, 2026-12-15)

Choices the plan left open, for QA and the human:

- **The refusal is a 400, not a 422.** The API's request-validation handler answers every invalid body with the RFC 7807 problem at 400 (naming the field `scheduledAt`); the test asserts that, and no appointment row exists.
- **The zone label is the IANA name** (`Friday 16 May 2031 at 09:30 (Europe/Madrid)`; page: `5/16/2031, 9:30:00 AM (Europe/Madrid)`), not an abbreviation such as CET: Python and `Intl` do not write the same abbreviation (`Intl` gives `GMT+2` in en-US), and the IANA name is the same in the mail and on the page and removes any doubt in a zone with no common abbreviation.
- **Valid names:** `Region/City` form only. `zoneinfo` also knows `CET`, `EST` and `UTC`, so a name with no `/` is refused (use `Etc/UTC` for UTC).
- **A time the clocks skip** (02:30 on 30 March 2031 in Madrid) is refused by the form (helper text, Schedule disabled); **a time that happens twice** (02:30 on 26 October 2031) is the second occurrence (+01:00). The API takes any offset it is given.
- **The zone reaches the page in `GET /me`** (`clinicTimeZone`), the one reader the appointments page already has.
- `vitest.config.ts` sets `TZ=America/New_York` for every web test, so the suite runs with the browser in a zone that is neither UTC nor the clinic's; no other test changed result.
- `CLINIC_TIME_ZONE` is also set in the DICOM module's test conftest. `infra/.env.example` ships it empty (the template alone is still refused, like the other required settings) with Europe/Madrid as the example in its comment; `infra/smoke-test.sh` fills it with `Europe/Madrid` in its throwaway environment.
- `docs/design/12-interfaces.md` gained a row for the setting (settings table); ADD-010, ADD-026, RISK-009, TS-006 and TS-012 are updated and `in_review`.

Verification run (all on Node 20 where relevant): backend `pytest --cov=app --cov-fail-under=85` 2039 passed, 13 skipped, coverage 96.08 %; DICOM module 91 passed; `infra/tests` 189 OK; `check_image_pins` and `uv lock --check` clean; ruff, black, mypy clean; web lint and typecheck clean, vitest 945 passed, 24 skipped; initial JavaScript 162.57 kB gzip (budget 165 kB); end-to-end `two.sh`: pass 1 and pass 2 each 144 passed, 3 skipped (the desktop-only menu case, by design) on Chromium, Firefox and WebKit with no stack reset between them, then `prb113` 1 passed. Test-first: before the fix 8 backend cases failed (4 offset-less requests created, 3 mail texts, `/me`) and 5 web cases failed (the form, the list), and the helper tests did not load.

## QA review — round 1 (2026-12-15): APPROVED

Every acceptance criterion is met; no CRITICAL or HIGH finding. The developer's choices, judged:

- **400, not 422.** Accepted: request validation is answered 400 `validation-error` across the API (`app/api/errors.py`); SR-010 AC 1 says "rejected" and names no status. D-15 and AC 1 above say 422; the human confirms the 400 (L-1).
- **The IANA name as the label; page and mail formats differ.** Accepted as "the same clock time and zone" (SR-010 AC 1, SR-035 AC 2): both name the zone, both show the clinic's clock time. The page format follows the browser's locale (`toLocaleString(undefined, …)`, like `ClinicalEntryList`); see M-3.
- **`Region/City` names only, `Etc/UTC` for UTC.** Accepted. `Etc/GMT+5` passes the rule (L-2).
- **The skipped hour is refused in the form; the repeated hour is silently the second occurrence.** The skipped hour is right. The repeated hour needs a human decision (M-1). The API accepts any date-time that states an offset, so a non-existent local time cannot reach it: `2031-03-30T02:30:00+01:00` is a real instant (01:30Z) and is shown as 03:30.
- **Rows stored before this change.** They hold the typed clock time as UTC (the form sent no zone). The upgrade does not move them; they now show, labelled, the typed time plus the clinic's offset, which is what a browser in the clinic's zone already showed. Nothing tells the operator (M-2, human decision).
- **The required setting on upgrade.** Documented: DEPLOY.md "Upgrading. An existing installation must add it to `infra/.env` before the upgrade", plus the Compose and start-up refusals (verified with scratch env files).
- **`TZ=America/New_York` for every web test, the DICOM conftest, the §12 row.** Accepted. The mutant without the `TZ` line is caught by the guard test, and the full vitest run passes with it.

Findings (not blocking, carried):

- **M-1 (MEDIUM, human decision) The repeated hour is chosen silently** — `frontend/src/core/appointments/clinicTime.ts` `clinicWallTimeToIso`. 02:30 on 26 October 2031 is sent as +01:00. Every display (page, mail, in-app) then shows "02:30 (Europe/Madrid)", the same text as for the other 02:30, so the doctor and the patient cannot tell which hour was meant. Options: (a) refuse it like the skipped hour, with helper text: one check, the simplest and symmetric; (b) let the user choose, e.g. by showing the offset or the abbreviation in the helper text and the list. QA recommends (a). Add a web test for whichever option is chosen.
- **M-2 (MEDIUM, human decision) Appointments created before the upgrade stay shifted and nothing tells the operator** — `infra/DEPLOY.md` "The clinic's time zone", PRB-117 Resolution. Rows created through the page before TASK-268 hold the typed clock time as UTC. After the upgrade they show, now with an authoritative label, the typed time plus the clinic's offset (09:30 typed is shown as 11:30 (Europe/Madrid) in summer). The mail already sent said "09:30 UTC". No release has been tagged, so only test stacks are known to hold such rows. Decide one of: (a) a DEPLOY.md upgrade note telling the operator to review future PENDING and CONFIRMED appointments created before the upgrade; or (b) a one-off data correction reading their UTC clock as clinic time. Rows made by API clients that sent an offset cannot be told apart from page-made rows. State in the PRB-117 safety evaluation which option was chosen.
- **M-3 (MEDIUM) The page date depends on the browser's locale and can be read wrongly** — `clinicTime.ts` `formatClinicTime`. An en-US browser writes `5/6/2031`, which a reader used to day/month order reads as 5 June; the mail says "Tuesday 6 May 2031". In `th-TH` the year is 2574 (Buddhist calendar), and in `fa-IR` the date is Persian (`1410/2/26`). Fix: write an unambiguous date, e.g. `{ timeZone, dateStyle: "full", timeStyle: "short", calendar: "gregory", numberingSystem: "latn" }`, or the mail's `Friday 16 May 2031 at 09:30` form. Update the web and end-to-end expectations to match.
- **L-1 (LOW) 400 vs the 422 in D-15 and AC 1.** The human confirms the 400 (the API convention), or a 422 is added for this field.
- **L-2 (LOW) `Etc/GMT±N` passes as a "Region/City" name** — `backend/app/core/clinic_time.py` `zone_problem`. `Etc/GMT+5` is a fixed offset (UTC−5, sign inverted), against DEPLOY.md's "a fixed offset is refused". Refuse `Etc/` names other than `Etc/UTC`, or document the exception.
- **L-3 (LOW) Two surviving mutants:** `%H`→`%I` in `format_clinic_time` (no case has an hour of 12 or later); and the worker passing a fixed `"Europe/Madrid"` instead of `settings.clinic_time_zone` (the mail test runs only in the default zone). Add a 16:45 case and one mail test with another configured zone.

QA verification run (2026-12-15):

- Backend `uv run pytest --cov=app --cov-fail-under=85`: 2039 passed, 13 skipped, 96.08 % (`app/core/clinic_time.py` 100 %). DICOM module: 91 passed.
- Changed files: ruff check 0; black --check 0; ruff format --check flags only `tests/test_env_example.py` lines 23-25, untouched by this task and also flagged at HEAD. `mypy app` clean; `uv lock --check` 0.
- OpenAPI export identical to the committed file; `openapi-typescript` output identical to `openapi.ts`.
- Web (Node 20.19.0): lint 0, typecheck 0, vitest 945 passed, 24 skipped. Prettier on the changed files: the only differences are in lines untouched by this task (the same at HEAD), none in the task's hunks.
- `infra/tests` 189 OK; `check_image_pins.py` 0. Compose 2.20.2 `config` with scratch env files: setting present, exit 0 (4 services carry it); unset or empty, exit 15 with `CLINIC_TIME_ZONE must be set`.
- `db-migrate`'s first step (`secret_settings.enforce()`) refuses `Europe/Madird` naming the setting.
- Mutants in scratch copies: 23 of 25 killed. Backend: 10 of 12, covering the slash, empty, validator, default, `AwareDatetime`, `astimezone`, label, `replace`, the mail formatter and `/me`. Web: 13 of 13, covering the format zone and label, one-step offset, gap check, sign, browser offset, raw form value, Schedule enabled on a gap, `hourCycle`, first occurrence, the vitest `TZ`, list in browser time and minutes pad.
- End-to-end: the orchestrator's confirmed runs (pass 1 and pass 2 each 144 passed, 3 skipped; `prb113` 1 passed; no `test.fail` left in the five specs).
- Traceability on TASK-268, PRB-117, CR-012, TS-006, TS-012, RISK-009, SR-010, SR-035, ADD-010 and ADD-026: 0 errors, 0 warnings (559 records).

## Version history

- 1.0 (2026-12-14) — Created (Software Architect role) for PRB-117, CR-012 plan row 10f, GitHub sancharly/medhub#30. `draft`; waits for D-15 and the SR-010/SR-035 changes.
- 1.1 (2026-12-14) — Plan approved by the human at the CR-012 plan gate (D-15, D-16). Updated to option A: `CLINIC_TIME_ZONE` required setting (configured in `infra/.env.example` and `infra/docker-compose.yml`, documented in `infra/DEPLOY.md`, start-up refuses a missing or invalid zone); acceptance criteria rewritten for option A, start-up AC added; size M. Stays `draft` until SR-010 1.1 and SR-035 1.3 are re-approved in MedTrace.
- 1.2 (2026-12-15) — Implemented (Software Developer role). Implementation notes and verification run added. `draft` to `in_review` at handoff to QA.
- 1.3 (2026-12-15) — QA review round 1: APPROVED (M-1 and M-2 for the human; M-3, L-1 to L-3 carried). `approved`.
