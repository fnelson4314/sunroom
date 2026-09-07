// One portable command for the existing offline frontend regression checks.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const tests = [".", "hooks", "components"].flatMap((dir) =>
  readdirSync(path.join(root, dir)).filter((name) => /^__test_.*\.mjs$/.test(name))
    .sort().map((name) => path.join(dir, name)),
);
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
