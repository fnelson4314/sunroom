// AR capture (utils/arCapture.ts): the room the rep places in AR, projected
// through the camera ARKit reports at the shutter, must come out as the same
// capture the camera screen writes by hand, and the renderer's own solver
// (sunroom-3d/pnp.js) must find a camera that puts every corner back where
// AR put it. A device can't run here, so the device is simulated: a camera in
// ARKit's conventions (metres, y up, a landscape sensor and the photo turned
// upright for the way the device was held), looking at a known room.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const load = (src) => {
  const mod = { exports: {} };
  new Function("module", "exports",
    ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
  )(mod, mod.exports);
  return mod.exports;
};
const A = load(read("utils/arCapture.ts"));
const pnp = createRequire(import.meta.url)("../../sunroom-backend/sunroom-3d/pnp.js");
const quiet = (fn) => {
  const log = console.log;
  console.log = () => {};
  try { return fn(); } finally { console.log = log; }
};

const FT = 0.3048;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const n = Math.hypot(...a); return a.map((v) => v / n); };
const neg = (a) => a.map((v) => -v);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ── A simulated ARKit camera ────────────────────────────────────────────────
// The sensor is landscape (Ws x Hs). `orientation` is how the device was held,
// as the photo's turn: up = landscape right, right = portrait, down =
// landscape left, left = portrait upside down. The test builds the camera from
// what the rep SEES (right, up, back of the upright view) and derives ARKit's
// sensor axes from it, then checks projectToPhoto against a plain pinhole on
// the upright photo.
const Ws = 1920, Hs = 1440, F = 1480;
function arCamera({ eye, target, roll = 0, orientation = "up"  }) {
  const back = nrm(sub(eye, target));
  let right = nrm(crs([0, 1, 0], back));
  let up = crs(back, right);
  if (roll) {
    const c = Math.cos(roll), s = Math.sin(roll);
    [right, up] = [right.map((v, i) => v * c + up[i] * s), up.map((v, i) => up[i] * c - right[i] * s)];
  }
  // Sensor axes (ARKit camera x, y, z) from the upright view's axes.
  let xs, ys;
  if (orientation === "up") { xs = right; ys = up; }
  else if (orientation === "right") { xs = neg(up); ys = right; }
  else if (orientation === "down") { xs = neg(right); ys = neg(up); }
  else { xs = up; ys = neg(right); }
  const zs = back;
  assert.ok(Math.abs(dot(crs(xs, ys), zs) - 1) < 1e-9, "sensor axes are right-handed");
  const transform = [...xs, 0, ...ys, 0, ...zs, 0, ...eye, 1];
  const portrait = orientation === "right" || orientation === "left";
  const width = portrait ? Hs : Ws;
  const height = portrait ? Ws : Hs;
  const info = { transform, fx: F, fy: F, cx: Ws / 2, cy: Hs / 2, sensorWidth: Ws, sensorHeight: Hs, orientation, width, height };
  // The upright photo's own pinhole: what the rep would see.
  const upright = (P) => {
    const d = sub(P, eye);
    const z = -dot(d, back);
    return { x: width / 2 + (F * dot(d, right)) / z, y: height / 2 - (F * dot(d, up)) / z };
  };
  return { info, upright, width, height };
}
const close = (a, b, tol, what) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < tol, `${what}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);

// ── projectToPhoto turns the sensor image the same way the photo was turned ──
for (const orientation of ["up", "right", "down", "left"]) {
  const cam = arCamera({ eye: [1, 1.6, 6], target: [2, 0.5, 0], roll: 0.03, orientation });
  for (const P of [[0, 0, 0], [3, 2.4, 0], [-1, 0, 2], [4, 0.3, -1]]) {
    close(A.projectToPhoto(cam.info, P), cam.upright(P), 1e-6, `${orientation} ${P}`);
  }
  assert.equal(A.projectToPhoto(cam.info, [1, 1.6, 9]), null, "behind the lens is null");
}

// ── Aiming: the ray meets the ground plane the first end set ─────────────────
{
  const hit = A.rayToGround([0, 1.5, 0], nrm([0.2, -1, -1]), -0.1);
  assert.ok(Math.abs(hit[1] + 0.1) < 1e-12);
  assert.equal(A.rayToGround([0, 1.5, 0], [0, 0.1, -1], 0), null, "a ray at the sky meets no ground");
}

// ARKit's world is wherever the session started: put the house at an angle in
// it, on ground a little below the device's start.
const yaw = 0.7, G = -1.35;
const house = (x, z) => [Math.cos(yaw) * x + Math.sin(yaw) * z, G, -Math.sin(yaw) * x + Math.cos(yaw) * z];

// ── Three walls on a flat wall ───────────────────────────────────────────────
{
  const W = 16, D = 12, H = 8.5;
  const L = house(0, 0), R = house(W * FT, 0);
  const yard = house(8 * FT, 34 * FT);
  // Tapped right end first: the room must still come out left-to-right.
  const room0 = A.arRoomFromEnds("flat", R, L, [yard[0], 0, yard[2]], { W: 14, D, H });
  assert.ok(room0, "two ends make a room");
  assert.ok(Math.abs(room0.W - W) < 1 / 48, `the ends measure the width (${room0.W})`);
  assert.ok(Math.hypot(...sub(room0.ends[0], L)) < 1e-9, "the left end is the left one, whichever was tapped first");
  // Aiming at where the front wall will stand sets the depth (rounded to
  // half an inch), from a rough depth that was wrong.
  const front = A.withFrontAt({ ...room0, D: 6 }, house(3 * FT, 10.25 * FT));
  assert.ok(Math.abs(front.D - 10.25) < 1e-9, `aiming at the front wall sets the depth (${front.D})`);
  assert.equal(A.withFrontAt(room0, house(3 * FT, -5 * FT)).D, 3, "an aim behind the house keeps a 3 ft room");
  // An end set again: the width follows, the side and depth stay.
  const wider = A.withEndAt({ ...room0, D }, 1, house((W + 2) * FT, 0));
  assert.ok(Math.abs(wider.W - (W + 2)) < 1 / 48 && wider.D === D && wider.out.every((v, i) => Math.abs(v - room0.out[i]) < 1e-9), "an end set again widens the room on the same side");
  assert.equal(A.withEndAt(room0, 1, house(-3 * FT, 0)), null, "an end moved past the other is no room");
  // The ground point: the plane found right there first; else the main
  // ground's level, NOT the first plane stretched to infinity (a table top).
  const eye = house(4 * FT, 30 * FT); eye[1] = G + 1.5;
  const target = house(4 * FT, 0);
  const dir = sub(target, eye); const n = Math.hypot(...dir); const d1 = dir.map((v) => v / n);
  const onGround = A.groundPoint({ origin: eye, direction: d1, hit: [0, G + 0.7, 0] }, G);
  assert.ok(Math.hypot(...sub(onGround, target)) < 1e-9, "the ray meets the main ground, not a table top's plane");
  assert.deepEqual(A.groundPoint({ origin: eye, direction: d1, localHit: [1, 2, 3] }, G), [1, 2, 3], "a hit on the plane found there wins");
  const reach = A.aimReach(eye, target);
  assert.ok(Math.abs(reach.feet - 30) < 1e-6 && reach.steep > 0 && reach.steep < 15, "30 ft away, looking down shallowly");
  const room = { ...room0, W, H };
  const truth = [[0, H, 0], [W, H, 0], [W, 0, 0], [0, 0, 0], [W, 0, D], [0, 0, D]]
    .map(([x, y, z]) => { const p = house(x * FT, z * FT); return [p[0], G + y * FT, p[2]]; });
  room.ends = [L, R];
  A.roomCornersFt(room).forEach((c, i) => {
    const w = A.roomToWorld(room, c);
    assert.ok(Math.hypot(...sub(w, truth[i])) < 1e-9, `flat corner ${i} lands on the room`);
  });

  for (const [name, spec] of [
    ["landscape, square on", { eye: house(8 * FT, 34 * FT).map((v, i) => (i === 1 ? G + 5.2 * FT : v)), orientation: "up" }],
    ["portrait, off to the right", { eye: house(24 * FT, 30 * FT).map((v, i) => (i === 1 ? G + 5.6 * FT : v)), orientation: "right", roll: 0.02 }],
    ["landscape left, off to the left", { eye: house(-6 * FT, 28 * FT).map((v, i) => (i === 1 ? G + 5 * FT : v)), orientation: "down", roll: -0.03 }],
  ]) {
    const cam = arCamera({ ...spec, target: house(8 * FT, 4 * FT).map((v, i) => (i === 1 ? G + 4 * FT : v)) });
    const out = A.arCapture(room, cam.info);
    assert.ok(!out.issue, `${name}: ${out.issue}`);
    const pts = out.wallCorners._6pt;
    assert.equal(pts.length, 6, `${name}: six points`);
    pts.forEach((p, i) => close({ x: p[0] * cam.width, y: p[1] * cam.height }, cam.upright(truth[i]), 1e-6, `${name} point ${i}`));
    assert.deepEqual(out.dims, { kind: "flat", W, D, H });
    // The renderer's solve, from the points alone, at the measured size.
    const sol = quiet(() => pnp.solveCameraThreeWall(pts, { wallW_B: D, wallW_C: W, wallH: H }, cam.width, cam.height));
    assert.ok(quiet(() => pnp.reprojectionError(sol)) < 1.5, `${name}: the renderer's camera reprojects within 1.5px`);
  }
}

// ── Two walls in a corner ────────────────────────────────────────────────────
{
  const W = 14, D = 10, H = 8;
  // pnp's frame: left house corner at the origin, the left wall out along z,
  // the right wall along x to the right house corner.
  const P = (x, y, z) => { const p = house(x * FT, z * FT); return [p[0], G + y * FT, p[2]]; };
  const Lc = P(0, 0, 0), Rc = P(W, 0, D);
  const yard = P(4, 0, 34);
  const room0 = A.arRoomFromEnds("corner", Lc, Rc, yard, { W: 12, D: 12, H });
  const room = A.withCornerDepth(room0, D);
  assert.ok(Math.abs(room.W - W) < 1e-9 && Math.abs(room.D - D) < 1e-9, "the left wall sets the right one, meeting square");
  // The corner goes EXACTLY where it is aimed, whatever rough size was typed.
  const near = (p, q, tol = 1e-9) => Math.hypot(p[0] - q[0], p[2] - q[2]) < tol;
  const squareAt = (r) => {
    const c = A.cornerWorld(r);
    const a = sub(r.ends[0], c), b = sub(r.ends[1], c);
    return Math.abs(a[0] * b[0] + a[2] * b[2]) < 1e-9;
  };
  const exact = A.cornerRoomThrough(room0, P(0, 0, D));
  assert.ok(Math.abs(exact.W - W) < 1e-9 && Math.abs(exact.D - D) < 1e-9, "aiming at the corner sets both walls");
  assert.ok(near(exact.ends[0], Lc) && near(exact.ends[1], Rc) && near(A.cornerWorld(exact), P(0, 0, D)), "true ends and corner are kept as they are");
  // The user's case (2026-12-10): ends a little off, so the true corner is
  // OFF the circle through them. It still goes exactly where aimed, the walls
  // still meet square, and the ends move only a little.
  const offEnds = A.arRoomFromEnds("corner", P(0.6, 0, -0.4), P(W - 0.5, 0, D + 0.7), yard, { W: 12, D: 12, H });
  const offCorner = P(0, 0, D);
  assert.ok(Math.abs(A.groundFeet(offEnds.ends[0], offCorner) ** 2 + A.groundFeet(offEnds.ends[1], offCorner) ** 2 - A.cornerSpan(offEnds) ** 2) > 1, "(the corner really is off the old circle)");
  const fixed = A.cornerRoomThrough(offEnds, offCorner);
  assert.ok(near(A.cornerWorld(fixed), offCorner), "the corner is exactly where it was aimed");
  assert.ok(squareAt(fixed), "the walls meet square at it");
  assert.ok(A.groundFeet(fixed.ends[0], offEnds.ends[0]) < 1 && A.groundFeet(fixed.ends[1], offEnds.ends[1]) < 1, "each end moves under a foot");
  // Which side is the yard comes from the corner, not from where the rep
  // stood: standing inside the room (out pointing at the house) changes nothing.
  const flipped = { ...room0, ends: [room0.ends[1], room0.ends[0]], out: room0.out.map((v) => -v) };
  const same = A.cornerRoomThrough(flipped, P(0, 0, D));
  assert.ok(near(same.ends[0], Lc) && near(same.ends[1], Rc) && near(A.cornerWorld(same), P(0, 0, D)), "the room doesn't flip when the rep stood inside it");
  assert.equal(A.cornerRoomThrough(room0, P(0.1, 0, 0.1)), null, "a corner on top of an end is no room");
  // Setting an end again keeps the corner.
  const moved = A.withEndAt(exact, 1, P(W + 1, 0, D));
  assert.ok(near(A.cornerWorld(moved), P(0, 0, D)) && Math.abs(moved.W - (W + 1)) < 1e-9 && squareAt(moved), "a corner room's end set again keeps its corner");
  assert.deepEqual(A.roomPins(exact).length, 3, "a corner room shows three pins");

  // Aiming the corner (user, 2026-12-10: "the 2 points don't stay in place
  // ... it spins the room all around"). The ends are held where they were
  // set: aimed anywhere at all, neither gives more than CORNER_GIVE, the room
  // stays on its side of them and the walls meet square.
  const give = A.CORNER_GIVE / FT + 1e-6;
  const heldEnds = (r, base) => A.groundFeet(r.ends[0], base.ends[0]) <= give && A.groundFeet(r.ends[1], base.ends[1]) <= give;
  for (const base of [room0, offEnds]) {
    for (let x = -12; x <= W + 12; x += 1.5) {
      for (let z = -12; z <= D + 14; z += 1.5) {
        const r = A.cornerRoomAimed(base, P(x, 0, z), 1);
        assert.ok(r && r.kind === "corner", `a room for an aim at (${x}, ${z})`);
        assert.ok(heldEnds(r, base), `the ends stay put for an aim at (${x}, ${z})`);
        assert.ok(dot(r.out, base.out) > 0.9, `the room doesn't turn round for an aim at (${x}, ${z})`);
        assert.ok(squareAt(r), `square for an aim at (${x}, ${z})`);
        assert.ok(r.D >= 1.4 && r.W >= 1.4, `each wall well over a foot for an aim at (${x}, ${z})`);
      }
    }
  }
  // Right on the curve, or a little off it because a tap was a little off,
  // the corner still goes exactly where it is aimed.
  const onCurve = A.cornerRoomAimed(room0, P(0, 0, D), 1);
  assert.ok(near(A.cornerWorld(onCurve), P(0, 0, D)) && near(onCurve.ends[0], Lc) && near(onCurve.ends[1], Rc), "on the curve: the corner there, the ends exactly put");
  const offAimed = A.cornerRoomAimed(offEnds, offCorner, 1);
  assert.ok(near(A.cornerWorld(offAimed), offCorner), "ends a little off: the corner still exactly where aimed");
  // Far off the curve it stops as near the aim as the ends allow.
  const far = A.cornerRoomAimed(room0, P(-6, 0, D + 6), 1);
  assert.ok(A.groundFeet(A.cornerWorld(far), P(-6, 0, D + 6)) > 3, "far off: the corner doesn't follow the aim out");
  assert.ok(near(far.ends[0], Lc, 1e-6) && near(far.ends[1], Rc, 1e-6) && squareAt(far), "far off: the ends exactly where they were set");
  // Swept slowly across the yard, over the line between the ends and past
  // them, the corner moves smoothly: no jumps, no swing round.
  let prev = null;
  for (let t = 0; t <= 1; t += 0.002) {
    const aim = P(-10 + 34 * t, 0, -4 + 22 * Math.sin(t * 7));
    const r = A.cornerRoomAimed(room0, aim, 1);
    const c = A.cornerWorld(r);
    if (prev) assert.ok(Math.hypot(c[0] - prev[0], c[2] - prev[2]) < 0.35, `the corner jumps at t=${t.toFixed(3)}`);
    prev = c;
  }
  // Which side the corner goes: held while the aim crosses the line between
  // the ends by a little, turned once it is well over (the rep stood inside).
  const across = (f) => P(W / 2 + f * D, 0, D / 2 - f * W); // f > 0: over the line toward the house
  assert.equal(A.cornerSide(room0, P(0, 0, D), 1), 1, "aimed in the yard: the yard side");
  assert.equal(A.cornerSide(room0, across(0.08), 1), 1, "a little over the line: the side is held");
  assert.equal(A.cornerSide(room0, across(0.3), 1), -1, "well over the line: the other side");
  assert.equal(A.cornerSide(room0, across(-0.08), -1), -1, "and held there coming back a little");
  const inside = A.cornerRoomAimed(flipped, P(0, 0, D), A.cornerSide(flipped, P(0, 0, D), 1));
  assert.ok(near(A.cornerWorld(inside), P(0, 0, D)) && squareAt(inside), "stood inside: the first aim in the yard puts it right");
  // The dashed curve is the half circle through the ends.
  const curve = A.cornerArcShapes(room0, 1)[0];
  const mid = [(Lc[0] + Rc[0]) / 2, (Lc[2] + Rc[2]) / 2];
  const rad = Math.hypot(Rc[0] - Lc[0], Rc[2] - Lc[2]) / 2;
  assert.ok(curve.dashed && curve.points.every((p) => Math.abs(Math.hypot(p[0] - mid[0], p[2] - mid[1]) - rad) < 1e-9), "the curve is the circle through the ends");
  assert.ok(curve.points.every((p) => dot(sub(p, Lc), room0.out) > 0), "on the yard side");
  // Setting an end again: the other end stays put.
  const reEnd = A.withEndAt(exact, 0, P(0.8, 0, 0.5));
  assert.ok(A.groundFeet(reEnd.ends[1], exact.ends[1]) <= give && near(A.cornerWorld(reEnd), P(0, 0, D), 0.5 * FT), "an end set again: the other end stays, the corner stays near");
  assert.equal(A.withEndAt(exact, 0, P(W + 6, 0, D + 4)), null, "an end moved past the other is no room");
  const truth = [P(0, H, 0), P(W, H, D), P(W, 0, D), P(0, 0, 0), P(0, 0, D)];
  A.roomCornersFt(room).forEach((c, i) => {
    assert.ok(Math.hypot(...sub(A.roomToWorld(room, c), truth[i])) < 1e-9, `corner-room corner ${i}`);
  });
  const cam = arCamera({ eye: P(10, 5.4, 32), target: P(5, 3, 3), orientation: "right" });
  const out = A.arCapture(room, cam.info);
  assert.ok(!out.issue, out.issue);
  const pts = out.wallCorners._5pt;
  assert.equal(pts.length, 5);
  pts.forEach((p, i) => close({ x: p[0] * cam.width, y: p[1] * cam.height }, cam.upright(truth[i]), 1e-6, `corner point ${i}`));
  const sol = quiet(() => pnp.solveCamera(pts, { wallW_B: D, wallW_C: W, wallH: H }, cam.width, cam.height));
  assert.ok(quiet(() => pnp.reprojectionError(sol)) < 1.5, "corner: the renderer's camera reprojects within 1.5px");
}

// ── What goes wrong is said, not drawn ───────────────────────────────────────
{
  const W = 16, D = 12, H = 8;
  const L = house(0, 0), R = house(W * FT, 0);
  const room = A.arRoomFromEnds("flat", L, R, house(8 * FT, 30 * FT), { W, D, H });
  // Standing right up against the room: the front corners fall out of frame.
  const cam = arCamera({ eye: house(8 * FT, 6 * FT).map((v, i) => (i === 1 ? G + 5 * FT : v)), target: house(8 * FT, 0).map((v, i) => (i === 1 ? G + 4 * FT : v)) });
  const out = A.arCapture(room, cam.info);
  assert.ok(out.issue, "a room that isn't all in the photo is refused");
  assert.equal(A.arRoomFromEnds("flat", L, L, house(0, 1), { W, D, H }), null, "one spot twice is not two ends");
}

// ── Sizes for Configure ──────────────────────────────────────────────────────
{
  const flat = A.wallSizesFromAr({ kind: "flat", W: 16, D: 12.5, H: 8 }, { roofOnly: false, combo: "BC" });
  assert.deepEqual(flat.walls, [
    { id: "A", widthIn: "150", heightIn: "96" },
    { id: "B", widthIn: "192", heightIn: "96" },
    { id: "C", widthIn: "150", heightIn: "96" },
  ]);
  assert.deepEqual(A.wallSizesFromAr({ kind: "corner", W: 14, D: 10, H: 8 }, { roofOnly: false, combo: "BC" }).walls.map((w) => [w.id, w.widthIn]), [["B", "120"], ["C", "168"]]);
  assert.deepEqual(A.wallSizesFromAr({ kind: "corner", W: 14, D: 10, H: 8 }, { roofOnly: false, combo: "AB" }).walls.map((w) => [w.id, w.widthIn]), [["A", "120"], ["B", "168"]]);
  assert.deepEqual(A.wallSizesFromAr({ kind: "flat", W: 20, D: 10, H: 8 }, { roofOnly: true, combo: null }).roofOnly, { widthIn: "240", depthIn: "120" });
  assert.equal(A.readArDims('{"kind":"flat","W":16,"D":12,"H":8}').W, 16);
  assert.equal(A.readArDims('{"kind":"flat","W":-1,"D":12,"H":8}'), null);
  assert.equal(A.readArDims("nope"), null);
  assert.equal(A.feetLabel(16.5), `16' 6"`);
  assert.equal(A.feetLabel(12), `12'`);
}

// The finished design, drawn on the ends the rep set.
{
  const src = {
    roofStyle: "studio", roofOnlySubStyle: null, numberOfWalls: 3, wallCombo: "BC", wallColor: "bronze",
    defaultKneewallHeightIn: "30", roofOnlyWidthIn: "", roofOnlyDepthIn: "", roofOnlyWallHeightIn: "",
    walls: [
      { id: "A", widthIn: "144", heightIn: "96", units: 3, panelTypes: ["fixed_glass", "fixed_glass", "fixed_glass"] },
      { id: "B", widthIn: "192", heightIn: "96", units: 4, panelTypes: ["fixed_kneewall", "door", "fixed_kneewall", "fixed_kneewall"], unitWidths: ["", "36", "", ""], unitMaterials: [{ kneewall: "solid" }, { kneewall: "solid" }, { kneewall: "solid" }, { kneewall: "solid" }] },
      { id: "C", widthIn: "144", heightIn: "96", units: 3, panelTypes: ["fixed_glass", "fixed_glass", "fixed_glass"] },
    ],
  };
  const d = A.arDesignFrom(src);
  assert.ok(!("issue" in d));
  assert.deepEqual([d.kind, d.W, d.D, d.H, d.frame], ["flat", 16, 12, 8, "#4b3a2b"]);
  const front = d.walls[1].units;
  assert.equal(front[1].kind, "door");
  assert.equal(front[1].kneewallFt, 0);
  assert.equal(front[1].widthFt, 3);
  assert.ok(Math.abs(front[0].widthFt - 13 / 3) < 1e-9, "untyped units share what the typed one leaves");
  assert.equal(front[0].kneewallFt, 2.5);

  const room = A.arRoomFromEnds("flat", [0, 0, 0], [5, 0, 0], [2, 1.5, 6], { W: 16, D: 12, H: 8 });
  const shapes = A.designShapes(room, d);
  const pts = A.shapePoints(shapes);
  assert.ok(shapes.length > 20 && pts.every((p) => p.every(Number.isFinite)));
  // Sized by the design, not the capture: the front wall is 16 ft wide, and
  // the roof over it overhangs the side walls by the 3D view's 0.6 ft.
  const xs = pts.filter((p) => p[1] > 7.9 * FT).map((p) => p[0]);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 17.2 * FT) < 1e-6, "16 ft plus 0.6 ft of overhang each side");
  // It looks like the 3D view: a grey shingle roof (not a white one), a white
  // fascia under its eave, the floor, a shadow on the ground, and panels and
  // roof marked solid so a build that knows can hide what is behind them.
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const fills = shapes.filter((x) => x.kind === "fill");
  assert.ok(fills.some((x) => x.solid && Math.max(...rgb(x.color)) < 0xb0 && Math.max(...rgb(x.color)) - Math.min(...rgb(x.color)) < 0x14), "a grey shingle roof");
  assert.ok(fills.some((x) => x.color === "#000000" && x.points.every((p) => Math.abs(p[1] - 0.02 * FT) < 1e-9)), "a shadow on the ground");
  assert.ok(fills.filter((x) => x.solid).every((x) => x.opacity >= 0.95), "only opaque fills are solid");
  assert.ok(fills.filter((x) => x.opacity < 0.95).every((x) => !x.solid), "glass stays see-through");
  // The studio roof is highest at the house.
  const roofTop = Math.max(...pts.map((p) => p[1]));
  assert.ok(roofTop > 8 * FT && roofTop < 12 * FT);

  const gable = A.designShapes(room, A.arDesignFrom({ ...src, roofStyle: "gable" }));
  assert.ok(Math.max(...A.shapePoints(gable).map((p) => p[1])) > roofTop, "a gable stands taller than a studio roof");

  const cover = A.arDesignFrom({ ...src, roofStyle: "roof_only", roofOnlySubStyle: "studio", roofOnlyWidthIn: "240", roofOnlyDepthIn: "120", roofOnlyWallHeightIn: "108" });
  assert.deepEqual([cover.roofOnly, cover.W, cover.D, cover.H, cover.walls.length], [true, 20, 10, 9, 0]);
  assert.ok(A.designShapes(room, cover).length > 4);

  const corner = A.arDesignFrom({ ...src, numberOfWalls: 2, wallCombo: "BC" });
  assert.deepEqual([corner.kind, corner.D, corner.W, corner.walls.map((w) => w.id).join("")], ["corner", 16, 12, "BC"]);
  const croom = A.arRoomFromEnds("corner", [0, 0, 0], [6, 0, 0], [3, 1.5, 6], { W: 12, D: 16, H: 8 });
  assert.ok(A.shapePoints(A.designShapes(croom, corner)).every((p) => p.every(Number.isFinite)));

  // Under an existing roof: the walls, and no new roof over them.
  const ue = A.arDesignFrom({ ...src, roofStyle: "under_existing" });
  assert.equal(ue.roof, "none");
  const ueTop = Math.max(...A.shapePoints(A.designShapes(room, ue)).map((p) => p[1]));
  assert.ok(Math.abs(ueTop - 8 * FT) < 1e-9, "under an existing roof nothing stands above the walls");
  // A nook: the one wall, B.
  const nook = A.arDesignFrom({ ...src, numberOfWalls: 1 });
  assert.deepEqual([nook.kind, nook.W, nook.H, nook.roof, nook.walls.map((w) => w.id).join("")], ["nook", 16, 8, "none", "B"]);
  assert.equal(A.designShapes(room, nook).filter((x) => x.kind === "fill" && x.opacity < 0.5).length > 0, true);
  // User, 2026-12-10: "2 units of operational windows with transom and knee
  // wall, and it only did the knee wall". Each unit carries all three, and
  // draws them: the transom band and rail, the kneewall, the slider's sash.
  const oper = A.arDesignFrom({
    ...src, numberOfWalls: 1, defaultKneewallHeightIn: "",
    walls: [{ id: "B", widthIn: "120", heightIn: "96", units: 2, panelTypes: ["oper_tk", "oper_tk"],
      unitTransomHeights: ["14", ""], unitKneewallHeights: ["", ""], unitMaterials: [{ kneewall: "solid", transom: "glass" }, { kneewall: "solid", transom: "solid" }], unitSlideDirs: ["left", "right"] }],
  });
  const ou = oper.walls[0].units;
  assert.deepEqual(ou.map((u) => [u.kind, u.slide, u.transomSolid]), [["oper", "left", false], ["oper", "right", true]]);
  assert.ok(Math.abs(ou[0].transomFt - 14 / 12) < 1e-9 && Math.abs(ou[1].transomFt - 8 * 0.18) < 1e-9, "typed transom, else the renderer's default");
  assert.ok(ou.every((u) => Math.abs(u.kneewallFt - 8 * 0.22) < 1e-9), "an untyped kneewall gets the renderer's default");
  const nroom = A.arRoomFromEnds("nook", [0, 0, 0], [10 * FT, 0, 0], [2, 1.5, 6], { W: 10, D: 0, H: 8 });
  const os = A.designShapes(nroom, oper);
  const heights = (pred) => os.filter(pred).flatMap((x) => x.points.map((p) => +(p[1] / FT).toFixed(3)));
  const lines = os.filter((x) => x.kind === "line");
  assert.ok(lines.some((x) => x.points.every((p) => Math.abs(p[1] / FT - (8 - 14 / 12)) < 1e-6)), "unit 1's transom rail at its typed height");
  assert.ok(lines.some((x) => x.points.every((p) => Math.abs(p[1] / FT - 8 * 0.22) < 1e-6)), "the kneewall rail");
  assert.ok(lines.filter((x) => x.points.length === 5).length >= 2, "each slider draws its sash");
  const isGlass = (x) => x.kind === "fill" && !x.solid && (([r, , b]) => b > r + 0x10)([1, 3, 5].map((i) => parseInt(x.color.slice(i, i + 2), 16)));
  assert.ok(heights(isGlass).length > 0, "glass is drawn, not only the kneewall");
  assert.ok(os.filter(isGlass).every((x) => x.opacity >= 0.4), "glass shows over a camera picture");

  // User, 2026-12-10: "I did a gable and it showed like a studio". Two walls
  // keep their gable, its end where the 3D view puts it: over the front wall
  // for A+B (ridge out from the house), over wall B for B+C (ridge along it).
  const top = (sh) => {
    const ps = A.shapePoints(sh);
    const m = Math.max(...ps.map((p) => p[1]));
    return ps.filter((p) => Math.abs(p[1] - m) < 1e-9);
  };
  const ab = A.arDesignFrom({ ...src, numberOfWalls: 2, wallCombo: "AB", roofStyle: "gable", mountHeight: "150" });
  const bcd = A.arDesignFrom({ ...src, numberOfWalls: 2, wallCombo: "BC", roofStyle: "gable", mountHeight: "150" });
  assert.deepEqual([ab.roof, bcd.roof, ab.peakFt, ab.combo, bcd.combo], ["gable", "gable", 12.5, "AB", "BC"]);
  const plain = A.arRoomFromEnds("corner", [0, 0, 0], [20 * FT, 0, 0], [3, 1.5, 6], { W: 16, D: 12, H: 8 });
  const abTop = top(A.designShapes(plain, ab));
  assert.ok(Math.abs(abTop[0][1] / FT - (12.5 + 0.16)) < 1e-6, "the ridge at the mount height (plus the roof panel)");
  // Measured against the room's own x axis (along the house, in the frame
  // the 3D view uses): A+B's ridge runs across it, B+C's along it.
  const xAxis = (d) => {
    const rr = A.designRoom(plain, d);
    const o = A.roomToWorld(rr, [0, 0, 0]), x = A.roomToWorld(rr, [1, 0, 0]);
    return [x[0] - o[0], x[2] - o[2]];
  };
  const ridgeVec = (sh) => {
    let best = [0, 0], bl = 0;
    for (const a of top(sh)) for (const b of top(sh)) {
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (l > bl) { bl = l; best = [b[0] - a[0], b[2] - a[2]]; }
    }
    return best;
  };
  const cosTo = (v, ax) => Math.abs(v[0] * ax[0] + v[1] * ax[1]) / (Math.hypot(...v) * Math.hypot(...ax));
  assert.ok(cosTo(ridgeVec(A.designShapes(plain, ab)), xAxis(ab)) < 1e-6, "A+B: the ridge runs out from the house");
  assert.ok(cosTo(ridgeVec(A.designShapes(plain, bcd)), xAxis(bcd)) > 1 - 1e-6, "B+C: the ridge runs along the house");
  // A studio's peak follows the mount height too.
  const st = A.arDesignFrom({ ...src, mountHeight: "132" });
  assert.ok(Math.abs(Math.max(...A.shapePoints(A.designShapes(room, st)).map((p) => p[1])) / FT - (11 + 0.16)) < 1e-6);
  // No mount height: the 3D view's own pitches (gable 0.42 of the wall, studio
  // 8% of the depth), so the two never disagree about how tall the room is.
  const gTop = Math.max(...A.shapePoints(A.designShapes(room, A.arDesignFrom({ ...src, roofStyle: "gable" }))).map((p) => p[1])) / FT;
  assert.ok(Math.abs(gTop - (8 + 8 * 0.42 + 0.16)) < 1e-6, "default gable rise");
  assert.ok(Math.abs(roofTop / FT - (8 + 12 * 0.08 + 0.16)) < 1e-6, "default studio rise");
  // The gable's panes: Configure's count, on the units' mullions when they match.
  const panes = (n) => {
    const g = A.arDesignFrom({ ...src, roofStyle: "gable", walls: src.walls.map((w) => (w.id === "B" ? { ...w, unitWidths: [], gableGlass: { glassType: "uninsulated", count: n } } : w)) });
    return A.designShapes(room, g).filter((x) => x.kind === "line" && x.points.length === 2 && x.points.some((p) => p[1] > 8.5 * FT) && Math.abs(x.points[0][0] - x.points[1][0]) < 1e-9 && Math.abs(x.points[0][2] - x.points[1][2]) < 1e-9).length;
  };
  assert.equal(panes(2), 1, "two panes: the king post alone");
  assert.equal(panes(4), 3, "four panes on four units: the king post and two more");
  // A gable patio cover stands on posts all round (Configure's post layout):
  // three across the front by default, and down each side by its depth.
  const gc = A.arDesignFrom({ ...src, roofStyle: "roof_only", roofOnlySubStyle: "gable", roofOnlyWidthIn: "240", roofOnlyDepthIn: "144", roofOnlyWallHeightIn: "108" });
  assert.deepEqual([gc.posts, gc.postsSide], [3, 2]);
  const sc = A.arDesignFrom({ ...src, roofStyle: "roof_only", roofOnlySubStyle: "studio", roofOnlyWidthIn: "240", roofOnlyDepthIn: "144", roofOnlyWallHeightIn: "108" });
  assert.deepEqual([sc.posts, sc.postsSide], [4, 0], "a 20 ft studio cover: a post every 8 ft");
  const uprights = (sh) => sh.filter((x) => x.kind === "line" && x.width > 0.1 && Math.abs(x.points[0][1]) < 1e-9 && x.points[1][1] > 8 * FT).length;
  assert.equal(uprights(A.designShapes(room, gc)), 3 + 2 * 2);
  assert.equal(uprights(A.designShapes(room, sc)), 4);
  // A screen room draws mesh, its kneewall where the rep put one.
  const scr = A.arDesignFrom({
    ...src, selectedProductLine: { wall_system: "2_inch" },
    screenRoom: {
      walls: ["A", "B", "C"].map((id) => ({ id, widthIn: "144", heightIn: "96", unitWidths: ["48", "48", "48"], unitTypes: ["screen", id === "B" ? "door" : "screen", "screen"] })),
      kneewall: { enabled: true, heightIn: "24", walls: ["B"] }, transom: { enabled: false, heightIn: "" },
    },
  });
  assert.equal(scr.screen, true);
  assert.deepEqual(scr.walls[1].units.map((u) => [u.kind, u.kneewallFt]), [["screen", 2], ["screen_door", 0], ["screen", 2]]);
  assert.equal(scr.walls[0].units[0].kneewallFt, 0, "no kneewall on a wall the rail is not on");
  assert.ok(A.designShapes(room, scr).some((x) => x.kind === "fill" && x.opacity === 0.5 && Math.max(...[1, 3, 5].map((i) => parseInt(x.color.slice(i, i + 2), 16))) < 0x40), "mesh");
  // A storm door in a screen wall is a glass door.
  const storm = A.arDesignFrom({ ...src, selectedProductLine: { wall_system: "2_inch" }, screenRoom: { ...scr.__src, walls: [{ id: "B", widthIn: "144", heightIn: "96", unitWidths: [], unitTypes: ["screen", "storm"] }], kneewall: { enabled: false, heightIn: "" }, transom: { enabled: false, heightIn: "" } }, numberOfWalls: 1 });
  assert.deepEqual(storm.walls[0].units.map((u) => [u.kind, u.hinged]), [["screen", true], ["door", true]]);
  // A new deck lifts the room onto it.
  const decked = A.arDesignFrom({ ...src, roofStyle: "under_existing" }, 3);
  const dTop = Math.max(...A.shapePoints(A.designShapes(room, decked)).map((p) => p[1]));
  assert.ok(Math.abs(dTop - 11 * FT) < 1e-9, "walls stand on a 3 ft deck");

  // Doors run up to their transom as in the 3D view: no 6'8" door with a thin
  // band of its own under the transom (user, 2026-12-10: "a really thin
  // transom band above the door, and then the regular one above it").
  const railsIn = (shapes, lo, hi) => shapes.filter((x) => x.kind === "line" && x.points.length === 2 && Math.abs(x.points[0][1] - x.points[1][1]) < 1e-9 && x.points[0][1] > lo * FT && x.points[0][1] < hi * FT).length;
  for (const style of ["sliding", "hinged"]) {
    const tall = A.arDesignFrom({
      ...src, numberOfWalls: 1,
      walls: [{ id: "B", widthIn: "144", heightIn: "108", units: 3, panelTypes: ["fixed_glass", "door_t", "fixed_glass"], unitTransomHeights: ["", "12", ""], unitDoorStyles: ["sliding", style, "sliding"] }],
    });
    const ts = A.designShapes(room, tall);
    assert.equal(railsIn(ts, 6.2, 7.75), 0, `${style}: nothing across the door between 6'8" and its transom`);
    assert.equal(railsIn(ts, 7.95, 8.05), 1, `${style}: the transom's one rail, at 8 ft`);
  }
  // Screen rooms: a door is always 7 ft (DOOR_MAX_IN); what is over it is its
  // own auto transom, whatever the room's transom toggle says. On the wall
  // that carries the gable, the room transom is the gable's flat base.
  const screenOf = (heightIn, transom, roofStyle = "studio", gableB = false) => A.arDesignFrom({
    ...src, roofStyle, selectedProductLine: { wall_system: "2_inch" },
    screenRoom: {
      walls: ["A", "B", "C"].map((id) => ({ id, widthIn: "144", heightIn, unitWidths: [], unitTypes: id === "B" ? ["screen", "door", "storm"] : ["screen", "screen"], gableGlass: id === "B" && gableB ? { glassType: "screen" } : null })),
      kneewall: { enabled: false, heightIn: "" }, transom: { enabled: transom > 0, heightIn: String(transom) },
    },
  });
  const overB = (d) => d.walls[1].units.map((u) => +u.transomFt.toFixed(4));
  assert.deepEqual(overB(screenOf("108", 0)), [0, 2, 2], "9 ft walls, transom off: 2 ft over each 7 ft door");
  assert.deepEqual(overB(screenOf("108", 18)), [1.5, 2, 2], "transom on: the band on the screens, the doors still 7 ft");
  assert.deepEqual(overB(screenOf("96", 12)), [1, 1, 1], "8 ft walls: the band and the door's 1 ft line up");
  assert.deepEqual(overB(screenOf("96", 0)), [0, 1, 1]);
  assert.deepEqual(overB(screenOf("84", 0)), [0, 0, 0], "a 7 ft wall: the door is the wall");
  // The gable wall: the transom is the gable's flat base, off the wall's top;
  // the units stop under it, the doors 7 ft with 1 ft of their own above.
  const sg = screenOf("108", 12, "gable", true);
  assert.deepEqual(overB(sg), [0, 1, 1], "gable wall: no band in the screens, the door's own 1 ft");
  assert.deepEqual([sg.walls[0].flatFt, sg.walls[1].flatFt, sg.walls[2].flatFt], [0, 1, 0], "only the gable wall carries it");
  // Drawn five-sided, as scene.html: its rail at the units' top (8 ft) and
  // nothing across the front wall at the eave (9 ft).
  // Segments (of any line, a gable's outline included) running along x.
  const alongX = (shapes, lo, hi) => shapes.filter((x) => x.kind === "line").flatMap((x) => x.points.slice(1).map((p, i) => [x.points[i], p]))
    .filter(([a, b]) => Math.abs(a[1] - b[1]) < 1e-9 && Math.abs(a[2] - b[2]) < 1e-9 && Math.abs(a[0] - b[0]) > 0.5 * FT && a[1] > lo * FT && a[1] < hi * FT).length;
  const sgs = A.designShapes(room, sg);
  assert.equal(alongX(sgs, 8.7, 9.05), 0, "no header or rail across the gable wall at the eave");
  assert.ok(alongX(sgs, 7.95, 8.05) >= 1, "the gable's rail at the units' top");
  assert.ok(alongX(A.designShapes(room, screenOf("108", 0, "gable", true)), 8.7, 9.05) >= 1, "transom off: the eave rail as before");
  for (const [h, t] of [["108", 0], ["108", 18], ["96", 12]]) {
    const ss = A.designShapes(room, screenOf(h, t));
    assert.equal(railsIn(ss, 5.0, 6.95), 0, `${h}"/${t}": no rail between the screen door's mid rail and its 7 ft top`);
  }

  // User, 2026-12-11: tap a door or an operable window in the yard and it
  // opens, as in the 3D view (scene.html markSwing / markSlider).
  {
    const fr = A.arRoomFromEnds("nook", [0, 0, 0], [16 * FT, 0, 0], [8 * FT, 1.5, 30 * FT], { W: 16, D: 0, H: 8 });
    const one = (types, extra = {}) => A.arDesignFrom({
      ...src, numberOfWalls: 1, defaultKneewallHeightIn: "",
      walls: [{ id: "B", widthIn: "192", heightIn: "96", units: types.length, panelTypes: types, ...extra }],
    });
    // Out to the yard, in world terms, for this room.
    const outW = nrm(sub(A.roomToWorld(fr, [8, 0, 1]), A.roomToWorld(fr, [8, 0, 0])));
    const center = (pts) => pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length, a[2] + p[2] / pts.length], [0, 0, 0]);
    const partPts = (shapes, part) => shapes.filter((x) => x.part === part).flatMap((x) => x.points);
    const opened = (d, unitId) => {
      const { shapes, motions } = A.designParts(fr, d);
      const ms = motions.filter((m) => m.unit === unitId);
      const shut = Object.fromEntries(ms.map((m) => [m.part, center(partPts(shapes, m.part))]));
      const open = A.openShapes(shapes, motions, { [unitId]: 1 });
      return { shapes, motions, ms, shut, now: Object.fromEntries(ms.map((m) => [m.part, center(partPts(open, m.part))])) };
    };
    // Hinged doors: entry and French swing in, storm and screen doors out.
    const swingOf = (style, types = ["fixed_glass", "door", "fixed_glass"]) =>
      one(types, { unitWidths: ["", "36", ""], unitDoorStyles: types.map(() => style), unitHandleSides: types.map(() => "left") });
    for (const [style, way] of [["entry", -1], ["storm", 1]]) {
      const { ms, shut, now } = opened(swingOf(style), "0.1");
      assert.equal(ms.length, 1, `${style}: one leaf`);
      assert.equal(ms[0].kind, "swing");
      assert.ok(Math.abs(Math.abs(ms[0].angle) - A.SWING_RAD) < 1e-9);
      const moved = sub(now["0.1"], shut["0.1"]);
      assert.ok(way * dot(moved, outW) > 0.3 * FT, `${style} swings ${way > 0 ? "out" : "in"}`);
      assert.ok(Math.abs(moved[1]) < 1e-9, "on an upright hinge");
    }
    const french = opened(swingOf("french"), "0.1");
    assert.equal(french.ms.length, 2, "a French door: two leaves, one tap");
    for (const m of french.ms) assert.ok(dot(sub(french.now[m.part], french.shut[m.part]), outW) < -0.2 * FT, "both leaves swing in");
    const gap = (o) => Math.abs(dot(sub(o.now["0.1.0"], o.now["0.1.1"]), nrm(sub(A.roomToWorld(fr, [1, 0, 0]), A.roomToWorld(fr, [0, 0, 0])))));
    assert.ok(gap(french) > 2.2 * FT, "the leaves part to the jambs");
    // The hinge stays put: the leaf's hinge-side corners do not move.
    const { shapes: es, motions: em } = A.designParts(fr, swingOf("entry"));
    const piv = em[0].pivot;
    const leafPts = partPts(es, "0.1");
    const nearHinge = leafPts.filter((p) => Math.hypot(p[0] - piv[0], p[2] - piv[2]) < 0.02);
    assert.ok(nearHinge.length > 0 && A.openShapes(es, em, { "0.1": 1 }).filter((x) => x.part === "0.1").flatMap((x) => x.points)
      .filter((p) => Math.hypot(p[0] - piv[0], p[2] - piv[2]) < 0.02).length === nearHinge.length, "the hinge edge stays on the hinge");
    // A slider's leaf and an operable window's sash slide over the fixed half,
    // toward it; the fixed half does not move.
    const sl = opened(swingOf("sliding"), "0.1");
    assert.equal(sl.ms[0].kind, "slide");
    const alongW = (v) => dot(v, nrm(sub(A.roomToWorld(fr, [1, 0, 0]), A.roomToWorld(fr, [0, 0, 0]))));
    assert.ok(Math.abs(-alongW(sub(sl.now["0.1"], sl.shut["0.1"])) / FT - 0.92 * 1.5) < 0.05, "a right-hand leaf slides left, most of a half");
    const op = A.arDesignFrom({ ...src, numberOfWalls: 1, defaultKneewallHeightIn: "", walls: [{ id: "B", widthIn: "120", heightIn: "96", units: 2, panelTypes: ["oper_tk", "oper_tk"], unitSlideDirs: ["left", "right"] }] });
    const { shapes: os2, motions: om } = A.designParts(fr, op);
    assert.deepEqual(om.map((m) => [m.unit, m.kind]), [["0.0", "slide"], ["0.1", "slide"]]);
    const sash = (u) => center(partPts(os2, u));
    const sashOpen = (u) => center(partPts(A.openShapes(os2, om, { [u]: 1 }), u));
    // "left": the sash is the left half and slides right, over the fixed one.
    assert.ok(alongW(sub(sashOpen("0.0"), sash("0.0"))) > 0.8 * 2.5 * FT, "a left sash slides right");
    assert.ok(alongW(sub(sashOpen("0.1"), sash("0.1"))) < -0.8 * 2.5 * FT, "a right sash slides left");
    const fixedPts = os2.filter((x) => !x.part).flatMap((x) => x.points);
    assert.deepEqual(A.openShapes(os2, om, { "0.0": 1, "0.1": 1 }).filter((x) => !x.part).flatMap((x) => x.points), fixedPts, "nothing else moves");
    // Picture windows and walls do not open.
    assert.equal(A.designParts(fr, one(["fixed_glass", "fixed_glass"])).motions.length, 0);
    // A screen room's doors swing out.
    const sc = A.designParts(fr, screenOf("96", 0));
    const scDoors = sc.motions.filter((m) => m.unit.startsWith("1."));
    assert.equal(scDoors.length, 2, "the screen door and the storm door");
    const scShut = Object.fromEntries(scDoors.map((m) => [m.part, center(partPts(sc.shapes, m.part))]));
    // Each screen-room wall's frame: B's out is its own normal.
    for (const m of scDoors) {
      const o = A.openShapes(sc.shapes, sc.motions, { [m.unit]: 1 });
      const mv = sub(center(partPts(o, m.part)), scShut[m.part]);
      const hit = m.hit;
      const n = nrm(crs(sub(hit[1], hit[0]), sub(hit[3], hit[0])));
      const outN = dot(n, sub(A.roomToWorld(fr, [8, 4, 30]), hit[0])) > 0 ? n : neg(n);
      assert.ok(dot(mv, outN) > 0.3 * FT, `screen room door ${m.unit} swings out`);
    }
    // A tap's ray finds the unit it lands on, through glass, and nothing past the ends.
    const eye = A.roomToWorld(fr, [8, 5, 20]);
    const toward = (p) => nrm(sub(A.roomToWorld(fr, p), eye));
    const unitsDesign = one(["oper_tk", "door", "fixed_glass"], { unitWidths: ["60", "36", ""], unitDoorStyles: ["sliding", "entry", "sliding"] });
    const um = A.designParts(fr, unitsDesign).motions;
    assert.equal(A.pickMotion(um, eye, toward([2.5, 4, 0])), "0.0", "the window");
    assert.equal(A.pickMotion(um, eye, toward([6.5, 3, 0])), "0.1", "the door");
    assert.equal(A.pickMotion(um, eye, toward([12, 4, 0])), null, "a picture window");
    assert.equal(A.pickMotion(um, eye, toward([8, 12, 0])), null, "the sky");
    assert.equal(A.pickMotion(um, eye, neg(toward([6.5, 3, 0]))), null, "behind the rep");
    // easeInOutQuad, as scene.html.
    assert.deepEqual([0, 0.25, 0.5, 1].map((t) => +A.openEase(t).toFixed(4)), [0, 0.125, 0.5, 1]);
    // Every opening is drawn the same shut as before parts existed: a part is
    // only a tag (the count of fills and lines on a plain door wall).
    assert.ok(A.designShapes(fr, swingOf("entry")).filter((x) => x.part === "0.1").length >= 3, "the leaf, its frame and its handle move together");
  }
}

// ── A one-wall nook: the opening's four corners, key "B" ─────────────────────
{
  const W = 10, H = 8;
  const P = (x, y, z) => { const p = house(x * FT, z * FT); return [p[0], G + y * FT, p[2]]; };
  const L = P(0, 0, 0), R = P(W, 0, 0);
  const eye = P(3, 5.3, 26);
  const room0 = A.arRoomFromEnds("nook", R, L, eye, { W: 12, D: 0, H: 7 });
  assert.equal(room0.kind, "nook");
  assert.ok(Math.abs(room0.W - W) < 1 / 48);
  // The top of the opening, aimed at from where the rep stands: two aims, a
  // hair apart in height, read as one level top.
  const aims = [P(2, 8.02, 0), P(8, 7.98, 0)].map((T) => A.topTap(room0, 0, eye, nrm(sub(T, eye))));
  aims.forEach((t) => assert.ok(t && t.wall === 0, "the aim meets the opening"));
  assert.ok(Math.abs(aims[0].u - 0.2) < 1e-9 && Math.abs(aims[0].y - 8.02) < 1e-9, "the aim is read back exactly");
  const room = { ...A.withTopHeight({ ...room0, W }, aims, true) };
  assert.ok(Math.abs(room.H - H) < 1e-9, `the level top is the mean of the aims (${room.H})`);
  const truth = [P(0, H, 0), P(W, H, 0), P(W, 0, 0), P(0, 0, 0)];
  const cam = arCamera({ eye, target: P(5, 4, 0), orientation: "right" });
  const out = A.arCapture(room, cam.info);
  assert.ok(!out.issue, out.issue);
  assert.equal(out.wallCorners._6pt ?? out.wallCorners._5pt, undefined);
  const pts = out.wallCorners.B;
  assert.equal(pts.length, 4);
  pts.forEach((p, i) => close({ x: p[0] * cam.width, y: p[1] * cam.height }, cam.upright(truth[i]), 1e-6, `nook point ${i}`));
  const sol = quiet(() => pnp.solveCameraFlatAutoHeight(pts, { wallW_C: W, wallW_B: 0, wallH: H }, cam.width, cam.height));
  assert.equal(sol.solvedHeight, H, "the renderer's flat solve finds the same height");
  assert.ok(sol.meanReprojErr < 1.5, `nook: the renderer's camera reprojects within 1.5px (${sol.meanReprojErr})`);
  assert.deepEqual(A.wallSizesFromAr(out.dims, { roofOnly: false, combo: null }).walls, [{ id: "B", widthIn: "120", heightIn: "96" }]);
  assert.deepEqual(A.readArDims(JSON.stringify(out.dims)), out.dims);
}

// ── Under an existing roof: the underside traced wall by wall ────────────────
{
  const W = 16, D = 12;
  const P = (x, y, z) => { const p = house(x * FT, z * FT); return [p[0], G + y * FT, p[2]]; };
  // A studio roof whose underside is 9 ft at the house and 8 ft at the front.
  const under = (z) => 9 - z / D;
  const eye = P(9, 5.4, 34);
  const room0 = A.arRoomFromEnds("flat", P(0, 0, 0), P(W, 0, 0), eye, { W: 14, D, H: 8 });
  const sized = { ...room0, W, D };
  // Wall by wall, as the rep goes: A from the house out, B, then C back in.
  const aimAt = [
    [0, P(0, under(0), 0)], [0, P(0, under(D), D)],
    [1, P(8, under(D), D)],
    [2, P(W, under(D), D)], [2, P(W, under(0), 0)],
  ];
  const taps = aimAt.map(([wall, T]) => A.topTap(sized, wall, eye, nrm(sub(T, eye))));
  taps.forEach((t, i) => assert.ok(t, `tap ${i} meets its wall`));
  assert.deepEqual(taps.map((t) => Math.round(t.u * 1e6) / 1e6), [0, 1, 0.5, 0, 1]);
  assert.equal(A.topTap(sized, 1, eye, nrm(sub(P(-6, 8, D), eye))), null, "aimed past the end of the wall: no point");
  // Tapped out of order, the line still runs round the walls.
  const chain = A.topChain(sized, [taps[2], taps[4], taps[0], taps[3], taps[1]]);
  const want = [[0, 9, 0], [0, 8, D], [8, 8, D], [W, 8, D], [W, 9, 0]];
  assert.equal(chain.points.length, want.length);
  chain.points.forEach((p, i) => assert.ok(Math.hypot(...sub(p, want[i])) < 1e-6, `trace point ${i}: ${p}`));
  const room = A.withTopHeight(sized, taps, false);
  assert.ok(Math.abs(room.H - 9) < 1e-9, "the walls meet the house at the roof's underside");
  // Fewer taps: the joins still get a point (the renderer looks for the
  // front corners' tops there), at the height between the taps beside them.
  const two = A.topChain(sized, [taps[0], taps[4]]);
  assert.equal(two.points.length, 4);
  assert.ok(two.points.slice(1, 3).every((p) => Math.abs(p[1] - 9) < 1e-9));

  const cam = arCamera({ eye, target: P(8, 4, 3), orientation: "up" });
  const out = A.arCapture(room, cam.info, { roofline: A.topLineWorld(room, taps) });
  assert.ok(!out.issue, out.issue);
  const pts = out.wallCorners._6pt;
  const line = out.wallCorners._roofline;
  assert.equal(line.length, 5);
  assert.deepEqual(line[0], pts[0], "the trace starts at Top A, as on the camera screen");
  assert.deepEqual(line[4], pts[1], "and ends at Top C");
  [P(0, 8, D), P(8, 8, D), P(W, 8, D)].forEach((X, i) =>
    close({ x: line[i + 1][0] * cam.width, y: line[i + 1][1] * cam.height }, cam.upright(X), 1e-6, `roofline ${i + 1}`));
  assert.equal(out.dims.H, 9);
  const sol = quiet(() => pnp.solveCameraThreeWall(pts, { wallW_B: D, wallW_C: W, wallH: 9 }, cam.width, cam.height));
  assert.ok(quiet(() => pnp.reprojectionError(sol)) < 1.5, "under existing: the renderer's camera reprojects within 1.5px");
}

// ── Two walls in a corner under an existing roof: the trace's join is the
// near corner's top, which the renderer uses as a sixth solve point ──────────
{
  const W = 14, D = 10;
  const P = (x, y, z) => { const p = house(x * FT, z * FT); return [p[0], G + y * FT, p[2]]; };
  const eye = P(11, 5.4, 32);
  const room = A.withCornerDepth(A.arRoomFromEnds("corner", P(0, 0, 0), P(W, 0, D), eye, { W: 12, D: 12, H: 8 }), D);
  const taps = [[0, P(0, 8.5, 0)], [0, P(0, 8.5, 6)], [1, P(7, 8.5, D)], [1, P(W, 8.5, D)]]
    .map(([wall, T]) => A.topTap(room, wall, eye, nrm(sub(T, eye))));
  taps.forEach((t, i) => assert.ok(t, `corner tap ${i}`));
  const r2 = A.withTopHeight(room, taps, false);
  assert.ok(Math.abs(r2.H - 8.5) < 1e-9);
  const cam = arCamera({ eye, target: P(5, 3, 3), orientation: "right" });
  const out = A.arCapture(r2, cam.info, { roofline: A.topLineWorld(r2, taps) });
  assert.ok(!out.issue, out.issue);
  const pts = out.wallCorners._5pt;
  const line = out.wallCorners._roofline;
  // The renderer's rule (server.js solveScene): the trace vertex nearest in x
  // to the ground corner, within 0.08 of the photo, is that corner's top.
  const near = line.reduce((b, v) => (Math.abs(v[0] - pts[4][0]) < Math.abs(b[0] - pts[4][0]) ? v : b));
  assert.ok(Math.abs(near[0] - pts[4][0]) < 0.08, "a trace point sits over the near corner");
  close({ x: near[0] * cam.width, y: near[1] * cam.height }, cam.upright(P(0, 8.5, D)), 1e-6, "and it is that corner's top");
  const sol = quiet(() => pnp.solveCamera([...pts, near], { wallW_B: D, wallW_C: W, wallH: 8.5 }, cam.width, cam.height));
  assert.ok(quiet(() => pnp.reprojectionError(sol)) < 1.5, "corner under existing: reprojects within 1.5px with the sixth point");
}

console.log("AR capture: projects through the ARKit camera, round-trips through pnp.js (flat, corner, nook, under an existing roof), sizes reach Configure");
