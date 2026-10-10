// THE HOUSE CORNERS ARE THE PHOTO'S PLUMB LINES (2026-10-07).
//
//   node tests/test_plumb.js
//
// Session e4f77f4d: every post on a roof-only gable leaned 2-3deg in the
// composite while the house's windows and door were dead vertical. The solve
// had rolled the camera 2.5deg: the six clicks do not describe a square-cornered
// footprint under a plumb camera, and the fit paid for a few px on the ground
// flags with a lean. pnp.js now scores the DIRECTION of each clicked house
// corner (bottom -> top) against the drawn vertical (weights.vertK).
//
// Uses that session's real normalized clicks. Asserts the drawn house corners
// lean the way the clicked ones do, within click noise, through the same
// auto-fit server.js calls. Mutation-tested: vertK = 0 fails it at 1.1/2.5deg.
const assert = require("node:assert");
const pnp = require("../pnp.js");

const _log = console.log;
console.log = () => {};
const W = 1280, H = 960;
const pts = [
  [0.20468313140726932, 0.19665740653941927],
  [0.5625582479030755, 0.3019696152999039],
  [0.5618592730661697, 0.6747561949830353],
  [0.19839235787511647, 0.7427897457752067],
  [0.7897250698974837, 0.7521094102672851],
  [0.41647250698974836, 0.888176511851628],
];
const cam = pnp.solveCameraThreeWallAutoFit(pts, { wallW_B: 12, wallW_C: 12, wallH: 11 }, W, H);
console.log = _log;

const sub = (a, b) => a.map((v, i) => v - b[i]);
const nrm = (a) => { const n = Math.hypot(...a); return a.map((v) => v / n); };
const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const e = [cam.position.x, cam.position.y, cam.position.z];
const back = nrm(sub(e, [cam.target.x, cam.target.y, cam.target.z]));
const right = nrm(cr([cam.up.x, cam.up.y, cam.up.z], back)), up = cr(back, right);
const Rc = [0, 1, 2].map((i) => [right[i], up[i], back[i]]);
const P = (X) => pnp.projectPoint(e, Rc, cam.fovY, W / H, W, H, X);
const lean = (a, b) => (Math.atan2(b[0] - a[0], a[1] - b[1]) * 180) / Math.PI;
const px = pts.map(([x, y]) => [x * W, y * H]);
const Wb = cam.fittedDims ? cam.fittedDims.wallW_C : 12, h = cam.solvedHeight || 11;

for (const [name, x, b, t] of [["left", 0, 3, 0], ["right", Wb, 2, 1]]) {
  const drawn = lean(P([x, 0, 0]), P([x, h, 0]));
  const clicked = lean(px[b], px[t]);
  _log(`${name} house corner: drawn ${drawn.toFixed(2)}deg, clicked ${clicked.toFixed(2)}deg`);
  assert.ok(Math.abs(drawn - clicked) < 0.75,
    `the ${name} house corner leans ${(drawn - clicked).toFixed(2)}deg off the clicked one -- the structure will lean`);
}
console.log("plumb: the drawn house corners follow the clicked ones");
