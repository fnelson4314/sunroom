// Publish an over-the-air update to phones and iPads that already have a build.
//
//   npm run update                    -> the "preview" channel (internal builds)
//   npm run update -- production      -> the "production" channel
//   npm run update -- preview "Fix the quote total"
//   npm run update -- preview --any-runtime   (publish even if no build has this runtime)
//   npm run update -- preview --dry-run       (find every runtime, publish nothing)
//   npm run update -- preview --only 144fd727,7c918adf   (just those runtimes)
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
//
// EVERY BUILD ON THE CHANNEL, ONE COMMAND (2026-12-15). Builds made from older
// native code, or on another computer (Mac = LF, Windows = CRLF), have other
// runtimes. For each runtime on the channel this puts the fingerprinted files
// back as they were at that build's commit, in LF then CRLF, until the
// fingerprint matches, publishes this folder's JS to it, and restores the
// files (scripts/update-runtimes.mjs). A runtime no swap reaches is skipped
// and named. Nothing is published until every runtime has been checked, and
// --dry-run stops there.
import { readFileSync, existsSync, writeFileSync, mkdirSync, rmSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { SWAP_PATHS, VARIANTS, toLF, toCRLF, runtimesOf, pickRuntimes } from "./update-runtimes.mjs";
import releaseConfig from "./release-config.cjs";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
// `--only <list>` takes the word after it, which is not the channel or message.
const positional = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--only");
const [channel = "preview", messageArg] = positional;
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

const gitTop = (gitArgs) => spawnSync("git", gitArgs, { encoding: "utf8" });
const prefix = git(["rev-parse", "--show-prefix"]); // "sunroom-app/"
const fingerprint = () => {
  const fp = run("npx", ["@expo/fingerprint", "fingerprint:generate", "--platform", "ios"]);
  try {
    return JSON.parse(fp.stdout).hash;
  } catch {
    console.error("Could not compute the runtime fingerprint:\n" + (fp.stderr || fp.stdout));
    process.exit(1);
  }
};

// The swap writes over these files, so they must be exactly HEAD's first.
const touched = git(["status", "--porcelain", "--", ...SWAP_PATHS]);
if (touched) {
  console.error("These files are changed and the swap would overwrite them. Commit or stash them first:\n" + touched);
  process.exit(1);
}
// A local `expo prebuild` folder feeds the fingerprint too (gitignored, but
// read): set it aside while fingerprinting, always put it back.
const ASIDE = "ios.__update-aside";
const hadIos = existsSync("ios");
if (hadIos) renameSync("ios", ASIDE);
const filesAt = (rev) =>
  gitTop(["ls-tree", "-r", "--name-only", rev, "--", ...SWAP_PATHS]).stdout.split("\n").filter(Boolean);
const headFiles = new Set(filesAt("HEAD"));
const restore = () => {
  for (const f of new Set([...current])) if (!headFiles.has(f)) rmSync(f, { force: true });
  gitTop(["checkout", "HEAD", "--", ...SWAP_PATHS]);
  current = new Set(headFiles);
};
let current = new Set(headFiles);
const putBack = () => {
  try { restore(); } catch {}
  if (hadIos && existsSync(ASIDE) && !existsSync("ios")) renameSync(ASIDE, "ios");
};
process.on("exit", putBack);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(130));

// Paths in git are from the repo root; on disk, from this folder.
const swapTo = (commit, eol) => {
  restore();
  const conv = eol === "crlf" ? toCRLF : toLF;
  const files = gitTop(["ls-tree", "-r", "--name-only", "--full-name", commit, "--", ...SWAP_PATHS]).stdout.split("\n").filter(Boolean);
  if (!files.length) return false;
  for (const f of current) rmSync(f, { force: true });
  current = new Set();
  for (const full of files) {
    const local = full.startsWith(prefix) ? full.slice(prefix.length) : full;
    const show = spawnSync("git", ["show", `${commit}:${full}`], { encoding: "utf8", maxBuffer: 64 << 20 });
    if (show.status !== 0) return false;
    mkdirSync(dirname(local) || ".", { recursive: true });
    writeFileSync(local, conv(show.stdout));
    current.add(local);
  }
  return true;
};

const here = fingerprint();
console.log(`This folder's runtime: ${here}`);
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
const runtimes = runtimesOf(builds);
const onlyIdx = args.indexOf("--only");
const only = onlyIdx >= 0 ? args[onlyIdx + 1] : null;
const wanted = pickRuntimes(runtimes, only);

// 1. Find how to reach each runtime. Publish nothing yet.
const plan = []; // { runtime, commit, eol } ; eol null = as the folder is
const missed = [];
for (const v of wanted) {
  const b = runtimes.get(v);
  const where = `build ${b.id?.slice(0, 8) ?? "?"} from ${(b.commit || "?").slice(0, 7)}, ${b.createdAt.slice(0, 10)}`;
  if (v === here) {
    plan.push({ runtime: v, commit: null, eol: null });
    console.log(`  ${v.slice(0, 8)}  reached as this folder is  (${where})`);
    continue;
  }
  let hit = null;
  if (b.commit && gitTop(["cat-file", "-e", `${b.commit}^{commit}`]).status === 0) {
    for (const eol of VARIANTS) {
      if (!swapTo(b.commit, eol)) break;
      const got = fingerprint();
      if (got === v) { hit = eol; break; }
    }
    restore();
  }
  if (hit) {
    plan.push({ runtime: v, commit: b.commit, eol: hit });
    console.log(`  ${v.slice(0, 8)}  reached with ${b.commit.slice(0, 7)}'s native files in ${hit.toUpperCase()}  (${where})`);
  } else {
    missed.push(v);
    console.log(`  ${v.slice(0, 8)}  NOT REACHED  (${where})` +
      (b.commit ? `: run \`eas fingerprint:compare --build-id ${b.id}\` to see which file differs` : ": the build has no commit"));
  }
}
if (!runtimes.has(here) && !flags.has("--any-runtime") && !plan.length) {
  console.log("\nNo build on this channel can take this update. --any-runtime publishes to this folder's runtime anyway.");
  process.exit(1);
}
if (flags.has("--any-runtime") && !plan.some((p) => p.runtime === here)) plan.push({ runtime: here, commit: null, eol: null });
if (flags.has("--dry-run")) {
  console.log(`\nDry run: would publish to ${plan.length} runtime(s); nothing published.`);
  process.exit(missed.length ? 1 : 0);
}

const dirty = git(["status", "--short", "--", "."]);
if (dirty) {
  console.log("Note: these uncommitted changes in this folder WILL be included:\n" + dirty + "\n");
}
// Through a shell, so keep the message to characters no shell treats specially.
const message = (messageArg || git(["log", "-1", "--format=%s"]) || "Update").replace(/["`$\\]/g, "'");

// 2. Publish to each, checking the fingerprint again right before.
let failed = 0;
for (const p of plan) {
  if (p.commit) swapTo(p.commit, p.eol);
  else restore();
  const got = fingerprint();
  if (got !== p.runtime) {
    console.error(`Runtime ${p.runtime.slice(0, 8)}: the fingerprint came out ${got.slice(0, 8)} this time; skipped.`);
    failed++;
    continue;
  }
  console.log(`\nPublishing to the "${channel}" channel, runtime ${p.runtime.slice(0, 8)}: ${message}`);
  // --clear-cache: Metro caches the transformed JS, EXPO_PUBLIC_* values included,
  // so a bundle made after a build with other values can silently keep the old ones.
  const r = run(
    easCmd[0],
    [...easCmd.slice(1), "update", "--channel", channel, "--platform", "ios", "--clear-cache", "--non-interactive", "--message", `"${message}"`],
    { stdio: "inherit", encoding: undefined },
  );
  if (r.status !== 0) failed++;
}
restore();
if (missed.length) console.log(`\nNot reached: ${missed.map((v) => v.slice(0, 8)).join(", ")}`);
process.exit(failed || missed.length ? 1 : 0);
