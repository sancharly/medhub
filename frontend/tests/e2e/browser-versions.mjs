// TASK-255: prints the version of each browser the end-to-end run uses, one line per Playwright project, and what its
// WebGL 2 offers (the viewer refuses a browser without it; the texture formats decide how exactly it draws 16-bit
// data), so the hosted run records what it ran on. Fails when a browser cannot be launched.
//   node tests/e2e/browser-versions.mjs chrome msedge firefox webkit
import { readFileSync } from "node:fs";
import { chromium, firefox, webkit } from "@playwright/test";

// The same preferences as the `firefox` project of playwright.config.ts (see there for why).
const firefoxUserPrefs = JSON.parse(
  readFileSync(new URL("firefox-prefs.json", import.meta.url), "utf8")
);

const launchers = {
  chromium: () => chromium.launch(),
  chrome: () => chromium.launch({ channel: "chrome" }),
  msedge: () => chromium.launch({ channel: "msedge" }),
  firefox: () =>
    firefox.launch({ firefoxUserPrefs, headless: process.env.E2E_FIREFOX_HEADED !== "1" }),
  webkit: () => webkit.launch(),
};

const webgl = () => {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return "WebGL 2 not available";
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const has = (name) => (gl.getExtension(name) ? "yes" : "no");
  // What the fragment shader's `mediump` and `highp` floats are (a bit count; 0 when `highp` is not offered).
  const bits = (type) => gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, type)?.precision ?? "n/a";
  return [
    `WebGL 2, renderer ${info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)}`,
    `OES_texture_float_linear ${has("OES_texture_float_linear")}`,
    `EXT_color_buffer_float ${has("EXT_color_buffer_float")}`,
    `EXT_texture_norm16 ${has("EXT_texture_norm16")}`,
    `fragment float precision mediump ${bits(gl.MEDIUM_FLOAT)} bits, highp ${bits(gl.HIGH_FLOAT)} bits`,
  ].join(", ");
};

let failed = false;
for (const name of process.argv.slice(2)) {
  try {
    const browser = await launchers[name]();
    console.log(`${name}: ${browser.version()}`);
    const page = await browser.newPage();
    const warnings = [];
    page.on("console", (message) => {
      if (/webgl/i.test(message.text())) warnings.push(message.text().replace(/\s+/g, " "));
    });
    console.log(`  ${await page.evaluate(webgl)}`);
    // Why a browser has no WebGL 2, when the page said so (Firefox names the blocklist reason).
    for (const warning of warnings) console.log(`  console: ${warning}`);
    console.log(
      `  WebGL 1: ${await page.evaluate(() => (document.createElement("canvas").getContext("webgl") ? "yes" : "no"))}`
    );
    await browser.close();
  } catch (error) {
    failed = true;
    console.log(`${name}: cannot be launched (${String(error).split("\n")[0]})`);
  }
}
process.exit(failed ? 1 : 0);
