import { describe, it, expect, vi, afterEach } from "vitest";

// TC-020.11 to TC-020.13 (TASK-246): the verification hook of `cornerstone.ts` exists only in a build
// made with `--mode verify`. Vite replaces `import.meta.env.MODE` when it builds, so the production
// build holds no hook (`tests/dicom-reference/check-dist.mjs` asserts it on `dist/`). The real
// packages are imported, which needs Node >= 24 (skipped on older Node, as the other `real` tests).

const nodeMajor = Number(process.versions.node.split(".")[0]);
const hookOf = () =>
  (window as unknown as { __medhubVerify?: Record<string, unknown> }).__medhubVerify;

afterEach(() => {
  vi.unstubAllEnvs();
  delete (window as unknown as { __medhubVerify?: unknown }).__medhubVerify;
  vi.resetModules();
});

describe.skipIf(nodeMajor < 24)("the verification hook of the adapter (TASK-246)", () => {
  it("is not installed in a test or production build", async () => {
    vi.resetModules();
    await import("./cornerstone");
    expect(hookOf()).toBeUndefined();
    vi.stubEnv("MODE", "production");
    vi.resetModules();
    await import("./cornerstone");
    expect(hookOf()).toBeUndefined();
  });

  it("is installed by a build made with --mode verify, reads only, and reports empty stores before any study", async () => {
    vi.stubEnv("MODE", "verify");
    vi.resetModules();
    await import("./cornerstone");
    const hook = hookOf() as {
      state(): unknown;
      stores(): Record<string, unknown>;
      values(points: unknown[]): unknown;
      grey(points: unknown[]): Promise<unknown>;
    };
    expect(Object.keys(hook).sort()).toEqual(["grey", "state", "stores", "values"]);
    expect(hook.state()).toBeNull();
    expect(hook.values([{ x: 0, y: 0 }])).toBeNull();
    expect(await hook.grey([{ x: 0, y: 0 }])).toBeNull();
    expect(hook.stores()).toMatchObject({ engine: false, viewport: false, images: 0, files: 0 });
  });
});
