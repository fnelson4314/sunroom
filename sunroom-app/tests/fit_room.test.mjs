// Fit the Room (utils/fitRoom.ts): the room drawn from two taps at the house,
// the size, the lens and which way is up. Checked the only honest way: a real
// camera photographs a real room, the fit is handed ONLY what a rep would give
// it, and every corner it draws must land where the camera put it. Then the
// fitted points go through the renderer's own solver (sunroom-3d/pnp.js),
// which must find the same camera, so the render matches the outline the rep
// approved.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const load = (src, env = {}) => {
  const mod = { exports: {} };
  new Function("module", "exports", "process",
    ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
  )(mod, mod.exports, { env });
  return mod.exports;
};
const F = load(read("utils/fitRoom.ts"));
const pnp = createRequire(import.meta.url)("../../sunroom-backend/sunroom-3d/pnp.js");
// The solver narrates every solve; this test only wants its answers.
const quiet = (fn) => {
  const log = console.log;
  console.log = () => {};
  try { return fn(); } finally { console.log = log; }
};

const PW = 1600, PH = 1200;
const rad = (d) => (d * Math.PI) / 180;

// ── A real camera: at `eye`, turned `yaw` (about up), tipped `pitch` (negative
// = looking down), rolled `roll`; pinhole with the principal point centred. It
// starts level and looking at the house (down -Z), like a rep in the yard.
function camera({ eye, yaw = 0, pitch = 0, roll = 0, lens = 0.62 }) {
  const f = lens * Math.hypot(PW, PH);
  // Camera axes in world coordinates: x right, y DOWN, z forward.
  let ax = [1, 0, 0], ay = [0, -1, 0], az = [0, 0, -1];
  const rot = (v, k, a) => {
    // Rodrigues: v turned by a about unit axis k.
    const c = Math.cos(a), s = Math.sin(a);
    const kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
    const cr = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
    return [0, 1, 2].map((i) => v[i] * c + cr[i] * s + k[i] * kv * (1 - c));
  };
  const turn = (k, a) => { ax = rot(ax, k, a); ay = rot(ay, k, a); az = rot(az, k, a); };
  turn([0, 1, 0], rad(yaw));
  turn(ax, rad(pitch)); // about the camera's own x: + tips the view up
  turn(az, rad(roll));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const project = (P) => {
    const d = [P[0] - eye[0], P[1] - eye[1], P[2] - eye[2]];
    const z = dot(d, az);
    assert.ok(z > 0.5, "test camera must see the point");
    return { x: PW / 2 + (f * dot(d, ax)) / z, y: PH / 2 + (f * dot(d, ay)) / z };
  };
  // World up, in the camera's axes.
  const up = [ax[1], ay[1], az[1]];
  return { project, up, lens, f };
}
const norm01 = (p) => ({ x: p.x / PW, y: p.y / PH });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angle = (a, b) =>
  (Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) /
    (Math.hypot(...a) * Math.hypot(...b)))) * 180) / Math.PI;

// ── 3 walls on a flat wall: the fit reproduces every corner ─────────────────
const W = 16, D = 12, H = 8;
const flatCams = [
  ["square on, level", { eye: [8, 5.5, 36] }],
  ["off to the right, looking down", { eye: [24, 5.8, 32], yaw: 24, pitch: -7 }],
  ["off to the left, rolled", { eye: [-6, 5, 30], yaw: -20, pitch: -4, roll: 2.5 }],
  ["standing on a deck, wide lens", { eye: [10, 9, 26], yaw: 8, pitch: -14, lens: 0.5 }],
];
for (const [name, spec] of flatCams) {
  const cam = camera(spec);
  const truth = [[0, H, 0], [W, H, 0], [W, 0, 0], [0, 0, 0], [W, 0, D], [0, 0, D]].map(cam.project);
  const fit = {
    ...F.newFit("flat", { W, D, H }),
    lens: cam.lens,
    up: cam.up,
    anchors: [norm01(truth[3]), norm01(truth[2])],
  };
  const o = F.fitOutline(fit, PW, PH);
  assert.ok(o, `${name}: the fit draws a room`);
  assert.equal(o.issue, null, `${name}: no complaint about a good fit`);
  o.corners.forEach((c, i) =>
    assert.ok(dist(c, truth[i]) < 1e-6, `${name}: corner ${i} off by ${dist(c, truth[i])}px`),
  );
  assert.equal(o.faces.length, 3, `${name}: three walls`);
  assert.equal(o.top.length, 4, `${name}: and a top`);

  // Up from two real upright edges (a house corner and a downspout).
  const e1 = [cam.project([-4, 0.5, 0]), cam.project([-4, 11, 0])];
  const e2 = [cam.project([21, 1, 0]), cam.project([21, 9.5, 0])];
  const up = F.upFromEdges([e1, e2], PW, PH, cam.lens);
  assert.ok(up && angle(up, cam.up) < 1e-4, `${name}: upright edges give the tilt`);
  assert.ok(up[1] < 0, `${name}: up points up the photo`);
}

// Resize and move after the taps: the taps set the SCALE, so widening the room
// moves its right end out and leaves the left end where it was tapped.
{
  const cam = camera({ eye: [9, 5.5, 33], yaw: 10, pitch: -6 });
  const anchors = [norm01(cam.project([0, 0, 0])), norm01(cam.project([W, 0, 0]))];
  const fit = { ...F.newFit("flat", { W, D, H }), lens: cam.lens, up: cam.up, anchors };
  const wider = F.fitOutline({ ...fit, W: 20, D: 14, H: 9 }, PW, PH);
  const want = [[0, 9, 0], [20, 9, 0], [20, 0, 0], [0, 0, 0], [20, 0, 14], [0, 0, 14]].map(cam.project);
  wider.corners.forEach((c, i) => assert.ok(dist(c, want[i]) < 1e-6, `resized corner ${i}`));
  const moved = F.fitOutline({ ...fit, move: 2.5 }, PW, PH);
  assert.ok(dist(moved.corners[3], cam.project([2.5, 0, 0])) < 1e-6, "Move slides the room along the house");
  // Going back to the taps after that puts the markers at the room's ends now.
  const back = F.rebaseAnchors({ ...fit, W: 20, move: 2.5 }, PW, PH);
  assert.equal(back.span, 20);
  assert.equal(back.move, 0);
  assert.ok(dist({ x: back.anchors[1].x * PW, y: back.anchors[1].y * PH }, cam.project([22.5, 0, 0])) < 1e-6);
  const same = F.fitOutline(back, PW, PH);
  same.corners.forEach((c, i) =>
    assert.ok(dist(c, F.fitOutline({ ...fit, W: 20, move: 2.5 }, PW, PH).corners[i]) < 1e-6, "rebased fit draws the same room"),
  );
}

// ── 2 walls into a corner of the house ──────────────────────────────────────
{
  // Left wall (out from the left house corner) 10 ft, right wall 14 ft.
  const Dl = 10, Wr = 14;
  const cam = camera({ eye: [22, 5.5, 30], yaw: 18, pitch: -6, roll: -1 });
  const truth = [[0, H, 0], [Wr, H, Dl], [Wr, 0, Dl], [0, 0, 0], [0, 0, Dl]].map(cam.project);
  const fit = {
    ...F.newFit("corner", { W: Wr, D: Dl, H }),
    lens: cam.lens,
    up: cam.up,
    anchors: [norm01(truth[3]), norm01(truth[2])],
  };
  const o = F.fitOutline(fit, PW, PH);
  assert.ok(o && o.issue === null, "corner fit draws");
  assert.equal(o.corners.length, 5, "the _5pt capture");
  o.corners.forEach((c, i) => assert.ok(dist(c, truth[i]) < 1e-6, `corner fit: point ${i}`));
  assert.equal(o.faces.length, 2);
  assert.equal(o.top, null);
}

// ── Taps that cannot be on the ground ───────────────────────────────────────
{
  const fit = { ...F.newFit("flat"), anchors: [{ x: 0.3, y: 0.2 }, { x: 0.7, y: 0.2 }] };
  assert.equal(F.fitOutline(fit, PW, PH), null, "taps above the horizon draw nothing");
  assert.equal(F.fitOutline(F.newFit("flat"), PW, PH), null, "no taps, no room");
  // Barely below the horizon: the camera would be miles up. Say so.
  const high = { ...F.newFit("flat"), anchors: [{ x: 0.3, y: 0.503 }, { x: 0.7, y: 0.503 }] };
  const o = F.fitOutline(high, PW, PH);
  assert.ok(!o || o.issue, "an absurd fit is flagged");
}

// ── Lean: the "only if it looks tipped" buttons ─────────────────────────────
{
  const cam = camera({ eye: [8, 5.5, 34], pitch: -5 });
  const anchors = [norm01(cam.project([0, 0, 0])), norm01(cam.project([W, 0, 0]))];
  const fit = { ...F.newFit("flat", { W, D, H }), lens: cam.lens, up: cam.up, anchors };
  const a = F.fitOutline(fit, PW, PH);
  const back = F.fitOutline({ ...fit, lean: 2 }, PW, PH);
  // The taps stay put; the front of the room (nearer the camera) rises up the
  // photo on "Lean back" and drops on "Lean forward". That is what the two
  // buttons are labelled by, so it is pinned here.
  const fwd = F.fitOutline({ ...fit, lean: -2 }, PW, PH);
  assert.ok(dist(back.corners[3], a.corners[3]) < 1e-6, "lean keeps the tapped ends");
  assert.ok(back.corners[5].y < a.corners[5].y - 10, "lean back raises the front of the room");
  assert.ok(fwd.corners[5].y > a.corners[5].y + 10, "lean forward lowers it");
}

// ── The tilt sensor ──────────────────────────────────────────────────────────
{
  const close = (a, b, msg) => assert.ok(angle(a, b) < 1e-4, `${msg}: got ${a}`);
  const pitchDown = (d) => [0, -Math.cos(rad(d)), -Math.sin(rad(d))];
  // Portrait, upright, level.
  close(F.upFromSensor(90, 0, 0), [0, -1, 0], "portrait level");
  // Portrait, aimed 10 degrees down (top of the device tipped away).
  close(F.upFromSensor(80, 0, 0), pitchDown(10), "portrait looking down");
  // Landscape, the device's top to the LEFT (screen angle 90): level ...
  close(F.upFromSensor(0, -90, 90), [0, -1, 0], "landscape level");
  // ... and aimed 10 degrees down.
  close(F.upFromSensor(0, -80, 90), pitchDown(10), "landscape looking down");
  // Landscape the other way round (top to the RIGHT, angle 270 or -90).
  close(F.upFromSensor(0, 80, -90), pitchDown(10), "other landscape looking down");
  close(F.upFromSensor(0, 80, 270), pitchDown(10), "angle 270 is -90");
  // Rolled: portrait, level, turned 5 degrees clockwise. Up leans left in the photo.
  const rolled = F.upFromSensor(90, 5, 0);
  assert.ok(rolled[0] < 0 && Math.abs(rolled[2]) < 1e-9, "a clockwise roll tips up to the left");
  // Lying flat on a table: no photo of a house is taken like that.
  assert.equal(F.upFromSensor(5, 0, 0), null, "flat on a table is not a tilt");
  assert.equal(F.upFromSensor(NaN, 0, 0), null);
}

// ── The lens, read from the photo's details ─────────────────────────────────
function jpegWithFocal35(mm, littleEndian) {
  const u16 = (v) => (littleEndian ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const u32 = (v) => (littleEndian ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
  // TIFF: header (8), IFD0 with one entry (the Exif pointer) at 8, Exif IFD at 26.
  const tiff = [
    ...(littleEndian ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8),
    ...u16(1), ...u16(0x8769), ...u16(4), ...u32(1), ...u32(26), ...u32(0),
    ...u16(2),
    ...u16(0x829a), ...u16(5), ...u32(1), ...u32(0), // exposure: a decoy entry
    ...u16(0xa405), ...u16(3), ...u32(1), ...u16(mm), 0, 0,
    ...u32(0),
  ];
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = app1.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xe1, len >> 8, len & 255, ...app1, 0xff, 0xda, 0, 2]);
}
assert.equal(F.focal35FromJpeg(jpegWithFocal35(26, true)), 26, "Intel-order EXIF");
assert.equal(F.focal35FromJpeg(jpegWithFocal35(29, false)), 29, "Motorola-order EXIF");
assert.equal(F.focal35FromJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2])), null, "no EXIF");
assert.equal(F.focal35FromJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null, "not a JPEG");
const cut = jpegWithFocal35(26, true).slice(0, 30);
assert.equal(F.focal35FromJpeg(cut), null, "a cut-off file is not misread");
assert.ok(Math.abs(F.lensFrom35(43.27) - 1) < 1e-12);

// ── Saved fits come back, junk does not ─────────────────────────────────────
{
  const fit = { ...F.newFit("corner", { W: 14, D: 10, H: 8 }), anchors: [{ x: 0.2, y: 0.7 }, { x: 0.8, y: 0.72 }] };
  assert.deepEqual(F.readFit(JSON.parse(JSON.stringify(fit))), fit, "a saved fit reads back the same");
  assert.equal(F.readFit({ ...fit, v: 2 }), null);
  assert.equal(F.readFit({ ...fit, W: "16" }), null);
  assert.equal(F.readFit({ ...fit, anchors: [{ x: 0.1 }] }), null);
  assert.equal(F.readFit(null), null);
}

// ── Round trip through the renderer's solver ────────────────────────────────
// The fitted points are a perfect projection of a box of the configured size,
// so the solver's answer must put every point back where the outline drew it,
// and must find the lens the fit used.
{
  const cam = camera({ eye: [21, 5.6, 34], yaw: 16, pitch: -6, roll: 1 });
  const anchors = [norm01(cam.project([0, 0, 0])), norm01(cam.project([W, 0, 0]))];
  const fit = { ...F.newFit("flat", { W, D, H }), lens: cam.lens, up: cam.up, anchors };
  const pts = F.fitPoints(fit, PW, PH);
  const sol = quiet(() => pnp.solveCameraThreeWallAutoFit(pts, { wallW_B: D, wallW_C: W, wallH: H }, PW, PH));
  assert.ok(sol.meanReprojErr < 1, `3-wall: the solver fits the fitted points (${sol.meanReprojErr.toFixed(2)}px)`);
  const fovY = (2 * Math.atan(PH / 2 / cam.f) * 180) / Math.PI;
  assert.ok(Math.abs(sol.fovY - fovY) < 1, `3-wall: same lens (${sol.fovY.toFixed(1)} vs ${fovY.toFixed(1)} deg)`);
  assert.deepEqual(sol.fittedDims, { wallW_B: D, wallW_C: W }, "3-wall: the typed size is kept");
  assert.ok(Math.abs(sol.solvedHeight - H) < 1e-9, "3-wall: the wall height is found");
}
{
  const Dl = 10, Wr = 14;
  const cam = camera({ eye: [22, 5.5, 30], yaw: 18, pitch: -6 });
  const anchors = [norm01(cam.project([0, 0, 0])), norm01(cam.project([Wr, 0, Dl]))];
  const fit = { ...F.newFit("corner", { W: Wr, D: Dl, H }), lens: cam.lens, up: cam.up, anchors };
  const pts = F.fitPoints(fit, PW, PH);
  const sol = quiet(() => pnp.solveCameraAutoFit(pts, { wallW_B: Dl, wallW_C: Wr, wallH: H }, PW, PH));
  assert.ok(sol.meanReprojErr < 1, `2-wall: the solver fits the fitted points (${sol.meanReprojErr.toFixed(2)}px)`);
}

console.log("fit_room: ok");
