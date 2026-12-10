// Capture assist: the live room outline (live 2026-11-14).
// The outline is checked the only honest way: build a real box, project it
// through a real camera, hand roomOutline ONLY the points a rep clicks, and
// require the corners it works out to land where the camera put them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
const A = load(read("utils/captureAssist.ts"));

// ── A pinhole camera: position, yaw (about y), pitch (down), focal in px ────
function camera(eye, yawDeg, pitchDeg, f = 900, cx = 640, cy = 360) {
  const yw = (yawDeg * Math.PI) / 180, p = (pitchDeg * Math.PI) / 180;
  return ([X, Y, Z]) => {
    let x = X - eye[0], y = Y - eye[1], z = Z - eye[2];
    // yaw, then pitch; camera looks down -z (towards the house at z=0)
    const x1 = x * Math.cos(yw) - z * Math.sin(yw);
    const z1 = x * Math.sin(yw) + z * Math.cos(yw);
    const y2 = y * Math.cos(p) - z1 * Math.sin(p);
    const z2 = y * Math.sin(p) + z1 * Math.cos(p);
    const d = -z2;
    assert.ok(d > 0.5, "test camera must see the point");
    return { x: cx + (f * x1) / d, y: cy - (f * y2) / d };
  };
}
// What photoPlumb reports for this camera: real uprights' lean across the photo
// at the photo's middle height (cx 640, width 1280).
const PLUMB = (cam, uprights) => {
  const L = uprights.map(([b, t]) => {
    const p = cam(b), q = cam(t), k = (360 - p.y) / (q.y - p.y);
    return [(p.x + k * (q.x - p.x)) / 1280 - 0.5, (Math.atan2(q.x - p.x, p.y - q.y) * 180) / Math.PI];
  });
  const spread = (L[1][1] - L[0][1]) / (L[1][0] - L[0][0]);
  return { roll: L[0][1] - spread * L[0][0], spread };
};
const C0 = { x: 640, y: 360 };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ── 3-wall: house at z=0, room W wide, D deep, H tall ───────────────────────
const W = 16, D = 12, H = 8;
for (const [name, cam] of [
  ["level, off the right corner", camera([24, 5.4, 30], 18, 0)],
  ["tilted down, off the left", camera([-6, 5.6, 28], -20, 6)],
  ["tilted up, square on", camera([8, 5, 34], 0, -5)],
]) {
  const P = (x, y, z) => cam([x, y, z]);
  const clicks = [P(0, H, 0), P(W, H, 0), P(W, 0, 0), P(0, 0, 0), P(W, 0, D), P(0, 0, D)];
  const plumb = PLUMB(cam, [[[0, 0, 0], [0, H, 0]], [[W, 0, 0], [W, H, 0]]]);
  const out = A.roomOutline(clicks, 3, C0, null, plumb, 1280);
  assert.equal(out.walls.length, 3, name);
  const [ftl, ftr] = out.walls[2];
  assert.ok(dist(ftl, P(0, H, D)) < 1, `${name}: front-left top is off by ${dist(ftl, P(0, H, D)).toFixed(2)}px`);
  assert.ok(dist(ftr, P(W, H, D)) < 1, `${name}: front-right top is off by ${dist(ftr, P(W, H, D)).toFixed(2)}px`);
  assert.equal(out.issue, null, `${name}: a correct capture must not be flagged (${out.issue})`);
  // Fewer points: nothing drawn until a wall can be, then one wall.
  assert.equal(A.roomOutline(clicks.slice(0, 3), 3).walls.length, 0);
  assert.equal(A.roomOutline(clicks.slice(0, 4), 3).walls.length, 0);
  assert.equal(A.roomOutline(clicks.slice(0, 5), 3).walls.length, 1);
}

// The premise: "the same post moved over" is NOT good enough, or the vanishing
// point construction would be decoration.
{
  const cam = camera([24, 5.4, 30], 18, 0);
  const P = (x, y, z) => cam([x, y, z]);
  const naive = { x: P(0, 0, D).x + P(0, H, 0).x - P(0, 0, 0).x, y: P(0, 0, D).y + P(0, H, 0).y - P(0, 0, 0).y };
  assert.ok(dist(naive, P(0, H, D)) > 8, "the plain fallback should miss by a visible amount here");
}

// Swapped ground points and leaning corners are named.
{
  const cam = camera([24, 5.4, 30], 18, 0);
  const P = (x, y, z) => cam([x, y, z]);
  const c = [P(0, H, 0), P(W, H, 0), P(W, 0, 0), P(0, 0, 0), P(W, 0, D), P(0, 0, D)];
  assert.match(A.roomOutline([c[0], c[1], c[2], c[3], c[5], c[4]], 3).issue, /swapped/);
  const lean = c.map((p) => ({ ...p }));
  lean[0].x += 60;
  assert.match(A.roomOutline(lean, 3).issue, /lean/);
}

// ── 2-wall L: far ends on the house, walls meet at the near corner ──────────
// Near corner at the origin, nearest the camera; the left wall runs back to
// (-12, -8) and the right wall back to (10, -9), which is where each meets the
// house. The walls need not be square to each other for the construction.
for (const [name, cam] of [
  ["level", camera([1, 5.4, 22], 0, 0, 800)],
  ["tilted down, off to one side", camera([7, 6, 20], 14, 7, 800)],
  ["tilted up", camera([-4, 4.8, 24], -8, -5, 800)],
]) {
  const TL = cam([-12, H, -8]), BL = cam([-12, 0, -8]);
  const TR = cam([10, H, -9]), BR = cam([10, 0, -9]);
  const F = cam([0, 0, 0]), FT = cam([0, H, 0]);
  const out = A.roomOutline([TL, TR, BR, BL, F], 2, C0, null, PLUMB(cam, [[[-12, 0, -8], [-12, H, -8]], [[10, 0, -9], [10, H, -9]]]), 1280);
  assert.equal(out.walls.length, 2, name);
  const got = out.walls[0][1];
  assert.ok(dist(got, FT) < 2, `${name}: 2-wall corner top is off by ${dist(got, FT).toFixed(2)}px`);
  // A clicked 6th point wins over the construction.
  const clicked = { x: FT.x + 7, y: FT.y - 3 };
  assert.deepEqual(A.roomOutline([TL, TR, BR, BL, F, clicked], 2).walls[0][1], clicked);
}

// 1 wall: just the quad.
assert.equal(A.roomOutline([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 9 }, { x: 0, y: 9 }], 1).walls.length, 1);

// ── Under an existing roof the walls stop at the traced roofline ──────────
// Trace = [Top A, ...taps, Top C], exactly what the camera stores. Each shape
// is a real existing roof projected through the same camera as the room.
{
  const cam = camera([24, 5.4, 30], 18, 0);
  const P = (x, y, z) => cam([x, y, z]);
  const clicks = [P(0, H, 0), P(W, H, 0), P(W, 0, 0), P(0, 0, 0), P(W, 0, D), P(0, 0, D)];
  const onTrace = (p, tr) => Math.min(...tr.slice(1).map((b, i) => {
    const a = tr[i], ab = { x: b.x - a.x, y: b.y - a.y }, t = Math.max(0, Math.min(1,
      ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / (ab.x ** 2 + ab.y ** 2)));
    return dist(p, { x: a.x + t * ab.x, y: a.y + t * ab.y });
  }));

  // No trace (a new roof): what is drawn is exactly the box, roof top included.
  const plain = A.roomOutline(clicks, 3);
  assert.deepEqual(plain.faces.map((f) => f.poly), plain.walls);
  assert.ok(plain.top, "a new-roof room keeps its dashed top");

  // Walls only: a LEVEL eave at the wall height. The front wall's top is
  // the eave, i.e. the box's own front corners.
  const level = [clicks[0], P(0, H, D), P(W, H, D), clicks[1]];
  const lv = A.roomOutline(clicks, 3, undefined, level);
  const fl = lv.faces[2].poly;
  assert.ok(dist(fl[0], P(0, H, D)) < 1 && dist(fl[fl.length - 3], P(W, H, D)) < 1, "level eave = box top");
  assert.equal(lv.top, null, "no box top drawn over the existing roof");

  // A GABLE over the front wall: the front face grows a peak, and its middle
  // bay line runs up to the slope instead of stopping at the box top.
  const peak = P(W / 2, H + 3, D);
  const gable = [clicks[0], P(0, H, D), peak, P(W, H, D), clicks[1]];
  const gb = A.roomOutline(clicks, 3, undefined, gable);
  const front = gb.faces[2];
  assert.ok(front.poly.some((p) => dist(p, peak) < 0.5), "the front wall reaches the peak");
  const midBay = front.bays[1][1];
  assert.ok(onTrace(midBay, gable) < 0.5, "the bay line ends on the traced line");
  assert.ok(midBay.y < gb.walls[2][0].y + (gb.walls[2][1].y - gb.walls[2][0].y) / 2 - 5,
    "and above where the box top would have stopped it");
  // The side walls are untouched by a gable over the front.
  assert.ok(dist(gb.faces[0].poly[1], P(0, H, D)) < 1, "side wall A still ends at the front corner");

  // WINGS: the existing roof slopes down from the house to the front, so
  // each side wall gets that slope (Top A sits higher, at the roof underside).
  const H2 = H + 2;
  const wc = [P(0, H2, 0), P(W, H2, 0), P(W, 0, 0), P(0, 0, 0), P(W, 0, D), P(0, 0, D)];
  const wing = [wc[0], P(0, H, D), P(W, H, D), wc[1]];
  const wg = A.roomOutline(wc, 3, undefined, wing);
  const sideA = wg.faces[0].poly;
  assert.ok(dist(sideA[0], wc[0]) < 1 && dist(sideA[1], P(0, H, D)) < 1, "wall A slopes from the house down to the front");

  // Mid-trace on a gable: the left corner and the peak are tapped, the right
  // corner not yet. The front wall already shows the peak and closes to its
  // own right corner; the side walls wait for both of their ends.
  const half = A.roomOutline(clicks, 3, undefined, [clicks[0], P(0, H, D), peak, clicks[1]]);
  assert.ok(half.faces[2].poly.some((p) => dist(p, peak) < 0.5), "the gable shows before the trace is finished");
  {
    // It closes on the wall's right edge: at the box corner, or where the
    // drawn orange line (peak -> Top C) already crosses that edge.
    const [, b, c] = half.walls[2], q = half.faces[2].poly[2];
    const off = Math.abs((c.x - b.x) * (q.y - b.y) - (c.y - b.y) * (q.x - b.x)) / dist(b, c);
    assert.ok(off < 0.5, `and closes on its right edge (${off.toFixed(2)}px off it)`);
  }
  assert.ok(!half.faces[1].poly.some((p) => dist(p, peak) < 0.5), "the far side wall does not grab the peak");
  // Top A and Top C alone are not a trace.
  const bare = A.roomOutline(clicks, 3, undefined, [clicks[0], clicks[1]]);
  assert.deepEqual(bare.faces.map((f) => f.poly), bare.walls);

  // 2-wall under an existing roof: the same rule through the same function.
  const cam2 = camera([7, 6, 20], 14, 7, 800);
  const L = [cam2([-12, H, -8]), cam2([10, H, -9]), cam2([10, 0, -9]), cam2([-12, 0, -8]), cam2([0, 0, 0])];
  const pk = cam2([-6, H + 2.5, -4]);
  const tr2 = [L[0], pk, cam2([0, H, 0]), L[1]];
  const two = A.roomOutline(L, 2, { x: 640, y: 360 }, tr2);
  assert.ok(two.faces[0].poly.some((p) => dist(p, pk) < 0.5), "a 2-wall side wall follows its traced gable");
}

// ── The user's screenshot (2026-11-14), read off the picture ──────────────
// A real 3-wall gable job. The outline's guessed front-right corner leaned 13px
// off a well-placed tap, so the trace never met it and the gable never closed.
// The tap nearest each front ground corner IS the corner (the renderer's own
// rule), so the front wall now runs through the taps exactly.
{
  const Q = (x, y) => ({ x, y });
  const pts = [Q(157, 162), Q(444, 204), Q(437, 398), Q(153, 433), Q(620, 437), Q(320, 513)];
  const L = Q(320, 106), K = Q(508, 64), R = Q(620, 180);
  const o = A.roomOutline(pts, 3, Q(385, 290), [pts[0], L, K, R, pts[1]]);
  assert.ok(dist(o.walls[2][1], R) > 2, "premise: the guessed corner is not exactly the tap");
  assert.deepEqual(o.faces[2].poly.slice(0, 3), [L, K, R], "the front wall's top is the three taps");
  assert.deepEqual(o.faces[1].poly[1], R, "and wall C ends at the same tapped corner");
  // A tap far from any front corner is not adopted as one.
  const far = A.roomOutline(pts, 3, Q(385, 290), [pts[0], Q(470, 90), pts[1]]);
  assert.ok(far.faces[2].poly.some((p) => dist(p, far.walls[2][1]) < 0.5) &&
    far.faces[1].poly.some((p) => dist(p, far.walls[1][1]) < 0.5), "a mid-front tap does not become a corner");
  // Mid-trace on this real job: left corner and peak tapped, right not yet.
  // The gable already shows, closing to the guessed right corner.
  const half = A.roomOutline(pts, 3, Q(385, 290), [pts[0], L, K, pts[1]]);
  assert.deepEqual(half.faces[2].poly.slice(0, 3), [L, K, half.walls[2][1]], "the gable shows mid-trace");
  assert.ok(!half.faces[1].poly.some((p) => dist(p, K) < 0.5), "wall C, seen through the glass, does not grab the peak");
}

// ── The user's screenshot (2026-11-24): the AB corner leaned outwards ─────
// Point 1 sits 7px left of point 4. Taken at face value that leaned AB ~4.7deg.
{
  const Q = (x, y) => ({ x: x - 32, y });
  const pts = [Q(299, 171), Q(517, 153), Q(517, 356), Q(306, 344), Q(377, 447), Q(85, 409)];
  const lean = (o) => (Math.atan2(o.walls[2][0].x - pts[5].x, pts[5].y - o.walls[2][0].y) * 180) / Math.PI;
  const c = { x: 330, y: 262 };
  assert.ok(Math.abs(lean(A.roomOutline(pts, 3, c, null, { roll: 0, spread: 0 }, 660))) < 0.1, "plumb in the photo = plumb in the outline");
  assert.ok(Math.abs(lean(A.roomOutline(pts, 3, c))) < 3.2, "with no photo reading the clicks are not taken at face value");
}

// photoPlumb reads known uprights back out of pixels, and refuses a blank or
// noisy photo (no upright edges = no answer, never a made-up one).
{
  const P = load(read("utils/photoPlumb.ts"));
  const w = 640, h = 420, draw = (roll, spread) => {
    const g = new Float32Array(w * h).fill(120);
    for (const x0 of [60, 150, 240, 330, 420, 510, 590]) {
      const m = Math.tan(((roll + spread * (x0 / w - 0.5)) * Math.PI) / 180);
      for (let y = 40; y < 380; y++) {
        const e = x0 - m * (y - h / 2);
        for (let x = Math.floor(e) - 1; x < e + 12; x++)
          g[y * w + x] += 100 * Math.max(0, Math.min(1, x + 0.5 - e, e + 11 - x));
      }
    }
    return g;
  };
  for (const [roll, spread] of [[0, 0], [2, 0], [-1, 6], [0.6, -5]]) {
    const p = P.photoPlumb(draw(roll, spread), w, h);
    assert.ok(p, "found uprights");
    for (const x of [-0.4, 0, 0.4])
      assert.ok(Math.abs(p.roll + p.spread * x - roll - spread * x) < 0.5, `${roll}/${spread} at ${x}: ${JSON.stringify(p)}`);
  }
  assert.equal(P.photoPlumb(new Float32Array(w * h).fill(90), w, h), null);
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  assert.equal(P.photoPlumb(Float32Array.from({ length: w * h }, () => rnd() * 255), w, h), null, "noise is not plumb");
  assert.match(read("app/camera.tsx"), /readPlumb\(photoUri\)/);
}

// Snapping was built, measured on real captures and REMOVED (user,
// 2026-11-14). Nothing may bring it back by accident.
{
  const fs = await import("node:fs");
  assert.ok(!fs.existsSync(new URL("utils/edgeSnap.ts", APP_ROOT)), "edgeSnap.ts is gone");
  const c = read("app/camera.tsx");
  assert.ok(!/snapPoint|edgeSnap|assistSnap|"Snap"/.test(c), "the camera has no snapping or Snap switch");
  assert.ok(!/snapAt/.test(read("components/camera/RoomOutline.tsx")), "the outline draws no snap ring");
}

// ── The flag: off unless the build says so, and only the test build says so ─
assert.equal(A.CAPTURE_ASSIST, false);
assert.equal(load(read("utils/captureAssist.ts"), { EXPO_PUBLIC_CAPTURE_ASSIST: "1" }).CAPTURE_ASSIST, true);
assert.match(read("scripts/preview-build.mjs"), /EXPO_PUBLIC_CAPTURE_ASSIST: "1"/);
const tasks = readFileSync(new URL("../../.vscode/tasks.json", import.meta.url), "utf8");
assert.match(tasks, /"EXPO_PUBLIC_CAPTURE_ASSIST": "1"/, "production's export task turns capture assist on (live 2026-11-14)");
const cam = read("app/camera.tsx");
assert.match(cam, /CAPTURE_ASSIST/);
// The outline must never take a touch: the overlay owns every gesture.
assert.match(cam, /<RoomOutline[\s\S]{0,200}/);
assert.match(read("components/camera/RoomOutline.tsx"), /pointerEvents="none"/);
// The camera hands the trace to the outline only under an existing roof, and
// the drawing uses the cut faces, not the raw boxes.
{
  const call = cam.slice(cam.indexOf("? roomOutline("), cam.indexOf("? roomOutline(") + 500);
  assert.ok(/needsRoofTrace/.test(call) && /\.\.\.roofTrace/.test(call), "the camera passes the traced roofline to the outline");
}
assert.match(read("components/camera/RoomOutline.tsx"), /outline\.faces/);

console.log("capture_assist: ok");
