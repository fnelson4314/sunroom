// The sliding door's threshold: is it DRAWN, and is it legible?
//   node tests/test_door_threshold.js
//
// STRUCTURAL. The threshold existed but sat behind `GLASS_STYLE === "kontext"`
// -- the hand-enumerated mode gate this file has been bitten by before (see
// readsPixels in CLAUDE.md). `gpt` became the live mode and nobody came back to
// add it, so the door the product actually ships had no threshold at all.
//
// It matters because of which AXIS it lives on. Measured on 2e71aae7: the front
// wall is seen almost edge-on, 0.84 px/in across versus 3.2 px/in up, so the
// mullion between the door and the window beside it is THREE PIXELS. The model
// merged those two bays into one wide door three generations running, through
// an ordinal, a floor contrast and an explicit bay count. A threshold is
// horizontal, so it is not compressed: 54px wide at ~112 luma against a 217
// cream kneewall.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const src = fs
  .readFileSync(path.resolve(__dirname, "..", "scene.html"), "utf8")
  .replace(/\r\n/g, "\n");

// The knob exists and is a real height. fw is ~2in and the vertical scale on
// that composite is 3.2 px/in, so anything under ~1.0 is single-digit pixels.
const m = src.match(/const DOOR_THRESHOLD_H = ([0-9.]+);/);
assert.ok(m, "DOOR_THRESHOLD_H must be a named knob, not a literal at the call site");
assert.ok(
  parseFloat(m[1]) >= 1.0,
  `DOOR_THRESHOLD_H=${m[1]} is too short to survive the composite; a magenta ` +
    `probe read 0 visible pixels at the old kontext value of fw*0.5`,
);

// The block that draws it.
const i = src.indexOf("THRESHOLD/TRACK AT THE FLOOR");
assert.ok(i > 0, "the threshold block is gone");
const block = src.slice(i, i + 4500);

// GATED ON readsPixels(), never on a mode name. That is the whole bug.
// One extra CONFIG-derived conjunct is allowed (hasNonDoor, below); a mode name
// is not, and the GLASS_STYLE assert underneath is what enforces that.
assert.ok(
  /if \(readsPixels\(\)(?: && [A-Za-z_$][\w$]*)?\) \{/.test(block),
  "the threshold must be gated on readsPixels(), not a hand-listed mode",
);
assert.ok(
  !/GLASS_STYLE === "kontext"[\s\S]{0,400}DOOR_THRESHOLD_H/.test(block),
  "the threshold is back behind a kontext-only gate",
);

// UNLIT and near-black. The composite's tone pass lifts the structure, so the
// mid grey it used to be came back at luma ~180 against a cream rail at ~195 --
// no contrast at all. Same rule the door hardware already follows.
const colour = block.match(/MeshBasicMaterial\(\{ color: (0x[0-9a-f]+) \}\)/);
assert.ok(colour, "the threshold must be an UNLIT MeshBasicMaterial");
const [r, g, b] = [2, 4, 6].map((k) => parseInt(colour[1].slice(k, k + 2), 16));
assert.ok(
  (r + g + b) / 3 < 80,
  `threshold colour ${colour[1]} is too light to survive the tone pass`,
);

// Drawn PROUD, or the bottom rail swallows it: at fw*0.3 a magenta probe
// composited only about a quarter of the bar.
const z = block.match(/camZ \* \(fw \* ([0-9.]+)\)/);
assert.ok(z, "the threshold needs an explicit proud z offset");
assert.ok(
  parseFloat(z[1]) >= 0.6,
  `z offset fw*${z[1]} sits inside the bottom rail; it was fw*0.3 and mostly hidden`,
);

// It spans the door's own opening, so its right end IS the boundary between the
// door and the bay beside it -- the edge the model kept erasing.
assert.ok(
  /w - sfw \* 2,/.test(block),
  "the threshold must span the door opening, so its end marks the bay boundary",
);

console.log("door threshold: drawn in every pixel mode, unlit, proud, and bay-wide");

// ── It is a DISCRIMINATING cue, so it is skipped where it discriminates nothing
//
// The bar exists to tell a door from the window beside it: horizontal, so the
// grazing angle cannot compress it, and the one member a window never has. With
// EVERY bay a door the bars butt into one unbroken dark line at ground level
// around the whole building — a plinth, a base trim, a foundation band — and the
// model draws the thing it recognises instead of the track it was shown.
// Measured on the 2026-09-13 regenerate of fa592874 (six sliding doors),
// composite vs raw model output at matched columns:
//
//     composite  14-21px at luma ~120
//     model      31-40px at luma  61-101     about 2x tall, much darker
//
// It promoted the track rather than copying it. 2e71aae7, the session the
// threshold was built for, keeps it: three of its four bays are operables.
assert.ok(
  /if \(readsPixels\(\) && hasNonDoor\) \{/.test(block),
  "the threshold no longer skips a wall whose every bay is a door — six in a " +
    "row read as a plinth and the model paints one",
);
// Derived in buildWall, from the WALL, because a panel cannot see its siblings.
// A per-panel version would be true for every door and the gate would be dead.
assert.ok(
  // An EXISTING bay (a kept stone column) is not a window either, so it may
  // join the test -- prompt_builder._threshold_drawn mirrors both halves.
  /const hasNonDoor = wall\.units\.some\(\s*\(u\) =>\s*!\(u\.panel_type \|\| ""\)\.includes\("door"\)(\s*&&\s*u\.panel_type !== "existing")?,?\s*\);/.test(
    src,
  ),
  "hasNonDoor must be derived once per WALL in buildWall",
);
// ...and actually handed down. A parameter that is never passed degrades
// silently to its default (true), which is the old behaviour and no symptom.
{
  // Its own ARGUMENT in the buildPanel call, not merely mentioned somewhere in
  // the file. Deliberately not pinned to its neighbours: xRight was added
  // between outwardZ and this one on 2026-09-19 and the adjacency check failed
  // on a change that kept the gate perfectly alive.
  const call = src.slice(src.indexOf("const panel = buildPanel("));
  const args = call.slice(0, call.indexOf(");"));
  assert.ok(
    /(^|,)\s*hasNonDoor\s*,/.test(args),
    "buildWall no longer passes hasNonDoor to buildPanel — the gate is dead code",
  );
}

console.log("door threshold: drawn, legible, and skipped on an all-door wall");
