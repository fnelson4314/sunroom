// CAPTURE ASSIST (live 2026-11-14): a live outline of the room drawn from the
// plotted points. (Snapping points to the photo was built and removed.)
// Both exist because the taps are the weak link: measured over 109 saved
// captures, the points alone put the room's depth a median 11% off (CLAUDE.md,
// "THE PLOTTED POINTS CANNOT MEASURE A ROOM"). The rep used to place them
// blind and first saw the result a screen later.
//
// The outline needs NO dimensions and no camera solve, which is why it can run
// at capture time, before anything is typed: it is single-view geometry.
// Parallel edges of the room meet at a vanishing point in the photo, so the
// corners nobody clicked (the front wall's top) are found by intersecting
// lines through the corners somebody did.
//
// Pure, so tests/capture_assist.test.mjs can run it. Off unless the build sets
// EXPO_PUBLIC_CAPTURE_ASSIST=1 (the production export task and preview-build).

import type { Plumb } from "@/utils/photoPlumb";

export const CAPTURE_ASSIST = process.env.EXPO_PUBLIC_CAPTURE_ASSIST === "1";

export type Pt = { x: number; y: number };
export type Face = { poly: Pt[]; bays: [Pt, Pt][] };
export type Outline = {
  // Wall faces, each a quad in overlay pixels, back to front: the BOX the
  // points describe. Kept as quads because the geometry tests read them.
  walls: Pt[][];
  // What is DRAWN: each wall, cut to the traced roofline when there is one
  // (under an existing roof), with three bay lines that stop at the same line.
  faces: Face[];
  // The top of the room (wall tops joined), drawn as an outline only.
  top: Pt[] | null;
  // What the rep should fix, in their words, or null.
  issue: string | null;
};

// Homogeneous 2D: a point or a line is [a, b, c]. A cross product of two
// points is the line through them; of two lines, the point where they meet.
// It needs no special case for parallel lines (c comes out 0).
type H = [number, number, number];
const cross = (a: H, b: H): H => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const h = (p: Pt): H => [p.x, p.y, 1];
const lineOf = (a: Pt, b: Pt) => cross(h(a), h(b));
const finite = (p: H): Pt | null =>
  Math.abs(p[2]) < 1e-9 ? null : { x: p[0] / p[2], y: p[1] / p[2] };
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const len = (a: Pt) => Math.hypot(a.x, a.y);
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// The point every upright of the room heads for in the photo. A level camera
// puts it at infinity, which the homogeneous form handles without a branch.
//
// FROM THE PHOTO'S OWN EDGES (photoPlumb), NOT THE TWO CLICKED CORNERS: those
// sit close together, so meeting them stretches a few px of click error across
// the photo (a 7px slip leaned the AB corner 22px, 2026-11-24). Measured on 57
// real 3-wall captures: 0.92 deg off on average from the clicks, 0.26 from the
// photo. Without a photo reading, the clicked leans pulled towards what real
// photos look like (click noise 0.9 deg, roll 1.5, spread 5), never at face value.
function verticalVp(
  tl: Pt, bl: Pt, tr: Pt, br: Pt, c: Pt, width: number, plumb?: Plumb | null,
): H {
  let p = plumb;
  if (!p) {
    const lean = (t: Pt, b: Pt) => (Math.atan2(t.x - b.x, b.y - t.y) * 180) / Math.PI;
    const n = 1 / 0.9 ** 2;
    let a = 1 / 1.5 ** 2, b = 0, d = 1 / 5 ** 2, e = 0, f = 0;
    for (const [t, q] of [[tl, bl], [tr, br]]) {
      const x = ((t.x + q.x) / 2 - c.x) / width, l = lean(t, q);
      a += n; b += n * x; d += n * x * x; e += n * l; f += n * l * x;
    }
    const det = a * d - b * b;
    p = { roll: (e * d - b * f) / det, spread: (a * f - b * e) / det };
  }
  const { roll, spread } = p;
  const up = (x: number): H => {
    const r = ((roll + spread * x) * Math.PI) / 180;
    const at = { x: c.x + x * width, y: c.y };
    return lineOf(at, { x: at.x + 100 * Math.sin(r), y: at.y - 100 * Math.cos(r) });
  };
  return cross(up(-0.5), up(0.5));
}

// A corner nobody clicked: on the vertical through `foot`, and on the line
// from `top` towards the vanishing point `vp` (the direction that wall runs).
// Falls back to "the same post, moved over" when the construction is
// degenerate or lands somewhere a wall top cannot be.
function raised(foot: Pt, top: Pt, bottom: Pt, vp: H | null, vert: H): Pt {
  const post = sub(top, bottom);
  const plain = add(foot, post);
  if (!vp) return plain;
  const q = finite(cross(cross(h(top), vp), vert));
  if (!q) return plain;
  const up = sub(q, foot);
  const ratio = len(up) / Math.max(len(post), 1);
  const sameWay = up.x * post.x + up.y * post.y > 0;
  return sameWay && ratio > 0.3 && ratio < 4 ? q : plain;
}

// 2-wall L: the near corner's TOP when the rep did not click it. One unknown
// (how tall the post is in the photo), fixed by one fact: the horizon through
// the two walls' vanishing points is square to the line from the photo's
// CENTRE to the vertical vanishing point (the three directions of a room and
// the centre of the lens are tied together that way; with a level camera it
// reduces to "the horizon is level"). Scans for where that holds; null when it
// never does (a wall seen edge-on).
function cornerTop(
  tl: Pt, tr: Pt, br: Pt, bl: Pt, f: Pt, vert: H, vv: H, c: Pt,
): Pt | null {
  const post = mid(sub(tl, bl), sub(tr, br));
  const H0 = len(post);
  if (H0 < 4) return null;
  // Direction "up" at the near corner, along its own vertical line.
  const n = Math.hypot(vert[0], vert[1]) || 1;
  let u: Pt = { x: -vert[1] / n, y: vert[0] / n };
  if (u.x * post.x + u.y * post.y < 0) u = { x: -u.x, y: -u.y };
  const axis: Pt = { x: vv[0] - c.x * vv[2], y: vv[1] - c.y * vv[2] };
  const g = (k: number) => {
    const ft = add(f, { x: u.x * H0 * k, y: u.y * H0 * k });
    const vl = cross(lineOf(tl, ft), lineOf(bl, f));
    const vr = cross(lineOf(tr, ft), lineOf(br, f));
    const horizon = cross(vl, vr);
    // The horizon's normal is (a, b); it must be parallel to centre -> V.
    return horizon[0] * axis.y - horizon[1] * axis.x;
  };
  let best: number | null = null;
  let prevK = 0.4;
  let prev = g(prevK);
  for (let k = 0.45; k <= 3.001; k += 0.05) {
    const cur = g(k);
    if (prev === 0 || prev * cur < 0) {
      let lo = prevK, hi = k, glo = prev;
      for (let i = 0; i < 30; i++) {
        const m = (lo + hi) / 2, gm = g(m);
        if (glo * gm <= 0) hi = m;
        else { lo = m; glo = gm; }
      }
      const root = (lo + hi) / 2;
      // Several roots are possible; the real one is nearest the posts the rep
      // did click (the near corner is a little taller than the far ones).
      if (best === null || Math.abs(root - 1.15) < Math.abs(best - 1.15)) best = root;
    }
    prevK = k;
    prev = cur;
  }
  if (best === null) return null;
  return add(f, { x: u.x * H0 * best, y: u.y * H0 * best });
}

const angleBetween = (a: Pt, b: Pt) => {
  const d = (a.x * b.x + a.y * b.y) / (len(a) * len(b) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI;
};

// Where the traced roofline meets the (infinite) line through a and b, as the
// polyline position (segment index + fraction) and the point; the one nearest
// `near` when there are several. null when it never does.
//
// A TAP NEAR THE LINE COUNTS AS MEETING IT, projected onto it. From the yard
// Top A and Top C sit INSIDE the front corners, so the trace runs out to each
// front corner and turns back: it TOUCHES that corner's upright without
// crossing it, and a rep's tap over the corner lands a few pixels either side.
const NEAR_PX = 12;
function traceHit(
  trace: Pt[], a: Pt, b: Pt, near: Pt,
  // Only this stretch of the trace counts (a wall's bays must not stop on
  // another wall's roofline that happens to cross the same line).
  span: [number, number] = [-Infinity, Infinity],
): { at: number; p: Pt } | null {
  const L = lineOf(a, b);
  const n = Math.hypot(L[0], L[1]) || 1;
  const sd = (p: Pt) => (L[0] * p.x + L[1] * p.y + L[2]) / n;
  const hits: { at: number; p: Pt }[] = [];
  trace.forEach((v, i) => {
    const d = sd(v);
    if (Math.abs(d) <= NEAR_PX) hits.push({ at: i, p: { x: v.x - (d * L[0]) / n, y: v.y - (d * L[1]) / n } });
  });
  for (let i = 0; i + 1 < trace.length; i++) {
    const s0 = sd(trace[i]), s1 = sd(trace[i + 1]);
    if ((s0 > 0 && s1 > 0) || (s0 < 0 && s1 < 0) || s0 === s1) continue;
    const t = s0 / (s0 - s1);
    hits.push({ at: i + t, p: { x: trace[i].x + t * (trace[i + 1].x - trace[i].x), y: trace[i].y + t * (trace[i + 1].y - trace[i].y) } });
  }
  let best: { at: number; p: Pt } | null = null;
  for (const hh of hits) if (hh.at >= span[0] - 1e-9 && hh.at <= span[1] + 1e-9 && (!best || len(sub(hh.p, near)) < len(sub(best.p, near)))) best = hh;
  return best;
}

// UNDER AN EXISTING ROOF THE WALLS STOP AT THE TRACED LINE, not at their own
// box top: under a gable the front wall grows a peak, under a wing the side
// wall gets its slope. It is what the renderer does (walls built tall and cut
// to the trace in 2D), so the wireframe shows the shape the render will have.
// No dimensions are needed: each wall's two upright edges meet the trace, and
// the stretch of trace between them is that wall's top.
//
// MID-TRACE IT CONNECTS AS THE REP GOES (user, 2026-11-14: "most sales reps
// aren't going to know" to finish the trace before the gable appears). With
// only one upright met so far, the wall follows the taps that lie over it and
// closes to its own box corner on the other side, so the gable shows as soon
// as the peak is tapped. The house points (Top A, Top C, the trace's two ends)
// are never used for that: they sit on the house, not over this wall.
// ON A 3-WALL ONLY THE FRONT WALL WALKS: from the yard the side walls overlap
// the front wall in the picture (Top A/C sit inside the front corners), so a
// gable peak "lies over" a side wall too and was grabbed by it. A side wall
// waits for both of its ends. 2-wall walls meet at a near corner and do not
// overlap, so both may walk.
// q is [top-a, top-b, bottom-b, bottom-a].
function faceOf(q: Pt[], trace: Pt[] | null, mayWalk = true): Face {
  const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const box: Face = {
    poly: q,
    bays: [0.25, 0.5, 0.75].map((t) => [lerp(q[3], q[2], t), lerp(q[0], q[1], t)]),
  };
  if (!trace || trace.length < 3) return box;
  const ha = traceHit(trace, q[3], q[0], q[0]);
  const hb = traceHit(trace, q[2], q[1], q[1]);
  let top: Pt[];
  if (ha && hb && Math.abs(ha.at - hb.at) > 1e-6) {
    // The trace between the two, in the order a -> b.
    const lo = Math.min(ha.at, hb.at), hi = Math.max(ha.at, hb.at);
    const inner: Pt[] = [];
    for (let i = Math.floor(lo) + 1; i <= Math.ceil(hi) - 1 && i < trace.length; i++) inner.push(trace[i]);
    top = ha.at <= hb.at ? [ha.p, ...inner, hb.p] : [ha.p, ...inner.reverse(), hb.p];
  } else if ((ha || hb) && mayWalk) {
    // One side met: walk the taps over this wall away from it, then close to
    // the box corner on the other side.
    const from = (ha ?? hb)!;
    const La = lineOf(q[3], q[0]), Lb = lineOf(q[2], q[1]);
    const side = (L: H, p: Pt) => L[0] * p.x + L[1] * p.y + L[2];
    const over = (i: number) => i > 0 && i < trace.length - 1 &&
      side(La, trace[i]) * side(Lb, trace[i]) < 0;
    const walk = (dir: 1 | -1) => {
      const out: Pt[] = [];
      for (let i = dir > 0 ? Math.floor(from.at) + 1 : Math.ceil(from.at) - 1; over(i); i += dir) out.push(trace[i]);
      return out;
    };
    const fwd = walk(1), back = walk(-1);
    const taps = fwd.length >= back.length ? fwd : back;
    if (!taps.length) return box;
    top = ha ? [ha.p, ...taps, q[1]] : [q[0], ...taps.reverse(), hb!.p];
  } else return box;
  // Bay lines run up to this wall's own top, never another wall's roofline.
  const bays = [0.25, 0.5, 0.75].map((t): [Pt, Pt] => {
    const foot = lerp(q[3], q[2], t), head = lerp(q[0], q[1], t);
    return [foot, traceHit(top, foot, head, head)?.p ?? head];
  });
  return { poly: [...top, q[2], q[3]], bays };
}

// YOUR TAP IS THE CORNER. Under an existing roof the renderer takes the trace
// tap nearest each front ground corner (within 8% of the photo width, in x) as
// that corner's TOP and fits the camera to it (threeWallTrace / roofFit in
// server.js). The outline's own front corners are a guess from six points and
// can lean (user's screenshot, 2026-11-14: the guessed corner leaned 13px off a
// perfectly placed tap, so the gable never closed). So the outline adopts the
// same taps, by the same rule: the wall runs from the ground point to the tap.
// The trace's two ends are Top A / Top C on the house and are never adopted.
function adoptCorner(trace: Pt[], foot: Pt, tolX: number): Pt | null {
  let best: Pt | null = null;
  for (let i = 1; i < trace.length - 1; i++) {
    const d = Math.abs(trace[i].x - foot.x);
    if (d <= tolX && trace[i].y < foot.y && (!best || d < Math.abs(best.x - foot.x))) best = trace[i];
  }
  return best;
}

/**
 * The room's outline from the points placed so far, in the tap order the
 * camera uses (camera.tsx getPointLabels). Returns no walls until there are
 * enough points to draw one honestly.
 */
export function roomOutline(
  points: Pt[],
  wallCount: 1 | 2 | 3,
  // The photo's centre in the same pixels as the points: the 2-wall corner
  // construction needs it, and twice it is the photo's width for the corner
  // tolerance. The middle of the points is a fair stand-in.
  center?: Pt,
  // Under an existing roof: the traced roofline, [Top A, ...taps, Top C].
  trace?: Pt[] | null,
  // Which way is up, read off the photo, and the photo's width on screen.
  plumb?: Plumb | null,
  photoWidth?: number,
): Outline {
  const o = boxOutline(points, wallCount, center, plumb, photoWidth);
  const t = trace && trace.length >= 3 ? trace : null;
  let quads = o.walls;
  if (t && o.walls.length > 1) {
    const tolX = 0.08 * 2 * (center?.x ?? 400);
    quads = o.walls.map((q) => q.slice());
    if (wallCount === 3 && o.walls.length === 3) {
      // walls: A [tl, ftl, fl, bl], C [tr, ftr, fr, br], front [ftl, ftr, fr, fl]
      const l = adoptCorner(t, points[5], tolX), r = adoptCorner(t, points[4], tolX);
      if (l) { quads[0][1] = l; quads[2][0] = l; }
      if (r) { quads[1][1] = r; quads[2][1] = r; }
    } else if (wallCount === 2) {
      // walls: [tl, ft, f, bl], [tr, ft, f, br]
      const c = adoptCorner(t, points[4], tolX);
      if (c) { quads[0][1] = c; quads[1][1] = c; }
    }
  }
  return {
    ...o,
    faces: quads.map((q, i) => faceOf(q, t, !(wallCount === 3 && i < 2))),
    // The existing roof is in the photo; a box top drawn over it means nothing.
    top: t ? null : o.top,
  };
}

function boxOutline(
  points: Pt[],
  wallCount: 1 | 2 | 3,
  center?: Pt,
  plumb?: Plumb | null,
  photoWidth?: number,
): Omit<Outline, "faces"> {
  const none = { walls: [], top: null, issue: null };
  if (points.length < 4) return none;
  const [tl, tr, br, bl] = points;
  let issue: string | null = null;
  // The two house corners are both plumb in the world, so in the photo they
  // differ only by perspective: a few degrees. More means a misplaced point.
  if (angleBetween(sub(tl, bl), sub(tr, br)) > 9)
    issue = "The two house corners lean apart. Line each top point up over its bottom point.";
  if (tl.y >= bl.y || tr.y >= br.y)
    issue = "A top point is below its bottom point.";

  if (wallCount === 1) return { walls: [[tl, tr, br, bl]], top: null, issue };

  const c = center ?? mid(mid(tl, br), mid(tr, bl));
  const vv = verticalVp(tl, bl, tr, br, c, photoWidth ?? 2 * c.x, plumb);
  const vertAt = (q: Pt) => cross(h(q), vv);

  if (wallCount === 3) {
    const fr = points[4];
    const fl = points[5];
    if (!fr) return { walls: [], top: null, issue };
    if (!fl) {
      const ftr = raised(fr, tr, br, null, vertAt(fr));
      return { walls: [[tr, ftr, fr, br]], top: null, issue };
    }
    if (fl.x > fr.x)
      issue = "The two ground points look swapped: the right one goes first.";
    // Both side walls run the same way, so their ground lines meet at that
    // direction's vanishing point.
    const vp = cross(lineOf(bl, fl), lineOf(br, fr));
    const ftl = raised(fl, tl, bl, vp, vertAt(fl));
    const ftr = raised(fr, tr, br, vp, vertAt(fr));
    return {
      walls: [
        [tl, ftl, fl, bl],
        [tr, ftr, fr, br],
        [ftl, ftr, fr, fl],
      ],
      top: [tl, tr, ftr, ftl],
      issue,
    };
  }

  // 2-wall L: the far ends are 0/3 (left) and 1/2 (right); 4 is the near
  // ground corner both walls meet at, 5 its top when the rep clicked it.
  const f = points[4];
  if (!f) return { walls: [], top: null, issue };
  const ft =
    points[5] ??
    cornerTop(tl, tr, br, bl, f, vertAt(f), vv, c) ??
    add(f, mid(sub(tl, bl), sub(tr, br)));
  return {
    walls: [
      [tl, ft, f, bl],
      [tr, ft, f, br],
    ],
    top: null,
    issue,
  };
}
