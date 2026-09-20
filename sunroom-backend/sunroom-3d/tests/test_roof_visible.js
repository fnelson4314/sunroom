// Is the prompt allowed to talk about the roof?
//   node tests/test_roof_visible.js
//
// Session 819de3bc: a screened porch on a raised deck, camera on the lawn well
// below the eave. The composite drew the roof correctly, which from there means
// EDGE ON -- a thin fascia line, no roof surface. The instruction still ended
// with "Make sure that the sunroom roof is done with shingles matching the
// house", so the model manufactured a surface to shingle (a hipped roof rising
// into what the composite drew as sky) and ate the solid wing to make room.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { roofVisible } = require("../server.js");

// server.js installs process-level uncaughtException / unhandledRejection
// handlers AT IMPORT, so one bad render can never kill the renderer. A test
// that requires it inherits them, and a failed top-level assert is then merely
// LOGGED: the process stays up, exits 0, and the runner reports PASS. This file
// could not fail until this handler was added. Any new test that requires
// server.js needs the same three lines.
process.on("uncaughtException", (e) => {
  console.error(e);
  process.exit(1);
});


const dims = { wallW_B: 12, wallW_C: 16, wallH: 8 }; // 16 wide, 12 deep, 8ft eave
const cam = (x, y, z) => ({ position: { x, y, z } });

// ── The ordinary case, which must keep saying "shingles" ─────────────────────
// Camera on the ground in the yard. The eave is ABOVE eye level, but a studio
// slopes down towards the viewer, so the plane extrapolates below the camera
// and the roof really is visible. Getting this wrong would silently stop
// describing the roof on almost every normal render.
assert.strictEqual(roofVisible("studio", dims, cam(8, 5.5, 30), 3, true), true);
assert.strictEqual(roofVisible("studio", dims, cam(8, 5.5, 45), 3, true), true);

// Standing CLOSE hides it, and that is physics, not a bug. This room is 12ft
// deep with a 3ft rise, so the roof plane crosses a 5.5ft eye at 10ft in front
// of the eave: from 16ft away you are under it and no roof surface is in the
// picture. So the sentence is dropped on close ground-level shots too, which is
// correct -- the composite has no roof pixels there either.
assert.strictEqual(roofVisible("studio", dims, cam(8, 5.5, 16), 3, true), false);

// ── The deck case, which must not ────────────────────────────────────────────
// Structure raised ~9ft, so the camera sits well below the structure's own
// floor plane. Same room, same rise, only the height differs.
assert.strictEqual(roofVisible("studio", dims, cam(8, -9, 30), 3, true), false);
// Standing closer makes it worse, never better.
assert.strictEqual(roofVisible("studio", dims, cam(8, -9, 18), 3, true), false);
// A two-storey install is the same geometry further up.
assert.strictEqual(roofVisible("studio", dims, cam(8, -18, 35), 3, true), false);

// Height is what decides it: sweeping the camera up crosses over exactly once
// and never comes back. A predicate that flickered would flip the wording
// between two renders of one design.
let flips = 0, prev = null;
for (let y = -20; y <= 20; y += 0.25) {
  const v = roofVisible("studio", dims, cam(8, y, 30), 3, true);
  if (prev !== null && v !== prev) flips++;
  prev = v;
}
assert.strictEqual(flips, 1, "visibility must cross over exactly once with height");

// ── Gable: any slope showing counts ──────────────────────────────────────────
// Which way the ridge runs is scene.html's call and server.js does not know it,
// so both orientations are tested and the answer over-reports on purpose. The
// case this exists for still comes out right: a camera below the whole
// structure is below all four slopes at once.
assert.strictEqual(roofVisible("gable", dims, cam(8, 5.5, 30), 3, true), true);
assert.strictEqual(roofVisible("gable", dims, cam(-14, 5.5, 6), 3, true), true);
assert.strictEqual(roofVisible("gable", dims, cam(8, -9, 30), 3, true), false);
assert.strictEqual(roofVisible("gable", dims, cam(-14, -9, 6), 3, true), false);

// ── Styles that draw NO roof ─────────────────────────────────────────────────
// buildRoof is skipped for an under-existing room and a single-wall nook, so
// there is nothing to shingle no matter where the camera stands.
assert.strictEqual(roofVisible("studio", dims, cam(8, 5.5, 30), 3, false), false);

// ── FAILS OPEN ───────────────────────────────────────────────────────────────
// null, not false: the prompt keeps its sentence when we cannot tell, because
// describing a roof that IS there beats dropping one that is.
assert.strictEqual(roofVisible("studio", dims, null, 3, true), null);
assert.strictEqual(roofVisible("studio", dims, { position: {} }, 3, true), null);
assert.strictEqual(roofVisible("studio", dims, cam(8, 5.5, 30), 0, true), null);
assert.strictEqual(roofVisible("studio", dims, cam(8, 5.5, 30), undefined, true), null);

// ── STRUCTURAL, like the two guards in test_visible_walls.js ─────────────────
const src = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
// Module scope. Indentation is not scope in this file: `visibleWalls` once went
// in at column 0 but INSIDE parseConfig, node --check passed, and the renderer
// only threw once a render ran, after the composite was drawn.
assert.ok(
  /^function roofVisible\(/m.test(src),
  "roofVisible must be declared at module scope",
);
// It must read the SCENE's result, not `out` (which lives in the /render route,
// not in render3D where this is called). That mistake is a ReferenceError at
// render time and node --check cannot see it.
const call = src.slice(
  src.indexOf("roofVisible: roofVisible("),
  src.indexOf("roofVisible: roofVisible(") + 900,
);
assert.ok(
  !/out\.(roofRise|roofDrawn)/.test(call),
  "roofVisible is reading `out`, which is not in scope in render3D — use `result`",
);
assert.ok(
  /result\.roofRise/.test(call) && /result\.roofDrawn/.test(call),
  "roofVisible must be fed from the scene result",
);

// ...and the ROOF STYLE has to be a field that exists. This was `spec.style`
// for a year. parseConfig returns { walls, roof, ... } with no top-level
// `style`, so the first argument was `undefined`, the GABLE branch above was
// DEAD, and every roof was tested with the studio plane. Measured: a gable
// room with the camera close in off one side came back false where the gable
// test says true, so the shingle sentence was dropped on a roof in plain view.
// Every assertion in this file still passed, because they all call roofVisible
// directly with a style string -- a unit test cannot see its own call site.
const roofArgs = call
  .slice(call.indexOf("(") + 1, call.indexOf("));"))
  .split(/\r?\n/)
  .filter((l) => !l.trim().startsWith("//"))
  .join(" ");
assert.ok(
  /(^|[^.\w])spec\.roof\.style\s*,/.test(roofArgs),
  `roofVisible must be passed spec.roof.style - parseConfig has no spec.style. Got: ${roofArgs}`,
);
// NOT VACUOUS: the premise is measured rather than recalled. If parseConfig
// ever grows a top-level `style`, the guard above stops being the point and
// this is what says so.
{
  const { parseConfig } = require("../server.js");
  const quiet = console.log;
  console.log = () => {};
  const spec = parseConfig({ wallData: "[]", roofStyle: "gable", wallSystem: "4_inch" });
  console.log = quiet;
  assert.ok(!("style" in spec), "parseConfig grew a top-level `style` - revisit this guard");
  assert.strictEqual(spec.roof.style, "gable", "the roof style lives on spec.roof");
}

console.log("roof visibility: deck/two-storey hidden, ground-level shown, fails open");
