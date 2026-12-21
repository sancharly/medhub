import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  REFERENCE_DIR,
  cspViolations,
  map,
  openFromEntries,
  readSeries,
  record,
  signIn,
  sliceState,
  timedOpen,
  waitOutcome,
  watch,
  type Series,
  type VerifyHook,
} from "./helpers";

// TS-020 TC-020.12 (SR-026 AC 3: time to the first image) and TS-021 TC-021.6 (SR-018 AC 4: the slice index
// on the rendered pixels). The 20-slice series needs the verify build (it reads the canvas twice, through
// the hook and through the page); the 150-slice series and the 150-frame object run against the production
// build, which has no hook: the grey levels are read from the viewer's own canvas, as a user would see them.
// Each slice carries its number as eight bright or dark cells (bits, most significant first); the identity
// panel's Laterality alternates L, R with the slice number.

/** Disagreements between the two ways of reading the canvas in the 20-slice test. */
const wrong2: string[] = [];

const decode = (grey: number[]) => grey.reduce((n, g) => n * 2 + (g > 128 ? 1 : 0), 0);

/** The grey levels at image pixels, from the viewer canvas: the image is fitted and centred in the canvas. */
function canvasGrey(
  page: Page,
  points: { x: number; y: number }[],
  size: number
): Promise<number[]> {
  return page.evaluate(
    ({ points, size }) => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        '[aria-label="DICOM image"] canvas'
      )!;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(canvas, 0, 0);
      const scale = Math.min(canvas.width / size, canvas.height / size);
      const [ox, oy] = [(canvas.width - size * scale) / 2, (canvas.height - size * scale) / 2];
      return points.map((p) => {
        const { data } = context.getImageData(
          Math.round(ox + (p.x + 0.5) * scale),
          Math.round(oy + (p.y + 0.5) * scale),
          1,
          1
        );
        return data[0];
      });
    },
    { points, size }
  );
}

const laterality = async (page: Page) =>
  /Laterality\s*\n?\s*(\S+)/.exec(await page.locator("body").innerText())?.[1] ?? null;

/** Goes to the first slice and then through the series one slice at a time; checks every slice. */
async function walk(
  page: Page,
  spec: Series,
  read: (page: Page) => Promise<number[]>,
  row: Record<string, unknown>
) {
  await page.getByLabel("DICOM image").focus();
  await page.keyboard.press("Home");
  const wrong: string[] = [];
  const times: number[] = [];
  for (let i = 1; i <= spec.count; i += 1) {
    const t0 = Date.now();
    await expect.poll(async () => (await sliceState(page))?.i, { timeout: 20_000 }).toBe(i);
    const marker = decode(await read(page));
    const side = await laterality(page);
    times.push(Date.now() - t0);
    if (marker !== i) wrong.push(`slice ${i}: marker ${marker}`);
    if (side !== (i % 2 ? "L" : "R")) wrong.push(`slice ${i}: laterality ${side}`);
    if (i < spec.count) await page.keyboard.press("PageDown");
  }
  row.slicesChecked = spec.count;
  row.wrong = wrong;
  row.walkMsMax = Math.max(...times);
  return wrong;
}

test("20-slice series: slice index, marker and identity on the rendered pixels (TC-021.6)", async ({
  page,
  context,
  baseURL,
  browserName,
}) => {
  const seen = await watch(page);
  const spec = readSeries(join(REFERENCE_DIR, "fixtures", "series20"));
  const uploaded = map("series20");
  await signIn(context, baseURL!);
  const attachments = Object.values(uploaded.cases.series20.attachments) as string[];
  await openFromEntries(page, uploaded.patientId, attachments[7]);
  expect((await waitOutcome(page)).outcome).toBe("rendered");
  await expect.poll(async () => (await sliceState(page))?.n, { timeout: 30_000 }).toBe(spec.count);
  await expect(page.getByText(/Loading \d+ of/)).toHaveCount(0, { timeout: 30_000 });
  const row: Record<string, unknown> = { browser: browserName, test: "series20" };
  const wrong = await walk(
    page,
    spec,
    async (p) => {
      const hook = (await p.evaluate(
        (pts) => (window as unknown as { __medhubVerify: VerifyHook }).__medhubVerify.grey(pts),
        spec.points
      ))!;
      const viaHook = hook.map((rgba) => rgba[0]);
      const viaCanvas = await canvasGrey(p, spec.points, spec.size);
      // the two readings (the hook's world-to-canvas mapping and the page's fit-and-centre) must agree
      if (decode(viaHook) !== decode(viaCanvas))
        wrong2.push(`hook ${decode(viaHook)} canvas ${decode(viaCanvas)}`);
      return viaHook;
    },
    row
  );
  row.readingsDisagree = wrong2.splice(0);
  row.notices = await page.getByRole("alert").allInnerTexts();
  row.csp = await cspViolations(page);
  row.console = seen.console;
  record(`series-${browserName}.jsonl`, row);
  expect(wrong).toEqual([]);
  expect(row.readingsDisagree).toEqual([]);
  expect(row.csp).toEqual([]);
});

const RUNS = 5;
for (const shape of ["ct150", "multiframe"] as const) {
  test(`${shape}: five cold runs, click to first image (TC-020.12, SR-026 AC 3)`, async ({
    browser,
    baseURL,
    browserName,
  }) => {
    const uploaded = map("ct150");
    const spec = readSeries(join(process.env.T246_DIR!, "ct150"));
    const attachmentId =
      shape === "ct150"
        ? (uploaded.cases.ct150.attachments["slice-075.dcm"] as string)
        : (uploaded.cases.multiframe.attachmentId as string);
    const runs = [];
    for (let run = 1; run <= RUNS; run += 1) {
      const result = await timedOpen(
        browser,
        baseURL!,
        uploaded.patientId,
        attachmentId,
        spec.count
      );
      runs.push(result);
      record(`timing-${browserName}.jsonl`, { browser: browserName, shape, run, ...result });
    }
    const first = runs.map((r) => r.firstImageMs).sort((a, b) => a - b);
    const p95 = first[Math.min(first.length - 1, Math.ceil(0.95 * first.length) - 1)];
    record(`timing-${browserName}.jsonl`, {
      browser: browserName,
      shape,
      summary: { first, p95, min: first[0], median: first[2] },
    });
    for (const r of runs) {
      expect(r.state?.n).toBe(spec.count);
      expect(r.csp).toEqual([]);
    }
    expect(p95).toBeLessThan(10_000);
  });
}

test("ct150 uploaded shuffled: order, per-slice markers and identity on all 150 slices (TC-021.6, QA-R1-7 of TASK-243)", async ({
  page,
  context,
  baseURL,
  browserName,
}) => {
  const seen = await watch(page);
  const uploaded = map("ct150");
  const spec = readSeries(join(process.env.T246_DIR!, "ct150"));
  await signIn(context, baseURL!);
  await openFromEntries(
    page,
    uploaded.patientId,
    uploaded.cases.ct150.attachments["slice-075.dcm"]
  );
  expect((await waitOutcome(page)).outcome).toBe("rendered");
  await expect.poll(async () => (await sliceState(page))?.n, { timeout: 60_000 }).toBe(spec.count);
  await expect(page.getByText(/Loading \d+ of/)).toHaveCount(0, { timeout: 60_000 });
  const row: Record<string, unknown> = {
    browser: browserName,
    test: "ct150-order",
    loaded: await sliceState(page),
  };
  const wrong = await walk(page, spec, (p) => canvasGrey(p, spec.points, spec.size), row);
  row.notices = await page.getByRole("alert").allInnerTexts();
  row.csp = await cspViolations(page);
  row.console = seen.console;
  row.pageErrors = seen.pageErrors;
  record(`series-${browserName}.jsonl`, row);
  expect(wrong).toEqual([]);
  expect(row.csp).toEqual([]);
});
