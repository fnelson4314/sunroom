// ONE `npm run update` REACHES EVERY BUILD ON THE CHANNEL (user, 2026-12-15:
// Dad's iPad was built on the Mac (LF), two builds on the Windows PC (CRLF);
// the app is now published from Windows).   node tests/publish_update.test.mjs
//
// scripts/publish-update.mjs puts the fingerprinted native files back as they
// were at each build's commit, in LF then CRLF, until the fingerprint matches
// that build's runtime, then publishes. These pin the helpers and the order:
// every runtime is found BEFORE anything is published, --dry-run stops there,
// and the swapped files are always put back.
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { toLF, toCRLF, runtimesOf, pickRuntimes, SWAP_PATHS, VARIANTS } from "../scripts/update-runtimes.mjs";

assert.equal(toCRLF("a\nb\r\nc"), "a\r\nb\r\nc", "CRLF without doubling an existing \\r");
assert.equal(toLF("a\r\nb\nc"), "a\nb\nc");
assert.deepEqual(VARIANTS, ["lf", "crlf"], "a Mac build (LF) and a Windows one (CRLF)");
for (const p of [".gitignore", "eas.json", "modules/sightline-ar/ios"]) assert.ok(SWAP_PATHS.includes(p), p);

const rts = runtimesOf([
  { id: "b-old", runtime: { version: "144fd727aa" }, gitCommitHash: "old", createdAt: "2026-12-01" },
  { id: "b-new", runtime: { version: "818da553bb" }, gitCommitHash: "new", createdAt: "2026-12-14" },
  { id: "b-mid", runtime: { version: "144fd727aa" }, gitCommitHash: "mid", createdAt: "2026-12-05" },
  { id: "b-none", createdAt: "2026-12-15" },
]);
assert.deepEqual([...rts.keys()], ["818da553bb", "144fd727aa"], "one entry per runtime, newest first, none without a runtime");
assert.equal(rts.get("144fd727aa").commit, "mid", "a runtime's newest build supplies its commit");
assert.deepEqual(pickRuntimes(rts, null), ["818da553bb", "144fd727aa"], "every runtime by default");
assert.deepEqual(pickRuntimes(rts, "144FD727"), ["144fd727aa"], "--only by prefix, any case");

const s = readFileSync(new URL("../scripts/publish-update.mjs", import.meta.url), "utf8");
const find = s.indexOf("// 1. Find how to reach each runtime");
const pub = s.indexOf('"update", "--channel"');
assert.ok(find > 0 && pub > find, "every runtime is checked before any publish");
assert.ok(s.indexOf('flags.has("--dry-run")') > find && s.indexOf('flags.has("--dry-run")') < pub, "--dry-run publishes nothing");
assert.match(s, /process\.on\("exit", putBack\)/, "the swapped files are put back however the script ends");
assert.match(s, /git\(\["status", "--porcelain", "--", \.\.\.SWAP_PATHS\]\)[\s\S]{0,200}process\.exit\(1\)/, "refuses to overwrite uncommitted native files");
assert.match(s, /const got = fingerprint\(\);\s*if \(got !== p\.runtime\)/, "the fingerprint is checked again right before each publish");
assert.match(s, /args\[i - 1\] !== "--only"/, "the --only list is not read as the channel");
console.log("publish_update: ok");
