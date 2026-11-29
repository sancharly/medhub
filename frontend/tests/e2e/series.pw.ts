import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  REFERENCE_DIR,
  cspViolations,
  map,
  openFromEntries,
  record,
  signIn,
  waitOutcome,
  watch,
  type VerifyHook,
} from "./helpers";

// TS-020 TC-020.12 (SR-026 AC 3: time to the first image) and TS-021 TC-021.6 (SR-018 AC 4: the slice index
// on the rendered pixels). The 20-slice series needs the verify build (it reads the canvas twice, through
// the hook and through the page); the 150-slice series and the 150-frame object run against the production
// build, which has no hook: the grey levels are read from the viewer's own canvas, as a user would see them.
// Each slice carries its number as eight bright or dark cells (bits, most significant first); the identity
// panel's Laterality alternates L, R with the slice number.

interface Series {
  count: number;
  size: number;
  bits: number;
  points: { x: number; y: number }[];
}
const SERIES_JSON = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "series.json"), "utf8")) as Series;

/** Disagreements between the two ways of reading the canvas in the 20-slice test. */
const wrong2: string[] = [];

const decode = (grey: number[]) => grey.reduce((n, g) => n * 2 + (g > 128 ? 1 : 0), 0);

/** "Slice i of n" from the image state, or null. */
async function sliceState(page: Page): Promise<{ i: number; n: number } | null> {
  const text = await page
    .getByLabel("Image state")
    .innerText()
    .catch(() => "");
  const match = /Slice\s*(\d+)\s*of\s*(\d+)/.exec(text);
  return match ? { i: Number(match[1]), n: Number(match[2]) } : null;
}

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
  const spec = SERIES_JSON(join(REFERENCE_DIR, "fixtures", "series20"));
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

/** One cold run: a new context, the entries page, then the click on "Open in viewer" to the first image. */
async function timedOpen(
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

const RUNS = 5;
for (const shape of ["ct150", "multiframe"] as const) {
  test(`${shape}: five cold runs, click to first image (TC-020.12, SR-026 AC 3)`, async ({
    browser,
    baseURL,
    browserName,
  }) => {
    const uploaded = map("ct150");
    const spec = SERIES_JSON(join(process.env.T246_DIR!, "ct150"));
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
  const spec = SERIES_JSON(join(process.env.T246_DIR!, "ct150"));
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
