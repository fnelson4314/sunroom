// FRAME WIDTHS (user, 2026-10-08). The rep types the frame at each wall end and
// between units. Zero (the default) changes nothing; a typed frame is pinned,
// the unlocked units re-share what is left, over 3 ft flags, and the price
// never moves.
//   node tests/frame_widths.test.mjs
//
// Drives the REAL hook with the same six-line React as unit_lock.test.mjs.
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
  "require",
  "module",
  "exports",
  ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText,
)((name) => (name === "react" ? { useState } : {}), mod, mod.exports);

const { useConfigureState, engineeringFlags, unitSpaceIn, frameWidthsOf, FRAME_WIDTH_MAX_IN } = mod.exports;
const render = () => {
  idx = 0;
  return useConfigureState();
};
const wall = () => render().state.walls.find((w) => w.id === "B");
const widths = () => wall().unitWidths.map(Number);

// ── zero frames change nothing ───────────────────────────────────────────────
render().setNumberOfWalls(1);
render().setWallUnits("B", 3);
render().setWallDimension("B", "widthIn", "240");
assert.deepStrictEqual(widths(), [80, 80, 80]);
assert.strictEqual(unitSpaceIn(wall()), 240, "no frames: the units get the whole wall");
assert.deepStrictEqual(frameWidthsOf(wall()), [0, 0, 0, 0]);

// ── a typed frame takes its inches from the unpinned units ───────────────────
render().setWallFrameWidth("B", 1, "6");
assert.deepStrictEqual(widths(), [78, 78, 78], "234in of units shared three ways");
render().setWallUnitWidth("B", 0, "100");
render().setWallFrameWidth("B", 0, "4");
assert.deepStrictEqual(widths(), [100, 65, 65], "the pinned unit keeps its width, the rest share 130");
// Clearing a frame is zero again, and the share comes back.
render().setWallFrameWidth("B", 0, "");
render().setWallFrameWidth("B", 1, "");
assert.deepStrictEqual(widths(), [100, 70, 70]);

// ── the ENDS stay the ends when the unit count changes ───────────────────────
render().setWallFrameWidth("B", 0, "2");
render().setWallFrameWidth("B", 3, "5");
render().setWallUnits("B", 4);
assert.deepStrictEqual(frameWidthsOf(wall()), [2, 0, 0, 0, 5], "left and right ends survive a fifth gap");
render().setWallUnits("B", 2);
assert.deepStrictEqual(frameWidthsOf(wall()), [2, 0, 5]);

// ── the user's case: 8 ft 11 in, ONE sliding window ──────────────────────────
const slider = (frames) => ({
  ...render().state,
  roofStyle: "studio",
  selectedProductLine: { wall_system: "4_inch" },
  walls: [
    {
      ...wall(),
      units: 1,
      widthIn: "107",
      heightIn: "96",
      panelTypes: ["oper"],
      unitDoorStyles: ["sliding"],
      unitWidths: [String(107 - frames.reduce((a, b) => a + b, 0))],
      unitLocked: [false],
      frameWidths: frames.map(String),
    },
  ],
});
assert.ok(
  engineeringFlags(slider([0, 0])).some((f) => /over the 8 ft maximum/.test(f.message)),
  "an 8 ft 11 in single slider is over the 8 ft maximum",
);
assert.ok(
  !engineeringFlags(slider([5.5, 5.5])).some((f) => /maximum/.test(f.message)),
  "with 11in of frame the unit is 8 ft and nothing flags",
);
// Even an UNSET unit width is judged against the space the frames leave.
const unset = slider([5.5, 5.5]);
unset.walls[0].unitWidths = [""];
assert.ok(!engineeringFlags(unset).some((f) => /maximum/.test(f.message)), "unset width = the frames' remainder");

// ── over 3 ft flags, and blocks ──────────────────────────────────────────────
assert.strictEqual(FRAME_WIDTH_MAX_IN, 36);
const big = engineeringFlags(slider([40, 0])).find((f) => f.field === "frameWidth");
assert.ok(big && big.frameIndex === 0 && !big.override, "a 40in frame flags, hard");
assert.match(big.message, /^Wall B frame at the left end is 3 ft 4 in, over the 3 ft maximum/);
assert.ok(!engineeringFlags(slider([36, 0])).some((f) => f.field === "frameWidth"), "exactly 3 ft is fine");

// ── the payload: units fill what the frames leave; frames ride only if typed ─
{
  render().setNumberOfWalls(1);
  render().setWallUnits("B", 2);
  render().setWallFrameWidth("B", 0, "");
  render().setWallFrameWidth("B", 2, "");
  render().setWallUnitWidth("B", 0, null);
  render().setWallDimension("B", "widthIn", "120");
  render().setWallDimension("B", "heightIn", "96");
  const plain = JSON.parse(render().buildGenerateParams("", "", "", "", "").wallData)[0];
  assert.strictEqual(plain.frameWidths, undefined, "no typed frame, nothing sent");
  render().setWallFrameWidth("B", 1, "10");
  const sent = JSON.parse(render().buildGenerateParams("", "", "", "", "").wallData)[0];
  assert.deepStrictEqual(sent.frameWidths, [0, 10, 0]);
  assert.strictEqual(sent.unitWidths.map(Number).reduce((a, b) => a + b, 0), 110, "units + frames = the wall");
}

// ── A WIDTH THE APP MOVED IS CHECKED TOO (user, 2026-10-08) ─────────────────
// Both reported cases left a stale PINNED 96 in state while the screen and the
// render showed the new width, and the check read the 96. Driven through the
// real setters, in the order the rep pressed them.
{
  const flagsNow = () =>
    engineeringFlags({
      ...render().state,
      roofStyle: "studio",
      selectedProductLine: { wall_system: "4_inch" },
      walls: render().state.walls.map((w) => ({
        ...w,
        heightIn: "96",
        panelTypes: w.panelTypes.map(() => "oper"),
        unitDoorStyles: w.panelTypes.map(() => "sliding"),
      })),
    }).filter((f) => /8 ft maximum/.test(f.message));
  const reset = () => {
    render().setNumberOfWalls(1);
    render().setWallUnits("B", 2);
    for (const g of [0, 1, 2]) render().setWallFrameWidth("B", g, "");
    render().setWallUnitWidth("B", 0, null);
    render().setWallUnitWidth("B", 1, null);
    render().setWallDimension("B", "widthIn", "107");
  };

  // Case 1: 96 pinned + 11, then the minus button down to ONE unit.
  reset();
  render().setWallUnitWidth("B", 0, "96");
  assert.deepStrictEqual(widths(), [96, 11]);
  render().setWallUnits("B", 1);
  assert.strictEqual(widths()[0], 107, "one unit is the whole wall");
  assert.strictEqual(flagsNow().length, 1, "and a 107in slider flags without anything typed");

  // Case 2: 4in + 96 + 7in, then the 7 back to 0 -> 103in, flagged.
  render().setWallFrameWidth("B", 0, "4");
  render().setWallFrameWidth("B", 1, "7");
  assert.strictEqual(flagsNow().length, 0, "96in between 11in of frame is fine");
  render().setWallFrameWidth("B", 1, "");
  assert.strictEqual(flagsNow().length, 1, "clearing the frame makes it 103in, and it flags");

  // A single unit pinned by an OLDER draft is still judged by what is built.
  const stale = {
    ...render().state,
    roofStyle: "studio",
    selectedProductLine: { wall_system: "4_inch" },
    walls: [{ ...wall(), units: 1, widthIn: "107", heightIn: "96", panelTypes: ["oper"],
      unitDoorStyles: ["sliding"], unitWidths: ["96"], unitLocked: [true], frameWidths: [] }],
  };
  assert.ok(engineeringFlags(stale).some((f) => /8 ft maximum/.test(f.message)), "a stale pinned 96 is not believed");
}

// ── SCREEN ROOMS get the same frames ─────────────────────────────────────────
{
  render().setNumberOfWalls(1);
  render().setWallDimension("B", "widthIn", "96");
  const sw = () => render().state.screenRoom.walls.find((w) => w.id === "B");
  assert.ok(sw(), "the screen wall exists");
  const before = sw().unitWidths.map(Number);
  assert.strictEqual(before.reduce((a, b) => a + b, 0), 96, "no frames: panels fill the wall");
  render().setScreenFrameWidth("B", 0, "6");
  const after = sw().unitWidths.map(Number);
  assert.strictEqual(after.length, before.length, "a frame edit never changes the panel count");
  assert.ok(Math.abs(after.reduce((a, b) => a + b, 0) - 90) < 0.2, "panels share what the frame leaves");
  const flags = engineeringFlags({
    ...render().state,
    roofStyle: "studio",
    selectedProductLine: { wall_system: "2_inch" },
    screenRoom: { ...render().state.screenRoom, walls: [{ ...sw(), frameWidths: ["40"] }] },
  });
  assert.ok(flags.some((f) => f.field === "frameWidth"), "a screen frame over 3 ft flags too");
}

// ── A ONE-UNIT wall's flag also lands on the U1 box (user, 2026-10-08) ──────
// The rule flags the WALL width there (field wallWidth); the rep also wants it
// on the unit box he is looking at, with the note under the row.
{
  const wb = readFileSync(new URL("./components/configure/WallBuilder.tsx", APP_ROOT), "utf8");
  assert.ok(/\(single && widthFlag\)\) &&\s*limitField/.test(wb), "U1 goes red on a one-unit wall's flag");
  assert.ok(/activeWall\.units === 1 && widthFlag \?/.test(wb), "and its note sits under the width row");
}

console.log("frame widths: zero changes nothing, typed frames share out, ends survive, 3 ft flags, payload adds up");
