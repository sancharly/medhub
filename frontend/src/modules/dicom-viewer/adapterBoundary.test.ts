import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// TC-020.1 (interfaces): ADR-0025 decision 9, one adapter boundary. Only `cornerstone.ts` imports
// `@cornerstonejs/*`, so component tests can mock one module and Cornerstone never loads under jsdom.

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ADAPTER = join(srcDir, "modules", "dicom-viewer", "cornerstone.ts");
const CORNERSTONE = /["']@cornerstonejs\//;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

describe("Cornerstone adapter boundary", () => {
  it("only cornerstone.ts imports @cornerstonejs/*", () => {
    const importers = sourceFiles(srcDir).filter((f) => CORNERSTONE.test(readFileSync(f, "utf8")));
    expect(importers.map((f) => relative(srcDir, f))).toEqual([relative(srcDir, ADAPTER)]);
  });
});
