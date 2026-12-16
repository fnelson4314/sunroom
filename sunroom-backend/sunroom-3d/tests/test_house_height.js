// UNDER A STUDIO-SHAPED EXISTING ROOF THE HOUSE TOPS ARE AT THE MOUNT HEIGHT
// (2976bcf2, 2026-12-16). The roof falls from the house to the front wall, so
// Top A / Top C sit higher than the front corners. Solved as level, the camera
// tilted (13.6px); with dims.houseK the room solves where it was shot.
const assert = require("node:assert");
const pnp = require("../pnp.js");
process.on("uncaughtException", (e) => { console.error(e); process.exit(1); });

const W = 1280, H = 960;
const D = 11.5, Wb = 28.4, wallH = 112 / 12, houseK = 140 / 112;
const hH = wallH * houseK;
const world = [
  [0, hH, 0], [Wb, hH, 0], [Wb, 0, 0], [0, 0, 0],
  [Wb, 0, D], [0, 0, D], [Wb, wallH, D], [0, wallH, D],
];
function lookAtRc(eye, c) {
  const n = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const x = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const zc = n([eye[0] - c[0], eye[1] - c[1], eye[2] - c[2]]);
  const xc = n(x([0, 1, 0], zc)), yc = x(zc, xc);
  return [[xc[0], yc[0], zc[0]], [xc[1], yc[1], zc[1]], [xc[2], yc[2], zc[2]]];
}
const eye = [36, 5.4, 30], fov = 60;
const Rc = lookAtRc(eye, [Wb / 2, 4, D / 2]);
const pts = world.map((p) => {
  const [u, v] = pnp.projectPoint(eye, Rc, fov, W / H, W, H, p);
  return [u / W, v / H];
});
const log = console.log; console.log = () => {};
const withK = pnp.solveCameraThreeWall(pts, { wallW_B: D, wallW_C: Wb, wallH, houseK }, W, H);
const level = pnp.solveCameraThreeWall(pts, { wallW_B: D, wallW_C: Wb, wallH }, W, H);
console.log = log;
assert.ok(withK.meanReprojErr < 0.5, `with houseK: ${withK.meanReprojErr}px`);
assert.ok(level.meanReprojErr > 3, `level should miss: ${level.meanReprojErr}px`);
const off = Math.hypot(withK.position.x - eye[0], withK.position.y - eye[1], withK.position.z - eye[2]);
assert.ok(off < 0.2, `camera ${off.toFixed(2)}ft from where it was shot`);

// server.js sets houseK only for a studio-shaped existing roof (wings on A/C,
// none on B) with a mount above the front wall; a gable's house tops are level.
const src = require("fs").readFileSync(require("path").join(__dirname, "../server.js"), "utf8");
assert.ok(/dims\.houseK = mountIn \/ front\.height_in/.test(src), "server.js sets houseK");
assert.ok(/!front\?\.gable_glass/.test(src), "houseK is studio-shaped only");
console.log(`house height: studio existing roof solves ${withK.meanReprojErr.toFixed(2)}px (level model ${level.meanReprojErr.toFixed(1)}px)`);
process.exit(0);
