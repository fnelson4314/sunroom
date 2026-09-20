// WALL C IS THE MIRROR OF WALL A — its panels run the other way round.
//   node tests/test_wall_c_order.js
//
// Both side walls are DRAWN running house -> front in their own local +x (wall
// A is rot.y=-PI/2; wall C is rot.y=PI/2 with scale.x=-1, and the flip cancels
// the rotation), so unit 1 sat at the house on BOTH. The rep configures a wall
// the way they walk up to it, and the two sides are approached from opposite
// sides of the room: facing A from outside the house is on your left, facing C
// it is on your right. A door plotted at the far left of wall C therefore came
// out at the house end (user, 2026-09-17).
//
// It is fixed in solveScene, not in scene.html, because doorSpots() walks the
// same units in the same order to place the door in the PROMPT — a flip in the
// page alone would put the drawn door and the described door at opposite ends
// of one wall. This test measures the drawn position from solveScene's own
// output, which is the thing both of them read.
const assert = require("node:assert");

// server.js installs uncaughtException/unhandledRejection handlers AT IMPORT so
// one bad render never kills the renderer. A test inherits them, so a failed
// assert is logged and SWALLOWED and the runner prints PASS. Re-register.
const { solveScene } = require("../server.js");
const pnp = require("../pnp.js");
process.removeAllListeners("uncaughtException");
process.removeAllListeners("unhandledRejection");
process.on("uncaughtException", (e) => {
  console.error(e);
  process.exit(1);
});
process.on("unhandledRejection", (e) => {
  console.error(e);
  process.exit(1);
});

const W = 1280, H = 960, WIDE = 20, DEPTH = 12, HGT = 8, FOVY = 50;

// A synthetic 6-point capture, same order camera.tsx stores: 4 house corners
// (top-left, top-right, bottom-right, bottom-left) then the two ground flags.
const nrm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const crs = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const EYE = [WIDE / 2 - 20, 5.5, DEPTH + 20];
const CENTER = [WIDE / 2, HGT / 2, DEPTH / 2];
const zc = nrm(EYE.map((v, i) => v - CENTER[i]));
const xc = nrm(crs([0, 1, 0], zc));
const yc = crs(zc, xc);
const Rc = [
  [xc[0], yc[0], zc[0]],
  [xc[1], yc[1], zc[1]],
  [xc[2], yc[2], zc[2]],
];
const PTS = [
  [0, HGT, 0], [WIDE, HGT, 0], [WIDE, 0, 0], [0, 0, 0],
  [WIDE, 0, DEPTH], [0, 0, DEPTH],
].map((p) => {
  const [u, v, front] = pnp.projectPoint(EYE, Rc, FOVY, W / H, W, H, p);
  assert.ok(front > 0, "synthetic point landed behind the camera");
  return [u / W, v / H];
});

// Wall C's DOOR is unit 1 — the far LEFT of the 2D builder. Wall A carries the
// same layout, and it is the control: it was already right.
const wall = (id, widthFt, doorFirst) => ({
  id,
  widthIn: String(widthFt * 12),
  heightIn: String(HGT * 12),
  panelTypes: doorFirst
    ? ["door", "fixed_glass", "fixed_glass"]
    : ["fixed_glass", "fixed_glass", "fixed_glass"],
  unitWidths: [widthFt * 4, widthFt * 4, widthFt * 4].map(String),
  unitDoorStyles: ["sliding", "sliding", "sliding"],
});

const body = (walls) => ({
  photoBase64: null,
  photoW: W,
  photoH: H,
  pts: PTS,
  threeWall: true,
  wallCombo: "ABC",
  wallData: JSON.stringify(walls),
  wallSystem: "4_inch",
  wallColor: "white",
  roofStyle: "studio",
  mountHeight: String((HGT + 2) * 12),
  includeGableWings: true,
  repaintMode: "gpt",
});

/** Where a unit's centre sits along its side wall, 0 = the HOUSE, 1 = the front
 *  corner. Exactly doorSpots()' `along(slot, t)` for a side wall. */
const doorT = (w) => {
  const total = w.units.reduce((s, u) => s + u.width_in, 0);
  let acc = 0;
  for (const u of w.units) {
    if (String(u.panel_type) === "door") return (acc + u.width_in / 2) / total;
    acc += u.width_in;
  }
  return null;
};

(async () => {
  const scene = await solveScene(body([
    wall("A", DEPTH, true), wall("B", WIDE, false), wall("C", DEPTH, true),
  ]));
  // solveScene hands back both the page payload and the spec it built it from;
  // payload.walls IS spec.walls, the same array doorSpots() then walks.
  const byId = (id) => scene.payload.walls.find((w) => w.wall_id === id);

  const a = doorT(byId("A")), c = doorT(byId("C"));
  assert.ok(a !== null && c !== null, "both side walls must carry their door");

  // The control. Wall A was always correct: far left of the builder = the HOUSE
  // end. If this moves, the fix has been applied to the wrong wall.
  assert.ok(a < 0.34, `wall A's door must stay at the HOUSE end, got t=${a.toFixed(3)}`);

  // The bug. Far left of the builder is the FRONT corner on wall C, because
  // that is the end you have on your left when you face it from outside.
  assert.ok(c > 0.66, `wall C's door must be at the FRONT corner, got t=${c.toFixed(3)}`);

  // Mirror images, not copies: the two doors must sit at opposite ends.
  assert.ok(
    Math.abs(a + c - 1) < 0.02,
    `A and C must mirror each other: t=${a.toFixed(3)} vs ${c.toFixed(3)}`,
  );

  // The FRONT wall is untouched. Only the far-side slot reads backwards.
  const b = byId("B");
  assert.strictEqual(b.units.length, 3, "wall B keeps its units");

  // ...and only on a 3-wall room. In the 2-wall BC pair wall C is the FRONT
  // wall (cSpec), a different slot with a different transform, and it has
  // always been correct — structural, because a BC capture is 5 points in a
  // different world frame and would be testing the solver, not this rule.
  const src = require("node:fs").readFileSync(
    require("node:path").join(__dirname, "..", "server.js"), "utf8",
  );
  assert.ok(
    /if \(combo === "ABC"\) \{[\s\S]{0,300}?wall_id === "C"[\s\S]{0,200}?units\.reverse\(\)/.test(src),
    "the reversal must stay gated on combo ABC — the BC pair draws wall C as the FRONT wall",
  );

  console.log(
    `wall C order: A's door t=${a.toFixed(3)} (house), C's door t=${c.toFixed(3)} (front) — mirrored`,
  );
})();
