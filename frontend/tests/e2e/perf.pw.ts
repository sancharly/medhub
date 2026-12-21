import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { map, readSeries, record, timedOpen } from "./helpers";

// TASK-112, SR-026 AC 1 and AC 3 under the normal load of AC 9. It runs while `backend/scripts/load_test.py run`
// holds 50 clients and about 10 requests per second on the stack (`run-ci.sh perf` starts both), so the times
// are the ones a user gets on a busy system. Browser and stack share the machine, which is pessimistic.
//   pages   the doctor `lt-doctor-0` loads four pages by address, cold for the page (a full load, the application
//           code from the browser cache); the one under test lists the 500 entries of `lt-bigpatient`.
//           `listedMs`: until the data of the page is shown. `completeMs`: until the last request of the page
//           has finished (the entries page makes one attachment request, TASK-271; it made one per entry, PRB-125).
//   series  the 150-slice CT series, PERF_SERIES_RUNS cold openings (click to first rendered image, as TC-020.12).
// AC 1 is met when the 95th percentile is within 3 s, AC 3 when every opening is within 10 s (AC 9). The check is on the
// larger of `listedMs` and `completeMs`, and the entries page must make at most one attachment request.

const PAGE_RUNS = Number(process.env.PERF_PAGE_RUNS ?? 20);
const SERIES_RUNS = Number(process.env.PERF_SERIES_RUNS ?? 10);
const PAUSE_MS = Number(process.env.PERF_PAUSE_MS ?? 5000);
const PAGE_BUDGET_MS = 3000;
const SERIES_BUDGET_MS = 10_000;

test.skip(!process.env.LOAD_TEST_PASSWORD, "needs the load test running (run-ci.sh perf)");

const pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS));

/** Nearest-rank percentile of the samples. */
function percentile(values: number[], q: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
}
const summary = (values: number[]) => ({
  n: values.length,
  p50: percentile(values, 0.5),
  p95: percentile(values, 0.95),
  max: Math.max(...values),
});

test("AC 1 pages under load: profile, patients, appointments, the 500-entry list", async ({
  browser,
  baseURL,
  browserName,
}) => {
  // 4 pages a run, each under a few seconds, then PAUSE_MS between loads.
  test.setTimeout(PAGE_RUNS * (4 * PAUSE_MS + 20_000) + 120_000);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
  const email = process.env.PERF_DOCTOR ?? "lt-doctor-0@load.test";
  const login = await context.request.post(`${baseURL}/api/v1/auth/login`, {
    data: { email, password: process.env.LOAD_TEST_PASSWORD },
  });
  expect(login.ok()).toBe(true);
  const roster = (await (
    await context.request.get(`${baseURL}/api/v1/clinical-entries/patients`)
  ).json()) as {
    id: string;
    firstName: string | null;
  }[];
  const big = roster.find((p) => p.firstName === "LoadBig");
  expect(big, "the seeded 500-entry patient is in the roster").toBeTruthy();

  const page = await context.newPage();
  const pages = [
    { name: "profile", path: "/profile", ready: page.getByRole("heading", { name: "My Profile" }) },
    { name: "patients", path: "/patients", ready: page.getByRole("heading", { name: "Patients" }) },
    {
      name: "appointments",
      path: "/appointments",
      ready: page.getByRole("heading", { name: "Appointments" }),
    },
    {
      name: "clinical entries (500)",
      path: `/patients/${big!.id}/clinical-entries`,
      ready: page.getByText("Load entry 500", { exact: true }),
    },
  ];
  let lastFinished = 0;
  let slowestApi = 0;
  let attachmentRequests = 0;
  const finished = (request: import("@playwright/test").Request) => {
    lastFinished = performance.now();
    const timing = request.timing();
    if (request.url().includes("/api/v1/") && timing.responseEnd > slowestApi)
      slowestApi = timing.responseEnd;
  };
  page.on("request", (request) => {
    if (/\/api\/v1\/.*\/attachments(\?|$)/.test(request.url())) attachmentRequests += 1;
  });
  page.on("requestfinished", finished);
  page.on("requestfailed", () => (lastFinished = performance.now()));

  const results: Record<string, { listed: number[]; complete: number[]; worst: number[] }> = {};
  let maxAttachmentRequests = 0;
  for (let run = 1; run <= PAGE_RUNS; run += 1) {
    for (const { name, path, ready } of pages) {
      slowestApi = 0;
      attachmentRequests = 0;
      const t0 = performance.now();
      await page.goto(path, { waitUntil: "commit" });
      await ready.waitFor({ state: "visible", timeout: 60_000 });
      const listedMs = Math.round(performance.now() - t0);
      await page.waitForLoadState("networkidle");
      const completeMs = Math.round(lastFinished - t0);
      (results[name] ??= { listed: [], complete: [], worst: [] }).listed.push(listedMs);
      results[name].complete.push(completeMs);
      results[name].worst.push(Math.max(listedMs, completeMs));
      if (name.startsWith("clinical entries"))
        maxAttachmentRequests = Math.max(maxAttachmentRequests, attachmentRequests);
      record(`perf-pages-${browserName}.jsonl`, {
        browser: browserName,
        page: name,
        run,
        listedMs,
        completeMs,
        slowestApiMs: Math.round(slowestApi),
        attachmentRequests,
      });
      await pause();
    }
  }
  const table = Object.entries(results).map(([name, r]) => ({
    page: name,
    listed: summary(r.listed),
    complete: summary(r.complete),
    worstP95: percentile(r.worst, 0.95),
  }));
  record(`perf-pages-${browserName}.jsonl`, { browser: browserName, summary: table });
  console.log(JSON.stringify(table, null, 1));
  await context.close();
  for (const row of table) expect(row.worstP95, `${row.page} p95`).toBeLessThan(PAGE_BUDGET_MS);
  expect(maxAttachmentRequests, "attachment requests of the entries page").toBeLessThanOrEqual(1);
});

test("AC 3 under load: every cold opening of the 150-slice CT series within 10 s", async ({
  browser,
  baseURL,
  browserName,
}) => {
  test.setTimeout(SERIES_RUNS * (PAUSE_MS + 150_000) + 60_000);
  const uploaded = map("ct150");
  const spec = readSeries(join(process.env.T246_DIR!, "ct150"));
  const attachmentId = uploaded.cases.ct150.attachments["slice-075.dcm"] as string;
  const runs = [];
  for (let run = 1; run <= SERIES_RUNS; run += 1) {
    const result = await timedOpen(browser, baseURL!, uploaded.patientId, attachmentId, spec.count);
    runs.push(result);
    record(`perf-series-${browserName}.jsonl`, { browser: browserName, run, ...result });
    await pause();
  }
  const first = runs.map((r) => r.firstImageMs);
  const all = runs.map((r) => r.allLoadedMs);
  record(`perf-series-${browserName}.jsonl`, {
    browser: browserName,
    summary: { firstImageMs: summary(first), allLoadedMs: summary(all) },
  });
  console.log(JSON.stringify({ firstImageMs: first, allLoadedMs: all }));
  for (const r of runs) expect(r.state?.n).toBe(spec.count);
  expect(Math.max(...first), "slowest first image").toBeLessThan(SERIES_BUDGET_MS);
});
