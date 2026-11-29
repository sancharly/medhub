import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react(),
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
  // `@kitware/vtk.js` (a dependency of Cornerstone core) imports `xmlbuilder2`, which extends Node's
  // `events` while it loads, and `events` is empty in the browser. An alias applies to the build and to
  // the dev server's dependency pre-bundle (a Rollup plugin applied to the build only, as in TASK-102,
  // left `npm run dev` broken); see src/shims/events.ts. `xmlbuilder2` itself is stubbed, because its
  // circular CommonJS modules made the viewer chunk fail to load in some builds (src/shims/xmlbuilder2.ts).
  resolve: {
    alias: {
      events: fileURLToPath(new URL("./src/shims/events.ts", import.meta.url)),
      xmlbuilder2: fileURLToPath(new URL("./src/shims/xmlbuilder2.ts", import.meta.url)),
    },
  },
  // The Cornerstone decode worker is an ES module worker. The loader itself stays out of dependency
  // pre-bundling, as Cornerstone documents for Vite (ADR-0025 decision 6), so the dev server serves its ESM
  // as it is. The CommonJS/UMD codec entries it imports have no default export in the browser, so they are
  // pre-bundled through `include`, in Vite's nested form (PRB-100, CR-011); `optimizeDeps` does not apply to
  // the build. src/modules/dicom-viewer/devPrebundle.test.ts fails when the loader imports one that is not
  // listed.
  worker: { format: "es" },
  optimizeDeps: {
    exclude: ["@cornerstonejs/dicom-image-loader"],
    include: [
      "dicom-parser",
      "@cornerstonejs/dicom-image-loader > @cornerstonejs/codec-libjpeg-turbo-8bit/decodewasmjs",
      "@cornerstonejs/dicom-image-loader > @cornerstonejs/codec-charls/decodewasmjs",
      "@cornerstonejs/dicom-image-loader > @cornerstonejs/codec-openjpeg/decodewasmjs",
      "@cornerstonejs/dicom-image-loader > @cornerstonejs/codec-openjph/wasmjs",
    ],
  },
  // The manifest lets scripts/check-bundle-budget.mjs find the initial chunks (SR-026 AC 7).
  // Fonts are never inlined as data: URLs, so the SPA's `font-src 'self'` holds (SR-031 AC 2, TASK-247,
  // PRB-097); Vite's default would inline any font under 4 KiB. Other assets keep the default.
  build: {
    manifest: true,
    assetsInlineLimit: (file: string) => (/\.woff2?$/i.test(file) ? false : undefined),
  },
});
