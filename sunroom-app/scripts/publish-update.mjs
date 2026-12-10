// Publish an over-the-air update to phones and iPads that already have a build.
//
//   npm run update                    -> the "preview" channel (internal builds)
//   npm run update -- production      -> the "production" channel
//   npm run update -- preview "Fix the quote total"
//
// `eas update` bundles THIS folder on THIS computer. It does not read the build
// profile's env in eas.json, so without this script the bundle would have no
// EXPO_PUBLIC_API_URL and the app would call localhost. It also uses the local
// services/config.ts (gitignored), so that file must hold the real keys.
//
// Only JavaScript reaches the phone this way. Native changes (the AR module,
// new native packages, permissions, icon) change the runtime fingerprint; the
// update then simply will not apply to old builds, and a new build is needed.
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

const channel = process.argv[2] || "preview";
const eas = JSON.parse(readFileSync("eas.json", "utf8"));
if (!eas.build[channel]) {
  console.error(`No build profile "${channel}" in eas.json.`);
  process.exit(1);
}

// The profile's env, following `extends` the same way EAS does.
function profileEnv(name) {
  const p = eas.build[name];
  return { ...(p.extends ? profileEnv(p.extends) : {}), ...(p.env || {}) };
}
const env = { ...process.env, ...profileEnv(channel) };

const cfg = "services/config.ts";
if (!existsSync(cfg) || /your-api-key-here|your-anon-key-here|your-project-ref/.test(readFileSync(cfg, "utf8"))) {
  console.error(`${cfg} is missing or still has placeholder values; fill it in with the real keys first.`);
  process.exit(1);
}

const git = (args) => spawnSync("git", args, { encoding: "utf8" }).stdout?.trim() || "";
const dirty = git(["status", "--short", "--", "."]);
if (dirty) {
  console.log("Note: these uncommitted changes in this folder WILL be included:\n" + dirty + "\n");
}
const message = (process.argv[3] || git(["log", "-1", "--format=%s"]) || "Update").replace(/"/g, "'");

console.log(`Publishing to the "${channel}" channel: ${message}`);
const r = spawnSync(
  "eas",
  ["update", "--channel", channel, "--platform", "ios", "--message", `"${message}"`],
  { stdio: "inherit", env, shell: true },
);
process.exit(r.status ?? 1);
