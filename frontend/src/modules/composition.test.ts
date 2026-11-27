import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ModuleRegistry } from "./registry";

// TC-010.10 (composition): SR-016 AC 1, ADR-0026 decisions 2 and 4.

const here = dirname(fileURLToPath(import.meta.url));
const modulesDir = here;
const coreDir = resolve(here, "..", "core");

/** Module folders: every directory of `modules/` except the registry. */
const moduleFolders = (dir: string) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== "registry")
    .map((e) => e.name);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

const SPECIFIER = /(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g;

/** Import specifiers of `source` (in `file`) that resolve into a module folder. */
function moduleFolderImports(
  file: string,
  source: string,
  folders: string[],
  root = modulesDir
): string[] {
  const hits: string[] = [];
  for (const [, specifier] of source.matchAll(SPECIFIER)) {
    if (!specifier.startsWith(".")) continue;
    const target = relative(root, resolve(dirname(file), specifier)).split(sep);
    if (!target[0].startsWith("..") && folders.includes(target[0])) hits.push(specifier);
  }
  return hits;
}

describe("module composition", () => {
  it("adds a module with one register call", () => {
    const registry = new ModuleRegistry();
    registry.register({
      moduleKey: "added",
      routes: [{ path: "x", lazyComponent: () => Promise.resolve({ default: () => null }) }],
    });
    expect(registry.list().map((m) => m.moduleKey)).toEqual(["added"]);
  });

  it("no file under core imports a module folder", () => {
    const folders = moduleFolders(modulesDir);
    const offenders = sourceFiles(coreDir).flatMap((file) =>
      moduleFolderImports(file, readFileSync(file, "utf8"), folders).map(
        (s) => `${relative(coreDir, file)} imports ${s}`
      )
    );
    expect(offenders).toEqual([]);
  });

  it("the scan reports a planted import of a module folder from core (negative control)", () => {
    const planted = join(coreDir, "layout", "Planted.tsx");
    const folders = ["dicom-viewer"];
    for (const line of [
      `import { Viewer } from "../../modules/dicom-viewer";`,
      `import { Viewer } from "../../modules/dicom-viewer/ViewerPage";`,
      `const P = lazy(() => import("../../modules/dicom-viewer/ViewerPage"));`,
    ]) {
      expect(moduleFolderImports(planted, line, folders)).toHaveLength(1);
    }
    // The registry and the modules index are what core may import.
    expect(
      moduleFolderImports(planted, `import { x } from "../../modules/registry";`, folders)
    ).toEqual([]);
    expect(moduleFolderImports(planted, `import { x } from "../../modules";`, folders)).toEqual([]);
  });
});
