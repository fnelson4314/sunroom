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
      { id: "B", widthIn: "192", heightIn: "96", units: 4, panelTypes: ["fixed_glass", "door", "fixed_glass", "fixed_glass"], unitWidths: ["", "36", "", ""], unitMaterials: [{ kneewall: "solid" }, { kneewall: "solid" }, { kneewall: "solid" }, { kneewall: "solid" }] },
      { id: "C", widthIn: "144", heightIn: "96", units: 3, panelTypes: ["fixed_glass", "fixed_glass", "fixed_glass"] },
    ],
  };
  const d = A.arDesignFrom(src);
  assert.ok(!("issue" in d));
  assert.deepEqual([d.kind, d.W, d.D, d.H, d.frame], ["flat", 16, 12, 8, "#4b3a2b"]);
  const front = d.walls[1].units;
  assert.equal(front[1].door, true);
  assert.equal(front[1].kneewallFt, 0);
  assert.equal(front[1].widthFt, 3);
  assert.ok(Math.abs(front[0].widthFt - 13 / 3) < 1e-9, "untyped units share what the typed one leaves");
  assert.equal(front[0].kneewallFt, 2.5);

  const room = A.arRoomFromEnds("flat", [0, 0, 0], [5, 0, 0], [2, 1.5, 6], { W: 16, D: 12, H: 8 });
  const shapes = A.designShapes(room, d);
  const pts = A.shapePoints(shapes);
  assert.ok(shapes.length > 20 && pts.every((p) => p.every(Number.isFinite)));
  // Sized by the design, not the capture: the front wall is 16 ft wide.
  const xs = pts.map((p) => p[0]);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 18 * FT) < 1e-6, "16 ft plus a foot of overhang each side");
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

  assert.ok("issue" in A.arDesignFrom({ ...src, roofStyle: "under_existing" }));
  assert.ok("issue" in A.arDesignFrom({ ...src, numberOfWalls: 1 }));
}

console.log("AR capture: projects through the ARKit camera, round-trips through pnp.js, sizes reach Configure");
