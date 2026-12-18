import { readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// TASK-246: the DICOM viewer in Chromium, Firefox and WebKit against a started stack (the infra Compose
// project through its reverse proxy, with the SPA's Content-Security-Policy). Dev tooling only: it is not
// shipped and not SOUP (decision H-5). Credentials and the ids of the uploaded objects are read from the
// directory named by T246_DIR; results are written to T246_OUT (see helpers.ts). Run, from `frontend/`:
//   T246_DIR=<dir> T246_OUT=<dir> npx playwright test -c tests/e2e/playwright.config.ts <spec>
//
// TASK-111 adds the workflow specs (auth, profile, appointments, clinical, responsive). They need, besides the
// stack: a mail sink as its SMTP server (`mail-sink.py`, with SMTP_HOST, SMTP_PORT and SMTP_USE_TLS=false on the
// backend and the workers; its directory is T111_MAIL_DIR), and a first administrator made by
// `bootstrap-admin.py` (it runs the TASK-115 command and writes T246_DIR/creds.json with a password generated
// per run). The other accounts are made through the API and cached in T246_DIR/world.json.
//
// TASK-255: hosted CI runs the groups with `run-ci.sh`, on the `chrome` and `msedge` channels (the browsers
// installed from the vendors, not Playwright's builds; projects only when E2E_CHANNELS=1, which run-ci.sh sets,
// so a machine without them runs the three engines and `prb113` as before), Firefox and WebKit. A WebKit result is
// an early check only: it never counts as Safari (TASK-256). E2E_REPORT_DIR, when set, adds an HTML report; a trace
// of a failed test is always kept.
// Firefox on a Linux runner with no GPU blocks WebGL 2 ("AllowWebgl2:false restricts context creation on this
// system"), and the viewer rightly refuses a browser without it. Firefox's graphics probe (glxtest) found no usable
// GL there, and then it allows only WebGL 1 (widget/gtk/GfxInfo.cpp and widget/GfxInfoBase.cpp: when the probe
// fails every feature but WebGL 1 is blocked; no preference lifts that). So run-ci.sh gives it a software GL (Mesa
// llvmpipe) and a display (xvfb) and sets E2E_FIREFOX_HEADED=1: Firefox then runs headed on that display. The
// preferences only let it use the software WebGL. The viewer's check and the specs are unchanged; on a machine with
// a GPU none of this changes anything.
const firefoxUserPrefs = JSON.parse(
  readFileSync(new URL("firefox-prefs.json", import.meta.url), "utf8")
);

const channelProjects = [
  {
    name: "chrome",
    grepInvert: /@prb113/,
    use: {
      ...devices["Desktop Chrome"],
      channel: "chrome",
      viewport: { width: 1280, height: 900 },
    },
  },
  {
    name: "msedge",
    grepInvert: /@prb113/,
    use: {
      ...devices["Desktop Edge"],
      channel: "msedge",
      viewport: { width: 1280, height: 900 },
    },
  },
];

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.pw.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  reporter: [
    ["list"],
    ...(process.env.E2E_REPORT_DIR
      ? [["html", { outputFolder: process.env.E2E_REPORT_DIR, open: "never" }] as const]
      : []),
  ],
  use: {
    trace: "retain-on-failure",
    baseURL: process.env.T246_BASE_URL ?? "https://localhost:18443",
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 900 },
  },
  projects: [
    {
      name: "chromium",
      grepInvert: /@prb113/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } },
    },
    {
      name: "firefox",
      grepInvert: /@prb113/,
      use: {
        ...devices["Desktop Firefox"],
        viewport: { width: 1280, height: 900 },
        headless: process.env.E2E_FIREFOX_HEADED !== "1",
        launchOptions: { firefoxUserPrefs },
      },
    },
    {
      name: "webkit",
      grepInvert: /@prb113/,
      use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 900 } },
    },
    ...(process.env.E2E_CHANNELS === "1" ? channelProjects : []),
    {
      // A backend check made through the API, listed last so that it runs after the browsers (one worker runs the
      // projects in this order) because it makes many accounts (auth.pw.ts).
      name: "prb113",
      grep: /@prb113/,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
