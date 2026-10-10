// ONE POST PER CORNER — two walls may never occupy the same corner.
//   node tests/test_corner_overlap.js
//
// Every wall draws a corner mullion at BOTH its ends, and each ran to the
// corner's CENTRE LINE. Two walls meeting there therefore both filled the same
// CORNER_HALF x CORNER_HALF cube: two slabs interpenetrating with coplanar
// faces, which renders as a doubled post with a z-fighting seam down it. With
// the screen-room horizontals running past the post on top of that, the corner
// read as a cross (user, 2026-09-17, circled a kneewall corner).
//
// The corner belongs to ONE wall now: the FRONT wall grows its post out to the
// side wall's outer face and wraps the corner, the side wall pulls its post
// back to the front wall's inner face and butts into it. This reconstructs both
// posts in WORLD space through the real slot transforms and measures the
// overlap volume, which must be zero. Touching faces are the point and are
// allowed; shared volume is the bug.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const CORNER_D = 0.2, CORNER_HALF = CORNER_D / 2;
const STRUCT_FW = 4 / 12; // a 4in system
const DEPTH = 12, WIDTH = 20;

/** A corner post in the wall's own local frame: [x0, x1] along the wall. */
const post = (wallW, end, grow) =>
  end === "left"
    ? [-grow, STRUCT_FW]
    : [wallW - STRUCT_FW, wallW + grow];

/**
 * The three slots' transforms, local (x along the wall, z across it) -> world.
 * Derived in CLAUDE.md's mirrored-wall table and re-checked here:
 *   bSpec  rot.y=-PI/2            -> (-lz, lx)
 *   cSpec  rot.y=PI, sx=-1, z=D   -> ( lx, D - lz)
 *   dSpec  rot.y=PI/2, sx=-1, x=W -> (W + lz, lx)
 */
const box = (slot, lx) => {
  const [a, b] = lx;
  const lo = Math.min(a, b), hi = Math.max(a, b);
  if (slot === "b") return { x: [-CORNER_HALF, CORNER_HALF], z: [lo, hi] };
  if (slot === "c")
    return { x: [lo, hi], z: [DEPTH - CORNER_HALF, DEPTH + CORNER_HALF] };
  return { x: [WIDTH - CORNER_HALF, WIDTH + CORNER_HALF], z: [lo, hi] };
};

const overlap = (p, q) => {
  const ov = (a, b) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
  return ov(p.x, q.x) * ov(p.z, q.z);
};

// ── The shipping arrangement ────────────────────────────────────────────────
// Side walls yield their FRONT end (local x1); the front wall owns both.
const shipping = {
  b: post(DEPTH, "right", -CORNER_HALF),
  cLeft: post(WIDTH, "left", CORNER_HALF),
  cRight: post(WIDTH, "right", CORNER_HALF),
  d: post(DEPTH, "right", -CORNER_HALF),
};

const ab = [box("b", shipping.b), box("c", shipping.cLeft)];
const bc = [box("d", shipping.d), box("c", shipping.cRight)];

assert.strictEqual(
  overlap(ab[0], ab[1]),
  0,
  `the AB corner posts still share volume: ${JSON.stringify(ab)}`,
);
assert.strictEqual(
  overlap(bc[0], bc[1]),
  0,
  `the BC corner posts still share volume: ${JSON.stringify(bc)}`,
);

// They must TOUCH, not stand apart — a gap at the corner is a hole in the
// structure and is just as wrong as the overlap was.
const touches = (p, q) => {
  const gap = (a, b) => Math.max(a[0] - b[1], b[0] - a[1]);
  return Math.max(gap(p.x, q.x), gap(p.z, q.z)) <= 1e-9;
};
assert.ok(touches(...ab), "the AB corner must be closed, not left open");
assert.ok(touches(...bc), "the BC corner must be closed, not left open");

// The owner must actually REACH the neighbour's outer face, or the outside of
// the corner is a notch of missing material.
assert.ok(
  box("c", shipping.cLeft).x[0] <= -CORNER_HALF + 1e-9,
  "the front wall's post must wrap to wall A's outer face",
);
assert.ok(
  box("c", shipping.cRight).x[1] >= WIDTH + CORNER_HALF - 1e-9,
  "the front wall's post must wrap to wall C's outer face",
);

// ── The bug itself, so this test is known to measure something ──────────────
// Put both walls back on the centre line and the shared volume returns.
{
  const was = [box("b", post(DEPTH, "right", 0)), box("c", post(WIDTH, "left", 0))];
  assert.ok(
    overlap(...was) > 0,
    "with no corner ownership the posts must overlap — otherwise this test proves nothing",
  );
}

// ── Structural: the three slots must still SAY who owns what ────────────────
// The maths above is a mirror. What it cannot see is a slot that stopped
// passing cornerGrow, or a fourth one added without it — which puts that corner
// silently back on the centre line.
{
  const src = fs.readFileSync(path.join(__dirname, "..", "scene.html"), "utf8");
  const calls = [...src.matchAll(/buildWall\(([\s\S]*?)\n            \);/g)];
  assert.ok(calls.length >= 3, `expected the three wall slots, found ${calls.length}`);
  for (const m of calls) {
    assert.ok(
      /cornerGrow|CORNER_HALF|\[0, /.test(m[1]),
      `a wall slot does not declare its corners: ${m[1].slice(0, 80)}`,
    );
  }
  // The front wall owns; the two side walls yield. Both halves are needed: own
  // without yield is the overlap again, yield without own is the notch.
  assert.ok(
    /\[bSpec \? CORNER_HALF : 0, dSpec \? CORNER_HALF : 0\]/.test(src),
    "the front wall must own each corner that actually has a wall on it",
  );
  assert.strictEqual(
    (src.match(/\[0, cSpec \? -CORNER_HALF : 0\]|\[0, -CORNER_HALF\]/g) || []).length,
    2,
    "both side walls must yield their front corner",
  );
  // Every horizontal stops at the post. unitSpans start at `fw` (~2in) and the
  // post's inner face is at `structFw` (~4in), so an unclamped run came out the
  // far side of the corner in front of the next wall.
  assert.ok(
    /Math\.max\(s\.x0, endFw\[0\]\)[\s\S]{0,200}Math\.min\(s\.x1, wallW - endFw\[1\]\)/.test(src),
    "the screen-room horizontals must clamp to the corner post",
  );
}

console.log(
  "corners: one post each, walls butt instead of crossing, horizontals stop at the post",
);
