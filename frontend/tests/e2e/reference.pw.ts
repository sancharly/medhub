import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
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

// TS-020 TC-020.11 (SR-017 AC 1 to AC 4; RISK-003): each reference object is opened through "Open in viewer",
// and the run records, apart from each other, (a) the outcome (an image drawn, or a refusal) and (b) the
// grey levels, only when (a) is `rendered`. Needs the build made with `--mode verify` (the read-only hook).

interface Point {
  x: number;
  y: number;
  stored: number;
  modality: number;
  grey: number;
}
interface Case {
  id: string;
  expectedOutcome: "rendered" | "refused";
  compare: boolean;
  points: Point[];
  issue: string | null;
}
const { cases, tolerance } = JSON.parse(
  readFileSync(join(REFERENCE_DIR, "cases.json"), "utf8")
) as {
  cases: Case[];
  tolerance: number;
};
const uploaded = map("reference");

// PRB-124, CR-012 D-20: on WebKit built for Linux (the hosted runner) these two narrow-window cases are drawn up to 3
// grey levels off (tolerance 1) and the cause is open; the human decided that CI skips them there and nowhere else
// (WebKit on macOS and every other engine still run them). The skip is stated in TS-020 TC-020.11.
const PRB124_CASES = ["s757-narrow-declared-sv1", "s757-narrow-nowindow-sv1"];

for (const reference of cases) {
  test(`reference ${reference.id}`, async ({ page, context, baseURL, browserName }) => {
    test.skip(
      PRB124_CASES.includes(reference.id) &&
        browserName === "webkit" &&
        process.platform === "linux",
      "PRB-124, CR-012 D-20: grey levels up to 3 off in WebKit on Linux, cause open; skipped only there"
    );
    const seen = await watch(page);
    await signIn(context, baseURL!);
    const target = uploaded.cases[reference.id];
    await openFromEntries(page, uploaded.patientId, target.attachmentId);
    const result = await waitOutcome(page);
    const row: Record<string, unknown> = {
      browser: browserName,
      id: reference.id,
      expected: reference.expectedOutcome,
      issue: reference.issue,
      page: result,
    };

    // (a) outcome, from the page and from the hook.
    const state = await page.evaluate(() =>
      (window as unknown as { __medhubVerify: VerifyHook }).__medhubVerify.state()
    );
    row.hook = state;
    const hookRendered =
      state !== null &&
      Number(state.samples) === Number(state.rows) * Number(state.columns) &&
      Boolean(state.imageId);
    row.outcome =
      result.outcome === "rendered" && hookRendered
        ? "rendered"
        : result.outcome === "refused" && state === null
          ? "refused"
          : "inconsistent";

    // (b) grey levels, only when rendered.
    if (row.outcome === "rendered") {
      const points = reference.points.map(({ x, y }) => ({ x, y }));
      if (points.length) {
        row.values = await page.evaluate(
          (p) => (window as unknown as { __medhubVerify: VerifyHook }).__medhubVerify.values(p),
          points
        );
        const grey = await page.evaluate(
          (p) => (window as unknown as { __medhubVerify: VerifyHook }).__medhubVerify.grey(p),
          points
        );
        row.grey = grey?.map((rgba) => rgba[0]);
        row.rgb = grey?.map((rgba) => rgba.slice(0, 3));
        const values = row.values as { cached: number; scalar: number }[] | null;
        // Cornerstone pre-scales when it caches the image: the cached samples are the modality-LUT values.
        row.worstModalityError = Math.max(
          ...reference.points.map((p, i) => Math.abs((values?.[i]?.cached ?? NaN) - p.modality))
        );
        const worst = Math.max(
          ...reference.points.map((p, i) => Math.abs((grey?.[i]?.[0] ?? -999) - p.grey))
        );
        row.worstGreyError = worst;
        const black = grey?.every((rgba) => rgba[0] === 0 && rgba[1] === 0 && rgba[2] === 0);
        row.blackRender = Boolean(black);
      } else {
        // Not compared against the reference: a damaged object records only that an image was drawn, and how
        // many points of a 16 x 16 grid differ from the same image undamaged (the object of that kind).
        const grid = Array.from({ length: 256 }, (_, n) => ({
          x: (n % 16) * 8,
          y: Math.floor(n / 16) * 8,
        }));
        const read = () =>
          page.evaluate(
            (p) => (window as unknown as { __medhubVerify: VerifyHook }).__medhubVerify.values(p),
            grid
          );
        const damaged = await read();
        const kind = reference.id.replace("damaged-", "mr-");
        await openFromEntries(page, uploaded.patientId, uploaded.cases[kind].attachmentId);
        await waitOutcome(page);
        const clean = await read();
        row.gridPoints = grid.length;
        row.gridDifferent = damaged!.filter((v, i) => v.cached !== clean![i].cached).length;
        row.cleanOutcome = clean ? "rendered" : "not shown";
      }
    }
    row.csp = await cspViolations(page);
    row.console = seen.console;
    row.pageErrors = seen.pageErrors;
    if (process.env.T246_SHOTS)
      await page.screenshot({
        path: join(process.env.T246_SHOTS, `${browserName}-${reference.id}.png`),
        fullPage: true,
      });
    record(`reference-${browserName}.jsonl`, row);

    expect.soft(row.outcome, "outcome").toBe(reference.expectedOutcome);
    if (reference.compare && row.outcome === "rendered") {
      expect.soft(row.blackRender, "black render").toBe(false);
      expect.soft(row.worstGreyError as number, "worst grey error").toBeLessThanOrEqual(tolerance);
      expect
        .soft(row.worstModalityError as number, "worst modality-LUT error")
        .toBeLessThanOrEqual(0.01);
    }
    expect.soft(row.csp, "CSP violations").toEqual([]);
  });
}
