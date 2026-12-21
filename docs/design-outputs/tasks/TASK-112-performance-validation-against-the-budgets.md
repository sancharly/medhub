---
id: "TASK-112"
type: task
title: "Performance validation against the budgets under normal load"
status: approved
version: "1.6"
author: "Carlos Santiago Liceras"
created: "2026-07-07"
updated: "2026-12-19"
links:
  - target: "SR-026"
    relation: implements
  - target: "RISK-007"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "TASK-250"
    relation: relates_to
  - target: "NFR-008"
    relation: relates_to
  - target: "TS-018"
    relation: relates_to
  - target: "TASK-271"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "tests", "performance", "control:protective"]
---

# TASK-112 — Performance validation against the budgets under normal load

- **Software item / unit:** whole system
- **Implements:** SR-026 AC 1 to AC 4, AC 9; NFR-008
- **Mitigates:** RISK-007
- **Depends on:** TASK-250, TASK-253, TASK-111. The rerun for PRB-125 (CR-012 D-21) depends on TASK-271 approved; it repeats the `perf` group on the same host rules and also records the number of attachment requests per load of the 500-entry page (expected: one).
- **Size:** S (small script option and a run)

## Objective

Measure SR-026 AC 1 to AC 3 under AC 9's normal load.

## Implementation detail

- `load_test.py run --clients 50 --think-ms 4900` gives about 10 requests/s. Add one seed option: a patient with 500 entries. Page loads (AC 1) are timed with Playwright while the load runs.
- AC 3: open a 150 to 300 slice CT or MRI series, as in `series.pw.ts`, at least 10 times under load. **Every** opening must be within 10 s.
- Run on Docker limited to 4 CPU and 8 GB, one API worker. Record the host; the browser shares the machine, which makes the result pessimistic.
- A missed budget is a PRB, not a change of the numbers.

## Files likely touched

- `backend/scripts/load_test.py`; `docs/design/10-quality-requirements.md` (the assumption now is SR-026 AC 9); TS-018

## Acceptance criteria

- [x] A run of at least 10 minutes holds 10 requests/s with 50 clients, without 5xx.
- [x] p95 within 3 s for each operation and page of AC 1 and AC 2, including the 500-entry list.
- [x] Every series opening within 10 s.
- [x] Commands, host and percentiles are recorded here for the test report.

## Verification

The recorded run on a started stack.

## Implementation record

- `backend/scripts/load_test.py`: `seed --big-patient-entries N` makes the patient `lt-bigpatient@load.test` with N entries written by `lt-doctor-0` and its consent (idempotent); `run` prints `measuring` when its measured phase starts.
- `frontend/tests/e2e/perf.pw.ts` (new): times the profile, patients, appointments and 500-entry pages (20 loads each, 5 s apart; `listedMs` until the data is shown, `completeMs` until the last request of the page has finished) and opens the 150-slice CT series 10 times from a new context (`timedOpen`, moved from `series.pw.ts` to `helpers.ts` and shared; behaviour unchanged). The test on pages fails when a page's p95 `completeMs` is 3 s or more, the series test when an opening takes 10 s or more.
- `frontend/tests/e2e/run-ci.sh perf` (new group, not run by CI): starts the production stack as the other groups do, uploads the 150-slice series, seeds, runs the load test in the background, waits for `measuring`, runs `perf.pw.ts`, waits for the load test. The load-test password is generated per run and never written to the repository.
- `docs/design/10-quality-requirements.md`: the "normal load" assumption is replaced by SR-026 AC 9; the two performance rows carry this run.
- TS-018 1.12: TC-018.13, `in_review` (approval cleared). PRB-125 raised for the 500-entry page.

## Verification run

**Run:** 2026-12-18, 23:39 to 23:58 CET (load test measuring 22:40:02 to about 22:58 UTC; Playwright 22:40:02 to 22:51:27 UTC, inside it). Repository at `712d056` plus the working-tree changes of this task. A first run of the same group the same evening (load 900 s) is not counted: the pages test hit the 300 s test timeout after 11 loads (the timeout is now set from the run counts); its numbers agree with the ones below.

**Host:** MacBook Pro `MacBookPro18,3`, Apple M1 Pro (8 cores: 6 performance, 2 efficiency), 16 GB, macOS 26.7.3 (25G342), arm64, on AC power. Docker Desktop 4.22.1 (engine 24.0.5, Compose 2.20.2-desktop.1, Linux 5.15.49 VM). The Docker VM is set to 4 CPUs and 8 232 951 808 bytes (7.67 GiB) (`docker info`); no per-service `cpus` or `mem_limit` was set, so the whole stack shares those 4 CPUs and 7.67 GiB. The only other container in the VM, `jovial_bassi` (an idle PostgreSQL), used 38 MiB. Playwright 1.65.1 with its Chromium (build 1255, headless) and the load test (`httpx`) ran on the same Mac, outside the VM. Node 24.22.2 for Playwright and the production build.

**Stack:** own Compose project `medhub-perf` (not `infra`), secrets and certificate generated for the run, mail sink, first administrator by `bootstrap-admin.py`. The registry is not reachable from this machine, so the images are the cached `infra-backend:latest` (built 2026-11-27, `uv.lock` unchanged since) with `backend/app` and `backend/modules/dicom_viewer/dicom_viewer` of the working tree mounted read-only, and `infra-frontend:latest` with the production `vite build` of the working tree and `frontend/nginx.conf` mounted, through a scratch override (`offline.yml`: image names, `pull_policy: never`, the mounts, subnet 10.79.79.0/24 because `infra_medhub` holds 10.77.77.0/24). One Gunicorn/Uvicorn worker (the image command, no `-w`), 20 threads, 40 connections as deployed. `down -v` afterwards; no container, volume or network of the project is left.

**Commands** (repository root; Node 24.22.2 first in `PATH`):

```
S=<scratch dir>   # holds offline.yml and work/
export E2E_WORK=$S/work E2E_PROJECT=medhub-perf E2E_BUILD=0 \
  E2E_COMPOSE_FILES="infra/docker-compose.yml infra/compose.ci-e2e.yml $S/offline.yml"
(cd frontend && npx vite build --outDir $S/dist-prod --emptyOutDir)
caffeinate -dimsu env PERF_DURATION=1080 frontend/tests/e2e/run-ci.sh perf
frontend/tests/e2e/run-ci.sh down
```

`run-ci.sh perf` runs, in order: `start_stack`, the viewer data (`make-accounts.py`, `upload.py reference ct150`), then inside the backend container `load_test.py seed --clients 50 --big-patient-entries 500`, then from the host `load_test.py run --base-url https://localhost/api/v1 --insecure --clients 50 --think-ms 4900 --duration 1080 --json ...` in the background, and `playwright test perf.pw.ts --project chromium`.

**Load (AC 9).** 50 clients (50 doctors, 50 patients), think time 4.9 s mean, 1088 s measured: 10 938 API requests (20 557 with the 10 Hz `/healthz` probe), 10.1 requests/s; the pages and openings timed by Playwright come on top (the 500-entry page alone adds about 500 requests a load). 0 responses of 5xx, 0 of 4xx, 0 transport errors; no `WORKER TIMEOUT`, no `QueuePool limit`, no traceback in the stack logs; the proxy's access log holds one 502, the start-up `/healthz` poll before the load began (22:39:31 UTC).

| Operation (load test, seconds) | count | p50 | p95 | max |
|---|---|---|---|---|
| GET /me | 3420 | 0.019 | 0.066 | 0.469 |
| list appointments | 2167 | 0.023 | 0.074 | 0.672 |
| list clinical entries | 2159 | 0.025 | 0.085 | 0.661 |
| create clinical entry (AC 2) | 1658 | 0.026 | 0.095 | 0.427 |
| upload 1 MiB attachment | 843 | 0.064 | 0.259 | 0.543 |
| download attachment | 691 | 0.051 | 0.324 | 0.829 |
| healthz probe | 9619 | 0.009 | 0.021 | 0.441 |

| Page (Playwright, 20 loads, milliseconds) | listed p50 / p95 / max | complete p50 / p95 / max |
|---|---|---|
| profile | 109 / 176 / 274 | 93 / 132 / 280 |
| patients | 125 / 147 / 148 | 76 / 91 / 122 |
| appointments | 125 / 142 / 151 | 79 / 102 / 108 |
| clinical entries, patient with 500 entries | 319 / 389 / 405 | **5859 / 6147 / 6336** |

| Series opening (150-slice CT, 10 cold openings, milliseconds) | values | p50 | p95 | max |
|---|---|---|---|---|
| click to first rendered image (AC 3) | 786, 598, 572, 566, 860, 548, 568, 650, 550, 536 | 568 | 860 | 860 |
| click to all 150 slices loaded | 4527 to 5028 | 4779 | 5028 | 5028 |

**Result per acceptance criterion.**
1. Load: met. 1080 s (18 min) at 10.1 requests/s with 50 clients, no 5xx.
2. p95 within 3 s: met for every operation of the load test (AC 1, AC 2: p95 at most 0.324 s), and for profile, patients and appointments. **Not met for the page of the 500-entry list:** it shows the 500 entries after 0.39 s (p95) but is complete after 6.15 s (p95), because it requests the attachments of each entry one at a time (500 requests, six at a time in the browser): PRB-125, proposed criticality `major`. The budget and the numbers are unchanged.
3. Series: met. The slowest of 10 openings is 0.86 s; the series is fully loaded in at most 5.03 s.
4. Recorded: here and in TS-018 TC-018.13.

**Sleep check.** `caffeinate -dimsu` ran for the whole group; `pmset -g log` shows no Sleep, Wake or DarkWake event between 23:39 and 23:59 CET on 2026-12-18 (the last one that day is a wake at 07:57); the Mac stayed on AC power.

**Caveats.** The browser, the load generator and the Docker VM share the Mac (pessimistic, as the task says). The VM is 4 CPUs of an 8-core machine, not a 4 vCPU host; the Apple CPU is likely faster than a commodity vCPU, so the margin on a real host is smaller than here (the page of 500 entries appears bound by browser connections, not by CPU; PRB-125). Chromium only: the other engines are not timed. Both the page's requests and the load run through the proxy over TLS with a self-signed certificate. **The seeded 500-entry patient has no attachments** (`seed --big-patient-entries` makes entries only), so in the rerun the page's one attachment request answered an empty list and drew no links; QA's unloaded probe on real PostgreSQL answers the list for 500 entries with 0, 1 and 3 attachments each in 15, 25 and 54 ms p50, so the margin to 3 s is not in doubt, but the run did not measure it.

## Rerun after TASK-271 (PRB-125)

**Run:** 2026-12-19, 09:46 to 10:05 CET (load test measuring 08:47:17 to about 09:05:17 UTC; Playwright 08:47:17 to 08:56:39 UTC, inside it). Same command, stack recipe, host and conditions as the run above (`caffeinate -dimsu env PERF_DURATION=1080 frontend/tests/e2e/run-ci.sh perf`, one API worker, Docker VM at 4 CPUs and 7.67 GiB, Mac on AC power, as in the first run, only the idle `jovial_bassi` container in the Docker VM and nothing else running on the Mac); the working tree now holds TASK-271 (`GET /patients/{patient_id}/attachments`, the page's one request), with `backend/app` and a new production build mounted. `perf.pw.ts` now also counts the attachment requests of each page load.

**Load (AC 9).** 50 clients, 1089.5 s measured: 10 954 API requests (20 618 with the `/healthz` probe), 10.1 requests/s. 0 responses of 5xx, 0 of 4xx, 0 transport errors; no `WORKER TIMEOUT`, no `QueuePool limit`, no traceback in the stack logs; the one 502 of the proxy log is the start-up `/healthz` poll at 08:46:44 UTC, before the load.

| Operation (load test, seconds) | count | p50 | p95 | max |
|---|---|---|---|---|
| GET /me | 3427 | 0.017 | 0.039 | 0.520 |
| list appointments | 2170 | 0.021 | 0.046 | 0.411 |
| list clinical entries | 2162 | 0.023 | 0.057 | 0.616 |
| create clinical entry (AC 2) | 1660 | 0.023 | 0.062 | 0.742 |
| upload 1 MiB attachment | 844 | 0.063 | 0.253 | 1.006 |
| download attachment | 691 | 0.047 | 0.139 | 0.760 |
| healthz probe | 9664 | 0.008 | 0.019 | 0.410 |

| Page (Playwright, 20 loads, ms) | listed p50 / p95 / max | complete p50 / p95 / max | attachment requests per load |
|---|---|---|---|
| profile | 98 / 158 / 229 | 80 / 107 / 231 | 0 |
| patients | 122 / 136 / 159 | 72 / 103 / 110 | 0 |
| appointments | 126 / 141 / 160 | 83 / 106 / 119 | 0 |
| clinical entries, patient with 500 entries | 233 / 328 / 354 | **234 / 329 / 362** | **1** (before TASK-271: about 500; `completeMs` p50 5859, p95 6147, max 6336) |

| Series opening (150-slice CT, 10 cold openings, ms) | values | p50 | p95 | max |
|---|---|---|---|---|
| click to first rendered image (AC 3) | 790, 587, 593, 771, 560, 550, 568, 587, 565, 638 | 587 | 790 | 790 |
| click to all 150 slices loaded | 4729 to 5010 | 4844 | 5010 | 5010 |

**Result per acceptance criterion:** 1 met (1080 s at 10.1 requests/s, 50 clients, no 5xx). 2 met: p95 of every operation at most 0.253 s and of every page, the 500-entry page included, at most 0.329 s (complete). 3 met: the slowest of 10 openings is 0.79 s. 4 recorded here and in TS-018 TC-018.13 and TC-018.14. PRB-125's budget is met under the load of AC 9; the checkboxes stay for QA.

**Sleep check.** `caffeinate -dimsu` for the whole group; `pmset -g log` shows no Sleep, Wake or DarkWake event between 09:46 and 10:06 CET on 2026-12-19; AC power. `down -v` afterwards: no container, volume or network of `medhub-perf` is left. The caveats of the first run (shared Mac, Apple CPU, Chromium only) stand.

## QA review — round 1 (2026-12-19): APPROVED

Every acceptance criterion is met by the rerun after TASK-271; no CRITICAL or HIGH finding. Checked: host, Docker limits, image provenance, commands, the sleep check and the caveats (shared Mac, Apple CPU faster than a 4 vCPU server, Chromium only) are recorded for both runs; the first run's failure stays recorded as PRB-125 with the budget unchanged; `perf.pw.ts` fails when a page's `completeMs` p95 reaches 3 s or a series opening 10 s; `timedOpen` and `sliceState` moved to `helpers.ts` unchanged apart from `export` (line-by-line diff of the removed and added bodies); the load-test password is generated per run by `run-ci.sh perf`, passed to the container by name (`-e LOAD_TEST_PASSWORD`), written only under `$E2E_WORK` (outside the repository by default and in the recorded run) and no 32-hex value appears in any changed or new file.

Carried, not blocking:

- **L-1 (LOW) — the 500-entry patient has no attachments.** `seed --big-patient-entries` makes entries only, so in the rerun the one attachment request answered an empty list and the page drew no links. Record this under "Caveats" (and in TS-018 TC-018.13): QA's in-process probe on real PostgreSQL answers the list for 500 entries with 1 and 3 attachments each in 25 and 54 ms p50 (174 and 522 kB), so the margin to 3 s is not in doubt, but the run did not measure it.
- **L-2 (LOW) — "nothing else running in Docker" in the rerun is not so:** `jovial_bassi` (the idle PostgreSQL of the first run) was up throughout (up 6 days on 2026-12-19). Say "as in the first run, only the idle `jovial_bassi`".
- **L-3 (LOW) — `perf.pw.ts` asserts `completeMs` only.** `completeMs` is the end of the last request and can be shorter than `listedMs` (profile 80 vs 98 ms p50); `listedMs` and `attachmentRequests` are recorded, not asserted. Assert the p95 of `max(listedMs, completeMs)` and, for the entries page, `attachmentRequests <= 1`. Its header comment ("the per-entry attachment lookups") and the timeout comment ("up to 10 s") describe the code before TASK-271.
- **L-4 (LOW)** — two version-history entries carry 1.3; the rerun entry would be 1.4 by the record's own numbering (the project tolerates repeated versions on records not approved in between).

## Version history


- 1.1 (2026-12-11) — Aligned with SR-026 1.8 AC 9. No load tool is added: `backend/scripts/load_test.py` and Playwright suffice. Dependencies and stale text corrected.
- 1.2 (2026-12-19) — Run recorded: load, AC 2 and AC 3 met; the page of the 500-entry list completes in 6.1 s p95, PRB-125 raised (budget unchanged). `perf` group of `run-ci.sh`, `perf.pw.ts` and the seed option added. `in_review`.
- 1.3 (2026-12-19) — Dependency note: the rerun after the PRB-125 fix waits for TASK-271 (CR-012 plan row 12a) and records the attachment request count. No other change. `in_review`.
- 1.4 (2026-12-19) — Rerun after TASK-271 recorded: the 500-entry page is complete in 329 ms p95 with one attachment request (PRB-125); load, AC 2, AC 3 still met. `in_review`.
- 1.5 (2026-12-19, QA) — QA review round 1: APPROVED (four LOW findings carried, see "QA review"). Acceptance criteria ticked. `approved` (status only; run record unchanged).
- 1.6 (2026-12-19) — QA round 1 LOW findings closed, no rerun: L-1 and L-2 recorded in the rerun caveats; L-3 `perf.pw.ts` asserts the p95 of the larger of `listedMs` and `completeMs` per page and at most one attachment request on the entries page, comments corrected (the recorded per-load data satisfies it: p95 of the larger value 158, 136, 141 and 329 ms, at most 1 attachment request); L-4 history renumbered (the QA entry above was numbered 1.3 and is 1.5 by this numbering; this entry is 1.6). Wording and test-assertion changes only; stays `approved`.
