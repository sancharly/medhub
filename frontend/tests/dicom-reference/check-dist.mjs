// Asserts that the verification hook of `cornerstone.ts` is not in a production build (TASK-246,
// TS-020 TC-020.11): no file under the given directory (default `dist`) names `__medhubVerify`.
// Usage: node tests/dicom-reference/check-dist.mjs [dist-dir] [--expect-present]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const expectPresent = args.includes("--expect-present");
const root = args.find((a) => !a.startsWith("--")) ?? "dist";

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else yield path;
  }
}

const hits = [...files(root)].filter((file) =>
  readFileSync(file, "latin1").includes("__medhubVerify")
);
if (hits.length > 0 === expectPresent) {
  console.log(
    `${root}: the verification hook is ${expectPresent ? "present" : "absent"}, as expected`
  );
} else {
  console.error(
    `${root}: the verification hook is ${expectPresent ? "absent" : "present in " + hits.join(", ")}`
  );
  process.exit(1);
}
