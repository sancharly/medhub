import { readFileSync, appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

// Shared by the TASK-246 specs. T246_DIR holds `creds.json` (kept outside the repository) and the
// `map-*.json` files written by the upload step; T246_OUT receives the results.

export const DIR = process.env.T246_DIR ?? "";
export const OUT = process.env.T246_OUT ?? "";
export const BASE_URL = process.env.T246_BASE_URL ?? "https://localhost:18443";
export const REFERENCE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "dicom-reference");

export const creds = () => JSON.parse(readFileSync(join(DIR, "creds.json"), "utf8"));
export const map = (name: string) =>
  JSON.parse(readFileSync(join(DIR, `map-${name}.json`), "utf8"));

export function record(file: string, row: unknown): void {
  mkdirSync(OUT, { recursive: true });
  appendFileSync(join(OUT, file), JSON.stringify(row) + "\n");
}

/** Signs the doctor in through the API (the cookies land in the context, as after the sign-in page). */
export async function signIn(
  context: BrowserContext,
  baseURL: string,
  role: "doctor" | "patient" = "doctor"
) {
  const c = creds();
  const response = await context.request.post(`${baseURL}/api/v1/auth/login`, {
    data: { email: c[role], password: c.password },
  });
  if (!response.ok()) throw new Error(`sign-in answered ${response.status()}`);
}

export interface Watch {
  console: string[];
  pageErrors: string[];
}

/** Collects the console, page errors and Content-Security-Policy violations (a DOM event, the same in every engine). */
export async function watch(page: Page): Promise<Watch> {
  const seen: Watch = { console: [], pageErrors: [] };
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { __csp: string[] }).__csp.push(
        `${event.violatedDirective} ${event.blockedURI}`
      );
    });
  });
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning")
      seen.console.push(`${message.type()}: ${message.text()}`);
  });
  page.on("pageerror", (error) => seen.pageErrors.push(String(error)));
  return seen;
}

export const cspViolations = (page: Page) =>
  page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);

/** Opens the entries page of the patient and clicks "Open in viewer" of one attachment. */
export async function openFromEntries(page: Page, patientId: string, attachmentId: string) {
  await page.goto(`/patients/${patientId}/clinical-entries`);
  const link = page.locator(`a[href$="/studies/${attachmentId}"]`);
  await link.waitFor({ state: "visible", timeout: 30_000 });
  await link.click();
}

export type Outcome = { outcome: "rendered" | "refused" | "none"; message: string | null };

/** Waits until the viewer shows an image (the image state is published) or a refusal. */
export async function waitOutcome(page: Page, timeout = 60_000): Promise<Outcome> {
  const state = page.getByLabel("Image state");
  const alert = page.getByRole("alert");
  try {
    await Promise.race([
      state.waitFor({ state: "visible", timeout }),
      alert.first().waitFor({ state: "visible", timeout }),
    ]);
  } catch {
    return { outcome: "none", message: null };
  }
  if (await alert.count())
    return { outcome: "refused", message: (await alert.first().innerText()).trim() };
  return { outcome: "rendered", message: null };
}

export type VerifyHook = {
  state(): Record<string, unknown> | null;
  values(points: { x: number; y: number }[]): { cached: number; scalar: number }[] | null;
  grey(points: { x: number; y: number }[]): Promise<number[][] | null>;
  stores(): Record<string, number | boolean>;
};

// TASK-111: what the workflow specs do on the page, by the labels and names a user sees (SR-027 AC 4).

/** Signs in on the sign-in page, as a person does. Continues past the notice that the oldest session was ended. */
export async function signInThroughPage(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel(/^Password/).fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  const evicted = page.getByRole("button", { name: "Continue" });
  await Promise.race([
    page.waitForURL((url) => !url.pathname.startsWith("/login")),
    evicted.waitFor({ state: "visible" }),
  ]);
  if (await evicted.isVisible()) await evicted.click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await settle(page);
}

/**
 * Waits until the page's own requests have finished. A spec calls it before it navigates away by address
 * (`page.goto`): WebKit reports a request cut by that navigation as a page error ("Fetch API cannot load ...
 * due to access control checks", PRB-123), which `expectNoPageErrors` would count against the page.
 */
export async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
}

/**
 * The row of the Account Management list whose text matches `name`, found by paging: forward from the page shown
 * to the last, then back to the first (the list is by surname, 20 to a page, and a deleted account moves). The
 * row stays on its page, so the caller can act on it.
 */
export async function findAccountRow(page: Page, name: RegExp): Promise<Locator> {
  const row = page.getByRole("row", { name });
  const shown = () =>
    row.waitFor({ state: "visible", timeout: 3000 }).then(
      () => true,
      () => false
    );
  for (const direction of ["next", "previous"]) {
    const turn = page.getByRole("button", { name: `Go to ${direction} page` });
    for (;;) {
      if (await shown()) return row;
      if (!(await turn.isEnabled())) break;
      await turn.click();
    }
  }
  throw new Error(`no row of the account list matches ${name}`);
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login/);
}

/** Opens a page from the navigation (the phone and tablet layouts keep it behind the menu button). */
export async function goTo(page: Page, label: string) {
  const menu = page.getByRole("button", { name: "open navigation" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("button", { name: label, exact: true }).click();
}

/** The names of the navigation entries on the desktop layout, where the navigation is always shown (waits for the first entry). */
export async function navigationEntries(page: Page): Promise<string[]> {
  // The navigation renders once the session is known, after the URL has left /login: wait for it.
  const entries = page.getByRole("navigation", { name: "navigation" }).getByRole("button");
  await expect(entries.first()).toBeVisible();
  const names = await entries.allInnerTexts();
  return names.map((name) => name.trim());
}

/** An API call made by the page itself, with its session cookies and CSRF header. */
export function callFromPage(page: Page, method: string, path: string, body?: unknown) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const csrf = document.cookie.match(/(?:^|; )medhub_csrf=([^;]*)/)?.[1] ?? "";
      const response = await fetch(path, {
        method,
        credentials: "include",
        headers: { "X-CSRF-Token": csrf, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let detail = "";
      try {
        detail = (JSON.parse(text) as { detail?: string }).detail ?? "";
      } catch {
        // not a problem document
      }
      return { status: response.status, detail };
    },
    { method, path, body }
  );
}

/** A refusal for lack of permission: 403, and not the 403 of a missing or wrong CSRF token. */
export function expectForbidden(result: { status: number; detail: string }) {
  expect(result.status).toBe(403);
  expect(result.detail).not.toMatch(/csrf/i);
  expect(result.detail).not.toBe("");
}

export async function expectNoPageErrors(seen: Watch) {
  expect(seen.pageErrors).toEqual([]);
}

// The 150-slice timing of TS-020 TC-020.12, shared by `series.pw.ts` and `perf.pw.ts` (TASK-112).

export interface Series {
  count: number;
  size: number;
  bits: number;
  points: { x: number; y: number }[];
}
export const readSeries = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "series.json"), "utf8")) as Series;

/** "Slice i of n" from the image state, or null. */
export async function sliceState(page: Page): Promise<{ i: number; n: number } | null> {
  const text = await page
    .getByLabel("Image state")
    .innerText()
    .catch(() => "");
  const match = /Slice\s*(\d+)\s*of\s*(\d+)/.exec(text);
  return match ? { i: Number(match[1]), n: Number(match[2]) } : null;
}

/** One cold run: a new context, the entries page, then the click on "Open in viewer" to the first image. */
export async function timedOpen(
  browser: Browser,
  baseURL: string,
  patientId: string,
  attachmentId: string,
  expected: number
) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
  const page = await context.newPage();
  const seen = await watch(page);
  await page.addInitScript((expected: number) => {
    const t: {
      click: number | null;
      first: number | null;
      loaded: number | null;
      sawLoading: boolean;
    } = {
      click: null,
      first: null,
      loaded: null,
      sawLoading: false,
    };
    (window as unknown as { __t: typeof t }).__t = t;
    document.addEventListener(
      "click",
      (event) => {
        if ((event.target as Element | null)?.closest?.('a[href*="/studies/"]'))
          t.click = performance.now();
      },
      true
    );
    const nonBlank = () => {
      const canvas = document.querySelector<HTMLCanvasElement>('[aria-label="DICOM image"] canvas');
      if (!canvas || !canvas.width) return false;
      const copy = document.createElement("canvas");
      copy.width = 32;
      copy.height = 32;
      const context = copy.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(canvas, 0, 0, 32, 32);
      return context.getImageData(0, 0, 32, 32).data.some((v, i) => i % 4 !== 3 && v > 0);
    };
    const tick = () => {
      const text =
        document.querySelector<HTMLElement>('[aria-label="Image state"]')?.innerText ?? "";
      if (t.click !== null) {
        if (t.first === null && /Slice\s*\d+\s*of\s*\d+/.test(text) && nonBlank())
          t.first = performance.now();
        if (t.first !== null && /Loading/.test(text)) t.sawLoading = true;
        const total = Number(/Slice\s*\d+\s*of\s*(\d+)/.exec(text)?.[1] ?? 0);
        if (t.first !== null && t.loaded === null && total === expected && !/Loading/.test(text))
          t.loaded = performance.now();
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, expected);
  await signIn(context, baseURL);
  await page.goto(`/patients/${patientId}/clinical-entries`);
  const link = page.locator(`a[href$="/studies/${attachmentId}"]`);
  await link.waitFor({ state: "visible", timeout: 60_000 });
  await link.click();
  await page.waitForFunction(
    () => (window as unknown as { __t: { loaded: number | null } }).__t.loaded !== null,
    null,
    { timeout: 120_000 }
  );
  const t = await page.evaluate(
    () =>
      (
        window as unknown as {
          __t: { click: number; first: number; loaded: number; sawLoading: boolean };
        }
      ).__t
  );
  const state = await sliceState(page);
  const result = {
    firstImageMs: Math.round(t.first - t.click),
    allLoadedMs: Math.round(t.loaded - t.click),
    sawLoading: t.sawLoading,
    state,
    notices: await page.getByRole("alert").allInnerTexts(),
    csp: await cspViolations(page),
    console: seen.console,
    pageErrors: seen.pageErrors,
  };
  await context.close();
  return result;
}
