// @vitest-environment node
//
// PRB-100 / CR-011 / TASK-248 (TC-010.13). `@cornerstonejs/dicom-image-loader` stays out of the dev
// server's dependency pre-bundle (`optimizeDeps.exclude`, ADR-0025 decision 6), so the browser loads its
// ESM files as they are. Every CommonJS/UMD entry those files import has no default export in the
// browser's native ESM loader and fails the whole module graph, so each one must be pre-bundled through
// `optimizeDeps.include`. This test finds those entries in the installed loader and fails, naming the
// specifier, when one is not listed. It checks the cause; the browser load itself is the manual check
// of TASK-248.
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfigFromFile } from "vite";
import { describe, expect, it } from "vitest";

const LOADER = "@cornerstonejs/dicom-image-loader";
const FRONTEND = fileURLToPath(new URL("../../../", import.meta.url));

type Exports = string | { [condition: string]: Exports } | null;

/** The directory of an installed package, found the way Node does: up the `node_modules` chain. */
function packageDir(name: string, from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    if (dirname(dir) === dir) throw new Error(`${name} is not installed (looked from ${from})`);
  }
}

function splitSpecifier(specifier: string): { name: string; subpath: string } {
  const parts = specifier.split("/");
  const nameLength = specifier.startsWith("@") ? 2 : 1;
  return { name: parts.slice(0, nameLength).join("/"), subpath: parts.slice(nameLength).join("/") };
}

/** Picks a target out of an `exports` value with the conditions of a browser ESM import. */
function pickTarget(value: Exports, pattern: string | null): string | null {
  if (typeof value === "string") return pattern === null ? value : value.replace("*", pattern);
  if (value === null) return null;
  for (const condition of ["browser", "import", "module", "default"]) {
    if (condition in value) {
      const target = pickTarget(value[condition], pattern);
      if (target) return target;
    }
  }
  return null;
}

/** The file a bare specifier names, resolved from `fromDir` through the package's `exports`. */
function resolveBare(specifier: string, fromDir: string): string {
  const { name, subpath } = splitSpecifier(specifier);
  const dir = packageDir(name, fromDir);
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
    main?: string;
    module?: string;
    exports?: Record<string, Exports> | string;
  };
  const key = subpath ? `./${subpath}` : ".";
  let target: string | null = null;
  if (pkg.exports !== undefined) {
    const map =
      typeof pkg.exports === "string" || !Object.keys(pkg.exports).some((k) => k.startsWith("."))
        ? { ".": pkg.exports as Exports }
        : pkg.exports;
    if (key in map) {
      target = pickTarget(map[key], null);
    } else {
      for (const [pattern, value] of Object.entries(map)) {
        const star = pattern.indexOf("*");
        if (star < 0) continue;
        const [head, tail] = [pattern.slice(0, star), pattern.slice(star + 1)];
        if (key.startsWith(head) && key.endsWith(tail) && key.length >= pattern.length - 1) {
          target = pickTarget(value, key.slice(head.length, key.length - tail.length));
          break;
        }
      }
    }
  } else if (subpath) {
    target = `./${subpath}`;
  } else {
    target = pkg.module ?? pkg.main ?? "./index.js";
  }
  if (!target) throw new Error(`${specifier}: no export for ${key} in ${dir}`);
  return resolve(dir, target);
}

/** The source without block comments and whole-line `//` comments, which may mention `export` or `from`. */
function withoutComments(source: string): string {
  // One left-to-right pass, so the comment that starts first wins: a line comment may mention
  // `@scope/*` (not a block comment), and a block comment may hold a line starting with `//`.
  return source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
}

/** Bare specifiers and relative files a module imports (`from`, side-effect, `import()`, worker URL). */
function importsOf(source: string): { bare: string[]; relative: string[] } {
  const bare = new Set<string>();
  const relative = new Set<string>();
  const patterns = [
    /\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    /new URL\(\s*['"](\.[^'"]+\.js)['"]\s*,\s*import\.meta\.url/g,
  ];
  for (const pattern of patterns) {
    for (const match of withoutComments(source).matchAll(pattern)) {
      (match[1].startsWith(".") ? relative : bare).add(match[1]);
    }
  }
  return { bare: [...bare], relative: [...relative] };
}

function resolveRelative(specifier: string, fromDir: string): string {
  const base = resolve(fromDir, specifier);
  for (const candidate of [base, `${base}.js`, join(base, "index.js")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`${specifier} not found from ${fromDir}`);
}

/** Every bare specifier in the files the loader's ESM entry reaches, and the files walked. */
function loaderImports(): { specifiers: string[]; files: string[] } {
  const entry = resolveBare(LOADER, FRONTEND);
  const seen = new Set<string>();
  const specifiers = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const { bare, relative } = importsOf(readFileSync(file, "utf8"));
    bare.forEach((s) => specifiers.add(s));
    relative.forEach((s) => queue.push(resolveRelative(s, dirname(file))));
  }
  return { specifiers: [...specifiers].sort(), files: [...seen] };
}

/** True when the target has an `export` statement; anything else is CommonJS or UMD. */
function isEsm(file: string): boolean {
  return /^\s*export\s/m.test(withoutComments(readFileSync(file, "utf8")));
}

/** The bare specifiers whose target is CommonJS/UMD and which `include` does not cover. */
function notPrebundled(specifiers: string[], include: string[]): string[] {
  const loaderDir = dirname(resolveBare(LOADER, FRONTEND));
  return specifiers.filter(
    (specifier) =>
      !isEsm(resolveBare(specifier, loaderDir)) &&
      !include.includes(specifier) &&
      !include.includes(`${LOADER} > ${specifier}`)
  );
}

async function optimizeDeps(): Promise<{ include: string[]; exclude: string[] }> {
  const loaded = await loadConfigFromFile(
    { command: "serve", mode: "development" },
    join(FRONTEND, "vite.config.ts")
  );
  const config = loaded?.config.optimizeDeps;
  return { include: config?.include ?? [], exclude: config?.exclude ?? [] };
}

describe("dev server pre-bundle of the excluded DICOM image loader (PRB-100)", () => {
  it("keeps the loader out of the dependency pre-bundle (ADR-0025 decision 6)", async () => {
    expect((await optimizeDeps()).exclude).toContain(LOADER);
  });

  it("finds the codec entries the loader imports", () => {
    const { specifiers, files } = loaderImports();
    expect(files.length).toBeGreaterThan(20);
    // The walk is only trustworthy if it sees the entries PRB-100 names.
    expect(specifiers).toEqual(
      expect.arrayContaining([
        "@cornerstonejs/codec-libjpeg-turbo-8bit/decodewasmjs",
        "@cornerstonejs/codec-charls/decodewasmjs",
        "@cornerstonejs/codec-openjpeg/decodewasmjs",
        "@cornerstonejs/codec-openjph/wasmjs",
        "@cornerstonejs/codec-libjxl/decodewasmjs",
      ])
    );
  });

  it("pre-bundles every CommonJS/UMD import of the excluded loader", async () => {
    const { include } = await optimizeDeps();
    expect(notPrebundled(loaderImports().specifiers, include)).toEqual([]);
  });

  it("reports a CommonJS entry that is not in the include list", async () => {
    const { include } = await optimizeDeps();
    const without = include.filter((entry) => !entry.endsWith("codec-charls/decodewasmjs"));
    expect(notPrebundled(loaderImports().specifiers, without)).toEqual([
      "@cornerstonejs/codec-charls/decodewasmjs",
    ]);
  });

  it("does not ask for an ESM entry to be pre-bundled", () => {
    const loaderDir = dirname(resolveBare(LOADER, FRONTEND));
    expect(isEsm(resolveBare("@cornerstonejs/codec-libjxl/decodewasmjs", loaderDir))).toBe(true);
    expect(isEsm(resolveBare("@cornerstonejs/codec-charls/decodewasmjs", loaderDir))).toBe(false);
  });

  it("does not take an `export` in a comment for an ES module", () => {
    const dir = mkdtempSync(join(tmpdir(), "prebundle-"));
    try {
      const file = join(dir, "umd.js");
      writeFileSync(
        file,
        "/*\nexport default x\n*/\n// export const y = 1\nmodule.exports = {};\n"
      );
      expect(isEsm(file)).toBe(false);
      writeFileSync(file, "// note\nexport default 1;\n");
      expect(isEsm(file)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("reads static, side-effect, dynamic and worker-URL imports, and ignores commented ones", () => {
    const source = [
      "// the only file that imports `@scope/*`",
      "import a from 'pkg-static';",
      "import './local-effect.js';",
      "import 'pkg-effect';",
      "const b = import('pkg-dynamic');",
      "const w = new URL('./worker.js', import.meta.url);",
      "// import c from 'pkg-commented';",
      "/* import d from 'pkg-block'; */",
      // A block comment holding a line that starts with `//` (QA-R3-1 of TASK-248, shape N9).
      "/* note",
      "// end of note */",
      "import r from 'react';",
      "/* x */",
    ].join("\n");
    const { bare, relative } = importsOf(source);
    expect(bare.sort()).toEqual(["pkg-dynamic", "pkg-effect", "pkg-static", "react"]);
    expect(relative.sort()).toEqual(["./local-effect.js", "./worker.js"]);
  });

  it("finds no further bare import in the self-contained ES modules the loader pulls in", () => {
    const loaderDir = dirname(resolveBare(LOADER, FRONTEND));
    // Cornerstone core and metadata are the application's own dependency graph, pre-bundled as usual
    // because cornerstone.ts imports both directly; the exemption is only safe while that holds.
    const adapter = importsOf(
      readFileSync(join(FRONTEND, "src/modules/dicom-viewer/cornerstone.ts"), "utf8")
    ).bare;
    expect(adapter).toEqual(
      expect.arrayContaining(["@cornerstonejs/core", "@cornerstonejs/metadata"])
    );
    const own = (specifier: string) => /^@cornerstonejs\/(core|metadata)(\/|$)/.test(specifier);
    const nested = loaderImports()
      .specifiers.filter((specifier) => !own(specifier))
      .map((specifier) => resolveBare(specifier, loaderDir))
      .filter(isEsm)
      .map((file) => [file, importsOf(readFileSync(file, "utf8")).bare] as const)
      .filter(([, bare]) => bare.length > 0);
    expect(nested).toEqual([]);
  });
});
