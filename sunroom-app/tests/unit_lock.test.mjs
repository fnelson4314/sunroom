// A UNIT WIDTH CAN BE HANDED BACK (user, 2026-09-21: "once you change a
// width, you can't go back to the default").
//   node tests/unit_lock.test.mjs
//
// Typing a width PINS that unit and the rest share what is left. Nothing ever
// cleared the pin, so one typed number froze that unit for the rest of the
// appointment. NULL means AUTO, and the lock on the label is the button that
// sends it.
//
// "" WAS TRIED AS THE SENTINEL AND IS THE BUG THIS FILE NOW GUARDS: "" is
// also what the box holds halfway through a delete, so backspacing to empty
// unlocked the unit, the share refilled the box, and the next backspace
// pinned it again -- the field could not be cleared and the lock flickered on
// every keypress. A sentinel for "give this back" has to be something a
// keyboard cannot produce.
//
// This DRIVES THE REAL SETTERS rather than mirroring them. The hook makes one
// `useState` call and no other React API, so six lines of fake React is the
// whole cost of testing the shipping code instead of a copy of it -- and
// `tests/units.test.mjs` right next door is a mirror that says in its own
// header it has to be kept in step by hand.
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

const { evenUnlockedWidth, useConfigureState } = mod.exports;
/** A fresh api bound to the CURRENT state, the way a re-render gives one. */
const render = () => {
  idx = 0;
  return useConfigureState();
};

// ── The share itself ──────────────────────────────────────────────────────
{
  const n = (v) => (v === null ? null : Number(v));
  // Nothing pinned: the whole wall, evenly.
  assert.strictEqual(n(evenUnlockedWidth(240, ["", "", ""], [0, 0, 0])), 80);
  // One pinned: the REMAINDER, evenly, over the two that are not.
  assert.strictEqual(n(evenUnlockedWidth(240, ["120", "", ""], [1, 0, 0])), 60);
  // Everything pinned -- there is nobody to share with.
  assert.strictEqual(evenUnlockedWidth(240, ["120", "120"], [1, 1]), null);
  // The pins already spend the wall, so there is nothing left to share. NULL
  // rather than 0 or a negative: each caller decides what to do about it, and
  // handing them a number would let a unit be laid out at zero width.
  assert.strictEqual(evenUnlockedWidth(240, ["240", ""], [1, 0]), null);
  assert.strictEqual(evenUnlockedWidth(240, ["300", ""], [1, 0]), null);
}

// ── A glass wall, through the real setters ───────────────────────────────
const wall = (api = render()) => api.state.walls.find((w) => w.id === "B");
const widths = () => wall().unitWidths.map(Number);
const locks = () => wall().unitLocked.map(Boolean);

{
  render().setNumberOfWalls(1);
  render().setWallUnits("B", 3);
  render().setWallDimension("B", "widthIn", "240");
  assert.deepStrictEqual(widths(), [80, 80, 80], "an untouched wall is shared evenly");
  assert.deepStrictEqual(locks(), [false, false, false], "and nothing is pinned");

  // TYPING PINS IT, and the others take what is left. Unchanged behaviour, and
  // the half a careless fix would break: "" must not be the only thing that
  // still works.
  render().setWallUnitWidth("B", 0, "120");
  assert.deepStrictEqual(widths(), [120, 60, 60], "a typed width is kept, the rest share");
  assert.deepStrictEqual(locks(), [true, false, false], "only the typed one is pinned");

  // THE WAY BACK: the same setter, NULL for the value.
  render().setWallUnitWidth("B", 0, null);
  assert.deepStrictEqual(widths(), [80, 80, 80], "unlocking returns the wall to its even share");
  assert.deepStrictEqual(locks(), [false, false, false], "and the pin is gone");

  // TWO pinned, release ONE: the released unit re-joins the share and the
  // other pin is untouched. Releasing everything is not the only case.
  render().setWallUnitWidth("B", 0, "100");
  render().setWallUnitWidth("B", 1, "80");
  assert.deepStrictEqual(widths(), [100, 80, 60], "two pinned, one shares the remainder");
  render().setWallUnitWidth("B", 1, null);
  assert.deepStrictEqual(widths(), [100, 70, 70], "the released unit shares with the free one");
  assert.deepStrictEqual(locks(), [true, false, false], "the other pin survives");

  // AND THE WALL WIDTH STILL FOLLOWS THE PINS. The wall-width path shares the
  // same helper now, so a mistake in it shows up here rather than on paper.
  render().setWallDimension("B", "widthIn", "300");
  assert.deepStrictEqual(widths(), [100, 100, 100], "a wider wall goes to the unpinned units");
}

// ── The released box is never left blank ─────────────────────────────────
// If the OTHER pins already spend the whole wall there is no share to give,
// and the naive version leaves the box the rep just released empty -- which
// reads as a field he has to fill in, when he just asked for the opposite.
{
  render().setNumberOfWalls(1);
  render().setWallUnits("B", 2);
  render().setWallDimension("B", "widthIn", "240");
  render().setWallUnitWidth("B", 0, "300"); // over-committed on purpose
  render().setWallUnitWidth("B", 1, "50");
  render().setWallUnitWidth("B", 1, null);
  assert.strictEqual(widths()[1], 120, "a released unit falls back to the even split");
  assert.strictEqual(widths()[0], 300, "and the pin that caused it is left alone");

  // The WALL-WIDTH path has the same fallback and always had -- pinning it
  // here is what stops the shared helper quietly taking it away. Shrink the
  // wall below what the pin already spends and the free unit still gets a
  // number rather than an empty box.
  render().setWallDimension("B", "widthIn", "150");
  assert.strictEqual(widths()[1], 75, "a shrunk wall still gives the free unit a width");
}

// ── AN EMPTY BOX IS JUST AN EMPTY BOX ────────────────────────────────────
// Backspacing through a width passes through "", and "" must NOT unlock: the
// share would refill the box the moment it emptied, so the field could never
// be cleared and the lock flickered on and off with every keypress (user,
// 2026-09-21: "it only lets me get down to one digit then switches between
// locked and unlocked with each press of delete").
{
  render().setNumberOfWalls(1);
  render().setWallUnits("B", 3);
  render().setWallDimension("B", "widthIn", "240");
  for (const keystroke of ["120", "12", "1", ""]) {
    render().setWallUnitWidth("B", 0, keystroke);
    assert.strictEqual(
      wall().unitWidths[0],
      keystroke,
      `the box must hold exactly what was typed, not "${wall().unitWidths[0]}"`,
    );
    assert.strictEqual(locks()[0], true, `"${keystroke}" must stay pinned`);
  }
  // ...and the rep is not stranded there: the lock still gives it back.
  render().setWallUnitWidth("B", 0, null);
  assert.deepStrictEqual(widths(), [80, 80, 80], "the lock still works from empty");
  assert.deepStrictEqual(locks(), [false, false, false]);
}

// ── A SCREEN ROOM DRAWS THE IDENTICAL CONTROL ────────────────────────────
// Two builders, two setters, one control: fixing the glass wall and not this
// one leaves a screen-room rep with exactly the dead end that was reported.
{
  const sw = () => render().state.screenRoom.walls.find((w) => w.id === "B");
  render().setNumberOfWalls(1);
  render().setScreenWallDimension("B", "widthIn", "240");
  render().setScreenUnitCount("B", "3");
  assert.deepStrictEqual(sw().unitWidths.map(Number), [80, 80, 80], "screen: even to start");

  render().setScreenUnitWidth("B", 0, "120");
  assert.deepStrictEqual(sw().unitWidths.map(Number), [120, 60, 60], "screen: typing pins");
  assert.deepStrictEqual(sw().unitLocked.map(Boolean), [true, false, false]);

  render().setScreenUnitWidth("B", 0, null);
  assert.deepStrictEqual(sw().unitWidths.map(Number), [80, 80, 80], "screen: unlocking shares");
  assert.deepStrictEqual(sw().unitLocked.map(Boolean), [false, false, false]);
}

// ── THE RULE HAS TO HAVE A BUTTON ────────────────────────────────────────
// A correct rule with no call site is this codebase's most repeated failure --
// the gutter derive passed its own unit test for a whole feature while nothing
// was wired to it. Structural, because the press is JSX in two files: each
// builder must send "" to its width setter, and the lock must be a real
// control rather than a glyph nobody can hit.
{
  const read = (f) => readFileSync(new URL("./" + f, APP_ROOT), "utf8");
  for (const [file, call] of [
    ["components/configure/WallBuilder.tsx", "onWallUnitWidthChange(activeWall.id, i, null)"],
    ["components/configure/ScreenRoomBuilder.tsx", "onUnitWidthChange(activeWall.id, i, null)"],
  ]) {
    const s = read(file);
    assert.ok(s.includes(call), `${file} must hand the unit back with null: ${call}`);
    // The whole number selected on focus: a new width is one keystroke, a
    // small correction is one arrow key. Two or three digits in a 52px box
    // are a worse caret target than the box is a tap target.
    // Plain indexOf rather than a built regex: the escaping needed to put
    // `call` into one is the backslash-eating trap CLAUDE.md records, and
    // "how far apart are these two strings" is all this is asking.
    const typed = s.indexOf(call.replace("null", "v"));
    const selects = s.indexOf("{...selectAll}", typed); // utils/selectAll: selects on a click, keeps a drag
    assert.ok(
      typed >= 0 && selects > typed && selects - typed < 800,
      `${file}: the width box must select its number on focus`,
    );
    assert.ok(
      /<Pressable[\s\S]{0,1200}?styles\.unitLabelRow,/.test(s),
      `${file}: the lock must be a Pressable, not a glyph`,
    );
    // ...and it must LOOK like one. An 11pt tertiary glyph was the quietest
    // mark on the screen for the only control that undoes a pin.
    assert.ok(
      /unitLabelRowLocked: \{ backgroundColor: Colors\.primaryTint \}/.test(s),
      `${file}: a pinned unit's label needs the tinted pill`,
    );
    assert.ok(
      /name="lock" size=\{13\} color=\{Colors\.primary\}/.test(s),
      `${file}: the lock icon must read at a glance`,
    );
    // Nothing to press when the unit is not pinned, or every label looks live.
    assert.ok(/disabled=\{!/.test(s), `${file}: an unpinned label must not be pressable`);
  }
}

console.log(
  "unit widths: typing pins, the lock hands it back, and both builders wire the button",
);
