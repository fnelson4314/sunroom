// Synthetic conditioning + regression harness for pnp.js.
//
//   node test_pnp_synth.js
//
// Free, offline, deterministic. No photos, no renderer, no credits.
//
// WHAT IT IS FOR. Two jobs:
//
//  1. REGRESSION. Every solver is exercised against a camera whose truth we
//     know, so a refactor that changes a shipping path shows up as a number
//     moving instead of as a wrong render three weeks later.
//
//  2. CONDITIONING. It answers "how many points does a capture need, and how
//     accurate do the clicks have to be", by projecting a known room through a
//     known camera, jittering the clicks the way a human thumb does, and
//     measuring how far the recovered structure lands from the truth. That is
//     the question behind the 3-wall capture design: a 3-wall room sits on a
//     FLAT house wall, so its four house-side points are all COPLANAR, and a
//     coplanar point set viewed near square-on is the ill-conditioned case in
//     pose estimation. 1-wall gets away with it (a nook is drawn flat, with no
//     depth, so the weak axis does not matter); a 3-wall room cannot, because
//     depth is the entire structure.
//
// The error reported is the mean distance, in PIXELS of a 1280x960 frame,
// between where the room's eight corners really are and where the solved camera
// puts them. That is what a salesperson sees as "the box is in the wrong
// place".

const assert = require("node:assert");
const pnp = require("../pnp.js");

// pnp logs a line per solve; this harness runs hundreds. Quiet it around the
// sweeps so the table is readable, restore it if anything throws.
const _log = console.log;
const quiet = (fn) => {
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.log = _log;
  }
};

// ── deterministic jitter, so a run is reproducible ───────────────────────────
let _seed = 12345;
function rnd() {
  _seed = (_seed * 1103515245 + 12345) & 0x7fffffff;
  return _seed / 0x7fffffff;
}
const jitter = (px) => (rnd() * 2 - 1) * px;

// ── a known camera, matching pnp.js's own convention ─────────────────────────
function lookAtRc(eye, center) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const nrm = (v) => {
    const n = Math.hypot(...v);
    return [v[0] / n, v[1] / n, v[2] / n];
  };
  const crs = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const zc = nrm(sub(eye, center));
  const xc = nrm(crs([0, 1, 0], zc));
  const yc = crs(zc, xc);
  return [
    [xc[0], yc[0], zc[0]],
    [xc[1], yc[1], zc[1]],
    [xc[2], yc[2], zc[2]],
  ];
}

const W = 1280,
  H = 960,
  ASPECT = W / H;

/** Project world points through a known camera, in NORMALISED image coords
 *  (which is what camera.tsx stores and the solvers expect). */
function shoot(eye, center, fovY, worldPts, noisePx) {
  const Rc = lookAtRc(eye, center);
  return worldPts.map((p) => {
    const [u, v, front] = pnp.projectPoint(eye, Rc, fovY, ASPECT, W, H, p);
    assert.ok(front > 0, "synthetic point landed behind the camera");
    return [(u + jitter(noisePx)) / W, (v + jitter(noisePx)) / H];
  });
}

/** Mean 3D distance, in feet, between the true corners and where the solved
 *  camera would have to put them to reproduce the clicks. Measured by
 *  re-projecting truth through the solved camera and comparing on-image, then
 *  converting with the depth scale — simpler and more honest: compare the
 *  solved camera's own pose to the truth pose. */
function poseError(cam, eyeTrue) {
  return Math.hypot(
    cam.position.x - eyeTrue[0],
    cam.position.y - eyeTrue[1],
    cam.position.z - eyeTrue[2],
  );
}

/** Where the solved camera lands the room's corners, in pixels, vs the truth. */
function cornerError(cam, eyeTrue, centerTrue, fovTrue, corners) {
  const RcT = lookAtRc(eyeTrue, centerTrue);
  const Rc = [
    [cam.position.x, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  // rebuild the solved camera's rotation from position/target/up
  const eye = [cam.position.x, cam.position.y, cam.position.z];
  const tgt = [cam.target.x, cam.target.y, cam.target.z];
  const RcS = lookAtRc(eye, tgt);
  let sum = 0;
  for (const p of corners) {
    const a = pnp.projectPoint(eyeTrue, RcT, fovTrue, ASPECT, W, H, p);
    const b = pnp.projectPoint(eye, RcS, cam.fovY, ASPECT, W, H, p);
    sum += Math.hypot(a[0] - b[0], a[1] - b[1]);
  }
  void Rc;
  return sum / corners.length;
}

// ── the rooms ────────────────────────────────────────────────────────────────
// Same world frame the solvers already use: X across the front wall, Z out from
// the house, Y up.
const DEPTH = 12,
  WIDE = 16,
  HGT = 8.5;

const cornersOf = (D, Wb, h) => [
  [0, 0, 0],
  [0, h, 0],
  [Wb, 0, 0],
  [Wb, h, 0],
  [0, 0, D],
  [0, h, D],
  [Wb, 0, D],
  [Wb, h, D],
];

// 2-wall L (the shipping capture): 5 clicks, spanning TWO planes plus a ground
// corner — genuinely 3D, which is why it solves well.
const TWO_WALL_PTS = [
  [0, HGT, 0],
  [WIDE, HGT, DEPTH],
  [WIDE, 0, DEPTH],
  [0, 0, 0],
  [0, 0, DEPTH],
];

// 3-wall: four points on the flat house wall (all at Z=0, all COPLANAR) plus
// the two yard flags on the ground at Z=D.
// Capture order: the house square first (TL, TR, BR, BL — same as the 1-wall
// nook), then the two ground flags, B-meets-C first.
const THREE_WALL_PTS = [
  [0, HGT, 0],
  [WIDE, HGT, 0],
  [WIDE, 0, 0],
  [0, 0, 0],
  [WIDE, 0, DEPTH],
  [0, 0, DEPTH],
];

// The same capture WITHOUT the yard flags — the "can we just click the house?"
// question. Four coplanar points.
const HOUSE_ONLY_PTS = THREE_WALL_PTS.slice(0, 4);

// ── viewpoints ───────────────────────────────────────────────────────────────
// "square-on" is the one to worry about for 3-wall: the salesperson stands in
// the yard facing the flat wall, which is the near-fronto-parallel case.
const VIEWS = {
  "square-on   ": [WIDE / 2, 5.5, DEPTH + 26],
  "off to a side": [WIDE / 2 - 20, 5.5, DEPTH + 20],
  "steep angle ": [WIDE / 2 - 30, 6.0, DEPTH + 12],
};

const RESULTS = {};

function run(label, solve, worldPts, noisePx, trials = 12) {
  const corners = cornersOf(DEPTH, WIDE, HGT);
  const out = [];
  for (const [vname, eye] of Object.entries(VIEWS)) {
    // Reset the stream per cell so every configuration sees the SAME jitter.
    // Without this the rows are not comparable and a row shifts whenever an
    // unrelated row is added above it.
    _seed = 12345;
    const center = [WIDE / 2, HGT / 2, DEPTH / 2];
    const fovTrue = 55;
    let errs = [];
    for (let t = 0; t < trials; t++) {
      const pts = shoot(eye, center, fovTrue, worldPts, noisePx);
      let cam;
      try {
        cam = quiet(() => solve(pts));
      } catch (e) {
        errs.push(Infinity);
        continue;
      }
      errs.push(cornerError(cam, eye, center, fovTrue, corners));
    }
    errs.sort((a, b) => a - b);
    const med = errs[Math.floor(errs.length / 2)];
    out.push(`${vname} ${med === Infinity ? "  FAILED" : med.toFixed(1).padStart(7) + "px"}`);
    RESULTS[`${label}|${vname.trim()}|${noisePx}`] = med;
  }
  console.log(`  ${label.padEnd(34)} ${out.join("   ")}`);
}

console.log(
  "\nMedian corner error (px in a 1280x960 frame) — lower is better\n" +
    "                                     " +
    Object.keys(VIEWS).map((v) => v.padStart(13)).join("  "),
);

const dims2 = { wallW_B: DEPTH, wallW_C: WIDE, wallH: HGT };

for (const noise of [0, 3, 6]) {
  console.log(`\n-- click noise +/- ${noise}px`);
  run(
    "2-wall L, 5 pts (SHIPPING)",
    (pts) => pnp.solveCamera(pts, dims2, W, H),
    TWO_WALL_PTS,
    noise,
  );
  if (pnp.solveCameraThreeWall) {
    run(
      "3-wall, 6 pts (4 house + 2 flags)",
      (pts) => pnp.solveCameraThreeWall(pts, dims2, W, H),
      THREE_WALL_PTS,
      noise,
    );
    run(
      "3-wall, 4 house pts only",
      (pts) => pnp.solveCameraThreeWall(pts, dims2, W, H),
      HOUSE_ONLY_PTS,
      noise,
    );
  }
}
console.log("");

// ── assertions: what must stay true ──────────────────────────────────────────
const R = (label, view, noise) => RESULTS[`${label}|${view}|${noise}`];
const L2 = "2-wall L, 5 pts (SHIPPING)";
const L6 = "3-wall, 6 pts (4 house + 2 flags)";
const L4 = "3-wall, 4 house pts only";

// A noiseless capture must be recovered EXACTLY by every solver. This is the
// regression guard: it caught nothing subtle, but it is what makes it safe to
// refactor the shared pipeline underneath all three.
for (const l of [L2, L6, L4])
  for (const v of ["square-on", "off to a side", "steep angle"])
    assert.ok(R(l, v, 0) < 0.5, `${l} / ${v}: noiseless solve must be exact, got ${R(l, v, 0)}`);

// Six points must be at least as good as the shipping L capture. If this ever
// fails, the 3-wall capture is not ready to ship.
for (const v of ["square-on", "off to a side", "steep angle"])
  assert.ok(
    R(L6, v, 3) <= R(L2, v, 3) * 1.2,
    `3-wall 6pt should match or beat the 2-wall L at ${v}: ${R(L6, v, 3)} vs ${R(L2, v, 3)}`,
  );

// And the flags must be earning their place. Square-on is the stance a 3-wall
// capture is actually taken from, and it is where four coplanar house points
// fall apart — this is the number that decides the capture design.
assert.ok(
  R(L4, "square-on", 3) > R(L6, "square-on", 3) * 5,
  `dropping the yard flags should collapse the square-on solve, but it did not: ` +
    `${R(L4, "square-on", 3)} vs ${R(L6, "square-on", 3)}`,
);

console.log(
  `OK  6-pt 3-wall matches the shipping L capture; dropping the flags costs ` +
    `${(R(L4, "square-on", 3) / R(L6, "square-on", 3)).toFixed(0)}x square-on
`,
);
