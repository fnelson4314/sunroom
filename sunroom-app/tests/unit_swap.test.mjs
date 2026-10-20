// DRAG TO SWAP: everything that belongs to a unit moves with it, the frames
// (which belong to the gaps) stay put (user, 2026-10-20).
//   node tests/unit_swap.test.mjs
//
// Runs the REAL swapWallUnits out of the hook, the one function both the
// setter and the canvas's drag preview use, so the preview is the result.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const ts = (await import("typescript")).default;
const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
const mod = { exports: {} };
new Function(
  "require", "module", "exports",
  ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText,
)((name) => (name === "react" ? { useState: () => [] } : {}), mod, mod.exports);
const { swapWallUnits } = mod.exports;

const wall = {
  id: "B", widthIn: "180", heightIn: "96", units: 3,
  panelTypes: ["oper_kneewall", "fixed_glass", "door"],
  unitMaterials: [{ transom: "glass", kneewall: "solid" }, { transom: "glass", kneewall: "glass" }],
  unitTransomHeights: ["", "", ""],
  unitKneewallHeights: ["20", "", ""],
  unitDoorStyles: ["sliding", "sliding", "entry"],
  unitSlideDirs: ["right"],
  splitTransom: false, splitKneewall: true, solidPanelMaterial: "panel",
  unitWidths: ["72", "72", "36"], unitLocked: [true, false, true],
  frameWidths: ["0", "4", "0", "0"],
  gableGlass: null,
};

const s = swapWallUnits(wall, 0, 2);
assert.deepStrictEqual(s.panelTypes, ["door", "fixed_glass", "oper_kneewall"]);
assert.deepStrictEqual(s.unitDoorStyles, ["entry", "sliding", "sliding"]);
assert.deepStrictEqual(s.unitKneewallHeights, ["", "", "20"]);
assert.deepStrictEqual(s.unitWidths, ["36", "72", "72"]);
assert.deepStrictEqual(s.unitLocked, [true, false, true]);
// Short arrays are filled with defaults, never holes (JSON would write null).
assert.deepStrictEqual(s.unitMaterials[0], { transom: "glass", kneewall: "glass" });
assert.deepStrictEqual(s.unitMaterials[2], { transom: "glass", kneewall: "solid" });
assert.deepStrictEqual(s.unitSlideDirs[2], "right");
for (const k of ["unitMaterials", "unitSlideDirs", "unitTransomHeights"]) assert.ok(!JSON.stringify(s[k]).includes("null"), `no holes in ${k}`);
// The frames are the GAPS', not the units'.
assert.strictEqual(s.frameWidths, wall.frameWidths);
// Swapping back is the original, and the input is never mutated.
assert.deepStrictEqual(swapWallUnits(s, 0, 2).panelTypes, wall.panelTypes);
assert.deepStrictEqual(wall.panelTypes, ["oper_kneewall", "fixed_glass", "door"]);
// Same unit, or out of range: nothing changes.
assert.strictEqual(swapWallUnits(wall, 1, 1), wall);
assert.strictEqual(swapWallUnits(wall, 0, 3), wall);
// An all-auto wall keeps its empty width list.
assert.deepStrictEqual(swapWallUnits({ ...wall, unitWidths: [], unitLocked: [] }, 0, 1).unitWidths, []);

// Wiring: the configurator passes the setter, so the canvas drag is live there.
const step5 = readFileSync(new URL("./components/configure/steps/Step5Walls.tsx", APP_ROOT), "utf8");
assert.ok(/onSwapUnits=\{configure\.swapUnits\}/.test(step5), "step 5 wires the swap");
const wb = readFileSync(new URL("./components/configure/WallBuilder.tsx", APP_ROOT), "utf8");
assert.ok(/swapWallUnits\(wallIn, drag\.from, drag\.over\)/.test(wb), "the preview is the real swap");

console.log("unit swap: everything per-unit moves, frames stay, preview = result");
