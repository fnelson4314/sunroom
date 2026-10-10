// UNDER-EXISTING ROOF-EDGE CLICKS GO INTO THE CAMERA FIT (2026-10-05).
//
//   node tests/test_roof_edge_fit.js
//
// Session 19ac65d7: wall A's transom came out a WEDGE. The 2D roofline clip
// follows the rep's clicks (point 1 -> roof edge AB, a level porch beam that
// rises 57px toward the camera in the photo) while the 3D frames followed a
// camera that put the same level line at 22px. Cause: auto-fit stretched the
// typed 18ft front to 21.6ft and pinned the lens at 40deg, buying a lower pixel
// error with a wrong camera, because nothing in the fit constrained the side
// walls' TOP. The roof-edge clicks are exactly that constraint: the front
// wall's two top corners.
//
// The real capture below is normalized photo coordinates only (no photo).
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const pnp = require("../pnp.js");

const _log = console.log;
const quiet = (fn) => { console.log = () => {}; try { return fn(); } finally { console.log = _log; } };

function lookAtRc(eye, center) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const nrm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
  const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const zc = nrm(sub(eye, center));
  const xc = nrm(crs([0, 1, 0], zc));
  const yc = crs(zc, xc);
  return [[xc[0], yc[0], zc[0]], [xc[1], yc[1], zc[1]], [xc[2], yc[2], zc[2]]];
}
const camEye = (c) => [c.position.x, c.position.y, c.position.z];
const camRc = (c) => lookAtRc(camEye(c), [c.target.x, c.target.y, c.target.z]);
const project = (c, X, W, H) => pnp.projectPoint(camEye(c), camRc(c), c.fovY, c.aspect, W, H, X);

// ── 1. A perfect capture WITH the roof-edge clicks is recovered exactly ─────
{
  const W = 1280, H = 960, D = 9, Wb = 18, Hgt = 8.5;
  const eye = [-6, 5.5, 30], center = [Wb / 2, Hgt / 2, D / 2], fov = 50;
  const Rc = lookAtRc(eye, center);
  const world = [[0, Hgt, 0], [Wb, Hgt, 0], [Wb, 0, 0], [0, 0, 0], [Wb, 0, D], [0, 0, D],
    [Wb, Hgt, D], [0, Hgt, D]];
  const pts = world.map((p) => {
    const [u, v, front] = pnp.projectPoint(eye, Rc, fov, W / H, W, H, p);
    assert.ok(front > 0);
    return [u / W, v / H];
  });
  const cam = quiet(() => pnp.solveCameraThreeWall(pts, { wallW_B: D, wallW_C: Wb, wallH: Hgt }, W, H));
  assert.equal(cam.worldPts.length, 8, "points 7-8 must reach the solver as the front wall's top corners");
  assert.deepEqual(cam.worldPts.slice(6), [[Wb, Hgt, D], [0, Hgt, D]],
    "point 7 is the BC top corner and point 8 the AB one, the order camera.tsx labels them");
  assert.ok(cam.meanReprojErr < 0.5, `a noiseless 8-point capture must fit exactly, got ${cam.meanReprojErr}px`);
}

// ── 2. The real capture: no wedge, no stretched footprint, no pinned lens ───
{
  const W = 1280, H = 960;
  const six = [[0.23284313725490197, 0.3194444444444444], [0.6513480392156863, 0.4011437908496732],
    [0.6519607843137255, 0.6446078431372549], [0.22120098039215685, 0.7034313725490197],
    [0.7916666666666666, 0.6797385620915033], [0.36703431372549017, 0.7549019607843137]];
  const roof = [[0.7916666666666666, 0.3929738562091503], [0.3762254901960784, 0.25980392156862747]];
  const dims = { wallW_B: 82 / 12, wallW_C: 216 / 12, wallH: 101 / 12 };
  const clickedRise = (six[0][1] - roof[1][1]) * H; // point 1 -> roof edge AB: 57px

  const wallARise = (cam) => {
    const d = cam.fittedDims.wallW_B, h = cam.solvedHeight;
    return project(cam, [0, h, 0], W, H)[1] - project(cam, [0, h, d], W, H)[1];
  };

  // The bug, reproduced, so this test cannot pass because nothing changed.
  const old = quiet(() => pnp.solveCameraThreeWallAutoFit(six, dims, W, H));
  assert.ok(old.fovY <= 40.5, "premise: six points alone pin the lens (the shipped bug)");
  // > 15, the same tolerance the fix below must meet. It was > 25 until the
  // plumb term (pnp.js vertK, 2026-10-07) cut the six-point miss from ~35px
  // to ~17px -- better, and still outside what the roof-edge clicks deliver.
  assert.ok(Math.abs(wallARise(old) - clickedRise) > 15, "premise: six points alone draw the wedge");

  const cam = quiet(() => pnp.solveCameraThreeWallAutoFit([...six, ...roof], dims, W, H));
  assert.ok(cam.fovY > 40.5, `the lens must not pin at the narrowest candidate (got ${cam.fovY})`);
  assert.ok(Math.abs(cam.fittedDims.wallW_C - 18) < 0.01,
    `the typed 18ft front must not be stretched (got ${cam.fittedDims.wallW_C.toFixed(1)}ft)`);
  const miss = Math.abs(wallARise(cam) - clickedRise);
  assert.ok(miss < 15, `wall A's drawn top must follow the clicked roofline (off by ${miss.toFixed(0)}px)`);
}

// ── 3. server.js actually passes them, and only under an existing roof ────
{
  const src = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(src, /roofFit \? \[\.\.\.pts, \.\.\.body\.roofPts\] : pts/,
    "the solve call no longer passes the roof-edge clicks");
  const gate = src.slice(src.indexOf("const roofFit ="), src.indexOf("camParams = solveCameraThreeWallAutoFit("));
  for (const need of ['spec.roof.style === "under_existing"', "pts.length === 6", "body.roofPts.length === 2"])
    assert.ok(gate.includes(need), `roofFit no longer checks ${need}`);
}

console.log("roof-edge fit: all checks passed");
