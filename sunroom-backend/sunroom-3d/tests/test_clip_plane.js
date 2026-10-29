// The under-existing cut line, as a PLANE in world space. VIEWER ONLY.
//   node tests/test_clip_plane.js
//
// Under-existing walls are built deliberately TOO TALL and the excess is hidden
// in 2D — applyUnderExisting paints the original photo back over everything
// above the traced roofline. That is exact for the one camera it was solved for
// and meaningless for any other, so the 3D viewer would show walls running up
// past a roof that is not in the scene. The geometry is real; only the cut is.
//
// THE TRACE ALONE CANNOT GIVE IT, and that is the trap this test exists to keep
// shut. A single image of a line carries no depth: every plane that misses the
// camera centre meets all those rays in exactly one point each, and those points
// are always coplanar. So least squares over back-projected trace vertices fits
// ANY plane you hand it — it looks principled and is completely unconstrained.
// (Written that way first; the round trip below is what caught it.)
//
// What pins the plane is the pair of heights the renderer already trusts: the
// header at the house, and the roof EDGE at the front from the rep's own clicks.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

// server.js installs uncaughtException handlers at import, so a failed assert
// would be logged and SWALLOWED and this file would exit 0 reporting PASS.
process.removeAllListeners("uncaughtException");
process.removeAllListeners("unhandledRejection");
process.on("uncaughtException", (e) => {
  console.error(e);
  process.exit(1);
});

const { underExistingClipPlane } = require(path.resolve(__dirname, "..", "server.js"));

const photoW = 1280,
  photoH = 960;
const dims = { wallW_B: 12, wallW_C: 20, wallH: 8 };
// A camera in the yard off the front-right corner — the ordinary 3-wall
// capture position.
const cam = {
  position: { x: 30, y: 5.5, z: 26 },
  target: { x: dims.wallW_C / 2, y: 4, z: dims.wallW_B / 2 },
  up: { x: 0, y: 1, z: 0 },
  fovY: 50,
  aspect: photoW / photoH,
  near: 0.1,
  far: 500,
  solvedHeight: 7.5, // the header, as the solve reports it
};

// The projection helpers that used to live here are GONE with the roof-edge
// round trip: the cut no longer back-projects anything, it reads the one
// height the walls were built to. Nothing below clicks a point.

// Signed distance to the plane. THREE.Plane clips away the NEGATIVE half-space
// and keeps the positive one, so the room must score POSITIVE and the sky
// negative. Probed against r128 (a box y 0..10 clipped by normal (0,1,0)
// constant -5 keeps its top half) after the plane shipped upside down and the
// viewer showed one thin line where a sunroom should be.
const signed = (pl, p) =>
  pl.normal[0] * p[0] + pl.normal[1] * p[1] + pl.normal[2] * p[2] + pl.constant;

// ── THE CUT IS LEVEL, AT THE HEIGHT THE WALLS WERE BUILT TO ─────────────────
// It used to slope, from the header at the house up to the clicked roof edge at
// the front. On the roof-edge path the walls are LEVEL at the roof edge, so a
// plane that drops back to the header takes a wedge off each side wall,
// widening all the way in -- "the top walls go from taller at the B wall side
// to shorter going back along the A or C walls" (user, 2026-09-19).
//
// Same bug the 2D clip had, same reporter, 2026-09-02, and the rule from that
// fix is the one reused here: AN EAVE IS LEVEL.
{
  // wallsToRoofEdge has run: it stashed the header and RAISED solvedHeight to
  // the clicked roof edge, which is what makes every wall build taller.
  const EDGE = 8.6;
  const raised = { ...cam, headerHeight: cam.solvedHeight, solvedHeight: EDGE };
  const pl = underExistingClipPlane(raised, dims);
  assert.ok(pl, "an under-existing scene must get a plane");
  assert.strictEqual(pl.level, true, "the cut is level -- an eave does not tilt");
  assert.deepStrictEqual(pl.normal, [0, -1, 0]);

  // ONE height, everywhere. The house corners and the front corners must all
  // sit on the cut, which is exactly what the taper broke: the house end came
  // out a foot lower than the front.
  for (const [x, z] of [
    [0, 0],
    [dims.wallW_C, 0],
    [0, dims.wallW_B],
    [dims.wallW_C, dims.wallW_B],
    [10, dims.wallW_B / 2],
  ])
    assert.ok(
      Math.abs(signed(pl, [x, EDGE, z])) < 1e-9,
      `the cut must be at ${EDGE}ft at (x=${x}, z=${z})`,
    );

  // The failure itself, stated as a measurement rather than as "level": with
  // the old slope the house end sat at the 7.5ft header while the front sat at
  // 8.6ft. Nothing may depend on depth.
  assert.strictEqual(pl.normal[2], 0, "no z component, or the cut tapers with depth");
  assert.strictEqual(pl.normal[0], 0, "no x component, or one side wall cuts shorter");
  assert.ok(
    signed(pl, [10, cam.solvedHeight, 0]) > 0,
    "the wall top at the HOUSE must survive -- it is built to the roof edge too",
  );

  // Normal points DOWN, which is what puts the room on the kept side. Probed
  // against r128 after the plane shipped upside down and the viewer showed one
  // thin line where a sunroom should be.
  assert.ok(pl.normal[1] < 0, "the kept half-space is BELOW the cut, not above");
  assert.ok(signed(pl, [10, 0, 6]) > 0, "the floor must survive the cut");
  assert.ok(signed(pl, [10, 30, 6]) < 0, "geometry up in the sky is cut");
}

// ── No roof-edge clicks: the walls carry a whole extra storey, and it goes ──
// scene.html sets UE_FILL on this path, so the walls are built to 2x the
// header. solvedHeight is still the header, so the cut removes the fill. This
// is the case the plane exists for.
{
  const pl = underExistingClipPlane(cam, dims);
  assert.strictEqual(pl.level, true);
  assert.ok(Math.abs(signed(pl, [10, cam.solvedHeight, 6])) < 1e-9, "cuts at the header");
  assert.ok(signed(pl, [10, cam.solvedHeight + 1, 6]) < 0, "above the header is cut");
  assert.ok(signed(pl, [10, cam.solvedHeight - 1, 6]) > 0, "below the header survives");
  assert.ok(
    signed(pl, [10, cam.solvedHeight * 2, 6]) < 0,
    "the over-tall UE_FILL build is cut -- the whole point of the plane",
  );
}

// ── THE CUT FOLLOWS solvedHeight, WHICH IS THE ONE NUMBER THE WALLS USE ─────
// Not the header, on the raised path. Reading headerHeight here is what
// produced the taper, and re-deriving the edge from roofPts is what let a
// mis-click that wallsToRoofEdge had REJECTED (outside its
// h > solved && h < solved * 1.5 window) still tilt the cut to a height
// nothing was ever built to. One number, one decision.
{
  const raised = { ...cam, headerHeight: 7.5, solvedHeight: 9.2 };
  assert.strictEqual(underExistingClipPlane(raised, dims).cutFt, 9.2);
  assert.notStrictEqual(
    underExistingClipPlane(raised, dims).cutFt,
    raised.headerHeight,
  );
  // ...and it takes no roofPts at all any more, so there is nothing left to
  // disagree with wallsToRoofEdge about.
  assert.strictEqual(underExistingClipPlane.length, 2, "signature is (camParams, dims)");
}

// ── No usable solve: no cut at all, rather than a guessed one ───────────────
// Showing a room uncut is recoverable. Showing one sliced at a made-up height
// in front of a customer is not.
assert.strictEqual(
  underExistingClipPlane({ ...cam, solvedHeight: 0 }, { ...dims, wallH: 0 }),
  null,
);

// STRUCTURAL: the plane may not go back to reading TWO heights. It used to
// take the header at the house and the roof edge at the front, which is what
// tapered the side walls, and nothing about a single behavioural check would
// stop someone re-deriving an edge height in here. There is exactly one number
// now and it comes from camParams.
{
  const src = fs.readFileSync(path.resolve(__dirname, "..", "server.js"), "utf8");
  const fn = src.slice(
    src.indexOf("function underExistingClipPlane("),
    src.indexOf("const r1 = (n) =>"),
  );
  assert.ok(fn.length > 50, "could not isolate underExistingClipPlane");
  for (const leak of ["headerHeight", "heightAtPlaneZ", "roofPts"])
    assert.ok(
      !fn.includes(leak),
      `the cut is one level height now -- it must not read ${leak}`,
    );
}

// ── WINGS: walls at the header, roof higher at the house (2026-10-19) ──────
// b19fc1b5: solid wings on A and C, roof traced at 8.4ft over the house and
// 7.0ft at the front. A level cut at the header threw both wings away in 3D.
// solveScene sets houseRoofHeight ONLY when the walls were not raised, so the
// cut slopes exactly where the wings are and nowhere else.
{
  const wing = { ...cam, solvedHeight: 7, houseRoofHeight: 8.4 };
  const pl = underExistingClipPlane(wing, dims);
  assert.strictEqual(pl.level, false, "a wing room's cut follows the roof");
  assert.strictEqual(pl.normal[0], 0, "no x component: the slope runs house to front");
  const D = dims.wallW_B;
  // Kept just under the roof at both ends, gone just above it.
  assert.ok(signed(pl, [0, 8.35, 0]) > 0, "the wing top at the house is kept");
  assert.ok(signed(pl, [0, 8.45, 0]) < 0, "nothing above the roof at the house");
  assert.ok(signed(pl, [0, 6.95, D]) > 0, "the front wall is kept to the header");
  assert.ok(signed(pl, [0, 7.05, D]) < 0, "and cut at it");
  // A house height at or under the header is no wing: level, as before.
  assert.strictEqual(underExistingClipPlane({ ...cam, solvedHeight: 7, houseRoofHeight: 6.9 }, dims).level, true);
}

// The noise band: roof-edge taps fitted level with the house tops read back
// a few hundredths off the header, and raising the walls on that turns
// UE_FILL off, which is the only thing that draws an under-existing wing.
{
  const src = fs.readFileSync(path.resolve(__dirname, "..", "server.js"), "utf8");
  assert.ok(/h > solved \* 1\.03 && h < solved \* 1\.5/.test(src),
    "a roof edge within 3% above the header is agreement, not a raise");
  assert.ok(/!wallsToRoofEdge &&[\s\S]{0,200}houseTops/.test(src),
    "houseRoofHeight is only read when the walls stayed at the header");
}

console.log("clip plane: ONE level cut at the built wall height, and it fails safe");
console.log("clip plane: a wing room's cut follows the roof from the house to the front");
console.log("clip plane: wallsToRoofEdge raises the wall AND the cut together");

// ── STRUCTURAL: the composite path must not read any of this ────────────────
// The whole safety argument is that the viewer ADDS a path rather than changing
// one. The moment render3D reads clipPlane or viewer, a viewer bug can reach a
// render a customer sees.
const src = fs.readFileSync(path.resolve(__dirname, "..", "server.js"), "utf8");
// To the start of the /scene BLOCK, not the route line — that block's own
// comment names clipPlane, and including it made this pass for the wrong reason.
const renderBody = src.slice(
  src.indexOf("async function render3D(body) {"),
  src.indexOf("// The 3D VIEWER's scene"),
);
assert.ok(renderBody.length > 100, "could not isolate render3D");
for (const leak of ["clipPlane", "underExistingClipPlane", "viewer"])
  assert.ok(
    !renderBody.includes(leak),
    `render3D must not reference ${leak} — the composite path stays untouched`,
  );

// Both routes must go through the ONE solve. A second one would be a second
// answer to "where is the camera and how big is the room", and the viewer would
// quietly stop matching the render it is previewing.
assert.ok(
  /async function render3D\(body\) \{\s*const \{[^}]*\} =\s*await solveScene\(body\)/.test(src),
  "render3D must build its scene with solveScene",
);
assert.ok(
  /app\.post\("\/scene",[\s\S]{0,600}?await solveScene\(\s*req\.body,?\s*\)/.test(src),
  "/scene must build its scene with solveScene",
);
// The photo is the bulk of the payload and the viewer never draws it.
assert.ok(
  /app\.post\("\/scene",[\s\S]{0,600}?const \{ photoDataUrl, \.\.\.rest \} = payload/.test(src),
  "/scene must strip the photo out of the payload",
);
// ── render3D must RECEIVE everything it uses from solveScene ────────────────
// The split that created solveScene left `configuredDims` behind: declared in
// solveScene, read in render3D's fit report. node --check passes (it is a
// perfectly valid free variable), every renderer test passed (they render
// scene.html directly and none of them call render3D), and EVERY PREVIEW IN
// PRODUCTION returned 502 with "configuredDims is not defined" — thrown deep
// inside the render handler, hours after the deploy.
//
// This compares what render3D destructures against what solveScene actually
// returns, which is the one place the two halves have to agree.
{
  const destructure = src
    .slice(src.indexOf("async function render3D(body) {"))
    .match(/const \{([\s\S]*?)\} =\s*await solveScene\(body\)/);
  assert.ok(destructure, "render3D must destructure solveScene's result");
  const taken = destructure[1]
    .split(",")
    .map((n) => n.trim().split(":")[0].trim())
    .filter(Boolean);
  assert.ok(taken.length >= 5, `expected a real destructure, got ${taken}`);

  const returned = src
    .slice(src.indexOf("async function solveScene"))
    .match(/return \{([\s\S]*?)\};/);
  assert.ok(returned, "solveScene must return its scene");
  const given = new Set(
    returned[1].split(",").map((n) => n.trim().split(":")[0].trim()).filter(Boolean),
  );
  for (const name of taken)
    assert.ok(given.has(name), `solveScene does not return ${name}, which render3D uses`);

  // ...and the other direction: every bare identifier render3D reads that
  // solveScene DECLARES has to be one of those, or it is another orphan.
  const solveBody = src.slice(
    src.indexOf("async function solveScene"),
    src.indexOf("async function render3D(body) {"),
  );
  const renderBodyOnly = src.slice(
    src.indexOf("async function render3D(body) {"),
    src.indexOf("// The 3D VIEWER's scene"),
  );
  const declared = [...solveBody.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)]
    .map((m) => m[1])
    .filter((n) => !given.has(n));
  const orphans = [...new Set(declared)].filter((n) =>
    new RegExp("\b" + n + "\b").test(renderBodyOnly),
  );
  assert.deepStrictEqual(
    orphans,
    [],
    `render3D reads ${orphans.join(", ")} but solveScene keeps it to itself`,
  );
}
console.log("clip plane: render3D gets everything it reads from solveScene");
console.log("clip plane: the composite path is untouched, both routes share one solve");
