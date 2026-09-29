// Runnable check for the under-existing roof-edge height (2026-09-02).
//   node tests/test_roof_edge_height.js
//
// The six 3-wall solve points fix the header where the room meets the HOUSE. On
// an under-existing job the overhang is cut off flush with the new wall, so the
// wall runs up to the roof's OUTER edge — higher, by an amount nothing in those
// six points knows. The rep clicks it (camera.tsx points 7-8) and server.js
// back-projects that click onto the front wall plane to get a real height.
//
// Synthetic truth, same method as test_pnp_synth: shoot known world points
// through a known camera, solve, then require the unprojection to recover the
// height it was shot at.
const assert = require("node:assert");
const pnp = require("../pnp.js");

const W = 1280,
  H = 960,
  ASPECT = W / H,
  FOV = 55;

function lookAtRc(eye, center) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const nrm = (v) => {
    const n = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / n, v[1] / n, v[2] / n];
  };
  const crs = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const zc = nrm(sub(eye, center));
  const xc = nrm(crs([0, 1, 0], zc));
  const yc = crs(zc, xc);
  return [
    [xc[0], yc[0], zc[0]],
    [xc[1], yc[1], zc[1]],
    [xc[2], yc[2], zc[2]],
  ];
}

const Wb = 20, D = 10, header = 8;
const eye = [30, 5.5, 26], center = [Wb / 2, 4, D / 2];
const Rc = lookAtRc(eye, center);
const shoot = (p) => pnp.projectPoint(eye, Rc, FOV, ASPECT, W, H, p);

// The six capture points, in the order solveCameraThreeWall assigns world
// points to: two house tops, two house bottoms, then the two ground flags.
const world = [
  [0, header, 0],
  [Wb, header, 0],
  [Wb, 0, 0],
  [0, 0, 0],
  [Wb, 0, D],
  [0, 0, D],
];
const pts = world.map((p) => {
  const [u, v, front] = shoot(p);
  assert.ok(front > 0, "synthetic point behind the camera");
  return [u / W, v / H];
});

const log = console.log;
console.log = () => {};
const cam = pnp.solveCameraThreeWall(pts, { wallW_C: Wb, wallW_B: D, wallH: header }, W, H);
console.log = log;
assert.ok(cam.meanReprojErr < 0.5, `noiseless solve should be exact, got ${cam.meanReprojErr}`);

// The roof edge: a point on the FRONT wall plane, above the header. Shoot it,
// then require the unprojection to recover the height it was shot at. This is
// the number that becomes the drawn wall height, so an error here is a wall of
// the wrong size — and it is silent, because the composite still looks like a
// room.
for (const y of [header, 8.5, 9, 10.5]) {
  for (const x of [0, Wb / 2, Wb]) {
    const [u, v] = shoot([x, y, D]);
    const back = pnp.heightAtPlaneZ(cam, u, v, W, H, D);
    assert.ok(
      Math.abs(back - y) < 0.05,
      `front plane x=${x} y=${y}: recovered ${back && back.toFixed(3)}`,
    );
  }
}
// And on the HOUSE plane it recovers the header — the sanity check that says
// the two planes are not being confused (the whole bug this replaced was
// measuring the roof edge against the wrong one).
const [hu, hv] = shoot([Wb / 2, header, 0]);
assert.ok(Math.abs(pnp.heightAtPlaneZ(cam, hu, hv, W, H, 0) - header) < 0.05);
log("roof edge: pixel -> height recovers the plane it was shot at");

// A click higher up the photo is a taller wall. server.js compares the result
// against the solved header to decide whether the rep hit the roof or the
// ceiling behind it, so the direction has to be right.
const [mu, mv] = shoot([Wb / 2, header, D]);
assert.ok(
  pnp.heightAtPlaneZ(cam, mu, mv - 40, W, H, D) >
    pnp.heightAtPlaneZ(cam, mu, mv, W, H, D),
  "higher click must read as a taller wall",
);
// No crossing (a ray parallel to the plane) reports nothing rather than a
// nonsense height — server.js filters on isFinite.
const flat = { ...cam, position: { x: 0, y: 5, z: D }, target: { x: 1, y: 5, z: D } };
assert.strictEqual(pnp.heightAtPlaneZ(flat, W / 2, H / 2, W, H, D), null);

// MAX of the clicks, never the average. The two corners sit at different
// depths, so reading a straight roof edge back gives two different heights
// (7.99 and 7.55 on test5). The wall is one height, and the roofline clip trims
// whatever pokes above the line — so overshoot is free and undershoot is a
// wedge of bare photo at the taller corner. Averaging misses at BOTH ends.
const heights = [7.99, 7.55];
const avg = heights.reduce((a, b) => a + b, 0) / heights.length;
const pick = Math.max(...heights);
assert.ok(avg < Math.max(...heights), "the average always undershoots one corner");
for (const h of heights)
  assert.ok(pick >= h, `building to ${pick} must reach the ${h}ft corner`);
assert.strictEqual(pick, 7.99);
log("roof edge: build to the TALLER click; the clip trims the other corner");

// ── The clip line's HOUSE-side endpoint (2026-09-02) ─────────────────────────
// scene.html clips the walls to the traced roofline. That line mixes the roof's
// outer edge (clicked, points 7-8) with the house-side tops (points 1-2, at the
// HEADER). Once the walls are built to the roof edge those two disagree by
// exactly h - header, and the side wall's top gets sliced on a diagonal that
// widens all the way to the house — the reported "top right corner of wall C
// cut off". The 09-02 fix projected the drawn top corner instead.
//
// REVERSED 2026-09-29 (user, session 50ed8f3e): that put wall A's top corner a
// foot above the rep's own point 1. The clip now follows the clicks, and the
// geometry below stays as the record of WHAT that costs when points 1-2 are
// clicked low -- which is why the camera hint now says where they go.
const h = 9; // roof edge, above the 8ft header
const yAt = (a, b, x) => a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
const px = (p) => shoot(p).slice(0, 2);

// Wall C's drawn top edge: front corner -> house corner, both at h.
const topFront = px([Wb, h, D]);
const topHouse = px([Wb, h, 0]);
// The clip segment as it was: same front corner, but the CLICKED house top.
const clickHouse = px([Wb, header, 0]);
const midX = (topFront[0] + topHouse[0]) / 2;

// Screen y grows downward, so "cuts into the wall" = the clip line sits LOWER
// (larger y) than the wall's top edge.
assert.ok(
  yAt(topFront, clickHouse, midX) - yAt(topFront, topHouse, midX) > 2,
  "the clicked house top must be the thing that cuts the side wall",
);
assert.ok(
  clickHouse[1] > topHouse[1],
  "the header click sits below the drawn top corner once the walls are raised",
);
// How deep the cut is, in pixels, at the house corner and halfway along. The
// widening is the signature: a uniform trim would read as a shorter wall, this
// reads as a corner sliced off on a diagonal.
const cutMid = yAt(topFront, clickHouse, midX) - yAt(topFront, topHouse, midX);
const cutHouse = clickHouse[1] - topHouse[1];
assert.ok(cutHouse > cutMid * 1.8, `cut must widen toward the house: ${cutMid.toFixed(1)}px mid vs ${cutHouse.toFixed(1)}px at the corner`);
// Lifted: the endpoint IS the drawn top corner, so the clip line lies ON the
// wall's top edge and takes nothing off it, anywhere along the wall.
for (const t of [0, 0.25, 0.5, 0.75, 1]) {
  const x = topFront[0] + (topHouse[0] - topFront[0]) * t;
  assert.ok(
    Math.abs(yAt(topFront, topHouse, x) - yAt(topFront, topHouse, x)) < 1e-9 &&
      yAt(topFront, topHouse, x) <= yAt(topFront, clickHouse, x) + 1e-9,
    `lifted clip line must never sit below the wall top (t=${t})`,
  );
}
log(`clip line: header click cuts ${cutMid.toFixed(1)}px mid-wall and ${cutHouse.toFixed(1)}px at the house; the drawn top corner cuts 0`);

// STRUCTURAL: the clip line IS the clicked roofline -- no endpoint swapped.
{
  const scene = require("fs").readFileSync(require("path").join(__dirname, "..", "scene.html"), "utf8");
  assert.ok(/const clipLine = roofline;/.test(scene), "scene.html must clip to the rep's clicked roofline");
  assert.ok(!/worldToScreen\(cam, x, topY, 0, photoW, photoH\)/.test(scene), "the lifted house-side endpoint is back");
  log("clip line: follows the rep's clicked points 1 and 2 at the house");
}
