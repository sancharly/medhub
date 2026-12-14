import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import {
  BASE_URL,
  callFromPage,
  expectForbidden,
  cspViolations,
  expectNoPageErrors,
  goTo,
  navigationEntries,
  signInThroughPage,
  signOut,
  waitOutcome,
  watch,
} from "./helpers";
import { REFERENCE_OBJECT, world, type World } from "./seed";

// TASK-111, SR-019 AC 1 (clinical entries, the DICOM viewer), SR-007 AC 2, SR-012, SR-013: a doctor opens a
// patient from the list, adds an entry, attaches a DICOM file to it and opens it in the viewer from the entry;
// the patient reads the same record without being able to write to it. The viewer's own behaviour in the three
// engines is checked by the TASK-246 specs (series, reference, controls, csp, purge).

let kept: World;
test.beforeAll(async () => {
  kept = await world(BASE_URL);
});

const dicom = () => ({
  name: "ct-evle.dcm",
  mimeType: "application/dicom",
  buffer: readFileSync(REFERENCE_OBJECT),
});

test("the doctor adds an entry, attaches a DICOM file and opens it in the viewer from the entry", async ({
  page,
  browserName,
}) => {
  const seen = await watch(page);
  await signInThroughPage(page, kept.doctor);
  await expect(page).toHaveURL(/\/patients$/);
  await page
    .getByRole("button", { name: `${kept.patient.firstName} ${kept.patient.surname}` })
    .click();
  await expect(page.getByRole("heading", { name: "Clinical Entries" })).toBeVisible();

  // The entry the world was made with, and its file.
  const existing = page.getByRole("listitem").filter({ hasText: kept.study.description });
  await expect(existing).toContainText("ct-evle.dcm");
  await expect(existing.getByRole("link", { name: "Download" })).toBeVisible();

  // A new entry: description, date and time, then the file.
  const description = `Control scan reviewed in ${browserName} (${randomBytes(3).toString("hex")})`;
  await page.getByLabel("Description").fill(description);
  await page.getByLabel("Date").fill("2026-12-01");
  await page.getByLabel("Time").fill("09:15");
  const created = page.waitForResponse(
    (r) => r.request().method() === "POST" && /\/patients\/[^/]+\/clinical-entries$/.test(r.url())
  );
  await page.getByRole("button", { name: "Add Entry" }).click();
  const entryId = ((await (await created).json()) as { id: string }).id;
  const entry = page.getByRole("listitem").filter({ hasText: description });
  await expect(entry).toContainText("Author: Doctor");
  await expect(page.getByLabel("Description")).toHaveValue("");

  await page.locator(`#upload-${entryId}`).setInputFiles(dicom());
  await expect(entry).toContainText("ct-evle.dcm");
  const download = await entry.getByRole("link", { name: "Download" }).getAttribute("href");
  const downloaded = await page.request.get(download!);
  expect(downloaded.status()).toBe(200);
  expect((await downloaded.body()).equals(readFileSync(REFERENCE_OBJECT))).toBe(true);

  // The viewer opens from the entry and shows the image.
  await entry.getByRole("link", { name: "Open in viewer" }).click();
  await expect(page).toHaveURL(new RegExp(`/modules/dicom-viewer/entries/${entryId}/studies/`));
  expect((await waitOutcome(page)).outcome).toBe("rendered");
  expect(await cspViolations(page)).toEqual([]);
  await signOut(page);
  await expectNoPageErrors(seen);
});

test("the patient reads the entries and opens the viewer, and cannot write", async ({ page }) => {
  const seen = await watch(page);
  await signInThroughPage(page, kept.patient);
  await page.goto(`/patients/${kept.patient.id}/clinical-entries`);
  await expect(page.getByRole("heading", { name: "Clinical Entries" })).toBeVisible();
  const existing = page.getByRole("listitem").filter({ hasText: kept.study.description });
  await expect(existing).toContainText("ct-evle.dcm");
  await expect(page.getByRole("heading", { name: "Add Entry" })).toHaveCount(0);
  await expect(page.getByText("Upload file")).toHaveCount(0);

  await existing.getByRole("link", { name: "Open in viewer" }).click();
  expect((await waitOutcome(page)).outcome).toBe("rendered");

  // Writing is refused when the page itself tries it (403), and the page does not offer it.
  expectForbidden(
    await callFromPage(page, "POST", `/api/v1/patients/${kept.patient.id}/clinical-entries`, {
      occurredAt: "2026-12-01T09:15:00Z",
      description: "written by the patient",
    })
  );
  await signOut(page);
  await expectNoPageErrors(seen);
});

// PRB-119 (SR-007 AC 2, SR-027 AC 4): the patient opens their own clinical entries and an attached file from the
// navigation, with no address typed.
test("a patient reaches the clinical entries from the navigation (PRB-119)", async ({ page }) => {
  const seen = await watch(page);
  await signInThroughPage(page, kept.patient);
  await expect(
    page.getByRole("navigation", { name: "navigation" }).getByRole("button", { name: "My records" })
  ).toBeVisible();
  expect(await navigationEntries(page)).toContain("My records");
  await goTo(page, "My records");
  await expect(page).toHaveURL(/\/my-records$/);
  await expect(page.getByRole("heading", { name: "Clinical Entries" })).toBeVisible();
  const existing = page.getByRole("listitem").filter({ hasText: kept.study.description });
  await expect(existing).toContainText("ct-evle.dcm");
  await expect(page.getByRole("heading", { name: "Add Entry" })).toHaveCount(0);

  const download = await existing.getByRole("link", { name: "Download" }).getAttribute("href");
  expect((await page.request.get(download!)).status()).toBe(200);
  await existing.getByRole("link", { name: "Open in viewer" }).click();
  expect((await waitOutcome(page)).outcome).toBe("rendered");
  await signOut(page);
  await expectNoPageErrors(seen);
});
