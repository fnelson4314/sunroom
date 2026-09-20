// Runnable check for gable/wing pane-divider placement (gablePaneDividers).
// Mirrors the copies in scene.html and WallBuilder.tsx (gableDividerXs) — run
// this if the align/symmetry behaviour ever looks off.
//   node test_pick_symmetric.js
const assert = require("assert");

// Feet-based copy of scene.html's gablePaneDividers.
function gablePaneDividers(internal, wallW, count) {
  const k = count - 1;
  if (k <= 0) return [];
  if (k === internal.length) return internal; // panes == units → aligned
  return Array.from({ length: k }, (_, i) => (wallW / count) * (i + 1));
}

const approx = (a, b) => Math.abs(a - b) < 1e-9;
const isSymmetric = (xs, w) =>
  xs.every((x, i) => approx(x + xs[xs.length - 1 - i], w));

// 1 pane → no dividers
assert.deepStrictEqual(gablePaneDividers([3, 6], 9, 1), []);

// panes == units → exact unit divider Xs (even if uneven widths)
assert.deepStrictEqual(gablePaneDividers([2, 7], 9, 3), [2, 7]);
assert.deepStrictEqual(gablePaneDividers([4], 10, 2), [4]);

// panes != units → even spacing, and ALWAYS symmetric about the width
for (const w of [9, 10, 12]) {
  for (let count = 2; count <= 6; count++) {
    const units = count + 2; // deliberately != count so we hit the even branch
    const internal = Array.from(
      { length: units - 1 },
      (_, i) => (w / units) * (i + 1),
    );
    const got = gablePaneDividers(internal, w, count);
    assert.strictEqual(got.length, count - 1, `w=${w} count=${count} n`);
    assert.ok(isSymmetric(got, w), `w=${w} count=${count} NOT symmetric: ${got}`);
  }
}

console.log("gablePaneDividers: all checks passed");

// ── The king post stands under the RIDGE ────────────────────────────────────
// It used to be whichever pane divider fell NEAREST the peak, promoted to king
// width. The mullions sit on the unit dividers (a deliberate alignment), so
// with an odd unit count none of them lands at centre and the beefy centre post
// sat visibly off to one side of the apex, with the two rake boards meeting
// above nothing (user, 2026-09-17). A gable's king post is the member under the
// ridge — that is what it IS, and aligning it with a post below is not worth
// putting it in the wrong place.
//
// Structural, because the placement lives inside buildGable in scene.html and
// only exists once a scene renders.
{
  const fs = require("node:fs");
  const path = require("node:path");
  const src = fs.readFileSync(path.resolve(__dirname, "..", "scene.html"), "utf8");
  const build = src.slice(src.indexOf("function buildGable("));
  const body = build.slice(0, build.indexOf("\n      function ", 10));

  assert.ok(
    /mullions\.push\(\{ x: peakX, w: gKingW \}\)/.test(body),
    "the king post must be placed AT the peak",
  );
  // ...and the old behaviour must not come back: no promoting a divider to king
  // width by proximity.
  assert.ok(
    !/Math\.abs\(b - peakX\) < Math\.abs\(a - peakX\)/.test(body),
    "the king must not be the nearest divider promoted to king width",
  );
  // A divider that would collide with the king is dropped, not drawn as a
  // second post a few inches away from it.
  assert.ok(
    /Math\.abs\(x - peakX\) > gKingW/.test(body),
    "a divider inside the king's own width must be dropped",
  );
}
console.log("gable: the king post stands under the ridge");

// ── The rake boards sit BELOW the roof, not through it ──────────────────────
// Both boards used to be centred with their midline exactly on the gable slope
// — which is where the roof surface is — so half of each board's height stood
// proud of the shingles and read as white framing poking through the roof
// (user, 2026-09-17). The comment above them always claimed they "sit BELOW the
// shingles"; the geometry never did it.
//
// Offset along the slope's NORMAL rather than straight down, so the board stays
// parallel to the roof and its top edge lands exactly on the line. A straight-Y
// drop would leave it crossing the slope at an angle and still clipping through
// near one end.
//
// Measured on a gable composite when it landed: 1285 px changed (0.22% of
// frame), 87% of them LIGHTER — the board moving off the shingles and onto the
// top of the gable glass, where a real frieze board belongs.
{
  const fs = require("node:fs");
  const path = require("node:path");
  const src = fs.readFileSync(path.resolve(__dirname, "..", "scene.html"), "utf8");
  const b = src.slice(src.indexOf("function buildGable("));
  const body = b.slice(0, b.indexOf("\n      function ", 10));

  assert.ok(
    /rakeNX = \(rakeH \/ 2\) \* Math\.sin\(lAng\)/.test(body) &&
      /rakeNY = \(rakeH \/ 2\) \* Math\.cos\(lAng\)/.test(body),
    "the rake offset must follow the slope normal (sin/cos of the slope angle)",
  );
  // Both boards drop, and both shift toward the peak — that is what keeps the
  // mitre at the apex closed.
  assert.ok(
    /peakX \/ 2 \+ rakeNX/.test(body) && /peakX \+ peakX \/ 2 - rakeNX/.test(body),
    "both rake boards must shift toward the peak",
  );
  assert.ok(
    (body.match(/wallH \+ gH \/ 2 - rakeNY/g) || []).length === 2,
    "both rake boards must drop below the slope line",
  );
  // The old centred placement must not come back.
  assert.ok(
    !/eMat,\s*peakX \/ 2,\s*wallH \+ gH \/ 2,/.test(body),
    "a rake board centred ON the slope line puts half its height through the roof",
  );
}
console.log("gable: the rake boards sit below the roof plane, not through it");
