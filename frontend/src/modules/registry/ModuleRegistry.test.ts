import { describe, it, expect, vi } from "vitest";
import { ModuleRegistry } from "./ModuleRegistry";
import type { FrontendModule } from "./types";

// TC-010.10, SR-016 AC 1 (frontend half), ADR-0026 decision 1.

const Page = () => null;

function moduleOf(moduleKey: string, paths: string[] = ["x"]): FrontendModule {
  return {
    moduleKey,
    routes: paths.map((path) => ({
      path,
      lazyComponent: vi.fn(() => Promise.resolve({ default: Page })),
    })),
  };
}

describe("ModuleRegistry", () => {
  it("lists registered modules in registration order", () => {
    const registry = new ModuleRegistry();
    const a = moduleOf("a");
    const b = moduleOf("b");
    registry.register(a);
    registry.register(b);
    expect(registry.list()).toEqual([a, b]);
  });

  it("starts empty", () => {
    expect(new ModuleRegistry().list()).toEqual([]);
  });

  it("returns a frozen list that does not change the registry", () => {
    const registry = new ModuleRegistry();
    registry.register(moduleOf("a"));
    const list = registry.list();
    expect(Object.isFrozen(list)).toBe(true);
    expect(() => (list as FrontendModule[]).push(moduleOf("b"))).toThrow(TypeError);
    expect(registry.list()).toHaveLength(1);
  });

  it("throws on a duplicate moduleKey and keeps the first registration", () => {
    const registry = new ModuleRegistry();
    const first = moduleOf("a");
    registry.register(first);
    expect(() => registry.register(moduleOf("a"))).toThrow(/already registered/);
    expect(registry.list()).toEqual([first]);
  });

  it.each(["/abs", "../up", "a/../b", "a/.."])("throws on the route path %j", (path) => {
    const registry = new ModuleRegistry();
    expect(() => registry.register(moduleOf("a", ["ok", path]))).toThrow(/relative/);
    expect(registry.list()).toEqual([]);
  });

  it.each(["", "x", "studies/:studyId", "a..b"])("accepts the route path %j", (path) => {
    const registry = new ModuleRegistry();
    expect(() => registry.register(moduleOf("a", [path]))).not.toThrow();
  });

  it("does not call lazyComponent at registration", () => {
    const registry = new ModuleRegistry();
    const module = moduleOf("a", ["x", "y"]);
    registry.register(module);
    module.routes.forEach((r) => expect(r.lazyComponent).not.toHaveBeenCalled());
  });
});
