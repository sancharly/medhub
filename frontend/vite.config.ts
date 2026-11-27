import { relative } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react(),
    {
      // `@kitware/vtk.js` (a dependency of Cornerstone core) bundles `xmlbuilder2`, whose callback builder
      // extends Node's `EventEmitter` while its module is evaluated. Vite externalizes the Node builtin
      // `events` to an empty module for the browser, so evaluating the viewer chunk threw "Class extends
      // value undefined" and the route could not load (found in the TASK-102 smoke run). The viewer
      // never builds XML; an empty class lets the module evaluate. No `events` package is added.
      name: "events-stub",
      enforce: "pre",
      resolveId: (id) => (id === "events" ? "\0events-stub" : undefined),
      load: (id) =>
        id === "\0events-stub"
          ? "class EventEmitter {}\nEventEmitter.EventEmitter = EventEmitter;\nexport { EventEmitter };\nexport default EventEmitter;\n"
          : undefined,
    },
    {
      // Lists the source modules inside each chunk, next to the manifest, so
      // scripts/check-bundle-budget.mjs can see page code that Rollup merged into the entry chunk
      // (SR-026 AC 7). Removed from dist with the manifest after the check.
      name: "chunk-modules",
      generateBundle(_options, bundle) {
        const modules: Record<string, string[]> = {};
        for (const [file, chunk] of Object.entries(bundle)) {
          if (chunk.type === "chunk") {
            modules[file] = Object.keys(chunk.modules).map((id) =>
              relative(process.cwd(), id.split("?")[0]).split("\\").join("/")
            );
          }
        }
        this.emitFile({
          type: "asset",
          fileName: ".vite/chunk-modules.json",
          source: JSON.stringify(modules),
        });
      },
    },
  ],
  // The Cornerstone decode worker is an ES module worker, and the loader and its codecs stay out of
  // dependency pre-bundling, as Cornerstone documents for Vite (ADR-0025 decision 6).
  worker: { format: "es" },
  optimizeDeps: {
    exclude: ["@cornerstonejs/dicom-image-loader"],
    include: ["dicom-parser"],
  },
  // The manifest lets scripts/check-bundle-budget.mjs find the initial chunks (SR-026 AC 7).
  build: { manifest: true },
});
