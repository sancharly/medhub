import { expect, test, type Page } from "@playwright/test";
import { cspViolations, map, openFromEntries, record, signIn, waitOutcome, watch } from "./helpers";

// TS-021 TC-021.7 (SR-018 AC 1 to AC 5; RISK-003): the controls give the same readings and change the picture the
// same way in each engine. Window, zoom and slice are read from the image state line; the picture is read as a
// hash of a 32 x 32 grid of the viewer canvas, so a control that changes the image must change it, and Reset
// must bring it back. Against the production build (no hook needed).

async function status(page: Page) {
  const text = await page.getByLabel("Image state").innerText();
  const number = (label: string) => Number(new RegExp(`${label}\\s*(-?[\\d.]+)`).exec(text)?.[1]);
  return {
    width: number("Window width"),
    center: number("Window center"),
    zoom: number("Zoom"),
    slice: /Slice\s*(\d+)\s*of\s*(\d+)/.exec(text)?.slice(1).map(Number) ?? [],
  };
}

/** A hash of the pixels of the viewer canvas, sampled on a grid. */
const picture = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[aria-label="DICOM image"] canvas')!;
    const copy = document.createElement("canvas");
    copy.width = 64;
    copy.height = 64;
    const context = copy.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(canvas, 0, 0, 64, 64);
    let hash = 0;
    for (const v of context.getImageData(0, 0, 64, 64).data) hash = (hash * 31 + v) >>> 0;
    return hash;
  });

test("the controls read and act the same in each engine (CT, then the 20-slice series)", async ({
  page,
  context,
  baseURL,
  browserName,
}) => {
  const seen = await watch(page);
  const uploaded = map("reference");
  await signIn(context, baseURL!);
  await openFromEntries(page, uploaded.patientId, uploaded.cases["ct-evle"].attachmentId);
  expect((await waitOutcome(page)).outcome).toBe("rendered");
  const row: Record<string, unknown> = { browser: browserName };
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const settle = () => page.waitForTimeout(400);

  const initial = { status: await status(page), picture: await picture(page) };
  row.initial = initial.status;
  expect(initial.status).toMatchObject({ width: 400, center: 40, zoom: 1 });

  await click("Widen window");
  await settle();
  const widened = await status(page);
  const widenedPicture = await picture(page);
  await click("Raise window center");
  await settle();
  const raised = await status(page);
  await click("Zoom in");
  await click("Zoom in");
  await settle();
  const zoomed = await status(page);
  const zoomedPicture = await picture(page);
  await click("Pan left");
  await click("Pan down");
  await settle();
  const panned = await picture(page);
  row.afterControls = { widened, raised, zoomed };
  expect(widened.width).toBeGreaterThan(400);
  expect(widenedPicture).not.toBe(initial.picture);
  expect(raised.center).toBeGreaterThan(40);
  expect(zoomed.zoom).toBeGreaterThan(1);
  expect(zoomedPicture).not.toBe(widenedPicture);
  expect(panned).not.toBe(zoomedPicture);
  await click("Reset");
  await settle();
  expect(await status(page)).toMatchObject({ width: 400, center: 40, zoom: 1 });
  expect(await picture(page)).toBe(initial.picture);

  // The same readings in every engine: 440 / 84 and 1.56x, as TS-021 recorded for Chromium (TASK-103).
  expect(raised).toMatchObject({ width: 440, center: 84 });
  expect(zoomed.zoom).toBeCloseTo(1.56, 2);

  const series = map("series20");
  const attachments = Object.values(series.cases.series20.attachments) as string[];
  await openFromEntries(page, series.patientId, attachments[3]);
  expect((await waitOutcome(page)).outcome).toBe("rendered");
  await expect.poll(async () => (await status(page)).slice[1], { timeout: 30_000 }).toBe(20);
  const slices: Record<string, number> = {};
  const at = async () => (await status(page)).slice[0];
  await page.getByLabel("DICOM image").focus();
  await page.keyboard.press("Home");
  await expect.poll(at).toBe(1);
  await page.getByRole("button", { name: "Next slice" }).click();
  await expect.poll(at).toBe(2);
  await page.getByRole("button", { name: "Previous slice" }).click();
  await expect.poll(at).toBe(1);
  await page.getByLabel("DICOM image").focus();
  await page.keyboard.press("End");
  await expect.poll(at).toBe(20);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(at).toBe(19);
  slices.end = 20;
  row.slices = slices;
  row.csp = await cspViolations(page);
  row.console = seen.console;
  record(`controls-${browserName}.jsonl`, row);
  expect(row.csp).toEqual([]);
});
