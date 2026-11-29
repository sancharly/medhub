import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ModuleRegistry } from "./registry";

// TC-010.10 (composition): SR-016 AC 1, ADR-0026 decisions 2 and 4.

const here = dirname(fileURLToPath(import.meta.url));
const modulesDir = here;
const srcDir = resolve(here, "..");
const registerModulesFile = join(modulesDir, "registerModules.ts");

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

  it("the scan sees the dicom-viewer module folder (QA-4 of TASK-100)", () => {
    expect(moduleFolders(modulesDir)).toContain("dicom-viewer");
  });

  it("only registerModules.ts imports a module folder (ADR-0026 decision 4)", () => {
    const folders = moduleFolders(modulesDir);
    const inAModuleFolder = (file: string) =>
      folders.includes(relative(modulesDir, file).split(sep)[0]);
    const files = sourceFiles(srcDir).filter(
      (f) => f !== registerModulesFile && !inAModuleFolder(f)
    );
    // The scan covers the application, not only core: app, auth, api and the modules root.
    expect(files.some((f) => f.includes(`${sep}app${sep}App.tsx`))).toBe(true);
    expect(files.some((f) => f.includes(`${sep}core${sep}`))).toBe(true);
    const offenders = files.flatMap((file) =>
      moduleFolderImports(file, readFileSync(file, "utf8"), folders).map(
        (s) => `${relative(srcDir, file)} imports ${s}`
      )
    );
    expect(offenders).toEqual([]);
    // registerModules.ts is the one importer, so it does import the folder.
    expect(
      moduleFolderImports(registerModulesFile, readFileSync(registerModulesFile, "utf8"), folders)
    ).toHaveLength(1);
  });

  it("the scan reports a planted import of a module folder from core (negative control)", () => {
    const planted = join(srcDir, "core", "layout", "Planted.tsx");
    const folders = ["dicom-viewer"];
    for (const line of [
      `import { Viewer } from "../../modules/dicom-viewer";`,
      `import { Viewer } from "../../modules/dicom-viewer/ViewerPage";`,
      `const P = lazy(() => import("../../modules/dicom-viewer/ViewerPage"));`,
    ]) {
      expect(moduleFolderImports(planted, line, folders)).toHaveLength(1);
    }
    // Outside core, from the app shell.
    expect(
      moduleFolderImports(
        join(srcDir, "app", "Planted.tsx"),
        `import { Viewer } from "../modules/dicom-viewer/ViewerPage";`,
        folders
      )
    ).toHaveLength(1);
    // The registry and the modules index are what core may import.
    expect(
      moduleFolderImports(planted, `import { x } from "../../modules/registry";`, folders)
    ).toEqual([]);
    expect(moduleFolderImports(planted, `import { x } from "../../modules";`, folders)).toEqual([]);
  });
});
