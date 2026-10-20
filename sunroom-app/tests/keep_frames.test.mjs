// KEEP IS A FRAME TYPE, NOT A UNIT (user, 2026-10-20: extra "Existing" units
// confused reps expecting the unit count they would build).
//   node tests/keep_frames.test.mjs
//
// Runs the REAL hook helpers: keepGapsToUnits (the renderer payload), the
// billing, and the frame flag; then pins the wiring.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const ts = (await import("typescript")).default;
const mod = { exports: {} };
new Function(
  "require", "module", "exports",
  ts.transpileModule(read("./hooks/useConfigureState.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText,
)((name) => (name === "react" ? { useState: () => [] } : {}), mod, mod.exports);
const { keepGapsToUnits, keepGapsOf, keepInOf, billedWallWidthIn, frameWidthsOf, builtUnitWidthsIn } = mod.exports;

// 5d4f7c79's wall B, the new way: 4 operables, an 8in keep at both ends and
// in the middle.
const wall = {
  widthIn: "264", units: 4,
  panelTypes: ["oper_tk", "oper_tk", "oper_tk", "oper_tk"],
  unitWidths: ["", "", "", ""],
  frameWidths: ["8", "", "8", "", "8"],
  frameKeep: [true, false, true, false, true],
};
const payload = {
  units: 4,
  panelTypes: wall.panelTypes,
  unitMaterials: wall.panelTypes.map(() => ({ transom: "glass", kneewall: "glass" })),
  unitDoorStyles: wall.panelTypes.map(() => "sliding"),
  unitSlideSides: wall.panelTypes.map(() => "left"),
  unitWidths: [],
  unitTransomHeights: wall.panelTypes.map(() => "18"),
  unitKneewallHeights: wall.panelTypes.map(() => "24"),
  frameWidths: [8, 0, 8, 0, 8],
};
const out = keepGapsToUnits(payload, keepGapsOf(wall), frameWidthsOf(wall), builtUnitWidthsIn(wall));

// The renderer gets the existing bays it already knows how to draw.
assert.deepStrictEqual(out.panelTypes, ["existing", "oper_tk", "oper_tk", "existing", "oper_tk", "oper_tk", "existing"]);
assert.strictEqual(out.units, 7);
// Every per-unit list lines up with the unit count, frames are units + 1.
for (const k of ["unitMaterials", "unitDoorStyles", "unitSlideSides", "unitWidths", "unitTransomHeights", "unitKneewallHeights"])
  assert.strictEqual(out[k].length, 7, k);
// The keep widths are the bays' widths; the units fill the rest of the wall.
const w = out.unitWidths.map(Number);
assert.deepStrictEqual([w[0], w[3], w[6]], [8, 8, 8]);
assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 264) < 0.5, `units + keeps fill the wall: ${w}`);
// Keep gaps' own frames become plain posts: nothing typed left -> no list.
assert.strictEqual(out.frameWidths, undefined);
// No keep = the payload untouched (same object).
assert.strictEqual(keepGapsToUnits(payload, [false, false, false, false, false], [0, 0, 0, 0, 0], []), payload);
// A typed frame beside a keep survives, at the right gap.
const mixed = keepGapsToUnits(
  { ...payload, units: 2, panelTypes: ["oper_tk", "oper_tk"], unitMaterials: [{}, {}], unitDoorStyles: ["sliding", "sliding"], unitSlideSides: ["left", "left"], unitTransomHeights: ["", ""], unitKneewallHeights: ["", ""] },
  [true, false, false], [10, 4, 0], [50, 50],
);
assert.deepStrictEqual(mixed.panelTypes, ["existing", "oper_tk", "oper_tk"]);
assert.deepStrictEqual(mixed.frameWidths, [0, 0, 4, 0]);

// A keep is built around, never billed; a plain frame still bills.
assert.strictEqual(keepInOf(wall), 24);
assert.strictEqual(billedWallWidthIn(wall), "240");
assert.strictEqual(billedWallWidthIn({ ...wall, frameKeep: undefined }), "264");

// Wiring: the label toggles keep, Step 5 passes the setter, and the panel
// picker no longer OFFERS the Existing unit (a unit already set keeps it).
const wb = read("./components/configure/WallBuilder.tsx");
assert.ok(/onToggleKeep=\{/.test(wb) && /onToggleFrameKeep\?\.\(activeWall\.id, g\)/.test(wb), "frame label toggles keep");
assert.ok(!/allowExisting=\{allowExisting\}/.test(wb), "the picker must not offer the Existing unit");
assert.ok(/<KeepBlock/.test(wb), "the drawing shows the keep gap");
assert.ok(/onToggleFrameKeep=\{configure\.toggleWallFrameKeep\}/.test(read("./components/configure/steps/Step5Walls.tsx")));
assert.ok(/keepGapsToUnits\(\{/.test(read("./hooks/useConfigureState.ts")), "the payload expands keep gaps");

console.log("keep frames: payload becomes existing bays, keeps are not billed, label toggles");
