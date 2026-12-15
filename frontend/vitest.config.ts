import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The tests run with the browser in a zone that is neither UTC nor the clinic's (Europe/Madrid), so
// a time that follows the browser's zone instead of the clinic's shows up (TASK-268, PRB-117).
process.env.TZ = "America/New_York";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/tests/setup.ts"],
    environmentOptions: {
      jsdom: {
        url: "http://localhost",
      },
    },
    coverage: {
      provider: "v8",
    },
    server: {
      deps: {
        inline: [
          /@mui/,
          /react-transition-group/,
          /dicom-parser/,
          /@cornerstonejs\/dicom-image-loader/,
          /@cornerstonejs\/tools/,
        ],
      },
    },
  },
});
