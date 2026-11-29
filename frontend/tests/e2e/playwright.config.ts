import { defineConfig, devices } from "@playwright/test";

// TASK-246: the DICOM viewer in Chromium, Firefox and WebKit against a started stack (the infra Compose
// project through its reverse proxy, with the SPA's Content-Security-Policy). Dev tooling only: it is not
// shipped and not SOUP (decision H-5). Credentials and the ids of the uploaded objects are read from the
// directory named by T246_DIR; results are written to T246_OUT (see helpers.ts). Run, from `frontend/`:
//   T246_DIR=<dir> T246_OUT=<dir> npx playwright test -c tests/e2e/playwright.config.ts <spec>
export default defineConfig({
  testDir: ".",
  testMatch: "**/*.pw.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  reporter: [["list"]],
  use: {
    baseURL: process.env.T246_BASE_URL ?? "https://localhost:18443",
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 900 },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } },
    },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"], viewport: { width: 1280, height: 900 } },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 900 } },
    },
  ],
});
