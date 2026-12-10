// The render's "straight up" comes from the photo (2026-11-24).
//   node tests/test_photo_plumb.js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const pnp = require("../pnp.js");
const { photoPlumb, plumbFor } = require("../photo_plumb.js");
const D2R = Math.PI / 180;

// ── A photo with known uprights, read back ─────────────────────────────────
const W = 640, H = 480;
function photo(roll, spread) {
  const g = new Uint8Array(W * H).fill(110);
  for (const x0 of [60, 150, 240, 330, 420, 510, 590]) {
    const m = Math.tan((roll + spread * (x0 / W - 0.5)) * D2R);
    for (let y = 40; y < 440; y++) {
      const e = x0 - m * (y - H / 2);
      for (let x = Math.floor(e) - 1; x < e + 12; x++)
        g[y * W + x] += 100 * Math.max(0, Math.min(1, x + 0.5 - e, e + 11 - x));
    }
  }
  return g;
}
for (const [r, s] of [[0, 0], [2, 0], [-1, 6]]) {
  const p = photoPlumb(photo(r, s), W, H);
  for (const x of [-0.4, 0, 0.4])
    assert(Math.abs(p.roll + p.spread * x - r - s * x) < 0.5, `${r}/${s}: ${JSON.stringify(p)}`);
}
assert.strictEqual(photoPlumb(new Uint8Array(W * H).fill(90), W, H), null);

// ── The app's copy of the same rule gives the same answer ──────────────────
{
  const app = path.join(__dirname, "../../../sunroom-app");
  const strip = (s) =>
    s.slice(s.indexOf("function photoPlumb")).split(/\r?\n/).filter((l) => !/^\s*(\/\/|$)/.test(l))
      .join("\n").split(/\n}\n/)[0].replace(/const (pts|best)\s*(:[^=]+)?=/g, "const $1 =")
      .replace(/: (ArrayLike<number>|number|Plumb \| null)/g, "").replace(/\s+/g, " ");
  const a = strip(fs.readFileSync(path.join(app, "utils/photoPlumb.ts"), "utf8"));
  const b = strip(fs.readFileSync(path.join(__dirname, "../photo_plumb.js"), "utf8"));
  assert(a.length > 1500, "premise: the app's copy was found");
  // Types aside, the two copies are the same text.
  const norm = (s) => s.replace(/\[\]/g, "").replace(/\[number, number, number\]/g, "");
  assert.strictEqual(norm(a), norm(b), "photoPlumb.ts and photo_plumb.js have drifted apart");
}

// ── The solve: a phone really held 2.5 deg off, house points slightly off ──
const dims = { wallW_B: 12, wallW_C: 16, wallH: 8 };
const pw = 1280, ph = 960, f = 1000, roll = 2.5 * D2R;
const eye = [20, 5.4, 34], yaw = 14 * D2R, pitch = 3 * D2R;
function cam([X, Y, Z]) {
  const x = X - eye[0], y = Y - eye[1], z = Z - eye[2];
  const x1 = x * Math.cos(yaw) - z * Math.sin(yaw), z1 = x * Math.sin(yaw) + z * Math.cos(yaw);
  const y2 = y * Math.cos(pitch) - z1 * Math.sin(pitch), z2 = y * Math.sin(pitch) + z1 * Math.cos(pitch);
  const u = (f * x1) / -z2, v = (-f * y2) / -z2;
  return [pw / 2 + u * Math.cos(roll) - v * Math.sin(roll), ph / 2 + u * Math.sin(roll) + v * Math.cos(roll)];
}
const lean = (t, b) => Math.atan2(t[0] - b[0], b[1] - t[1]) / D2R;
const { wallW_B: D, wallW_C: Wb, wallH: h } = dims;
const truth = [[0, h, 0], [Wb, h, 0], [Wb, 0, 0], [0, 0, 0], [Wb, 0, D], [0, 0, D]].map(cam);
// The photo's reading, from two real uprights.
const up = [[0, 0], [Wb, D]].map(([x, z]) => {
  const t = cam([x, h, z]), b = cam([x, 0, z]);
  return [(t[0] + b[0]) / 2 / pw - 0.5, lean(t, b)];
});
const spread = (up[1][1] - up[0][1]) / (up[1][0] - up[0][0]);
const plumb = { roll: up[0][1] - spread * up[0][0], spread };
// Points slipped the way reps slip them; the turn alone cannot undo all of it.
const pts = truth.map(([x, y], i) => [(x + ([-8, 8, -6, 6, 10, -10][i])) / pw, y / ph]);

function frontLean(c) {
  const v = (k) => [c[k].x, c[k].y, c[k].z];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const e = v("position"), z = e.map((q, i) => q - v("target")[i]), x = cr(v("up"), z), y = cr(z, x);
  const F = ph / 2 / Math.tan((c.fovY * D2R) / 2);
  const P = (q) => { const g = q.map((a, i) => a - e[i]), d = -dot(g, z); return [pw / 2 + (F * dot(g, x)) / d, ph / 2 - (F * dot(g, y)) / d]; };
  return { P, worst: Math.max(...[[0, D], [Wb, D]].map(([X, Z]) =>
    Math.abs(lean(P([X, h, Z]), P([X, 0, Z])) - lean(cam([X, h, Z]), cam([X, 0, Z]))))) };
}
const log = console.log;
console.log = () => {};
const without = frontLean(pnp.solveCameraThreeWall(pts, dims, pw, ph));
const c = pnp.solveCameraThreeWall(pts, { ...dims, plumb }, pw, ph);
console.log = log;
const withP = frontLean(c);
assert(without.worst > 0.7, `premise: the clicks alone lean it (${without.worst.toFixed(2)})`);
assert(withP.worst < 0.12, `the photo's plumb straightens it (${withP.worst.toFixed(2)})`);
// The camera that comes back is in the photo's own frame, not the turned one.
const base = withP.P([Wb, 0, D]);
assert(Math.hypot(base[0] - truth[4][0], base[1] - truth[4][1]) < 16, "the base still lands on the flag");
assert(Math.abs(c.imagePts[4][0] - pts[4][0] * pw) < 1e-6, "imagePts are the rep's own");

(async () => {
  const jpg = async (g) => (await sharp(Buffer.from(g), { raw: { width: W, height: H, channels: 1 } }).jpeg({ quality: 95 }).toBuffer()).toString("base64");
  const b64 = await jpg(photo(2, 0));
  const tilt = (deg) => [0.3, 0.7].map((x) => [[x + (Math.tan(deg * D2R) * 0.4 * H) / W / 2, 0.3], [x - (Math.tan(deg * D2R) * 0.4 * H) / W / 2, 0.7]]);
  const four = (deg) => { const [l, r] = tilt(deg); return [l[0], r[0], r[1], l[1]]; };
  assert(await plumbFor(b64, four(2), W, H), "read from the JPEG the backend sends");
  assert.strictEqual(await plumbFor(b64, four(-4), W, H), null, "corners that contradict it win");
  assert.strictEqual(await plumbFor("", four(2), W, H), null);
  console.warn = () => {};
  assert.strictEqual(await plumbFor("bm90IGFuIGltYWdl", four(2), W, H), null, "a bad photo never fails a render");

  // Wiring: the solve reads it, and the production image carries the file.
  const server = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
  assert(/await plumbFor\(photoBase64, pts, photoW, photoH\)/.test(server));
  assert(/^COPY.*photo_plumb\.js/m.test(fs.readFileSync(path.join(__dirname, "../Dockerfile"), "utf8")), "Dockerfile copies photo_plumb.js");
  log(`photo plumb: ok (lean ${without.worst.toFixed(2)} -> ${withP.worst.toFixed(2)} deg)`);
})().catch((e) => { console.error(e); process.exit(1); });
