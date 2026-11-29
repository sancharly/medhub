// @vitest-environment node
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PluginOption, UserConfig } from "vite";

// QA-R2-1 of TASK-102: the viewer chunk threw "Class extends value undefined" in `npm run dev`
// because the `events` stub was a Rollup plugin, which the dev server's dependency pre-bundle (esbuild)
// does not run. An alias is applied by both, so it has to stay an alias. (The dev server and the
// build are exercised in the TASK-103 smoke run; this test fails if the alias is removed or moved.)
// The config is loaded by path, not imported, because it belongs to the Node TypeScript project.

async function loadConfig(): Promise<UserConfig> {
  const path = resolve(process.cwd(), "vite.config.ts");
  return ((await import(/* @vite-ignore */ path)) as { default: UserConfig }).default;
}

describe("vite.config.ts", () => {
  it("aliases the Node builtin `events` to a stub file, for the build and the dev pre-bundle", async () => {
    const alias = (await loadConfig()).resolve?.alias as Record<string, string> | undefined;
    expect(alias?.events).toMatch(/src[\\/]shims[\\/]events\.ts$/);
    expect(existsSync(alias!.events)).toBe(true);
  });

  it("aliases `xmlbuilder2`, whose circular CommonJS modules broke the viewer chunk in a Docker build, to a stub", async () => {
    const alias = (await loadConfig()).resolve?.alias as Record<string, string> | undefined;
    expect(alias?.xmlbuilder2).toMatch(/src[\\/]shims[\\/]xmlbuilder2\.ts$/);
    const { create } = await import("../src/shims/xmlbuilder2");
    expect(() => create()).toThrow("XML is not supported");
  });

  it("does not rely on a build-only plugin for it", async () => {
    const plugins = ((await loadConfig()).plugins ?? []).flat() as PluginOption[];
    const names = plugins.map((p) => (p as { name?: string } | null)?.name);
    expect(names).not.toContain("events-stub");
  });

  it("gives the alias a class that a library can extend while loading", async () => {
    const alias = (await loadConfig()).resolve?.alias as Record<string, string>;
    expect(readFileSync(alias.events, "utf8")).toContain("class EventEmitter");
    const { default: EventEmitter } = await import("../src/shims/events");
    class Builder extends EventEmitter {}
    expect(new Builder()).toBeInstanceOf(EventEmitter);
  });

  // TASK-247 (PRB-097): the policy says `font-src 'self'`, so a font inlined as a data: URL is blocked.
  it("never inlines a font as a data: URL, and leaves other assets on Vite's default", async () => {
    const limit = (await loadConfig()).build?.assetsInlineLimit as (
      file: string
    ) => boolean | undefined;
    expect(typeof limit).toBe("function");
    expect(
      limit(
        "/x/node_modules/@fontsource-variable/manrope/files/manrope-cyrillic-ext-wght-normal.woff2"
      )
    ).toBe(false);
    expect(limit("/x/font.woff")).toBe(false);
    expect(limit("/x/font.WOFF2")).toBe(false);
    expect(limit("/x/logo.svg")).toBeUndefined();
  });
});
