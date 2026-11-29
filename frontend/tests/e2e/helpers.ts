import { readFileSync, appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserContext, Page } from "@playwright/test";

// Shared by the TASK-246 specs. T246_DIR holds `creds.json` (kept outside the repository) and the
// `map-*.json` files written by the upload step; T246_OUT receives the results.

export const DIR = process.env.T246_DIR ?? "";
export const OUT = process.env.T246_OUT ?? "";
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
