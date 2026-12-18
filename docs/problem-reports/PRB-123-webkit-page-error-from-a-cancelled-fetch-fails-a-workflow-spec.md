---
id: "PRB-123"
type: problem-report
title: "A WebKit page error from a cancelled fetch fails a workflow spec once in a while"
status: resolved
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-12-15"
updated: "2026-12-18"
criticality: minor
links:
  - target: "SR-019"
    relation: relates_to
  - target: "TASK-111"
    relation: relates_to
  - target: "TASK-255"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
tags: ["tests", "e2e", "webkit", "found-in:TASK-255"]
---

# PRB-123 — A WebKit page error from a cancelled fetch fails a workflow spec once in a while

## Observed

In the first full local run of the job script of TASK-255 (`run-ci.sh production`, 147 tests, Chromium, Firefox and WebKit, 2026-12-15), `responsive.pw.ts` › phone (375 px) › "the clinical entries and the viewer of a patient fit" failed once, in WebKit only: `expectNoPageErrors` (`helpers.ts`) received `Fetch API cannot load https://localhost:<port>/api/v1/clinical-entries/patients due to access control checks.` The same test passed in the two earlier full runs of TASK-264 and in eight repeats of the three widths right after (24 of 24).

## Impact

An intermittent red run on WebKit, which TASK-255 runs in hosted CI as an early check. The application is not shown to be wrong: WebKit reports a fetch that is cancelled while the page is leaving or reloading as a page error, and the spec treats every page error as a failure.

## Investigation

QA probe of the TASK-255 review (round 1, 2026-12-15; `scratchpad/qa255/probe/prb123.cjs`): a doctor signed in, `goto /patients` and at once `goto` the patient's entries, 30 times per engine. WebKit raised the same page error 25 of 30 times, Chromium and Firefox 0 of 30. A fetch rejection left unhandled shows in WebKit as `Unhandled Promise Rejection: TypeError: Load failed` (20 of 20); one that is caught or awaited gives no page error (0 of 20 each, `caught*.cjs`). The application's message has no "Unhandled" prefix, so it is WebKit's own diagnostic for a load cut by the navigation, which Playwright reports as a page error: a test artifact, not a product defect.

The kept trace of the failed run (`scratchpad/t255/…/responsive.pw.ts-phone-375-…-webkit/trace.zip`) shows the error during the spec's own `page.goto`, while the `/patients` query of the page the doctor lands on after signing in was in flight; the next page loaded and passed every check. The pattern is any spec that navigates by address right after an action that starts requests (`signInThroughPage` ended on the landing page with its query still running).

## Safety evaluation

Not safety-relevant: a test-harness flake; no clinical data and no product behaviour is involved. Criticality `minor`, confirmed by the human on 2026-12-18.

## Resolution

CR-012 decision D-19 (human): the specs wait for the page's requests to finish before they navigate; the WebKit message is not filtered. TASK-255 round 2: `settle(page)` in `frontend/tests/e2e/helpers.ts` (`waitForLoadState("networkidle")`) is called at the end of `signInThroughPage` (every spec that signs in through the page and then goes to an address, `visit` of `responsive.pw.ts` included) and before the two `page.goto` calls that follow other page actions (`profile.pw.ts`, the role-redirect check; `auth.pw.ts`, the visit after sign-out). Not changed: `page.goto` on a blank page, and `expectNoPageErrors`, which still fails on any page error.

Evidence, WebKit, the step that failed (`responsive.pw.ts`, phone, "the clinical entries and the viewer of a patient fit"), 30 repeats on one stack: without `settle` in `signInThroughPage` 5 of 30 failed with the page error (control); with it 30 of 30 passed. The full `production` group passed in the three engines (144 passed, 3 skipped by design).

QA verification (TASK-255 round 2, 2026-12-18, no host sleep in `pmset -g log`): on a fresh scratch stack, the same WebKit step 30 times with the fixed specs passed 30 of 30; from a scratch copy of the specs without `settle` in `signInThroughPage` (control) 1 of 30 failed with `Fetch API cannot load …/api/v1/clinical-entries/patients due to access control checks.`. The `production` group passed in WebKit (48 passed, 1 skipped by design, `prb113`, `controls` and `csp`, the three 150-slice cases). Resolved.

## Version history

- 1.0 (2026-12-15) — Raised during TASK-255 (not introduced by it). `open`; criticality proposed, to be set by the human.
- 1.1 (2026-12-18) — Investigation from the TASK-255 QA probe (M-2); resolution per CR-012 D-19 implemented in TASK-255 round 2; criticality `minor` confirmed by the human on 2026-12-18. `open` for QA.
- 1.2 (2026-12-18) — TASK-255 QA round 2: correction verified (QA verification paragraph in Resolution); `resolved`.
