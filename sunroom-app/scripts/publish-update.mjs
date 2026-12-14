// Publish an over-the-air update to phones and iPads that already have a build.
//
//   npm run update                    -> the "preview" channel (internal builds)
//   npm run update -- production      -> the "production" channel
//   npm run update -- preview "Fix the quote total"
//   npm run update -- preview --any-runtime   (publish even if no build has this runtime)
//
// `eas update` bundles THIS folder on THIS computer. It does not read the build
// profile's env in eas.json, so without this script the bundle would have no
// EXPO_PUBLIC_API_URL and the app would call localhost. It also uses the local
// services/config.ts (gitignored), so that file must hold the real keys.
//
// Only JavaScript reaches the phone this way. Native changes (the AR module,
// new native packages, permissions, icon) change the runtime fingerprint; the
// update then simply will not apply to old builds, and a new build is needed.
// So this script computes the fingerprint first and refuses to publish to a
// runtime that no finished build on the channel has: EAS itself publishes to
// any runtime without a word, and the phones then never see the update.
import { readFileSync, existsSync } from "node:fs";
import releaseConfig from "./release-config.cjs";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const [channel = "preview", messageArg] = args.filter((a) => !a.startsWith("--"));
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
try {
  if (!existsSync(cfg)) throw new Error("Missing file");
  releaseConfig.validateSource(readFileSync(cfg, "utf8"));
} catch (error) {
  console.error(`${cfg}: ${error.message}`);
  process.exit(1);
}

const run = (cmd, cmdArgs, opts = {}) => spawnSync(cmd, cmdArgs, { encoding: "utf8", shell: true, env, ...opts });
const git = (gitArgs) => spawnSync("git", gitArgs, { encoding: "utf8" }).stdout?.trim() || "";

// `eas` if it is installed, else the same CLI through npx (a Mac set up with
// only node has no global `eas`).
const easCmd = run("eas", ["--version"]).status === 0 ? ["eas"] : ["npx", "--yes", "eas-cli"];

const fp = run("npx", ["@expo/fingerprint", "fingerprint:generate", "--platform", "ios"]);
let runtime = "";
try {
  runtime = JSON.parse(fp.stdout).hash;
} catch {
  console.error("Could not compute the runtime fingerprint:\n" + (fp.stderr || fp.stdout));
  process.exit(1);
}
const list = run(easCmd[0], [
  ...easCmd.slice(1),
  "build:list", "--platform", "ios", "--channel", channel, "--status", "finished",
  "--limit", "50", "--json", "--non-interactive",
]);
let builds = [];
try {
  builds = JSON.parse(list.stdout);
} catch {
  console.error("Could not list the builds on this channel (logged in? `eas whoami`):\n" + (list.stderr || list.stdout));
  if (!flags.has("--any-runtime")) process.exit(1);
}
const runtimes = new Map();
for (const b of builds) {
  const v = b.runtime?.version;
  if (v && !runtimes.has(v)) runtimes.set(v, `${(b.gitCommitHash || "").slice(0, 7)} ${b.createdAt?.slice(0, 10) ?? ""}`);
}
console.log(`This folder's runtime: ${runtime}`);
if (!runtimes.has(runtime)) {
  console.log(`No finished "${channel}" build has that runtime. The builds on it:`);
  for (const [v, where] of runtimes) console.log(`  ${v}  (built from ${where})`);
  console.log(
    "\nAn update reaches only builds with the same native code. To reach an older build, check out its\n" +
      "native files first (AGENTS.md: \"An update only reaches builds with the same native code\");\n" +
      "a build made on Windows also hashed its files with CRLF line endings. Run `eas fingerprint:compare\n" +
      "--build-id <id>` to see which files differ. --any-runtime publishes anyway (e.g. for a build\n" +
      "that is about to be made from this commit).",
  );
  if (!flags.has("--any-runtime")) process.exit(1);
}

const dirty = git(["status", "--short", "--", "."]);
if (dirty) {
  console.log("Note: these uncommitted changes in this folder WILL be included:\n" + dirty + "\n");
}
// Through a shell, so keep the message to characters no shell treats specially.
const message = (messageArg || git(["log", "-1", "--format=%s"]) || "Update").replace(/["`$\\]/g, "'");

console.log(`Publishing to the "${channel}" channel: ${message}`);
// --clear-cache: Metro caches the transformed JS, EXPO_PUBLIC_* values included,
// so a bundle made after a build with other values can silently keep the old ones.
const r = run(
  easCmd[0],
  [...easCmd.slice(1), "update", "--channel", channel, "--platform", "ios", "--clear-cache", "--message", `"${message}"`],
  { stdio: "inherit", encoding: undefined },
);
process.exit(r.status ?? 1);
