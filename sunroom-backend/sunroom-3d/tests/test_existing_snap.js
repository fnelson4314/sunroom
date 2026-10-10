// EXISTING BAYS ARE DRAWN ON THE REP'S KEEP TRACE (user, 2026-09-29).
//
//   node tests/test_existing_snap.js
//
// The rep types every unit width (the price); the renderer moves the existing
// bay onto the stone he traced so the photo pasted back inside the trace never
// covers a neighbouring unit's jamb post. Session 50ed8f3e shipped with the
// trace sitting over both posts of a 36/60/36 wall.
//
// The traces here are made by PROJECTING known world points through a known
// camera, so the expected extent along the wall is exact, not eyeballed.
const assert = require("node:assert");
// server.js installs uncaughtException handlers at import, which would swallow
// a failed assert and exit 0 -- see CLAUDE.md. Re-register one that fails.
const { snapExistingToKeep } = require("../server.js");
process.removeAllListeners("uncaughtException");
process.removeAllListeners("unhandledRejection");
process.on("uncaughtException", (e) => { console.error(e); process.exit(1); });
const { projectPoint } = require("../pnp.js");

const W = 1280, H = 960;
// A camera out front and to the left, looking at the room's front-left corner.
const cam = {
  position: { x: -14, y: 5, z: 30 },
  target: { x: 4, y: 4, z: 6 },
  up: { x: 0, y: 1, z: 0 },
  fovY: 50,
};
const dims = { wallW_B: 11, wallW_C: 29 }; // side-wall depth, front width (ft)

// Rebuild the camera basis the way server.js does, to project the trace.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const nrm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const eye = [cam.position.x, cam.position.y, cam.position.z];
const zc = nrm(sub(eye, [cam.target.x, cam.target.y, cam.target.z]));
const xc = nrm(crs([0, 1, 0], zc));
const yc = crs(zc, xc);
const Rc = [[xc[0], yc[0], zc[0]], [xc[1], yc[1], zc[1]], [xc[2], yc[2], zc[2]]];
const toPhoto = (w) => {
  const [u, v] = projectPoint(eye, Rc, cam.fovY, W / H, W, H, w);
  return [u / W, v / H];
};
// A stone column on wall A (plane x = 0) from z0 to z1 feet, floor to 9ft.
const traceOnA = (z0, z1) =>
  [[0, 0, z0], [0, 0, z1], [0, 9, z1], [0, 9, z0]].map(toPhoto);

const wallA = (types, widths) => ({
  wall_id: "A",
  width_in: 132,
  frame_width_in: 4,
  units: types.map((panel_type, i) => ({ panel_type, width_in: widths[i] })),
});
const widths = (w) => w.units.map((u) => +u.width_in.toFixed(3));

// ── the reported case: 36 / 60 existing / 36, stone from 4ft to 6.5ft ────────
{
  const w = wallA(["fixed_tk", "existing", "fixed_tk"], [36, 60, 36]);
  const moved = snapExistingToKeep([w], "ABC", dims, cam, [traceOnA(4, 6.5)], W, H);
  assert.deepStrictEqual(moved, ["A"]);
  const [a, gap, b] = widths(w);
  // Stone spans 48in..78in along the wall; the bay grows one frame each side.
  assert.ok(Math.abs(gap - (30 + 8)) < 0.01, `bay should be 38in, got ${gap}`);
  // Units start at the wall's own x = 0 (unitLayoutFt), so the left unit
  // ends where the bay begins: 48in less one frame = 44in.
  assert.ok(Math.abs(a - 44) < 0.01, `left unit should end at 44in, got ${a}`);
  assert.ok(Math.abs(a + gap + b - 132) < 0.01, "the row keeps its total length");
}

// ── proportions the rep typed survive on each side ───────────────────────────
{
  const w = wallA(["fixed_tk", "oper_tk", "existing", "fixed_tk"], [20, 40, 36, 36]);
  snapExistingToKeep([w], "ABC", dims, cam, [traceOnA(6, 8)], W, H);
  const [a, b] = widths(w);
  assert.ok(Math.abs(b / a - 2) < 1e-3, `left pair should keep 1:2, got ${a}:${b}`);
}

// ── an existing bay at the END of the wall reaches the end, no hole ──────────
{
  const w = wallA(["fixed_tk", "fixed_tk", "existing"], [50, 50, 32]);
  snapExistingToKeep([w], "ABC", dims, cam, [traceOnA(9, 10.2)], W, H);
  const out = widths(w);
  assert.ok(Math.abs(out.reduce((s, x) => s + x, 0) - 132) < 0.01, "row must still reach the wall end");
}

// ── fails soft: each of these leaves the wall exactly as typed ───────────────
const untouched = (types, ws, keep, why) => {
  const w = wallA(types, ws);
  const moved = snapExistingToKeep([w], "ABC", dims, cam, keep, W, H);
  assert.deepStrictEqual(moved, [], why);
  assert.deepStrictEqual(widths(w), ws, why);
};
untouched(["fixed_tk", "existing", "fixed_tk"], [36, 60, 36], [], "no trace");
untouched(["fixed_tk", "fixed_tk"], [66, 66], [traceOnA(4, 6)], "no existing unit");
// A trace that would squeeze the left unit under a foot.
untouched(["fixed_tk", "existing", "fixed_tk"], [36, 60, 36], [traceOnA(0.3, 3)], "neighbour under 12in");
// A wall whose frames the rep typed is drawn as typed, never re-flowed.
{
  const w = wallA(["fixed_tk", "existing", "fixed_tk"], [36, 60, 36]);
  w.frame_widths_in = [2, 0, 0, 2];
  assert.deepStrictEqual(snapExistingToKeep([w], "ABC", dims, cam, [traceOnA(4, 6.5)], W, H), [], "typed frames");
}

console.log("existing snap: the bay lands on the trace, neighbours keep their proportions, and anything odd is left as typed");
process.exit(0);
