// The camera's parked magnifier (2026-12-08): where it goes and which side it
// takes. Run: node tests/camera_magnifier.test.mjs
//
// The first magnifier here (the siding match) sat above the finger and jumped
// below it inside 150px of the top, so at that line it flipped several times a
// second. These pin the two rules that replace it: it PARKS beside the photo,
// and its side is picked once per touch with a dead zone in the middle.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
const M = load(read("utils/magnifier.ts"));
// The camera's own letterbox maths, so the boxes below are the real ones.
const photoBox = (w, h, aspect) =>
  aspect > w / h
    ? { displayedW: w, displayedH: w / aspect, offsetX: 0, offsetY: (h - w / aspect) / 2 }
    : { displayedW: h * aspect, displayedH: h, offsetX: (w - h * aspect) / 2, offsetY: 0 };

// ── The side: opposite the finger, with a dead zone that keeps the last one ──
{
  const box = photoBox(1194, 550, 4 / 3); // landscape iPad: 230px bands left and right
  const at = (f) => box.offsetX + f * box.displayedW;
  assert.equal(M.pickMagnifierSide("left", at(0.1), box), "right", "finger on the left -> right band");
  assert.equal(M.pickMagnifierSide("right", at(0.9), box), "left", "finger on the right -> left band");
  for (const prev of ["left", "right"])
    for (const f of [0.41, 0.5, 0.59])
      assert.equal(M.pickMagnifierSide(prev, at(f), box), prev, `the middle keeps ${prev} (${f})`);
  // THE flicker: touches that wobble back and forth around ANY spot, a few
  // pixels either way, may move it to the other side once at most. To come
  // back it has to cross the far threshold, 20% of the photo away.
  for (let f = 0; f <= 1; f += 0.005)
    for (const start of ["left", "right"]) {
      let side = start, changes = 0;
      for (let k = 0; k < 40; k++) {
        const next = M.pickMagnifierSide(side, at(f) + (k % 2 ? 6 : -6), box);
        if (next !== side) changes++;
        side = next;
      }
      assert.ok(changes <= 1, `wobbling at ${f.toFixed(3)} switched sides ${changes} times`);
    }
}

// ── The spot: parked off the photo, the same place for the whole drag ────────
{
  const W = 1194, H = 550;
  const box = photoBox(W, H, 4 / 3);
  for (const side of ["left", "right"]) {
    const s = M.magnifierSpot(W, H, box, side);
    // In a side band: never over the photo.
    const right = s.x + s.size;
    const onPhoto = s.x < box.offsetX + box.displayedW && right > box.offsetX;
    assert.ok(!onPhoto, `${side}: the magnifier covers the photo`);
    assert.ok(s.x >= 0 && right <= W, `${side}: off screen`);
    assert.ok(s.size >= 120, `${side}: big enough to aim with (${s.size})`);
    assert.equal(s.caption, "below");
  }
  // Where the finger is does not move it at all: only the side does.
  assert.deepEqual(M.magnifierSpot(W, H, box, "left"), M.magnifierSpot(W, H, box, "left"));
}
{
  // A phone held upright: no side bands, a band above the photo instead.
  const W = 390, H = 560;
  const box = photoBox(W, H, 4 / 3);
  for (const side of ["left", "right"]) {
    const s = M.magnifierSpot(W, H, box, side);
    assert.ok(s.y + s.size <= box.offsetY, `${side}: phone magnifier must sit above the photo`);
    assert.ok(s.x >= 0 && s.x + s.size <= W, `${side}: off screen`);
    assert.equal(s.caption, "beside");
  }
  assert.ok(M.magnifierSpot(W, H, box, "left").x < M.magnifierSpot(W, H, box, "right").x);
}
{
  // A photo that fills the screen: no band at all. Into the photo's top corner,
  // on the side away from the finger, still inside the screen.
  const W = 800, H = 600;
  const box = photoBox(W, H, 4 / 3);
  assert.equal(box.offsetX, 0);
  assert.equal(box.offsetY, 0);
  for (const side of ["left", "right"]) {
    const s = M.magnifierSpot(W, H, box, side);
    assert.ok(s.x >= 0 && s.x + s.size <= W && s.y >= 0, `${side}: off screen`);
  }
  assert.ok(M.magnifierSpot(W, H, box, "left").x < W / 2);
  assert.ok(M.magnifierSpot(W, H, box, "right").x > W / 2);
}

// ── The wiring: the side is chosen on touch-down only ────────────────────────
{
  const cam = read("app/camera.tsx");
  const grant = cam.slice(cam.indexOf("onResponderGrant={(evt) => {"), cam.indexOf("onResponderStart={(evt) => {"));
  assert.match(grant, /setLoupeSide\(\(prev\) => pickMagnifierSide\(prev, locationX, box\)\)/,
    "the side is picked when the finger goes down");
  const rest = cam.slice(cam.indexOf("onResponderStart={(evt) => {"));
  assert.ok(!/setLoupeSide/.test(rest), "nothing after touch-down may move the magnifier to the other side");
  assert.match(read("components/camera/Magnifier.tsx"), /pointerEvents="none"/, "the magnifier never takes a touch");
}

console.log("camera magnifier: parked off the photo, side picked once per touch, no flicker");
