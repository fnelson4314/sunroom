// ONE HEIGHT UNDER A NEW ROOF (user, 2026-11-05, session cb14c8bc).
//   node tests/plate_height.test.mjs
//
// A gable designed at 8 ft, then Tweak -> studio with wall B typed at 7 ft:
// A and C kept 8 ft, stood a foot over the front wall, and the studio wing
// drew as a trapezoid. A studio or gable sits on one plate height, so a height
// typed on any wall goes on every wall. Under an existing roof each wall keeps
// its own. Drives the REAL setter (same fake React as unit_lock.test.mjs).
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const ts = (await import("typescript")).default;
const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
const mod = { exports: {} };
const cells = [];
let idx = 0;
const useState = (init) => {
  const i = idx++;
  if (!(i in cells)) cells[i] = typeof init === "function" ? init() : init;
  return [cells[i], (u) => { cells[i] = typeof u === "function" ? u(cells[i]) : u; }];
};
new Function("require", "module", "exports",
  ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText,
)((name) => (name === "react" ? { useState } : {}), mod, mod.exports);
const { useConfigureState } = mod.exports;
const render = () => { idx = 0; return useConfigureState(); };

function heights(style) {
  cells.length = 0;
  render();
  const three = (list) => ["A", "B", "C"].map((id) => ({
    units: 2, unitWidths: ["72", "72"], unitLocked: [false, false], panelTypes: ["fixed", "fixed"],
    unitTypes: ["screen", "screen"], ...(list[0] || {}), id, heightIn: "96", widthIn: "144",
  }));
  cells[0] = {
    ...cells[0], roofStyle: style, walls: three(cells[0].walls),
    screenRoom: { ...cells[0].screenRoom, walls: three(cells[0].screenRoom.walls) },
  };
  render().setWallDimension("B", "heightIn", "84");
  const s = render().state;
  return {
    glass: Object.fromEntries(s.walls.map((w) => [w.id, w.heightIn])),
    screen: Object.fromEntries(s.screenRoom.walls.map((w) => [w.id, w.heightIn])),
  };
}

for (const style of ["studio", "gable"]) {
  const h = heights(style);
  for (const id of Object.keys(h.glass)) assert.equal(h.glass[id], "84", `${style}: wall ${id} follows B`);
  for (const id of Object.keys(h.screen)) assert.equal(h.screen[id], "84", `${style}: screen wall ${id} follows B`);
}
const ue = heights("under_existing");
assert.equal(ue.glass.B, "84");
assert.ok(Object.entries(ue.glass).some(([id, v]) => id !== "B" && v === "96"), "under existing: walls keep their own heights");

// A width is still per wall: only a HEIGHT spreads.
assert.match(src, /field === "heightIn" && sharesPlateHeight\(prev\.roofStyle\)/);

console.log("plate height: one height on a studio/gable, per wall under existing");
