/**
 * The render path does not wait on the network for things it has on disk.
 *
 *   node tests/test_render_speed.js
 *
 * Two changes this pins, both measured 2026-09-22, both invisible in any
 * composite -- which is exactly why they need a check: a revert here costs
 * seconds per render and produces a byte-identical picture, so nothing else
 * would ever notice.
 *
 * 1. `waitUntil` must NOT be networkidle0. The real gate is the waitForFunction
 *    on `window.__result` one line below; networkidle0 adds a 500ms quiet
 *    window that guards nothing. Measured over 7 loads: 561ms median vs 18ms,
 *    with THREE defined at return in both.
 *
 * 2. three.js is served from disk. scene.html loads r128 from cdnjs and
 *    `setCacheEnabled(false)` -- which exists so scene.html edits always take
 *    effect -- means it was re-fetched, 589KB, on every single render.
 *
 * The interception is deliberately NOT an edit to scene.html's script tag: the
 * same file is served to the 3D viewer's iframe, which is rendered by `srcDoc`
 * and so has no URL, and a relative path there resolves against the web app's
 * origin, where Vercel's SPA rewrite answers with index.html. The viewer would
 * load HTML as a script. This test pins that the tag is still the CDN url.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const SERVER = fs.readFileSync(path.resolve(__dirname, "../server.js"), "utf8");
const SCENE = fs.readFileSync(path.resolve(__dirname, "../scene.html"), "utf8");
const CDN =
  "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";

// ── 1. the wait strategy ────────────────────────────────────────────────────
const goto = SERVER.match(/page\.goto\(sceneURL,\s*\{[^}]*\}/);
assert.ok(goto, "the render path no longer calls page.goto(sceneURL, ...)");
assert.ok(
  !/networkidle0/.test(goto[0]),
  "page.goto is back on networkidle0 — that is ~540ms per render for a quiet " +
    "window that guards nothing; the waitForFunction below is the real gate",
);
assert.ok(
  /domcontentloaded/.test(goto[0]),
  `page.goto must wait on domcontentloaded, got: ${goto[0]}`,
);
assert.ok(
  /waitForFunction\(\s*\n?\s*\(\)\s*=>\s*window\.__result/.test(SERVER),
  "the waitForFunction on window.__result is gone — THAT is what makes a " +
    "cheaper waitUntil safe, so the two must never be separated",
);

// ── 2. three.js comes off the disk ──────────────────────────────────────────
const vendored = path.resolve(__dirname, "../vendor-three.min.js");
assert.ok(
  fs.existsSync(vendored),
  "vendor-three.min.js is missing — the renderer falls back to fetching 589KB " +
    "from cdnjs on every render",
);
const src = fs.readFileSync(vendored, "utf8");
assert.ok(src.length > 400000, `vendor-three.min.js is only ${src.length}b`);

// The REVISION has to be r128: scene.html is written against that API, and a
// silently different build would change every render rather than fail loudly.
const sandbox = { document: { createElementNS: () => ({}), createElement: () => ({}) } };
sandbox.window = sandbox;
sandbox.self = sandbox;
require("vm").createContext(sandbox);
try {
  require("vm").runInContext(src, sandbox);
} catch (e) {
  /* three probes for browser APIs it will not find here; REVISION survives */
}
assert.strictEqual(
  String(sandbox.THREE && sandbox.THREE.REVISION),
  "128",
  "vendor-three.min.js is not r128 — scene.html is written against that API",
);

assert.ok(
  SERVER.includes(CDN),
  "the renderer no longer knows the CDN url, so it cannot intercept it",
);
assert.ok(
  /setRequestInterception\(true\)/.test(SERVER),
  "request interception is gone — three.js is being fetched over the network again",
);
// Every non-intercepted request MUST be continued, or the page load hangs
// forever and every render times out.
assert.ok(
  /req\.continue\(\)/.test(SERVER),
  "the interception handler never calls req.continue() — that hangs every render",
);
// Fail OPEN: no local copy must mean the network, not a broken renderer.
assert.ok(
  /if\s*\(THREE_LOCAL\)/.test(SERVER),
  "interception is not guarded on the local file existing; a missing vendor " +
    "file must fall back to the CDN rather than break rendering",
);

// ── 3. the image actually SHIPS it ──────────────────────────────────────────
// The Dockerfile copies runtime files BY NAME. vendor-three.min.js was missing
// from that list on the first pass: the file existed, every test here passed,
// and in production THREE_LOCAL would have been null and the renderer would
// have fallen back to the CDN -- the change doing nothing, silently, because
// failing open is the safe behaviour. Same family as the /render response that
// hand-listed its fields and dropped doorSpots.
const DOCKERFILE = fs.readFileSync(path.resolve(__dirname, "../Dockerfile"), "utf8");
const copyLine = DOCKERFILE.split(/\r?\n/).find(
  (l) => l.startsWith("COPY") && l.includes("scene.html"),
);
assert.ok(copyLine, "the Dockerfile no longer COPYs scene.html");
assert.ok(
  copyLine.includes("vendor-three.min.js"),
  `vendor-three.min.js is not in the Dockerfile's COPY, so it will not exist in ` +
    `the image and the renderer will quietly go back to the CDN: ${copyLine}`,
);

// ── 4. scene.html's tag is UNCHANGED, and that is load-bearing ──────────────
assert.ok(
  SCENE.includes(`<script src="${CDN}">`),
  "scene.html's three.js tag was changed to a local path. The 3D VIEWER loads " +
    "this same file into a srcDoc iframe, which has no URL of its own, so a " +
    "relative path resolves against the web app's origin — where the SPA " +
    "rewrite returns index.html and the viewer loads HTML as a script.",
);

console.log(
  "render speed: domcontentloaded + the __result gate, three.js r128 off the " +
    "disk with a CDN fallback, and scene.html's tag untouched for the viewer",
);
