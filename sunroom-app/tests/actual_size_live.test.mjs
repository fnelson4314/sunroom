// Two small rules from 2026-10-20 (user):
//   1. A size SHOWN is the real measurement ("8 ft 4 in"), never the ceiled
//      feet pricing bills.
//   2. A rep who leaves a design stops being LIVE at once, not a minute later.
//   node tests/actual_size_live.test.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const ts = (await import("typescript")).default;
const load = (p, req) => {
  const mod = { exports: {} };
  new Function("require", "module", "exports",
    ts.transpileModule(read(p), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText,
  )(req, mod, mod.exports);
  return mod.exports;
};
const hook = load("./hooks/useConfigureState.ts", (n) => (n === "react" ? { useState: () => [] } : {}));
const { actualSizeIn, sizeLabel } = load("./utils/designSize.ts", () => hook);

// A glass room: width/height off B, depth off the DEEPER side, unrounded.
const glass = {
  walls: [
    { id: "A", widthIn: "100", heightIn: "96" },
    { id: "B", widthIn: "196", heightIn: "100" },
    { id: "C", widthIn: "92", heightIn: "96" },
  ],
};
const g = actualSizeIn(glass);
assert.deepStrictEqual(g, { width: 196, depth: 100, height: 100 });
assert.strictEqual(sizeLabel(g.depth, 9), "8 ft 4 in", "8 ft 4 in, not the ceiled 9 ft");
// A screen room reads its own wall array.
assert.strictEqual(
  actualSizeIn({ selectedProductLine: { wall_system: "2_inch" }, walls: [], screenRoom: { walls: [{ id: "B", widthIn: "150", heightIn: "90" }] } }).width,
  150,
);
// A patio cover reads its own three fields.
assert.deepStrictEqual(actualSizeIn({ walls: [], roofOnlyWidthIn: "240", roofOnlyDepthIn: "130", roofOnlyWallHeightIn: "100" }), { width: 240, depth: 130, height: 100 });
// Nothing on the design -> the stored whole feet.
assert.strictEqual(sizeLabel(null, 12), "12 ft");
assert.ok(/actualSizeIn\(session\.draft_state\)/.test(read("./app/session/[id].tsx")), "session page shows the actual size");
assert.ok(/actualSizeIn\(session\?\.draft_state\)/.test(read("./app/quote.tsx")), "quote shows the actual size");

// LIVE: "left" is never live, however fresh; the presence sends it on leaving.
const live = load("./services/livePresence.ts", (n) => (n.endsWith("api") ? {} : n.endsWith("livePing") ? { pingLive() {} } : {}));
const now = Date.now();
assert.strictEqual(live.isLiveNow({ at: new Date(now).toISOString(), screen: "configure" }, now), true);
assert.strictEqual(live.isLiveNow({ at: new Date(now).toISOString(), screen: live.LEFT_SCREEN }, now), false);
const presence = read("./components/LivePresence.tsx");
assert.ok(/if \(was && was !== here\) \{\s*void sendLive\(was, \{ screen: LEFT_SCREEN \}\)/.test(presence), "leaving a design says so at once");

console.log("actual size + live: real measurements shown, leaving ends Live at once");
