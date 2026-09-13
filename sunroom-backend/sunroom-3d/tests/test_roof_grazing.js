// A studio roof seen from at or below its own plane.
//
// A studio slopes TOWARDS the viewer, so from a normal standing height the
// plane passes close to the eye: at 5.4ft you have to be roughly twice the
// room's DEPTH back from the house before any roof surface projects at all.
// Inside that line the whole roof is the eave seen edge-on, and buildRoof's
// studio branch drew NOTHING there — no fascia, deliberately, from the
// 2026-07-21 "tan line outlining the roof" fix. The composite handed
// gpt-image-2 a two-pixel white line and it painted a two-pixel white line.
//
// Two real sessions, same config and the SAME photograph, clicks ~55px apart:
//   fa592874  camera solved to 4.25ft, 1.5ft UNDER the plane  -> no roof, 3/3 runs
//   3332879f  camera solved to 6.79ft, 2.1ft above it          -> correct
//
//   node tests/test_roof_grazing.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SCENE = path.resolve(__dirname, "..", "scene.html");
const src = fs.readFileSync(SCENE, "utf8");

// ── The helper, extracted and run ───────────────────────────────────────────
const fnSrc = src.match(
  /function camAboveRoofPlane\(camEye, alongX, depth, slope, wallH, wallW_B\) \{[\s\S]*?\n      \}/,
);
assert(fnSrc, "camAboveRoofPlane() is gone from scene.html");
const thresh = src.match(/const ROOF_GRAZING_FT = ([\d.]+);/);
assert(thresh, "ROOF_GRAZING_FT is gone from scene.html");
const GRAZING = Number(thresh[1]);
const camAboveRoofPlane = new Function(
  `${fnSrc[0]}; return camAboveRoofPlane;`,
)();

// ── The two sessions this exists for ────────────────────────────────────────
// gableOnFront is true for a 3-wall room, so both are the alongX=false frame:
// house at z=0, depth along Z, eave at z=wallW_B.
const braswell = { eye: { x: 19.46, y: 4.25, z: 20.01 }, depth: 12.0 };
const surface = { eye: { x: 24.66, y: 6.79, z: 26.62 }, depth: 13.2 };
const WALL_H = 7.5;
const riseFor = (d) => 2.5 * (d / 12); // fixed pitch

const bras = camAboveRoofPlane(
  braswell.eye, false, braswell.depth, riseFor(braswell.depth), WALL_H, braswell.depth,
);
const surf = camAboveRoofPlane(
  surface.eye, false, surface.depth, riseFor(surface.depth), WALL_H, surface.depth,
);
console.log(
  `  fa592874 (4.25ft eye): ${bras.toFixed(2)}ft vs the plane -> ` +
    `${bras < GRAZING ? "eave DRAWN" : "eave skipped"}`,
);
console.log(
  `  3332879f (6.79ft eye): ${surf.toFixed(2)}ft vs the plane -> ` +
    `${surf < GRAZING ? "eave DRAWN" : "eave skipped"}`,
);
assert(bras < 0, `the 4.25ft camera must read as UNDER the plane, got ${bras}`);
assert(bras < GRAZING, "the session that lost its roof must now get an eave");
// The other half, and the one that protects the 2026-07-21 fix: a roof in plain
// view must still get NO board, or the tan line comes back.
assert(surf > GRAZING, `the 6.79ft camera must stay boardless, got ${surf}`);

// ── The transposed frame ────────────────────────────────────────────────────
// alongX flips which world axis runs house->front (the 2026-07-27 report: every
// BC capture got a shed sloping along the front wall). The clearance must not
// depend on which frame the same physical camera is expressed in: mirror the
// eye through the transpose and the answer has to come back identical.
{
  const d = 12, slope = 2.5;
  const e = { x: 19.46, y: 4.25, z: 20.01 };
  const a = camAboveRoofPlane(e, false, d, slope, WALL_H, d);
  // alongX: eave at x=0, house at x=+wallW_C, yard at x<0 -> u = -x
  const b = camAboveRoofPlane(
    { x: -(e.z - d), y: e.y, z: 0 }, true, d, slope, WALL_H, d,
  );
  assert(
    Math.abs(a - b) < 1e-9,
    `transposed frame disagrees: ${a.toFixed(4)} vs ${b.toFixed(4)}`,
  );
}

// ── Monotonic in the thing it measures ──────────────────────────────────────
// Raising the camera can only ever increase clearance; walking further from the
// house can only ever increase it too, because the plane falls away as you go.
{
  const d = 12, slope = 2.5;
  let prev = -Infinity;
  for (const y of [3, 4, 5, 6, 7, 8]) {
    const v = camAboveRoofPlane({ x: 0, y, z: 22 }, false, d, slope, WALL_H, d);
    assert(v > prev, "clearance must rise with camera height");
    prev = v;
  }
  prev = -Infinity;
  for (const z of [14, 18, 22, 26, 30]) {
    const v = camAboveRoofPlane({ x: 0, y: 5.4, z }, false, d, slope, WALL_H, d);
    assert(v > prev, "clearance must rise with distance from the house");
    prev = v;
  }
  // The field rule that follows from it: ~2x the depth back at standing height.
  const at20 = camAboveRoofPlane({ x: 0, y: 5.4, z: 20 }, false, d, slope, WALL_H, d);
  const at26 = camAboveRoofPlane({ x: 0, y: 5.4, z: 26 }, false, d, slope, WALL_H, d);
  assert(at20 < 0 && at26 > 0, "the 12ft-deep crossover should sit between 20 and 26ft");
}

// ── Fails to the old behaviour ──────────────────────────────────────────────
// A harness, or an older payload, has no camera. null must mean "draw it the
// way this file drew it yesterday", never "draw the board".
assert.equal(camAboveRoofPlane(null, false, 12, 2.5, 7.5, 12), null);
assert.equal(camAboveRoofPlane({ x: 0, y: 5, z: 20 }, false, 0, 2.5, 7.5, 12), null);
assert.equal(camAboveRoofPlane({ x: 0, y: 5, z: 20 }, false, 12, 0, 7.5, 12), null);

// ── STRUCTURAL: module scope, and the eye actually reaching buildRoof ────────
// Three functions in this file have been declared at column 0 inside another
// function's braces (CLAUDE.md logs all three). Indentation is not scope, and
// `node --check` passes either way — the renderer only throws once a render
// runs, after the composite is drawn. scene.html's top-level functions sit at
// six spaces and close with a bare six-space `}`.
//
// Counted RELATIVE TO buildRoof rather than against an absolute zero. scene.html
// is one long <script> and is not formatted like server.js — six-space `}` lines
// close plenty of things that are not function declarations, so an absolute
// count means nothing here. buildRoof is module scope by proof: the render path
// calls it on every job. Equal depth therefore means sibling, which is the only
// property this needs.
{
  let opened = 0, closed = 0, atHelper = null, atBuildRoof = null;
  for (const line of src.split("\n")) {
    if (/^ {6}(async )?function \w+/.test(line)) {
      if (/^ {6}function camAboveRoofPlane\b/.test(line)) atHelper = opened - closed;
      if (/^ {6}function buildRoof\b/.test(line)) atBuildRoof = opened - closed;
      opened++;
    } else if (/^ {6}\}\s*$/.test(line)) closed++;
  }
  assert.notEqual(atHelper, null, "camAboveRoofPlane() is gone from scene.html");
  assert.notEqual(atBuildRoof, null, "buildRoof() is gone from scene.html");
  assert.equal(
    atHelper, atBuildRoof,
    `camAboveRoofPlane() is ${atHelper - atBuildRoof} function(s) deeper than ` +
      `buildRoof — buildRoof cannot see it, and the renderer throws only once a ` +
      `render runs, after the composite is already drawn`,
  );
}
// A parameter that is never passed degrades SILENTLY: the eave simply never
// draws and the only symptom is a composite identical to the one before this
// existed. Exactly the doorSpots pass-through bug (CLAUDE.md, 2026-09-03).
assert(
  /gableOnFront,\s*camera && camera\.position \? camera\.position : null,/.test(src),
  "buildRoof's call site no longer passes the camera eye — the eave can never draw",
);
assert(
  /if \(above !== null && above < ROOF_GRAZING_FT\)/.test(src),
  "the eave is no longer gated on the roof plane being out of view",
);

console.log("roof grazing: eave drawn under the plane, still boardless above it");
