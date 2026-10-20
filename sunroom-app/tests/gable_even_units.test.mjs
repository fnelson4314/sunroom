// THE GABLE WALL HAS EVEN UNITS (user, 2026-10-17: a 144in screen gable
// wall auto-laid 3 units under 4 gable panes, so the mullions fell between the
// dividers). Gable panes are always even (gablePaneCount), so the units under
// them are too. Drives the REAL setters, same fake React as unit_lock.
//   node tests/gable_even_units.test.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const ts = (await import("typescript")).default;
const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
const mod = { exports: {} };

// Six-line React: one cell per useState call, re-read on every render.
const cells = [];
let idx = 0;
const useState = (init) => {
  const i = idx++;
  if (!(i in cells)) cells[i] = typeof init === "function" ? init() : init;
  return [cells[i], (u) => { cells[i] = typeof u === "function" ? u(cells[i]) : u; }];
};

new Function(
  "require",
  "module",
  "exports",
  ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText,
)((name) => (name === "react" ? { useState } : {}), mod, mod.exports);

const { useConfigureState } = mod.exports;
/** A fresh api bound to the CURRENT state, the way a re-render gives one. */
const render = () => {
  idx = 0;
  return useConfigureState();
};

const panes = (w) => w.gableGlass?.count;
const gable = { count: 2, glassType: "uninsulated", solidStyle: "panel" };

// ── Screen room ───────────────────────────────────────────────────────────
{
  const sw = (id = "B") => render().state.screenRoom.walls.find((w) => w.id === id);
  render().setNumberOfWalls(1);
  render().setScreenGableGlass("B", gable, []);
  render().setScreenWallDimension("B", "widthIn", "144");
  assert.strictEqual(sw().unitTypes.length, 4, "144in gable wall: 4 units, not 3");
  assert.strictEqual(panes(sw()), 4, "and 4 panes over them");
  assert.deepStrictEqual(sw().unitWidths.map(Number), [36, 36, 36, 36]);
  // Even already: untouched.
  render().setScreenWallDimension("B", "widthIn", "96");
  assert.strictEqual(sw().unitTypes.length, 2, "96in: 2 units, already even");
  // Gable turned on AFTER the width: the wall re-lays.
  render().setScreenGableGlass("B", null, []);
  render().setScreenWallDimension("B", "widthIn", "144");
  assert.strictEqual(sw().unitTypes.length, 3, "no gable: the plain 48in rule, 3 units");
  render().setScreenGableGlass("B", gable, []);
  assert.strictEqual(sw().unitTypes.length, 4, "turning the gable on evens it");
  assert.strictEqual(panes(sw()), 4);
  // A door: 36in leaf + panels, total still even.
  render().setScreenUnitType("B", 0, "door");
  assert.strictEqual(sw().unitTypes.length % 2, 0, "with a door the count is still even");
}

// ── Glass room: the stepper moves in twos on the gable wall ──────────────
{
  const gw = () => render().state.walls.find((w) => w.id === "B");
  render().setNumberOfWalls(1);
  render().setWallDimension("B", "widthIn", "144");
  render().setWallUnits("B", 3);
  assert.strictEqual(gw().units, 3, "no gable: 3 is fine");
  render().setGableGlass("B", gable, []);
  assert.strictEqual(gw().units, 4, "turning the gable on evens the units");
  assert.strictEqual(panes(gw()), 4);
  render().setWallUnits("B", 5);
  assert.strictEqual(gw().units, 6, "+ from 4 lands on 6");
  render().setWallUnits("B", 5);
  assert.strictEqual(gw().units, 4, "- from 6 lands on 4");
  render().setWallUnits("B", 1);
  assert.strictEqual(gw().units, 2, "never under 2");
  assert.strictEqual(gw().units, panes(gw()), "units and panes always agree");
}
// ── The screen room's +/- (user, 2026-10-17: 4 -> 5 -> 7, minus dead) ────
// The buttons send BUILT +/- step. Walked through the real setter: every
// press moves by 2, both ways, and the box never disagrees with the wall.
{
  const sw = () => render().state.screenRoom.walls.find((w) => w.id === "B");
  render().setNumberOfWalls(1);
  render().setScreenGableGlass("B", gable, []);
  render().setScreenWallDimension("B", "widthIn", "144");
  const press = (dir) => {
    const built = sw().unitTypes.length;
    render().setScreenUnitCount("B", String(Math.max(2, built + dir * 2)));
    assert.strictEqual(sw().unitCount, String(sw().unitTypes.length), "the box shows what is built");
    return sw().unitTypes.length;
  };
  assert.deepStrictEqual([press(1), press(1), press(-1), press(-1), press(-1)], [6, 8, 6, 4, 2]);
  assert.strictEqual(press(-1), 2, "never under 2");
  assert.strictEqual(panes(sw()), 2);
  // A typed odd count is built even (the box snaps to it on blur).
  render().setScreenUnitCount("B", "5");
  assert.strictEqual(sw().unitTypes.length, 6);
}
const srb = readFileSync(new URL("./components/configure/ScreenRoomBuilder.tsx", APP_ROOT), "utf8");
assert.ok(/String\(Math\.max\(countMin, unitWidths\.length - countStep\)\)/.test(srb) &&
  /String\(unitWidths\.length \+ countStep\)/.test(srb) &&
  /disabled=\{unitWidths\.length <= countMin\}/.test(srb),
  "the screen +/- step from the BUILT count, by 2 on the gable wall, down to 2");
assert.ok(/const countStep = gableEven \? 2 : 1;/.test(srb));
assert.ok(/onBlur=\{\(\) => \{\s*if \(countOverridden && activeWall\.unitCount !== String\(unitWidths\.length\)\)/.test(srb),
  "a typed odd count shows the built count once the box is left");

console.log("gable even units: screen auto-count, gable toggle, doors, glass stepper");
