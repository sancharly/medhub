import { expect, test, type Page } from "@playwright/test";
import {
  cspViolations,
  map,
  openFromEntries,
  record,
  signIn,
  waitOutcome,
  watch,
  type VerifyHook,
} from "./helpers";

// TS-020 TC-020.13 (RISK-001, SR-017 AC 12): study A, then study B, then the session ends. Nothing of A is in the
// Cornerstone image cache, the file list or the data set cache once B is open, and nothing of either once the
// session has timed out. In Chromium the JavaScript heap is also searched for the identity strings of the
// object (a heap snapshot after a forced collection). Needs the verify build (the stores hook) and a backend
// whose clinical inactivity timeout is short (T246_IDLE_SECONDS, default 20).

const IDLE = Number(process.env.T246_IDLE_SECONDS ?? "20");
const A = { id: "ct-evle", marks: ["REF-ct-evle", "Reference^ct-evle", "Reference, ct-evle"] };
const B = { id: "mr-evle", marks: ["REF-mr-evle", "Reference^mr-evle", "Reference, mr-evle"] };

const stores = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __medhubVerify: VerifyHook }).__medhubVerify.stores()
  );

/** Counts, in a heap snapshot taken after a collection, the strings that contain each mark. */
async function heapHits(page: Page, marks: string[]): Promise<Record<string, number>> {
  const session = await page.context().newCDPSession(page);
  const chunks: string[] = [];
  session.on("HeapProfiler.addHeapSnapshotChunk", (event) => chunks.push(event.chunk));
  await session.send("HeapProfiler.enable");
  await session.send("HeapProfiler.collectGarbage");
  await session.send("HeapProfiler.collectGarbage");
  await session.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
  const snapshot = chunks.join("");
  await session.detach();
  const hits: Record<string, number> = {};
  for (const mark of marks)
    hits[mark] = snapshot.split(JSON.stringify(mark).slice(1, -1)).length - 1;
  return hits;
}

test("study A, study B, session timeout: nothing of A after B, nothing of either after the timeout", async ({
  page,
  context,
  baseURL,
  browserName,
}) => {
  const seen = await watch(page);
  const uploaded = map("reference");
  await signIn(context, baseURL!);
  const row: Record<string, unknown> = { browser: browserName, idleSeconds: IDLE };

  await openFromEntries(page, uploaded.patientId, uploaded.cases[A.id].attachmentId);
  expect((await waitOutcome(page)).outcome).toBe("rendered");
  row.afterA = await stores(page);
  if (browserName === "chromium") row.heapAfterA = await heapHits(page, [...A.marks, ...B.marks]);

  await page.goBack();
  await page.locator(`a[href$="/studies/${uploaded.cases[B.id].attachmentId}"]`).waitFor();
  row.afterLeavingA = await stores(page);
  await page.locator(`a[href$="/studies/${uploaded.cases[B.id].attachmentId}"]`).click();
  expect((await waitOutcome(page)).outcome).toBe("rendered");
  row.afterB = await stores(page);
  if (browserName === "chromium") row.heapAfterB = await heapHits(page, [...A.marks, ...B.marks]);

  // The session ends by inactivity: the server answers 401 to the next call, and the sign-in path takes over.
  await page.waitForTimeout((IDLE + 5) * 1000);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForURL(/\/login/, { timeout: 30_000 });
  row.afterTimeout = await stores(page);
  if (browserName === "chromium")
    row.heapAfterTimeout = await heapHits(page, [...A.marks, ...B.marks]);
  row.csp = await cspViolations(page);
  row.console = seen.console;
  record(`purge-${browserName}.jsonl`, row);

  const after = row.afterA as Record<string, number>;
  const afterB = row.afterB as Record<string, number>;
  expect(row.afterLeavingA).toMatchObject({
    engine: false,
    viewport: false,
    images: 0,
    files: 0,
    dataSets: 0,
  });
  expect([afterB.images, afterB.files, afterB.dataSets]).toEqual([
    after.images,
    after.files,
    after.dataSets,
  ]);
  expect(row.afterTimeout).toMatchObject({
    engine: false,
    viewport: false,
    images: 0,
    files: 0,
    dataSets: 0,
  });
  if (browserName === "chromium") {
    const heapB = row.heapAfterB as Record<string, number>;
    const heapEnd = row.heapAfterTimeout as Record<string, number>;
    expect(A.marks.map((m) => heapB[m])).toEqual([0, 0, 0]);
    expect(Object.values(heapEnd).reduce((a, b) => a + b, 0)).toBe(0);
  }
  expect(row.csp).toEqual([]);
});
