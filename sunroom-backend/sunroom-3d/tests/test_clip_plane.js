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
const pnp = require(path.resolve(__dirname, "..", "pnp.js"));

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

// Project through the RENDERER'S OWN projectPoint, so this is a real round trip
// and not two copies of one piece of maths. It wants a rotation matrix whose
// COLUMNS are the camera axes in world space (right, up, and -forward — a
// camera looks down its own -Z).
const unit = (a) => {
  const n = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / n, a[1] / n, a[2] / n];
};
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const eye = [cam.position.x, cam.position.y, cam.position.z];
const fwd = unit([cam.target.x - eye[0], cam.target.y - eye[1], cam.target.z - eye[2]]);
const right = unit(cross(fwd, [cam.up.x, cam.up.y, cam.up.z]));
const camUp = cross(right, fwd);
const Rc = [0, 1, 2].map((i) => [right[i], camUp[i], -fwd[i]]);
const clickOn = (p) => {
  const [u, v] = pnp.projectPoint(eye, Rc, cam.fovY, cam.aspect, photoW, photoH, p);
  return [u / photoW, v / photoH];
};
// Signed distance to the plane. Negative = the half-space THREE.Plane keeps.
const signed = (pl, p) =>
  pl.normal[0] * p[0] + pl.normal[1] * p[1] + pl.normal[2] * p[2] + pl.constant;

// ── The round trip: click a known roof edge, recover the plane through it ────
{
  const EDGE = 8.6; // the roof's outer edge, a foot above the 7.5ft header
  const roofPts = [
    clickOn([2, EDGE, dims.wallW_B]),
    clickOn([dims.wallW_C - 2, EDGE, dims.wallW_B]),
  ];
  const pl = underExistingClipPlane(cam, dims, photoW, photoH, roofPts);
  assert.ok(pl, "roof-edge clicks must produce a plane");
  assert.strictEqual(pl.level, false, "two heights at two depths slope the cut");
  assert.ok(
    Math.abs(pl.edgeFt - EDGE) < 0.1,
    `the clicked roof edge must come back: ${pl.edgeFt} vs ${EDGE}`,
  );

  // The cut passes through the HEADER at the house and the ROOF EDGE at the
  // front — the two heights the 2D clip already uses for its own endpoints.
  for (const [x, z, want] of [
    [0, 0, cam.solvedHeight],
    [dims.wallW_C, 0, cam.solvedHeight],
    [0, dims.wallW_B, EDGE],
    [dims.wallW_C, dims.wallW_B, EDGE],
    [10, dims.wallW_B / 2, (cam.solvedHeight + EDGE) / 2],
  ])
    assert.ok(
      Math.abs(signed(pl, [x, want, z])) < 0.05,
      `the cut must pass through ${want}ft at (x=${x}, z=${z})`,
    );

  // LEVEL across the width: an eave does not tilt sideways, and the 2D clip
  // already treats it that way. A plane with any x component would cut one side
  // wall shorter than the other.
  assert.strictEqual(pl.normal[0], 0, "the cut must be level across the width");

  // The room survives; the sky above it does not.
  assert.ok(signed(pl, [10, 0, 6]) < 0, "the floor must survive the cut");
  assert.ok(signed(pl, [10, 7, 6]) < 0, "a wall below the header survives");
  assert.ok(signed(pl, [10, 30, 6]) > 0, "geometry up in the sky is cut");
  // ...and the over-tall build the 2D pass exists to hide IS cut. This is the
  // whole point: walls are built past the roof, and without this they would
  // stand up through it from every angle but the solved one.
  assert.ok(signed(pl, [10, cam.solvedHeight * 2, 6]) > 0, "the over-tall build is cut");
}

// ── No roof-edge clicks: level at the header ────────────────────────────────
// A 2-wall freehand trace has none. A flat cut a little low still reads as a
// room under a roof; no cut at all reads as walls growing through one.
for (const none of [null, undefined, [], [[0.1]], "junk"]) {
  const pl = underExistingClipPlane(cam, dims, photoW, photoH, none);
  assert.ok(pl, `must still cut with roofPts=${JSON.stringify(none)}`);
  assert.strictEqual(pl.level, true);
  assert.deepStrictEqual(pl.normal, [0, 1, 0]);
  assert.ok(Math.abs(signed(pl, [10, cam.solvedHeight, 6])) < 0.05, "cuts at the header");
  assert.ok(signed(pl, [10, cam.solvedHeight + 1, 6]) > 0, "above the header is cut");
}

// ── A mis-clicked roof edge BELOW the header levels off instead of tilting ──
// A cut sloping backwards into the house would take the top off the wall at the
// front, where the customer is looking.
{
  const pl = underExistingClipPlane(cam, dims, photoW, photoH, [
    clickOn([10, 1.0, dims.wallW_B]),
  ]);
  assert.strictEqual(pl.level, true, "a roof edge under the header is a mis-click");
}

// ── No usable solve: no cut at all, rather than a guessed one ───────────────
// Showing a room uncut is recoverable. Showing one sliced at a made-up height
// in front of a customer is not.
assert.strictEqual(
  underExistingClipPlane({ ...cam, solvedHeight: 0 }, { ...dims, wallH: 0 }, photoW, photoH, []),
  null,
);
console.log("clip plane: the cut runs header-to-roof-edge, level across, and fails safe");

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
  /app\.post\("\/scene",[\s\S]{0,600}?await solveScene\(req\.body\)/.test(src),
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
