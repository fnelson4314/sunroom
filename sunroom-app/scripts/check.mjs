// One portable command for the existing offline frontend regression checks.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
// Every check lives in tests/ as <name>.test.mjs and runs with the app root as
// its working directory.
const tests = readdirSync(path.join(root, "tests"))
  .filter((name) => /\.test\.mjs$/.test(name))
  .sort()
  .map((name) => path.join("tests", name));
let failures = 0;
for (const args of [...tests.map((test) => [test]), ["node_modules/typescript/bin/tsc", "--noEmit", "-p", "tsconfig.json"]]) {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit" });
  if (result.error || result.status !== 0) {
    console.error(`FAILED: ${args.join(" ")}`, result.error?.message ?? "");
    failures++;
  }
}
console.log(`\n${tests.length} regression checks + TypeScript: ${failures ? `${failures} failed` : "all passed"}`);
process.exitCode = failures ? 1 : 0;
