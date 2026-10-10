// Runnable check for reopening a capture. Mirrors photoBox /
// pointsFromWallCorners in app/camera.tsx — if you change a rule there, change
// it here.
//   node tests/capture_restore.test.mjs
import assert from "node:assert";

function photoBox(overlayW, overlayH, photoAspect) {
  if (photoAspect > overlayW / overlayH) {
    const displayedH = overlayW / photoAspect;
    return { displayedW: overlayW, displayedH, offsetX: 0, offsetY: (overlayH - displayedH) / 2 };
  }
  const displayedW = overlayH * photoAspect;
  return { displayedW, displayedH: overlayH, offsetX: (overlayW - displayedW) / 2, offsetY: 0 };
}

function pointsFromWallCorners(wc) {
  if (!wc) return [];
  if (wc._6pt) return [...wc._6pt, ...(wc._roofpts ?? [])];
  return wc._5pt ?? wc.B ?? [];
}

function wallCountFromWallCorners(wc) {
  if (!wc) return null;
  if (wc._6pt) return 3;
  if (wc._5pt) return 2;
  if (wc.B) return 1;
  return null;
}

// components/... GuideLines: which pairs get a line, per wall count.
const guidePairs = (wallCount) =>
  wallCount === 1
    ? [[0,1],[1,2],[2,3],[3,0]]
    : wallCount === 3
      ? [[0,1],[1,2],[2,3],[3,0],[2,4],[3,5],[4,5],[4,6],[5,7],[7,0]]
      : [[0,1],[1,2],[2,3],[3,0],[3,4],[2,4],[4,5],[0,5],[1,5]];

// ── 1. The mapping must round trip EXACTLY ───────────────────────────────────
// A tap normalized on confirm and placed back when the design is reopened has
// to land on the same pixel. Any drift here moves every plotted point, which is
// the whole structure — so this is checked in both letterbox orientations.
for (const [ow, oh, pa, label] of [
  [900, 600, 16 / 9, "photo wider than overlay (bars top/bottom)"],
  [900, 600, 4 / 3, "photo taller than overlay (bars left/right)"],
  [400, 900, 4 / 3, "portrait overlay"],
  [900, 600, 900 / 600, "exact match, no bars"],
]) {
  const { displayedW, displayedH, offsetX, offsetY } = photoBox(ow, oh, pa);
  for (const tap of [[0, 0], [ow, oh], [ow / 2, oh / 2], [123.5, 456.25]]) {
    const norm = [(tap[0] - offsetX) / displayedW, (tap[1] - offsetY) / displayedH];
    const back = [norm[0] * displayedW + offsetX, norm[1] * displayedH + offsetY];
    assert.ok(
      Math.abs(back[0] - tap[0]) < 1e-9 && Math.abs(back[1] - tap[1]) < 1e-9,
      `${label}: ${tap} -> ${norm} -> ${back}`,
    );
  }
  // The photo must FIT inside the overlay (resizeMode "contain"), never overflow.
  assert.ok(displayedW <= ow + 1e-9 && displayedH <= oh + 1e-9, `${label}: overflows`);
  assert.ok(offsetX >= -1e-9 && offsetY >= -1e-9, `${label}: negative letterbox`);
}

// ── 2. The three capture shapes stay distinct ────────────────────────────────
// Each lives under its OWN key so they can never be read as one another: a
// 6-long "_5pt" is a 2-wall L plus a corner top, NOT a 3-wall capture.
const four = [[0,0],[1,0],[1,1],[0,1]];
const five = [...four, [0.5, 1]];
const six = [...five, [0.4, 1]];

assert.deepStrictEqual(pointsFromWallCorners({ B: four }), four, "1-wall nook");
assert.deepStrictEqual(pointsFromWallCorners({ _5pt: five }), five, "2-wall L");
assert.deepStrictEqual(pointsFromWallCorners({ _6pt: six }), six, "3-wall");
// A 2-wall capture WITH the optional corner-top is 6 long and still a _5pt.
assert.strictEqual(pointsFromWallCorners({ _5pt: six }).length, 6, "2-wall + corner top");
// Order is tap order, so the restored points line up with their instructions.
assert.deepStrictEqual(pointsFromWallCorners({ _6pt: six })[4], [0.5, 1]);
// Nothing plotted yet, or an unreadable capture: restore nothing, wipe nothing.
assert.deepStrictEqual(pointsFromWallCorners(null), []);
assert.deepStrictEqual(pointsFromWallCorners({}), []);
// _roofline must never be mistaken for the capture itself.
assert.deepStrictEqual(pointsFromWallCorners({ _roofline: five }), []);

// ── 2b. The wall count is DERIVED from the capture, never defaulted ──────────
// The reported bug: restoring a 6-point 3-wall capture while wallCount still
// sat at its default of 2 drew the 2-wall guide lines over it, so lines 0->5,
// 1->5 and 4->5 cut diagonally across the photo and the capture looked
// scrambled. The shape and the lines drawn over it must come from one source.
assert.strictEqual(wallCountFromWallCorners({ _6pt: six }), 3);
assert.strictEqual(wallCountFromWallCorners({ _5pt: five }), 2);
assert.strictEqual(wallCountFromWallCorners({ _5pt: six }), 2, "2-wall + corner top");
assert.strictEqual(wallCountFromWallCorners({ B: four }), 1);
assert.strictEqual(wallCountFromWallCorners(null), null);
assert.strictEqual(wallCountFromWallCorners({}), null, "nothing to derive from");

// GuideLines skips a pair whose points do not exist yet, which is how a plain
// 5-point L clips the three lines belonging to its OPTIONAL 6th point.
const drawn = (pairs, n) => pairs.filter(([a, b]) => a < n && b < n).map(String);

// With the count derived from the capture, every intended line draws.
for (const wc of [{ B: four }]) {
  const count = wallCountFromWallCorners(wc);
  const n = pointsFromWallCorners(wc).length;
  assert.deepStrictEqual(
    drawn(guidePairs(count), n), guidePairs(count).map(String),
    `wallCount ${count}: every line should draw over its own capture`,
  );
}
// A 3-wall capture clips exactly the three lines that need the roof-edge taps
// (the two corner posts and wall A's top edge), and draws them once it has them.
assert.strictEqual(drawn(guidePairs(3), 6).length, guidePairs(3).length - 3);
for (const pair of ["4,6", "5,7", "7,0"]) {
  assert.ok(!drawn(guidePairs(3), 6).includes(pair), `no ${pair} without a roof edge`);
  assert.ok(drawn(guidePairs(3), 8).includes(pair), `${pair} draws once it is placed`);
}
// A 2-wall L WITHOUT the corner top clips exactly the three lines that need it.
assert.strictEqual(drawn(guidePairs(2), 5).length, guidePairs(2).length - 3);
assert.ok(!drawn(guidePairs(2), 5).includes("0,5"), "no corner-top line without it");

// THE BUG: a 3-wall capture has six points, so nothing clips the 2-wall
// pattern — its extra lines draw straight across the photo. This is why the
// count has to be derived rather than left at its default.
const stray = drawn(guidePairs(2), 6).filter(
  (l) => !guidePairs(3).map(String).includes(l),
);
// "0,5" and "1,5" are the two long diagonals the rep photographed: the top
// house corners joined to the far ground flag. ("4,5" is in BOTH patterns —
// wall B's footprint here, the corner post there — so it is not a stray.)
assert.deepStrictEqual(
  stray, ["3,4", "0,5", "1,5"],
  "the wrong wallCount draws these over a 3-wall capture",
);

// ── 3. The roofline's endpoints are the two top points, not trace taps ───────
// It is stored as [pt0, ...trace, pt1]; restoring the ends as trace points
// would duplicate them and redraw the roof edge back on itself.
const trace = [[0.3, 0.2], [0.5, 0.1]];
const roofline = [four[0], ...trace, four[1]];
assert.deepStrictEqual(roofline.slice(1, -1), trace, "trace = the middle taps");
// A bare two-point roofline has no intermediate taps at all.
assert.deepStrictEqual([four[0], four[1]].slice(1, -1), []);

console.log("capture restore: mapping round trips exactly, wall count derived from the capture");

// ── The capture and the wall set must agree ──────────────────────────────────
// sunroom-3d/scene.html resolves its three wall slots with an index fallback:
//   pick = (id, idx) => walls.find((w) => w.wall_id === id) || walls[idx]
// That fallback exists for older payloads, but on a 3-wall capture with an
// incomplete wall set it ALIASES two slots to the same spec, and the composite
// draws one wall twice, meeting itself at a corner with no front wall between.
// Reported as "wall A and C are joining together instead of B in the middle".
const pick = (walls, id, idx) => walls.find((w) => w.wall_id === id) || walls[idx];
const slots = (walls) => ({
  b: pick(walls, "A", 0), // left side
  c: pick(walls, "B", 1), // front
  d: pick(walls, "C", 2), // right side
});

const abc = [{ wall_id: "A" }, { wall_id: "B" }, { wall_id: "C" }];
const bcOnly = [{ wall_id: "B" }, { wall_id: "C" }];

// A complete wall set resolves to three DISTINCT walls, each in its own slot.
const good = slots(abc);
assert.deepStrictEqual(
  [good.b.wall_id, good.c.wall_id, good.d.wall_id], ["A", "B", "C"],
  "left/front/right must be A/B/C",
);
assert.strictEqual(new Set(Object.values(good)).size, 3, "three distinct walls");

// The reported failure: a BC wall set puts wall B in BOTH the left-side and
// the front slot. This is the check the renderer now warns about.
const bad = slots(bcOnly);
assert.strictEqual(bad.b, bad.c, "BC set aliases the left wall onto the front wall");
assert.strictEqual(
  new Set(Object.values(bad).filter(Boolean)).size, 2,
  "three slots, only two real walls — one gets drawn twice",
);

// So a 3-wall capture must refuse to pass silently with an incomplete set.
const missingFor = (walls) => {
  const ids = new Set(walls.map((w) => w.wall_id));
  return ["A", "B", "C"].filter((id) => !ids.has(id));
};
assert.deepStrictEqual(missingFor(abc), [], "a complete set has nothing missing");
assert.deepStrictEqual(missingFor(bcOnly), ["A"], "the BC set is missing wall A");
assert.deepStrictEqual(missingFor([{ wall_id: "A" }, { wall_id: "B" }]), ["C"]);

console.log("3-wall: the wall set must be A+B+C, or one wall is drawn twice");

// ── Placing and dragging points ──────────────────────────────────────────────
// app/camera.tsx overlay responder. A touch on an existing marker ADJUSTS it;
// it used to run points.slice(0, i), throwing that point away along with every
// one after it, which is why nudging point 1 meant re-tapping all six.
const POINT_RADIUS = 26;
const hitTest = (points, x, y) =>
  points.findIndex((p) => Math.hypot(p.x - x, p.y - y) < POINT_RADIUS);

// The responder, as a pure reducer over {points, dragIndex}.
function grant(st, x, y, maxPoints) {
  const hit = hitTest(st.points, x, y);
  if (hit !== -1) return { points: st.points, dragIndex: hit };      // adjust
  if (st.points.length >= maxPoints) return st;                      // full
  // Placing hands the finger the point it just dropped, so tap-then-slide is
  // ONE gesture.
  return { points: [...st.points, { x, y }], dragIndex: st.points.length };
}
function move(st, x, y) {
  if (st.dragIndex === null) return st;
  return {
    points: st.points.map((p, i) => (i === st.dragIndex ? { x, y } : p)),
    dragIndex: st.dragIndex,
  };
}
const release = (st) => ({ points: st.points, dragIndex: null });

// Place three points; each one is live under the finger the moment it lands.
let st = { points: [], dragIndex: null };
st = grant(st, 10, 10, 6);
assert.strictEqual(st.dragIndex, 0, "a new point is draggable immediately");
st = move(st, 14, 12);                       // slide it without lifting
assert.deepStrictEqual(st.points[0], { x: 14, y: 12 });
st = release(st);
assert.strictEqual(st.dragIndex, null);
st = grant(st, 200, 10, 6); st = release(st);
st = grant(st, 200, 200, 6); st = release(st);
assert.strictEqual(st.points.length, 3);

// Touching point 0 again ADJUSTS it. The other two must survive — this is the
// whole point of the change.
st = grant(st, 16, 14, 6);
assert.strictEqual(st.dragIndex, 0, "touch on a marker grabs it");
assert.strictEqual(st.points.length, 3, "adjusting must not delete anything");
st = move(st, 30, 40);
assert.deepStrictEqual(st.points[0], { x: 30, y: 40 });
assert.deepStrictEqual(st.points[1], { x: 200, y: 10 }, "point 1 untouched");
assert.deepStrictEqual(st.points[2], { x: 200, y: 200 }, "point 2 untouched");
st = release(st);

// A touch clear of every marker places the next point instead.
st = grant(st, 400, 300, 6);
assert.strictEqual(st.points.length, 4);
assert.strictEqual(st.dragIndex, 3);
st = release(st);

// A move with nothing grabbed does nothing (a stray drag cannot shift a point).
const before = JSON.stringify(st.points);
assert.strictEqual(JSON.stringify(move(st, 5, 5).points), before);

// The cap still holds: a full capture places no more, but stays adjustable.
let full = { points: Array.from({ length: 6 }, (_, i) => ({ x: i * 60, y: 0 })), dragIndex: null };
const capped = grant(full, 500, 300, 6);
assert.strictEqual(capped.points.length, 6, "cannot place a 7th point");
assert.strictEqual(capped.dragIndex, null, "and nothing gets grabbed");
assert.strictEqual(grant(full, 60, 0, 6).dragIndex, 1, "but markers stay draggable");

// ── A dragged point stays inside the PHOTO, not just the overlay ─────────────
// A marker parked in a letterbox bar normalizes outside 0-1, which is the old
// "floating structure" bug.
const clampToPhoto = (x, y, ow, oh, pa) => {
  const { displayedW, displayedH, offsetX, offsetY } = photoBox(ow, oh, pa);
  return {
    x: Math.min(Math.max(x, offsetX), offsetX + displayedW),
    y: Math.min(Math.max(y, offsetY), offsetY + displayedH),
  };
};
{
  const ow = 900, oh = 600, pa = 4 / 3;              // bars left/right
  const { offsetX, displayedW } = photoBox(ow, oh, pa);
  assert.ok(offsetX > 0, "this case must actually have bars");
  const left = clampToPhoto(-50, 300, ow, oh, pa);
  assert.strictEqual(left.x, offsetX, "clamped to the photo's left edge");
  const right = clampToPhoto(9999, 300, ow, oh, pa);
  assert.strictEqual(right.x, offsetX + displayedW, "and its right edge");
  // Normalizing a clamped point lands exactly on 0 or 1, never outside.
  assert.strictEqual((left.x - offsetX) / displayedW, 0);
  assert.strictEqual((right.x - offsetX) / displayedW, 1);
  // A point already inside is untouched.
  assert.deepStrictEqual(clampToPhoto(450, 300, ow, oh, pa), { x: 450, y: 300 });
}

console.log("capture points: placed points drag immediately, adjusting never deletes");

// ── 4. Under-existing 3-wall: the roof-edge taps ─────────────────────────────
// Points 7-8 mark the EXISTING ROOF'S EDGE above the two front corners. The
// build cuts the overhang off flush there, so that edge — not the header the
// six solve points fix — is where the new walls stop.
// Mirrors getPointCount / buildWallCorners / upperSilhouette in app/camera.tsx.
const getPointCount = (wallCount, isUnderExisting = false) =>
  wallCount === 1 ? 4 : wallCount === 3 ? (isUnderExisting ? 8 : 6) : 5;

assert.strictEqual(getPointCount(3, false), 6, "a new-roof 3-wall stays at 6");
assert.strictEqual(getPointCount(3, true), 8, "under-existing adds the roof edge");
assert.strictEqual(getPointCount(2, true), 5, "the 2-wall L traces instead");

// They are stored OUTSIDE _6pt: solveCameraThreeWall maps each index of that
// array to a fixed world point, so an 8-long _6pt reaches the solver as two
// correspondences it has no world point for.
const buildWallCorners3 = (pts) => ({
  _6pt: pts.slice(0, 6),
  ...(pts.length > 6 ? { _roofpts: pts.slice(6) } : {}),
});
const eight = [[0.3,0.4],[0.7,0.3],[0.7,0.7],[0.3,0.6],[0.5,0.8],[0.2,0.7],[0.5,0.25],[0.2,0.37]];
const wc8 = buildWallCorners3(eight);
assert.strictEqual(wc8._6pt.length, 6, "the solver still gets exactly 6");
assert.strictEqual(wallCountFromWallCorners(wc8), 3);
// …and come back on reopen, in order, so the rep never re-taps them.
assert.deepStrictEqual(pointsFromWallCorners(wc8), eight, "8 points round trip");
// A 6-point capture (no roof edge) is unchanged.
assert.deepStrictEqual(
  pointsFromWallCorners(buildWallCorners3(eight.slice(0, 6))),
  eight.slice(0, 6),
);

function upperSilhouette(pts) {
  const sorted = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const hull = [];
  for (const p of sorted) {
    while (hull.length >= 2) {
      const a = hull[hull.length - 2];
      const b = hull[hull.length - 1];
      const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
      if (cross > 0) break;
      hull.pop();
    }
    hull.push(p);
  }
  return hull;
}
const P = (x, y) => ({ x, y });
// The real capture this was built from (test5, 1280x720). House top-left sits
// 80px BELOW the line between the two roof-edge corners because the front wall
// is in front of it — the clip must not dip down to it.
const houseL = P(485, 308), houseR = P(935, 237);
const roofL = P(253, 267), roofR = P(656, 177);
assert.deepStrictEqual(
  upperSilhouette([houseL, roofR, roofL, houseR]),
  [roofL, roofR, houseR],
  "hidden house corner dropped; the rest ordered left to right",
);
// Left-to-right and strictly x-ordered, whatever order the taps arrive in:
// applyUnderExisting walks the polyline as a monotone chain and would clip the
// wrong side of a self-intersecting one.
const out = upperSilhouette([houseR, roofL, houseL, roofR]);
assert.deepStrictEqual(out, [roofL, roofR, houseR], "tap order does not matter");
for (let i = 1; i < out.length; i++)
  assert.ok(out[i].x > out[i - 1].x, "x strictly increasing");
// A traced gable peak between the front corners is kept (it is above the line);
// a point sagging below one is dropped.
const peak = P(450, 120);
assert.ok(upperSilhouette([roofL, peak, roofR, houseR]).includes(peak), "peak kept");
assert.ok(!upperSilhouette([roofL, P(450, 260), roofR, houseR]).includes(P(450, 260)));
// Straight-on: both house tops hide behind the front wall and the silhouette is
// legitimately 2 points — which is why the renderer tests the roofline by
// IDENTITY with the house tops, not by length.
assert.strictEqual(
  upperSilhouette([P(300, 200), P(900, 200), P(400, 300), P(800, 300)]).length,
  2,
);

console.log("roof edge: 8 points for under-existing 3-wall, ordered silhouette");
