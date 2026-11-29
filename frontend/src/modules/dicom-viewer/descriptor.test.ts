import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Attachment } from "../../api/generated/types";
import { ModuleRegistry } from "../registry";
import { registerModules } from "../registerModules";
import { dicomViewerModule } from "./descriptor";

// TC-010.12 (SR-016 AC 3, AC 4: the viewer is a registered module, one request path).

vi.mock("./cornerstone", () => ({ showStudy: vi.fn(), purge: vi.fn() }));

const here = dirname(fileURLToPath(import.meta.url));
const attachment = (contentType: string) =>
  ({ id: "att-1", filename: "f", contentType }) as Attachment;

describe("DICOM viewer descriptor", () => {
  it("is the dicom-viewer module with one lazy route", async () => {
    expect(dicomViewerModule.moduleKey).toBe("dicom-viewer");
    expect(dicomViewerModule.routes).toHaveLength(1);
    const [route] = dicomViewerModule.routes;
    expect(route.path).toBe("entries/:entryId/studies/:attachmentId");
    const loaded = await route.lazyComponent();
    expect(typeof loaded.default).toBe("function");
  });

  it("imports no viewer page, Cornerstone code or adapter eagerly (initial payload, SR-026 AC 7)", () => {
    const source = readFileSync(join(here, "descriptor.ts"), "utf8");
    const staticImports = source.split("\n").filter((line) => /^import\b/.test(line));
    expect(staticImports.join("\n")).not.toMatch(/cornerstone|ViewerPage|Viewport|useStudy/i);
    expect(source).toContain('import("./ViewerPage")');
  });

  it("offers Open in viewer for application/dicom only", () => {
    const [action] = dicomViewerModule.attachmentActions ?? [];
    expect(action.label).toBe("Open in viewer");
    expect(action.appliesTo(attachment("application/dicom"))).toBe(true);
    for (const other of [
      "application/pdf",
      "image/png",
      "application/dicom+json",
      "",
      "APPLICATION/DICOM",
    ]) {
      expect(action.appliesTo(attachment(other))).toBe(false);
    }
  });

  it("links to an in-app route, never an API path", () => {
    const [action] = dicomViewerModule.attachmentActions ?? [];
    const to = action.to(attachment("application/dicom"), { entryId: "entry-1" });
    expect(to).toBe("/modules/dicom-viewer/entries/entry-1/studies/att-1");
    expect(to.startsWith("/modules/dicom-viewer/")).toBe(true);
    expect(to).not.toContain("/api/");
    expect(to).not.toMatch(/^[a-z]+:/i);
  });

  it("keeps a hostile id inside the route (no path escape)", () => {
    const [action] = dicomViewerModule.attachmentActions ?? [];
    const to = action.to(
      { ...attachment("application/dicom"), id: "../../api/x" },
      {
        entryId: "e/../f",
      }
    );
    expect(to.split("/")).not.toContain("..");
    expect(to.startsWith("/modules/dicom-viewer/entries/")).toBe(true);
  });

  it("is registered by registerModules with one call", () => {
    const registry = new ModuleRegistry();
    registerModules(registry);
    expect(registry.list()).toEqual([dicomViewerModule]);
  });
});
