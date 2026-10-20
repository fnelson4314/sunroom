// SIDE WALLS OF DIFFERENT LENGTHS: THE HOUSE WALL JOGS (user, 2026-10-20).
//   node tests/test_uneven_sides.js
//
// When A and C differ, the front wall stays parallel to the house with square
// front corners, and the SHORTER side starts where the house sticks out
// further. Until this, server.js stretched both sides to the deeper run, so on
// 5d4f7c79 a 29in wall A was drawn 65in deep and its 8in keep bay at the AB
// corner came out ~18in -- "a random big gap" in the 3D view.
//
// This drives the REAL solveScene on a synthetic capture of a jogged house
// (wall A's house corners plotted 4ft out from the house plane) and checks
// three things: each side keeps its own length, its units keep their inches
// (scaled only by auto-fit, never stretched to the other side), and the camera
// solve actually USES the jog -- a solve that still assumed a flat house would
// miss the clicks it was given.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { solveScene } = require("../server.js");
const pnp = require("../pnp.js");
// server.js swallows uncaught errors at import; a failed assert must fail.
process.removeAllListeners("uncaughtException");
process.removeAllListeners("unhandledRejection");
process.on("uncaughtException", (e) => { console.error(e); process.exit(1); });
process.on("unhandledRejection", (e) => { console.error(e); process.exit(1); });

const W = 1280, H = 960, WIDE = 20, DEPTH = 12, A_LEN = 8, HGT = 8, FOVY = 50;
const JOG = DEPTH - A_LEN; // wall A's house end sits this far out from z=0

const nrm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const EYE = [WIDE / 2 - 8, 5.5, DEPTH + 22];
const CENTER = [WIDE / 2, HGT / 2, DEPTH / 2];
const zc = nrm(EYE.map((v, i) => v - CENTER[i]));
const xc = nrm(crs([0, 1, 0], zc));
const yc = crs(zc, xc);
const Rc = [[xc[0], yc[0], zc[0]], [xc[1], yc[1], zc[1]], [xc[2], yc[2], zc[2]]];
// Same order camera.tsx stores: house TL, TR, BR, BL, then the BC and AB flags.
// The LEFT (wall A) house points are out on the bump-out, at z = JOG.
const PTS = [
  [0, HGT, JOG], [WIDE, HGT, 0], [WIDE, 0, 0], [0, 0, JOG],
  [WIDE, 0, DEPTH], [0, 0, DEPTH],
].map((p) => {
  const [u, v] = pnp.projectPoint(EYE, Rc, FOVY, W / H, W, H, p);
  return [u / W, v / H];
});

const wall = (id, widthFt, widths, types) => ({
  id,
  widthIn: String(widthFt * 12),
  heightIn: String(HGT * 12),
  panelTypes: types,
  unitWidths: widths.map(String),
  unitDoorStyles: types.map(() => "sliding"),
});

(async () => {
  const scene = await solveScene({
    photoBase64: null, photoW: W, photoH: H, pts: PTS,
    threeWall: true, wallCombo: "ABC",
    wallData: JSON.stringify([
      // Wall A: an 8in existing bay at its FRONT (AB) end, like 5d4f7c79.
      wall("A", A_LEN, [A_LEN * 12 - 8, 8], ["fixed_glass", "existing"]),
      wall("B", WIDE, [80, 80, 80], ["fixed_glass", "fixed_glass", "fixed_glass"]),
      wall("C", DEPTH, [72, 72], ["fixed_glass", "fixed_glass"]),
    ]),
    wallSystem: "4_inch", wallColor: "white", roofStyle: "studio",
    mountHeight: String((HGT + 2) * 12), includeGableWings: true, repaintMode: "gpt",
  });
  const byId = (id) => scene.payload.walls.find((w) => w.wall_id === id);
  const a = byId("A"), c = byId("C");

  // 1. Each side keeps its OWN length (in proportion, if auto-fit scaled the
  //    depth): A is 8/12 of C, not stretched to match it.
  const ratio = a.width_in / c.width_in;
  assert.ok(Math.abs(ratio - A_LEN / DEPTH) < 0.01, `A/C must stay ${A_LEN}/${DEPTH}, got ${ratio.toFixed(3)}`);
  assert.ok(Math.abs(c.width_in - scene.dims.wallW_B * 12) < 0.5, "the deeper side IS the room's depth");

  // 2. The keep bay keeps its inches (the reported gap): 8in, times only the
  //    auto-fit factor C's own length moved by.
  const fit = c.width_in / (DEPTH * 12);
  const bay = a.units.find((u) => u.panel_type === "existing");
  assert.ok(Math.abs(bay.width_in - 8 * fit) < 0.5, `keep bay must stay ~8in, got ${bay.width_in.toFixed(1)}`);

  // 3. The solve used the jog. With the house treated as flat, A's two house
  //    clicks are 4ft off and the error is tens of px; with it, near zero.
  assert.ok(scene.camParams.meanReprojErr < 2, `solve must fit the jogged house: ${scene.camParams.meanReprojErr.toFixed(2)}px`);
  const flat = pnp.solveCameraThreeWallAutoHeight(PTS, { wallW_B: DEPTH, wallW_C: WIDE, wallH: HGT }, W, H);
  assert.ok(flat.meanReprojErr > scene.camParams.meanReprojErr + 3, "a flat-house solve must miss these clicks (else this test proves nothing)");

  // 4. scene.html sets each side wall back by its jog, off its own length.
  const src = fs.readFileSync(path.resolve(__dirname, "..", "scene.html"), "utf8");
  assert.ok(/wallB\.position\.set\(0, 0, jogFt\(bSpec\)\)/.test(src), "wall A is placed at its jog");
  assert.ok(/wallD\.position\.set\(wallW_C, 0, jogFt\(dSpec\)\)/.test(src), "wall C is placed at its jog");

  console.log(
    `uneven sides: A ${a.width_in.toFixed(0)}in, C ${c.width_in.toFixed(0)}in (house jogs), ` +
      `keep bay ${bay.width_in.toFixed(1)}in, solve ${scene.camParams.meanReprojErr.toFixed(2)}px vs flat ${flat.meanReprojErr.toFixed(1)}px`,
  );
})();
