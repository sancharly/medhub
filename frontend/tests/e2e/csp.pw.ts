import { expect, test } from "@playwright/test";
import { cspViolations, map, openFromEntries, record, signIn, waitOutcome, watch } from "./helpers";

// TASK-246 (TASK-247 QA-R1-4, WebKit check moved here): the pages of the application and the viewer's controls
// under the Content-Security-Policy the proxy sends, in each engine; any violation fails the test. The
// policy actually sent is recorded with the result, so the same run can be repeated against a variant
// (for example without `data:` in `img-src`).

test("the application and the viewer run without a CSP violation", async ({
  page,
  context,
  baseURL,
  browserName,
}) => {
  const seen = await watch(page);
  const uploaded = map("reference");
  const response = await page.goto("/login");
  const policy = response?.headers()["content-security-policy"] ?? "";
  const violations: string[] = [];
  const collect = async (where: string) =>
    violations.push(...(await cspViolations(page)).map((v) => `${where}: ${v}`));
  await collect("login");

  await signIn(context, baseURL!);
  for (const path of [
    "/profile",
    "/patients",
    `/patients/${uploaded.patientId}/clinical-entries`,
  ]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await collect(path);
  }
  await openFromEntries(page, uploaded.patientId, uploaded.cases["ct-evle"].attachmentId);
  expect((await waitOutcome(page)).outcome).toBe("rendered");
  for (const name of [
    "Widen window",
    "Raise window center",
    "Zoom in",
    "Pan left",
    "Pan up",
    "Reset",
  ]) {
    await page.getByRole("button", { name, exact: true }).first().click();
  }
  for (const mode of ["Window/level", "Pan", "Zoom"]) {
    const control = page.getByRole("button", { name: mode, exact: false }).first();
    if (await control.count()) await control.click();
  }
  const canvas = page.getByLabel("DICOM image");
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await collect("viewer, controls and a drag");

  await openFromEntries(page, uploaded.patientId, uploaded.cases["baseline-refusal"].attachmentId);
  expect((await waitOutcome(page)).outcome).toBe("refused");
  await collect("refusal");

  record(`csp-${browserName}.jsonl`, {
    browser: browserName,
    policy,
    violations,
    console: seen.console,
    pageErrors: seen.pageErrors,
  });
  expect(violations).toEqual([]);
});
