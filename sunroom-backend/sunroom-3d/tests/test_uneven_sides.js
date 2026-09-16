// The two side walls of a 3-wall room may be DIFFERENT lengths (user,
// 2026-09-15).
//   node tests/test_uneven_sides.js
//
// The configurator used to REFUSE that, because the drawn footprint is one
// rectangle and wall C at its own length runs past the front wall, which reads
// as the walls being detached. A house is never square and a rep should be able
// to type what they measured, so the refusal moved into the renderer as a
// normalization instead: every 3-wall payload draws both sides at the DEEPER of
// the two, and the box always closes.
//
// Two guards, because this bug cannot be caught any other way. The
// normalization happens inside the /render handler with a full payload (photo,
// capture, camera solve), so this mirrors the rule AND pins the two lines in
// server.js that carry it — a reverted gate leaves an open box in a render
// nobody re-measures.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

// ── Mirror of server.js: the footprint depth, then the rescale ──────────────
const depthOf = (walls) => {
  const byId = (id) => walls.find((w) => w.wall_id === id);
  const a = byId("A"), c = byId("C");
  return Math.max(a?.width_in || 0, c?.width_in || 0) ||
    (a || c || walls[1])?.width_in || 144;
};
const rescale = (wall, newWidthIn) => {
  if (!wall || !wall.width_in) return;
  const f = newWidthIn / wall.width_in;
  wall.width_in = newWidthIn;
  for (const u of wall.units || []) u.width_in *= f;
};
const normalize = (walls) => {
  const depth = depthOf(walls);
  for (const id of ["A", "C"]) rescale(walls.find((w) => w.wall_id === id), depth);
  return walls;
};

const wall = (id, widthIn, units = 2) => ({
  wall_id: id,
  width_in: widthIn,
  units: Array.from({ length: units }, () => ({ width_in: widthIn / units })),
});

// The first real 3-wall capture: A 132in, C 144in. Both must come out at 144.
{
  const walls = normalize([wall("A", 132), wall("B", 216), wall("C", 144)]);
  const a = walls[0], c = walls[2];
  assert.strictEqual(a.width_in, 144, `A must take the deeper run: ${a.width_in}`);
  assert.strictEqual(c.width_in, 144, `C must take the deeper run: ${c.width_in}`);
  assert.strictEqual(walls[1].width_in, 216, "the front wall is untouched");
  // Units scale with the frame, or the panels overflow past the resized wall.
  assert.ok(Math.abs(a.units.reduce((s, u) => s + u.width_in, 0) - 144) < 0.01,
    `A's units must fill the resized wall: ${a.units.map((u) => u.width_in)}`);
}

// The DEEPER side wins in either order — the rule must not depend on which of
// A or C happens to come first in the array.
for (const [aw, cw] of [[132, 144], [144, 132], [120, 120]]) {
  const walls = normalize([wall("A", aw), wall("B", 216), wall("C", cw)]);
  const want = Math.max(aw, cw);
  assert.strictEqual(walls[0].width_in, want, `A: ${aw}/${cw}`);
  assert.strictEqual(walls[2].width_in, want, `C: ${aw}/${cw}`);
}

// A 2-wall L has one side wall and must still resolve a depth from it.
assert.strictEqual(depthOf([wall("A", 132), wall("B", 216)]), 132);
assert.strictEqual(depthOf([wall("B", 216), wall("C", 132)]), 132);
console.log("uneven sides: both side walls draw at the deeper run, units scale with them");

// ── STRUCTURAL: the two lines in server.js that carry the rule ──────────────
const src = fs.readFileSync(path.resolve(__dirname, "..", "server.js"), "utf8");

// 1. The rescale must run on EVERY 3-wall payload, not only when auto-fit
//    fired. Gated on fittedDims alone it does not fire when the typed dims
//    already match the flags, so unequal sides that happen to fit draw wall C
//    running past the front wall — silently, in a finished render.
assert.ok(
  /if \(!body\.singleWall && \(camParams\.fittedDims \|\| combo === "ABC"\)\)/.test(src),
  'the footprint rescale must run for combo "ABC" regardless of fittedDims',
);

// 2. The depth is the MAX of A and C. Reading wall A alone (what it used to do)
//    draws a room shallower than wall C, and C pokes out past the front.
assert.ok(
  /Math\.max\(sideA\?\.width_in \|\| 0, sideC\?\.width_in \|\| 0\)/.test(src),
  "the 3-wall footprint depth must be the deeper of walls A and C",
);
console.log("uneven sides: server.js still normalizes every 3-wall footprint");
