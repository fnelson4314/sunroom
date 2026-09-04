// Which walls the camera can see (2026-09-03).
//   node tests/test_visible_walls.js
//
// Mirrors visibleWalls() in server.js. The prompt may only describe what is in
// the composite, and the door clause is the acute case: it is the highest-
// emphasis sentence in the gpt instruction ("Pay very close attention to the
// door ... exactly as drawn in the composite"), so naming a door on a hidden
// wall is not a risk of a hallucination, it is an instruction to produce one.
//
// The case that forced this — session eaf356c5. A 3-wall room, six units, the
// single door on wall C. The camera solves to x = -6.37 with wall C at x = 12,
// so C faces away and is occluded by A and B. Eight generations in a row put a
// door on a wall that has none. Eight for eight out of a stochastic model is
// the tell: it was not guessing, it was obeying.
const assert = require("node:assert");
const path = require("node:path");
const pnp = require(path.resolve(__dirname, "..", "pnp.js"));

// Mirror of server.js. The room is a rectangle, so a back-facing side wall is
// always fully hidden behind the other two and a plain normal test is exact.
//   side  x = 0        outward -x   seen from camera.x < 0
//   front z = wallW_B  outward +z   seen from camera.z > wallW_B
//   far   x = wallW_C  outward +x   seen from camera.x > wallW_C
function visibleWalls(combo, dims, camParams) {
  const p = camParams && camParams.position;
  if (!p) return null;
  const seesSide = p.x < 0;
  const seesFront = p.z > dims.wallW_B;
  const seesFar = p.x > dims.wallW_C;
  const out = [];
  if (combo === "B") return ["B"];
  if (combo === "ABC") {
    if (seesSide) out.push("A");
    if (seesFront) out.push("B");
    if (seesFar) out.push("C");
  } else if (combo === "AB") {
    if (seesSide) out.push("A");
    if (seesFront) out.push("B");
  } else {
    if (seesSide) out.push("B");
    if (seesFront) out.push("C");
  }
  return out;
}

const dims = { wallW_B: 10, wallW_C: 12, wallH: 7 };
const at = (x, z) => ({ position: { x, y: 5, z } });

// Standing off the LEFT front corner — the ordinary spot for these photos. The
// far side wall is behind the room and must not be described.
assert.deepStrictEqual(visibleWalls("ABC", dims, at(-6.37, 19.92)), ["A", "B"]);
// Mirror it: standing off the RIGHT front corner flips which side is hidden.
assert.deepStrictEqual(visibleWalls("ABC", dims, at(18, 19.92)), ["B", "C"]);
// Square-on to the front: BOTH side walls are edge-on and face away.
assert.deepStrictEqual(visibleWalls("ABC", dims, at(6, 25)), ["B"]);
// A 2-wall L reports the pair it actually drew, under either combo.
assert.deepStrictEqual(visibleWalls("AB", dims, at(-6, 20)), ["A", "B"]);
assert.deepStrictEqual(visibleWalls("BC", dims, at(-6, 20)), ["B", "C"]);
// One flat wall is drawn facing the camera by construction.
assert.deepStrictEqual(visibleWalls("B", dims, at(0, 20)), ["B"]);
// No camera solved -> null, which the prompt reads as "describe every wall",
// i.e. exactly the old behaviour. Failing OPEN matters: describing a door that
// IS on screen still beats describing none.
assert.strictEqual(visibleWalls("ABC", dims, {}), null);
console.log("visible walls: a back-facing side wall is never described");

// ── The real capture, end to end ─────────────────────────────────────────────
// The six tapped points from session eaf356c5, straight out of its draft. Solve
// them the way server.js does and require wall C to come back hidden. This is
// the check that would have caught the bug: everything upstream of it was
// working, and everything downstream faithfully described a wall nobody drew.
const pts = [
  [0.2242978936810431, 0.3239719157472417],
  [0.539493480441324, 0.3811434302908726],
  [0.5409979939819458, 0.6770310932798396],
  [0.22053660982948844, 0.7342026078234705],
  [0.7892427281845535, 0.7462387161484454],
  [0.4153711133400201, 0.8866599799398195],
];
const log = console.log;
console.log = () => {};
const cam = pnp.solveCameraThreeWallAutoFit(pts, { ...dims }, 2000, 1500);
console.log = log;
const fitted = cam.fittedDims || dims;
const vis = visibleWalls("ABC", fitted, cam);
assert.ok(cam.position.x < 0, `camera should sit left of the room, got x=${cam.position.x}`);
assert.ok(!vis.includes("C"), `wall C carries the door and must be hidden, got ${vis}`);
assert.ok(vis.includes("A") && vis.includes("B"), `A and B are in frame, got ${vis}`);
log(
  `eaf356c5: camera x=${cam.position.x.toFixed(2)}, wall C at x=${fitted.wallW_C.toFixed(2)}` +
    ` -> visible ${vis.join("+")}, so the door on C is never described`,
);

// ── visibleWalls() must be reachable from render3D ───────────────────────────
// It was not, on the first attempt. The declaration went in at column 0 — so it
// LOOKED module-level — but landed between `function parseConfig` and that
// function's closing brace, which scopes it to parseConfig. JS does not care
// about indentation, `node --check` passes, and the renderer only fails when a
// render actually runs: "[render] error: visibleWalls is not defined", after
// the composite was already drawn.
//
// That is the third time this file has produced this exact class of bug
// (CLAUDE.md, 2026-09-01: two ReferenceErrors in one session from consts
// declared in the wrong function). So check it rather than trusting the eye.
//
// The invariant, for a prettier-formatted file where ONLY top-level functions
// start at column 0: a column-0 `function` is genuinely top-level iff every
// column-0 function before it has already been closed by a column-0 `}`.
{
  const fs = require("node:fs");
  const src = fs
    .readFileSync(path.resolve(__dirname, "..", "server.js"), "utf8")
    .split("\n");
  let opened = 0,
    closed = 0,
    depthAtDecl = null;
  for (const line of src) {
    if (/^(async )?function \w+/.test(line)) {
      if (/^(async )?function visibleWalls\b/.test(line)) depthAtDecl = opened - closed;
      opened++;
    } else if (/^}\s*$/.test(line)) closed++; // a BARE close brace: how
    // prettier ends a function declaration. Not `});` (a call), not
    // `} = require(...)` (a destructure) — both start with } at column 0 and
    // counting them made this read -3.
  }
  assert.notStrictEqual(depthAtDecl, null, "visibleWalls() is gone from server.js");
  assert.strictEqual(
    depthAtDecl,
    0,
    `visibleWalls() is nested ${depthAtDecl} function(s) deep — render3D cannot ` +
      `see it, and the renderer will throw only once a render runs`,
  );
}
console.log("visible walls: the helper is at module scope, so render3D can call it");
