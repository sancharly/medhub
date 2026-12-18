---
id: "TASK-255"
type: task
title: "Run the end-to-end tests in CI on Chrome, Edge and Firefox"
status: approved
version: "1.10"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-18"
links:
  - target: "SR-019"
    relation: implements
  - target: "RISK-003"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "ADD-024"
    relation: relates_to
  - target: "SR-028"
    relation: relates_to
  - target: "TS-012"
    relation: relates_to
  - target: "PRB-123"
    relation: relates_to
  - target: "PRB-124"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "ci", "tests", "control:protective"]
---

# TASK-255 — Run the end-to-end tests in CI on Chrome, Edge and Firefox

- **Software item / unit:** CI (ADD-024)
- **Implements:** SR-019 (verification)
- **Mitigates:** RISK-003
- **Depends on:** TASK-111
- **Size:** M (workflow, config)
- **Needs:** a push and hosted CI (Chrome and Edge are not installed on the development Mac)

## Objective

One CI job starts the stack and runs the suite on the real Chrome and Edge channels, Firefox, and WebKit as an early check only.

## Implementation detail

- Generated secrets per run; seed as in TASK-111.
- Actions pinned by SHA and images by digest (SR-028 AC 8, `infra/check_image_pins.py`).
- Record each browser version and upload the report. A WebKit result never counts as Safari.
- Specs that need local reference images not in the repository are excluded by name and listed in TS-012.

## Files likely touched

- `.github/workflows/ci.yml`, `frontend/tests/e2e/playwright.config.ts`; ADD-024, TS-012

## Acceptance criteria

- [x] The job passes on a hosted run, whose URL and browser versions are recorded here. Run 50392424254 on 792f4a1, all 9 jobs passed: https://github.com/sancharly/medhub/actions/runs/50392424254 (End-to-end Tests 2026-12-18 21:30:38Z to 22:03:39Z). Browsers: Chrome 159.0.8154.112, Edge 159.0.4402.72, Firefox 159.0 (WebGL 2 on llvmpipe), WebKit 27.2 (early check, never Safari), Chromium 159.0.8154.6 (`prb113` only). Results: workflow specs 192 passed and 4 skipped (the desktop case of "the open menu offers every entry", by design, one per browser, as in earlier runs); `prb113` 1; `controls` and `csp` 8; 150-slice 12; `verify` 122 passed and 2 skipped (`s757-narrow-declared-sv1` and `s757-narrow-nowindow-sv1` on WebKit, CR-012 D-20, PRB-124); `purge` 4; every group `exit code 0`. apt packages: xvfb 2:21.1.22-1ubuntu1.3; libgl1-mesa-dri, libglx-mesa0, libegl-mesa0, libgbm1 26.2.4-1ubuntu1~26.04.1; libegl1 1.7.0-3. All were already on the runner image ("already the newest version"). (QA round 7.)
- [x] A deliberately broken spec fails the job. (Local: `run-ci.sh purge` with one expectation broken ends `exit code 1`, and a failing step fails the job; QA round 2.)
- [x] The pin check passes. (`infra/check_image_pins.py` exit 0, QA round 2.)

## Verification

A hosted CI run on this branch.

## Developer notes (2026-12-15)

**Built.** Job `e2e` in `.github/workflows/ci.yml`; `frontend/tests/e2e/run-ci.sh` (groups `production`, `verify`, `purge`, plus `versions` and `down`; the same script runs by hand); `infra/compose.ci-e2e.yml` (mail sink from the backend image) and `infra/compose.ci-e2e-verify.yml` (serves the `--mode verify` build); `frontend/tests/dicom-reference/make-accounts.py` (the doctor and patient of the viewer groups); `frontend/tests/e2e/browser-versions.mjs`; projects `chrome` and `msedge` (real channels) and an HTML report and failure traces in `playwright.config.ts`; `infra/tests/test_ci_e2e_stack.py`; TS-012 1.15 and ADD-024 1.4 (`in_review`).

- Secrets are generated per run into a file outside the repository and the compose files take `--env-file`, so `infra/.env` is never touched. `CLINIC_TIME_ZONE=Europe/Madrid`. Images are built in the job (`up --build`).
- `prb113` runs after the engines with the five files named, `--workers 1`. The 150-slice cases of `series.pw.ts` (`ct150`, `multiframe`) are left out by name (images not in the repository) and listed in TS-012.
- Playwright's browsers come from the lockfile (1.65.1); Chrome and Edge are vendor channels that cannot be pinned, so their versions are written to the job summary and to `browser-versions.txt` in the uploaded `e2e-report` artifact (HTML reports, traces of failed tests, stack logs; not the accounts).
- Traces of failed tests can hold the throwaway passwords typed in them; the stack is destroyed with the job.
- Local run of the same script (cached images, a scratch Compose project, Chromium, Firefox and WebKit only; Chrome and Edge are not installed here): `production` 143 passed, 3 skipped, 1 failed (an intermittent WebKit page error, PRB-123; 24 of 24 on a repeat), `prb113` 1 passed, `controls` and `csp` 6 passed; `verify` 93 passed; `purge` 3 passed. With one expectation of `purge.pw.ts` broken on purpose the group exits 1 (restored afterwards).
- Only a hosted run proves: the image builds in the job, Chrome and Edge, the browser installation, upload of the artifact, run time on the runner.

**Open for the hosted run:** record its URL and the browser versions under the acceptance criteria; the two other criteria (the broken spec failing the job, the pin check) have their local evidence above and in `infra/check_image_pins.py` (0 findings).

## QA review — round 1 (2026-12-15): CHANGES REQUESTED

- **H-1 [HIGH] The 150-slice cases are left out for a reason that is not true** — `frontend/tests/e2e/run-ci.sh` (`verify`: `--grep-invert 'ct150|multiframe'`), TS-012 TC-012.7 ("Left out by name because their images are not in the repository"). The images are made from the repository: `backend/.venv/bin/python frontend/tests/dicom-reference/generate.py series <dir> 150 512 --multiframe` needs only numpy and pydicom (in the job's `uv sync --frozen` venv), uses a seeded RNG and took 0.8 s (151 MB). Left out, TC-020.12 (SR-026 AC 3) and the 150-slice part of TC-021.6 (slice order and identity, RISK-003, which this task mitigates) were last run locally by TASK-246 (2026-11-29) and nothing re-runs them. → In `production`, generate the set into `$WORK/ct150`, `export T246_CT150`, `viewer_data … ct150`, symlink `T246_DIR/ct150` as TS-020 describes, and run `series.pw.ts --grep 'ct150|multiframe'` on the production build. If the timing cases cannot meet 10 s on a hosted runner, keep only those two out with that measured reason in TS-012, and run `ct150 uploaded shuffled` in CI.
- **M-1 [MEDIUM] The channel projects break the documented local command** — `frontend/tests/e2e/playwright.config.ts` (projects `chrome`, `msedge`), TS-012 TC-012.7 command and the config header (`npx playwright test -c … <spec>`). A run without `--project` now runs every test on Chrome and Edge too; on the development Mac neither is installed (`node tests/e2e/browser-versions.mjs chrome msedge` → "Chromium distribution 'chrome' is not found", exit 1), so the TS-012 command fails. → Add `--project chromium --project firefox --project webkit --project prb113` to the TC-012.7 command and the header comment (or add the two projects only when an env var such as `E2E_CHANNELS=1` is set, which `run-ci.sh` sets).
- **M-2 [MEDIUM] PRB-123 is open with no resolution planned, in a job meant to gate the release** — `docs/problem-reports/PRB-123-…md`. QA probe (`scratchpad/qa255/probe/prb123.cjs`, a doctor signed in, `goto /patients` then at once `goto` the patient's entries): WebKit raised the same `pageerror` 25 of 30 times, Chromium and Firefox 0 of 30. A fetch rejection left unhandled shows in WebKit as `Unhandled Promise Rejection: TypeError: Load failed` (20 of 20); a caught or awaited one gives none (0 of 20 each). The application's message has no "Unhandled" prefix, so it is WebKit's diagnostic for a load cut by the navigation, which Playwright reports as a page error: a test artifact, not a product defect (the kept trace shows it during the spec's own `page.goto` while the `/patients` query was in flight, and the next page loaded and passed every check). The CI job will still go red at random on it. → Record this in PRB-123's Investigation; plan its resolution in CR-012 (human decision) before the hosted run that ticks AC 1, e.g. in `helpers.ts` drop only page errors matching `/^Fetch API cannot load .* due to access control checks\.$/` raised in WebKit, or wait for `networkidle` before the `page.goto` calls of `responsive.pw.ts`.
- **L-1 [LOW] "The accounts and passwords are not uploaded" is not accurate** — `.github/workflows/ci.yml` (comment above "Upload the report and traces"), ADD-024 1.4 (`U-INF-CIPipeline`). A QA scan of the developer's `work/out` found the run's account password in the kept traces (`fill` parameters, login request bodies) and the object-store access key in the stack logs (SeaweedFS prints `accessKey=`; the secret key is not there). The repository is public, so any signed-in GitHub user can download the artifact for 14 days. Everything is throwaway and dies with the stack, so it is acceptable. → Reword both: the credential files are not uploaded; traces of failed tests and stack logs can hold the run's throwaway password and access key, which are useless once the job's stack is gone.
- **L-2 [LOW] 07 deployment view does not list the new CI-only overrides** — `docs/design/07-deployment-view.md:50` lists `infra/compose.ci-object-store.yml` as a CI-only override. → Add one line for `infra/compose.ci-e2e.yml` (mail sink from the backend image) and `infra/compose.ci-e2e-verify.yml` (serves the verify build), never part of a deployment.
- **L-3 [LOW] A failure of `bootstrap-admin.py` leaves no stack logs** — `run-ci.sh` `start_stack`: under `set -e` the script exits before `finish_group`, so the artifact has no `stack-logs-<group>.txt`. → `trap 'dc logs --no-color > "$OUT/stack-logs-$GROUP.txt" 2>&1 || true' EXIT` for the group cases, or run the bootstrap with `|| { dc logs …; exit 1; }`.

Judged and found in order: Chrome and Edge are in the plan (title, Objective; SR-019 names Chrome and Edge) — from the developer's local timings each added browser costs about 3.5 min locally, likely 6 to 8 min on a hosted runner, under the 90 min limit. Actions are pinned by SHA like the rest of `ci.yml` (`actions/upload-artifact@ea165f8…` is the v4.6.2 tag, checked with a read-only `gh api`); Node 24.22.2, Python 3.12.15 and uv 0.13.7 match the other jobs; `check_image_pins.py` passes (the mail sink builds from the backend Dockerfile, no new image); secrets are generated per run into `$RUNNER_TEMP`, masked, never committed, and `stack.env`/`creds` are outside the uploaded folder.

Left for the hosted run whatever the verdict: AC 1 (URL, browser versions); AC 2 has local evidence only (the job's exit on a broken spec); AC 3 passes locally.

## Developer notes — round 2 (2026-12-18)

- **H-1** The 150-slice cases run in CI. In `production`, `run-ci.sh` makes the set (`generate.py series $WORK/ct150 150 512 --multiframe`, `T246_CT150`), uploads it with the other viewer data, links `T246_DIR/ct150` and runs `series.pw.ts --grep 'ct150|multiframe'` on the production build, in every browser. Locally 9 of 9 passed, the p95 < 10 s timing cases included (a hosted runner may be slower: if they miss, only the two timing cases are to be left out, with the measured reason in TS-012; `ct150 uploaded shuffled` stays). The `verify` group still runs only the 20-slice case. TS-012 1.16 corrected.
- **M-1** The `chrome` and `msedge` projects exist only when `E2E_CHANNELS=1` (set by `run-ci.sh`): the TC-012.7 command is unchanged and runs the three engines and `prb113` on a machine without them. The config header and TS-012 say so.
- **M-2 / PRB-123** (CR-012 D-19, the WebKit message is not filtered): `settle(page)` (`networkidle`) at the end of `signInThroughPage` and before the two `page.goto` calls that follow page actions (`profile.pw.ts`, `auth.pw.ts`). Proof, WebKit, the step that failed (phone, "the clinical entries and the viewer of a patient fit"), 30 repeats: 5 of 30 failed without `settle` (control), 30 of 30 passed with it. PRB-123 carries QA's evidence and the resolution; status `open` for QA, criticality `minor` confirmed by the human.
- **L-1** The `ci.yml` comment, the `run-ci.sh` header and ADD-024 1.5 (`in_review`, approval cleared) now say the credential files are not uploaded while traces and stack logs can hold the run's throwaway password and access key. **L-2** One line for the two overrides in `docs/design/07-deployment-view.md`. **L-3** `trap write_logs EXIT` for the three groups, so a failed start or bootstrap leaves `stack-logs-<group>.txt`.
- **AC 2** `run-ci.sh` prints `run-ci.sh <group>: exit code N`. With one expectation of `purge.pw.ts` broken on purpose (Chromium only) the log ends `run-ci.sh purge: exit code 1` (file restored, no diff). Passing groups end `exit code 0`.
- Local runs of round 2, scratch project, caffeinate, no sleep or wake in `pmset -g log` between 15:34 and 15:55 (+0100): `production` 144 passed and 3 skipped by design, `prb113` 1, `controls` + `csp` 6, 150-slice 9; `verify` 93 passed; `purge` 3 passed; all exit 0. Infra tests 200 OK, `check_image_pins.py` 0 findings, actionlint and `bash -n` clean, Prettier and `tsc` clean. Chrome and Edge still can only be proven in the hosted run.

## QA review — round 2 (2026-12-18): APPROVED

AC 1 stays open until the hosted run passes: record its URL and the browser versions above (Chrome and Edge, the image build in the job, the artifact upload and the run time on a runner are proven only there).

- H-1 fixed: the `production` group generates the 150-slice set and runs `series.pw.ts --grep 'ct150|multiframe'` on the production build (no verify override in that group). QA run, WebKit: the three cases passed (ct150 first image 380 to 502 ms, all slices 3.7 to 4.2 s).
- M-1 fixed: `chrome` and `msedge` exist only with `E2E_CHANNELS=1`, which `run-ci.sh` exports; the TC-012.7 command runs the three engines and `prb113`.
- M-2 / PRB-123 fixed per CR-012 D-19: `settle` (`networkidle`) after `signInThroughPage` and before the two follow-up `page.goto` calls. `networkidle` cannot hang here: the only polling is `useMyModules` (`refetchInterval` 50 s), and there is no EventSource or WebSocket in `frontend/src`. It hides no real error: the `pageerror` listener stays on while it waits and `expectNoPageErrors` is unchanged; it only stops the spec from cutting the page's own requests. QA, same WebKit step 30 times on a fresh stack: fixed 30 of 30; control without `settle` in sign-in 1 of 30 failed with the PRB-123 message. PRB-123 `resolved`.
- L-1 to L-3 fixed (wording in `ci.yml`, `run-ci.sh`, ADD-024 1.5; 07 deployment view line; `trap write_logs EXIT`).
- Developer logs (`scratchpad/t255/prod2.log`, `verify2.log`, `purge2.log`, `neg2.log`, `control.txt`, `fixed.txt`) match the report; `pmset -g log` shows no sleep or DarkWake on 2026-12-18 after 07:57, so the 15:34 to 15:55 runs and QA's runs stand.
- Observation for the hosted run: the two timing cases (SR-026 AC 3, 10 s) now run on four browsers on a 2-vCPU runner; if they miss there, follow the round-2 note (leave out only those two, with the measured reason in TS-012).

## QA review — round 4 (2026-12-18): CHANGES REQUESTED

The code changes are sound; the finding is in the new record PRB-124.

- **H-1 [HIGH] PRB-124's Impact and Safety evaluation rest on bounds and a mechanism that are not established** — `docs/problem-reports/PRB-124-narrow-window-image-drawn-up-to-3-grey-levels-off-in-webkit-on-linux.md` (Impact, Investigation, Safety evaluation).
  1. "Up to 3 of 255 grey levels" is the size for these two test windows, not a bound. One lost stored unit is 255 / window width in grey levels; a user can narrow the window further (TS-021 controls), and if precision is what is lost, the step doubles for each doubling of the value above 2048 (4 above 4096, … 32 above 32768).
  2. "Unsupported platform" assumes no browser that SR-019 names takes the same path. That is not shown: "Safari … passes in this run's local counterpart" is Playwright's WebKit on a Mac with a GPU, which never counts as Safari (TS-012, TASK-256); Safari on iPhone and iPad has not been run.
  3. The cited mechanism does not fit this data: vtk.js picks half-float textures only when `hasExactHalfFloat` holds, which needs the data range inside ±2048 (`@kitware/vtk.js/Rendering/OpenGL/Texture.js`, `hasExactHalfFloat`, `setCanUseHalfFloat`), unless `preferSizeOverAccuracy` is set, which it is not. These cases span 2000 to 2100 (`cases.json`, `generate.py:210`), so that path is refused. A cause that fits the evidence just as well, with the last bit lost above 2048 and the cached values exact, is the fragment shader running at `mediump` precision as 16-bit floats on that GL. Mobile GPUs, Apple's included, really do run `mediump` as 16-bit floats, so this could reach Safari on iOS.
  → Rewrite Impact and Safety evaluation: the size depends on the window width and the value range, the cause is open, and whether a named browser is affected is unknown. Propose `major` until the investigation shows the path is limited to platforms outside SR-019 (the human sets it). Add to Investigation: check the `hasExactHalfFloat` point; record `getShaderPrecisionFormat(FRAGMENT_SHADER, MEDIUM_FLOAT)` and `HIGH_FLOAT` precision in `browser-versions.mjs` next to the extensions; run the two #757 narrow cases in Safari on iOS and macOS as part of TASK-256's manual protocol.

Checked and in order:
- **Firefox preferences:** they only lift the blocklist and allow software WebGL in the test browser. They cannot hide a wrong image. `reference.pw.ts` compares the grey read from the canvas with `cases.json` (tolerance 1) in every engine, with no Firefox skip, so a lossy software path would fail there just as WebKit on Linux did. A real user on a blocklisted system still gets the viewer's refusal. The Firefox result in hosted CI is therefore software WebGL, which TS-012 1.17 states.
- **The diagnostic:** `browser-versions.mjs` runs in its own browser launch before the stack starts, and asserts nothing. A thrown `evaluate` there fails the versions step with the message "cannot be launched" (accepted).
- **SR-019** names Safari, Firefox, Chrome and Edge, not WebKit on Linux. Nothing is skipped or loosened.

Static checks: infra tests OK, actionlint 0, Prettier 0 (`playwright.config.ts`, `browser-versions.mjs`, `firefox-prefs.json`), `tsc` 0, traceability 0 errors (561 records, PRB-124 included). AC 1 waits for a green hosted run, which now also needs the human's PRB-124 decision.

## QA review — round 5 (2026-12-18): APPROVED

H-1 of round 4 is addressed: PRB-124 1.1 states that the error grows as the window narrows and as the values rise, that the cause and whether a named browser is affected are both open, proposes `major`, and lists the investigation steps. TASK-256 1.1 adds the two narrow-window cases in Safari on macOS and iOS. The diagnostic in `browser-versions.mjs` prints precision values and asserts nothing.

- **M-1 [MEDIUM] PRB-124's second hypothesis ("the fragment shader running its floats at `mediump`") does not match the code or the Mac data.** QA's round-4 wording introduced it.
  - vtk.js puts `#ifdef GL_FRAGMENT_PRECISION_HIGH` / `precision highp float;` at the head of every shader (`@kitware/vtk.js/Rendering/OpenGL/ShaderCache.js`, `replaceShaderValues`). That macro is always defined under GLSL ES 3.00 (WebGL 2), and no Cornerstone or vtk.js shader declares `mediump` anywhere else.
  - Chromium (SwiftShader) on the Mac reports `mediump` at 10 bits and still draws both cases within 1, which agrees: the `mediump` precision is not used.
  - The route that would fit is a `highp` float carried in fewer than 24 significand bits, or a texture storage or sampling path on that GL. The `highp` number in `browser-versions.txt` is the relevant reading, not `mediump`.
  - "Mobile GPUs, Apple's included, run `mediump` at 16 bits" therefore says nothing about Safari on iOS. Its exposure stays open only because it has not been run.
  - → In PRB-124's Investigation, reword hypothesis 2 to read as above and add the Chromium observation. Keep `major` proposed until the TASK-256 Safari run, since exposure is still untested. A record-only correction, before the commit; it needs no QA re-review.

Static checks: infra tests 204 OK, actionlint 0, Prettier 0 (`browser-versions.mjs`), `tsc` 0, traceability 0 errors (561 records; TASK-255, TS-012, ADD-024, PRB-123, PRB-124, CR-012, TASK-256). AC 1 still waits for a green hosted run, which also needs the human's PRB-124 decision.

## QA review — round 6 (2026-12-18): APPROVED

- **The skip is exactly CR-012 D-20.** `reference.pw.ts` calls `test.skip` only when the case id is one of the two (`s757-narrow-declared-sv1`, `s757-narrow-nowindow-sv1`), `browserName === "webkit"` and `process.platform === "linux"`, with a reason naming PRB-124 and D-20. The tolerance and the other 28 cases are unchanged, as are WebKit on macOS, Chrome, Edge, Chromium and Firefox. The browsers run on the test runner's own machine, so `process.platform` is the browser's platform. An infra test guards it. TS-020 TC-020.11, TS-012 TC-012.7, CR-012 D-20 and PRB-124 1.3 (open) state it the same way.
- **The Firefox setup is plausible.** Without a usable GL, Firefox's graphics probe blocks every feature but WebGL 1, and the run 50378429377 output ("WebGL 2 not available" despite the preferences) fits that. Only the next hosted run proves it.
- **`xvfb-run` and `LIBGL_ALWAYS_SOFTWARE=1` wrap the whole Playwright run on Linux, all engines, not only Firefox.**
  - Chromium, Chrome and Edge run headless, ignore the display, and draw WebGL through their own SwiftShader.
  - The runner has no GPU, so llvmpipe is Mesa's only driver either way.
  - What the other engines verify is therefore not expected to change. The next run's `browser-versions.txt` renderers, compared with run 50378429377, will show it.
  - Bash passes the `E2E_REPORT_DIR=…` prefix through the `display` function to Playwright (checked).
- **M-1 [MEDIUM] ADD-024 now says something false.** At `U-INF-CIPipeline` it says "every tool the repository installs on it [the runner] is pinned". The new step installs `xvfb` and Mesa (`libgl1-mesa-dri libglx-mesa0 libegl1 libegl-mesa0 libgbm1`) from apt without versions.
  - SR-028 AC 8 lists actions, language runtimes and the package manager, so it does not require apt pins, and pinning apt versions on `ubuntu-latest` would break as the archive moves. Unpinned is acceptable, but the record must say so.
  - → In ADD-024, add these packages to the documented limit (unpinned, like the runner image and the Chrome and Edge channels), and record their versions with each run, e.g. `dpkg-query -W xvfb libgl1-mesa-dri libegl-mesa0` into `browser-versions.txt`.
  - A record change on an approved ADD, so it goes to the human's re-approval; it needs no QA re-review.
- **L-1 [LOW] TS-012 TC-012.7 understates the scope.** It says "Firefox on the runner is given Mesa software GL and a virtual display", but both apply to the whole Playwright run on Linux. → Reword: "on Linux the Playwright run is started under `xvfb-run` with Mesa's software GL (`LIBGL_ALWAYS_SOFTWARE=1`); Firefox runs headed on that display, and the headless engines ignore it".

Static checks: infra tests OK (206), actionlint 0, `bash -n` 0, pin check 0, Prettier 0 (`reference.pw.ts`, `playwright.config.ts`, `browser-versions.mjs`), `tsc` 0, traceability 0 errors (561 records; TASK-255, TS-012, TS-020, ADD-024, PRB-123, PRB-124, CR-012, TASK-256). AC 1 still waits for a green hosted run.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
- 1.1 (2026-12-15) — Implemented; `in_review`. Hosted evidence still to be recorded.
- 1.2 (2026-12-15) — QA review round 1: CHANGES REQUESTED (H-1, M-1, M-2, L-1 to L-3); `draft`.
- 1.3 (2026-12-18) — QA round 1 findings fixed (H-1, M-1, M-2 with PRB-123, L-1 to L-3, AC 2); `in_review`.
- 1.4 (2026-12-18) — QA review round 2: APPROVED; AC 2 and AC 3 ticked, AC 1 open for the hosted run; `approved`.
- 1.4 (2026-12-18) — Hosted run 50322716290 (commit 913e156) failed in all three groups before any test ran: nginx could not load `/etc/nginx/certs/server.crt`, because `infra/certs/*.crt` and `*.key` are not tracked and the checkout has none (it passed locally only because this Mac has an untracked pair). Fix, in the e2e job only: `run-ci.sh` makes a throwaway self-signed certificate (CN and SAN `localhost`, one day) into `$WORK/certs` for each run, and `infra/compose.ci-e2e.yml` mounts it over the proxy's `/etc/nginx/certs` (`docker compose config` shows one mount, the work directory); `infra/certs` is neither read nor written. `infra/tests/test_ci_e2e_stack.py` asserts the mount. Local proof with no `infra/certs` visible to the stack (scratch copy of the infra files without it): `production` on WebKit, 48 passed and 1 skipped, `prb113` 1, `controls` and `csp` 2, 150-slice 3, exit code 0. `in_review`.
- 1.5 (2026-12-18) — QA check of the certificate fix (round 3): APPROVED. `docker compose config` of the merged files (production: base + `compose.ci-e2e.yml`; verify and purge: + `compose.ci-e2e-verify.yml`) gives the proxy one `/etc/nginx/certs` mount, from `$E2E_CERTS_DIR` (`$WORK/certs`, outside the uploaded `$WORK/out`); no script, compose file or workflow step reads or writes `infra/certs`; the `openssl req` of `make_certificate` gives CN and SAN `localhost`, `127.0.0.1`, one day, key mode 0600 (read by the proxy's root master); `openssl` is already used by the object-store job on `ubuntu-latest`; no private key in the run 50322716290 artifact. Infra tests 203 OK, actionlint, `bash -n`, pin check clean. Version 1.5 because the fix changed content after 1.4. AC 1 open for the hosted run (Chrome 159.0.8154.112 and Edge 159.0.4402.70 launched in run 50322716290). `approved`.
- 1.6 (2026-12-18) — Hosted run 50345430157 (commit eda4492): Chrome and Edge passed everything; two causes left. (1) Firefox on the Linux runner refused every viewer test ("This browser cannot display images"): the console of the run says `WebGL creation failed: AllowWebgl2:false restricts context creation on this system`, Firefox's block of WebGL 2 on a machine with no GPU, and the viewer refuses a browser without WebGL 2 on purpose (`hasWebGl()` in `cornerstone.ts`). Environmental: the `firefox` project now starts Firefox with `frontend/tests/e2e/firefox-prefs.json` (software WebGL: `webgl.force-enabled`, `webgl.enable-webgl2`, `webgl.disabled` false, `webgl.forbid-software` false). The viewer's check, the specs and every expectation are unchanged; a real user on a GPU-less Linux machine whose Firefox blocks WebGL 2 still gets the refusal, which is correct. Not provable here (this Mac has a GPU): locally Firefox with the preferences passes the 31 `verify` tests; whether the runner's Firefox then renders is for the next hosted run, and `browser-versions.txt` now also lists each browser's WebGL 2 renderer and texture extensions. (2) WebKit on Linux: `s757-narrow-declared-sv1` and `s757-narrow-nowindow-sv1` read grey levels up to 3 off (tolerance 1) while the page's stored and scalar values are exact; neither skipped nor loosened; raised as PRB-124 with the evidence and the options for the human. TS-012 1.17 (`in_review`). `in_review`.
- 1.7 (2026-12-18) — QA review round 4: CHANGES REQUESTED (H-1, PRB-124 Impact and Safety evaluation); `draft`.
- 1.8 (2026-12-18) — QA round on PRB-124 (H-1) answered: PRB-124 1.1 (impact grows with a narrower window and higher values, a named browser affected is open, the half-float point corrected, the `mediump` hypothesis added, proposed criticality `major`); `browser-versions.mjs` also prints the fragment shader's `mediump` and `highp` float precision per browser, without asserting; TASK-256 1.1 (draft) carries the two narrow-window cases for Safari on macOS and iOS. `in_review`.
- 1.8 (2026-12-18) — QA review round 5: APPROVED (M-1 on PRB-124 hypothesis 2, a record-only correction); AC 1 open; `approved`.
- 1.9 (2026-12-18) — Round 6 (hosted run 50378429377): CR-012 D-20 skip of the two PRB-124 cases on WebKit for Linux, with a guard test; Firefox gets Mesa software GL (apt) and a virtual display (`xvfb-run`, headed) and `browser-versions.mjs` prints the console reason and WebGL 1; records TS-020 1.9, TS-012 1.18, PRB-124 1.3. `in_review`.
- 1.9 (2026-12-18) — QA review round 6: APPROVED (M-1 ADD-024 limit for the apt packages, L-1 TS-012 wording; record-only); AC 1 open; `approved`.
- 1.9 (2026-12-18) — QA round 6 findings M-1 (ADD-024 1.6: apt packages in the documented limit; versions recorded in `browser-versions.txt`) and L-1 (TS-012 1.19: wording) done. Status stays `approved`.
- 1.10 (2026-12-18) — QA round 7: AC 1 met by hosted run 50392424254 (URL, browser versions and results recorded under the acceptance criteria; skips checked against the job log: 4 by-design desktop-menu skips, 2 CR-012 D-20 skips on WebKit). All acceptance criteria met; `approved`.
