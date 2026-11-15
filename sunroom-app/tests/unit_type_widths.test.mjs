// CHANGING A UNIT'S TYPE KEEPS THE REP'S PINNED WIDTHS (user, 2026-11-09).
//   node tests/unit_type_widths.test.mjs
//
// Two reports, one rule:
// - SCREEN: 68in wall, 60 typed + 8 auto. Making the 60 a door left 36/8 (44in
//   of a 68in wall, still "locked"), and removing the door left 36/8 again.
//   A unit that becomes or stops being a door is UNPINNED; the rest re-share.
// - GLASS: on a wall with an entry/storm door, changing ANY unit's type threw
//   every typed width away (relayoutGlassWidths re-split the wall evenly).
//   Pins stay; only a unit that becomes/stops being an entry/storm door moves.
// Plus the screen room's STORM DOOR: a door for layout, priced as a Storm Door
// in place of its Additional Screen Door.
//
// Drives the REAL setters, the same six-line React as unit_lock.test.mjs.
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
new Function(
  "require", "module", "exports",
  ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText,
)((name) => (name === "react" ? { useState } : {}), mod, mod.exports);
const { useConfigureState, screenDoorCharges } = mod.exports;
const render = () => { idx = 0; return useConfigureState(); };

// ── Screen wall: the reported sequence ─────────────────────────────────────
{
  const sw = () => render().state.screenRoom.walls.find((w) => w.id === "B");
  const widths = () => sw().unitWidths.map(Number);
  render().setNumberOfWalls(1);
  render().setScreenWallDimension("B", "widthIn", "68");
  assert.deepStrictEqual(widths(), [34, 34], "68in auto-divides into two 34s");
  render().setScreenUnitWidth("B", 0, "60");
  assert.deepStrictEqual(widths(), [60, 8]);
  assert.deepStrictEqual(sw().unitLocked.map(Boolean), [true, false]);

  render().setScreenUnitType("B", 0, "door");
  assert.deepStrictEqual(widths(), [36, 32], "the door is 36 and the other takes the rest");
  assert.ok(!sw().unitLocked[0], "a unit made a door is unpinned");

  render().setScreenUnitType("B", 0, "screen");
  assert.deepStrictEqual(widths(), [34, 34], "back to a screen: back to the auto split");
}

// ── Screen wall: another pin survives a door change ────────────────────────
{
  const sw = () => render().state.screenRoom.walls.find((w) => w.id === "B");
  render().setScreenWallDimension("B", "widthIn", "120");
  render().setScreenUnitCount("B", "3");
  render().setScreenUnitWidth("B", 2, "30");
  render().setScreenUnitType("B", 0, "door");
  assert.deepStrictEqual(sw().unitWidths.map(Number), [36, 54, 30], "pin kept, door 36, rest shares");
  assert.ok(sw().unitLocked[2], "the other pin stays pinned");
  render().setScreenUnitType("B", 0, "storm");
  assert.deepStrictEqual(sw().unitWidths.map(Number), [36, 54, 30], "a storm door is the same 36in leaf");
}

// ── Storm door pricing ─────────────────────────────────────────────────────
{
  const W = (...t) => ({ unitTypes: t });
  assert.deepStrictEqual(screenDoorCharges([W("door", "screen")]), { additional: 0, storms: 0 });
  assert.deepStrictEqual(screenDoorCharges([W("door", "door")]), { additional: 1, storms: 0 });
  // 2 doors, one a storm: the storm takes that door's additional charge away.
  assert.deepStrictEqual(screenDoorCharges([W("door"), W("storm")]), { additional: 0, storms: 1 });
  assert.deepStrictEqual(screenDoorCharges([W("door", "door", "storm")]), { additional: 1, storms: 1 });
  assert.deepStrictEqual(screenDoorCharges([W("storm")]), { additional: 0, storms: 1 });
}

// ── Glass wall: a type change on a wall with an entry door keeps the pins ──
{
  const wall = () => render().state.walls.find((w) => w.id === "B");
  render().setNumberOfWalls(1);
  render().setWallUnits("B", 3);
  render().setWallDimension("B", "widthIn", "240");
  render().setWallPanelType("B", 2, "door", [], {}, []);
  render().setUnitDoorStyle("B", 2, "entry", []);
  assert.deepStrictEqual(wall().unitWidths.map(Number), [102, 102, 36]);
  render().setWallUnitWidth("B", 0, "120");
  assert.deepStrictEqual(wall().unitWidths.map(Number), [120, 84, 36]);

  // The reported bug: changing ANOTHER unit's type reset the 120.
  render().setWallPanelType("B", 1, "oper", [], {}, []);
  assert.deepStrictEqual(wall().unitWidths.map(Number), [120, 84, 36], "the pin survives a type change");
  assert.ok(wall().unitLocked[0], "and stays pinned");

  // The PINNED unit's own type changes: still its width.
  render().setWallPanelType("B", 0, "fixed", [], {}, []);
  assert.deepStrictEqual(wall().unitWidths.map(Number), [120, 84, 36]);

  // ...unless it becomes an entry/storm door, which is 36in and unpinned.
  render().setWallPanelType("B", 0, "door", [], {}, []);
  render().setUnitDoorStyle("B", 0, "storm", []);
  assert.deepStrictEqual(wall().unitWidths.map(Number), [36, 168, 36]);
  assert.ok(!wall().unitLocked[0]);
}
// ── A storm door is NOT in the tap (user, 2026-11-09: it is rare) ──────────
{
  const b = readFileSync(new URL("./components/configure/ScreenRoomBuilder.tsx", APP_ROOT), "utf8");
  const tap = b.slice(b.indexOf("onUnitPress={(i) =>"), b.indexOf("onUnitPress={(i) =>") + 600);
  assert.ok(!/"storm"/.test(tap), "the unit tap must toggle screen <-> door only");
  assert.ok(/key: "storm", label: "Storm door"/.test(b), "a door's own switch offers the storm door");
}
console.log("unit_type_widths: ok");
