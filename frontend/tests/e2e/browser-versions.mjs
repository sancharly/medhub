// TASK-255: prints the version of each browser the end-to-end run uses, one line per Playwright project, so the
// hosted run records what it ran on. Fails when a browser cannot be launched.
//   node tests/e2e/browser-versions.mjs chrome msedge firefox webkit
import { chromium, firefox, webkit } from "@playwright/test";

const launchers = {
  chromium: () => chromium.launch(),
  chrome: () => chromium.launch({ channel: "chrome" }),
  msedge: () => chromium.launch({ channel: "msedge" }),
  firefox: () => firefox.launch(),
  webkit: () => webkit.launch(),
};

let failed = false;
for (const name of process.argv.slice(2)) {
  try {
    const browser = await launchers[name]();
    console.log(`${name}: ${browser.version()}`);
    await browser.close();
  } catch (error) {
    failed = true;
    console.log(`${name}: cannot be launched (${String(error).split("\n")[0]})`);
  }
}
process.exit(failed ? 1 : 0);
