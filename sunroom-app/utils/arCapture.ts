// AR CAPTURE (native iPad/iPhone app, modules/sightline-ar).
//
// ARKit already knows what the six (or five) plotted points exist to work out:
// where the device is, which way it points, its lens, and where the ground is,
// all in real units. So the rep never marks a point they can't see. They mark
// where the room meets the house (two taps, aimed with the centre circle, on
// ground ARKit has found), adjust a live full-size outline in the yard, and take
// the photo. Everything here is the arithmetic behind that, kept pure so
// tests/ar_capture.test.mjs can run it without a device.
//
// WHAT LEAVES THIS FILE is the SAME capture the camera screen writes by hand
// (_6pt for three walls or a patio cover, _5pt for two walls in a corner): the
// room's corners projected through the camera ARKit reported at the shutter.
// The backend, the renderer's solve (sunroom-3d/pnp.js) and Configure are
// unchanged, and the test round-trips the result through the real solver.
//
// The pose and lens are saved beside the points (wall_corners._ar), which no
// reader of the capture looks at today, so a later renderer can use the ARKit
// camera directly and skip the solve.
//
// Units: ARKit's world is METRES, y up. The room is described in FEET, as the
// configurator and the renderer describe it.

export type V3 = [number, number, number];
export type Pt = { x: number; y: number };

/**
 * flat:   three walls (or a patio cover) on a flat run of house wall; the
 *         solver's _6pt capture.
 * corner: two walls tucked into an inside corner of the house; the two ends
 *         meet real house corners. The solver's _5pt capture.
 * nook:   one wall closing a recessed opening (house on three sides); the two
 *         ends are the bottoms of the opening's sides. The solver's flat
 *         four-point capture, key "B".
 */
export type ArKind = "flat" | "corner" | "nook";

/** Metres in a foot. */
export const FT = 0.3048;

/**
 * The room as the rep has placed it. Ends are on the ground, in ARKit world
 * metres, LEFT then RIGHT as seen from where the rep stood (arRoomFromEnds
 * puts them in that order whatever order they were tapped in).
 */
export type ArRoom = {
  kind: ArKind;
  ends: [V3, V3];
  /** Horizontal unit vector from the house toward the yard (where the rep stood). */
  out: V3;
  /**
   * Feet.
   * flat:   W = width along the house, D = how far it comes out, H = wall
   *         height at the house.
   * corner: W = the RIGHT wall in the photo, D = the LEFT wall, H = wall height
   *         (the pair pnp.js calls wallW_C and wallW_B).
   */
  W: number;
  D: number;
  H: number;
  /** flat only: feet the room has been slid along the house from the left end. */
  slide: number;
};

// ─── Small vector kit ────────────────────────────────────────────────────────

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
  const n = len(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
const flat = (a: V3): V3 => [a[0], 0, a[2]];
const UP: V3 = [0, 1, 0];

/** Feet between two ground points, measured level (a sloping lawn doesn't stretch the room). */
export function groundFeet(a: V3, b: V3): number {
  return Math.hypot(b[0] - a[0], b[2] - a[2]) / FT;
}

// ─── Aiming ──────────────────────────────────────────────────────────────────

/**
 * Where the centre circle's ray meets the ground. Once the first end is set
 * the ground is held at THAT height, so the second end, the room and every
 * later aim sit on one level plane instead of following each bump of the lawn
 * ARKit finds. null when the ray points at or above the horizon.
 */
export function rayToGround(origin: V3, dir: V3, groundY: number): V3 | null {
  if (dir[1] > -1e-4) return null;
  const t = (groundY - origin[1]) / dir[1];
  if (!(t > 0) || t > 200) return null;
  return plus(origin, scale(dir, t));
}

// ─── The room ────────────────────────────────────────────────────────────────

/** Rounded to the nearest half inch, for sizes shown to the rep and sent on. */
export const roundFeet = (ft: number) => Math.round(ft * 24) / 24;

/**
 * The room the two ends imply. `from` is where the device stood when the
 * second end was set: it says which side of the house the yard is on, and so
 * which end is the LEFT one. `size` is the rough size from step 1, which the
 * corner case needs to split the line between the two house corners into its
 * two walls (the side panel adjusts it from there).
 */
export function arRoomFromEnds(
  kind: ArKind,
  a: V3,
  b: V3,
  from: V3,
  size: { W: number; D: number; H: number },
): ArRoom | null {
  const y = (a[1] + b[1]) / 2;
  let L: V3 = [a[0], y, a[2]];
  let R: V3 = [b[0], y, b[2]];
  const along = flat(minus(R, L));
  if (len(along) < 0.3) return null; // under a foot apart: not two ends
  let out = unit(cross(along, UP));
  // `out` must point at the rep. x̂ × ŷ = out in a right-handed world, so if
  // the rep is on the other side the ends were set right-to-left: swap them.
  if (dot(out, flat(minus(from, L))) < 0) {
    [L, R] = [R, L];
    out = scale(out, -1);
  }
  const c = groundFeet(L, R);
  if (kind === "nook") return { kind, ends: [L, R], out, W: roundFeet(c), D: 0, H: size.H, slide: 0 };
  if (kind === "flat") {
    return { kind, ends: [L, R], out, W: roundFeet(c), D: size.D, H: size.H, slide: 0 };
  }
  // Corner: the near corner sits on the circle through the two house corners
  // (the walls meet square). Split it in the rough size's proportion.
  const th = Math.atan2(size.W, size.D);
  return {
    kind,
    ends: [L, R],
    out,
    W: c * Math.sin(th),
    D: c * Math.cos(th),
    H: size.H,
    slide: 0,
  };
}

/** Feet between a corner room's two house corners (fixed once they're set). */
export const cornerSpan = (r: ArRoom) => groundFeet(r.ends[0], r.ends[1]);

/**
 * The best rigid move (a turn about straight up, then a shift) taking the
 * points `from` onto `to`: how far ARKit moved the anchors of the points the
 * rep set when it corrected its map. Everything else the rep set (the room's
 * sizes, the heights) is carried along with it, so the room keeps its shape
 * and follows the ground it was set on. One point: a shift only.
 */
export function pinMove(from: V3[], to: V3[]): (p: V3) => V3 {
  const n = Math.min(from.length, to.length);
  if (!n) return (p) => p;
  const mean = (ps: V3[]) => scale(ps.slice(0, n).reduce(plus, [0, 0, 0] as V3), 1 / n);
  const cf = mean(from);
  const ct = mean(to);
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    const f = minus(from[i], cf);
    const t = minus(to[i], ct);
    a += f[0] * t[0] + f[2] * t[2];
    b += f[0] * t[2] - f[2] * t[0];
  }
  const th = Math.atan2(b, a);
  const c = Math.cos(th);
  const s = Math.sin(th);
  return (p) => {
    const d = minus(p, cf);
    return [ct[0] + c * d[0] - s * d[2], ct[1] + d[1], ct[2] + s * d[0] + c * d[2]];
  };
}

/** The room carried by `move` (pinMove): its ends move, its facing turns. */
export function movedRoom(r: ArRoom, move: (p: V3) => V3): ArRoom {
  const e0 = move(r.ends[0]);
  return { ...r, ends: [e0, move(r.ends[1])], out: minus(move(plus(r.ends[0], r.out)), e0) };
}

/**
 * THE LINE-UP CHECK BEFORE THE PHOTO (2026-12-16). Walking round the house to
 * the photo spot, the device's map drifts and the room drifts with it (a foot
 * or two per hundred feet walked, outdoors), so it sits off the real house
 * when the photo is taken. The rep aims again at where each end of the room
 * meets the house, from where the photo will be taken, and the WHOLE room
 * moves to those two points: turned about up and shifted, its size kept, so
 * every point (the trace, the corner) moves with it. `movedFt` is how far
 * the furthest end moved.
 */
export function alignedRoom(r: ArRoom, aimed: [V3, V3]): { room: ArRoom; movedFt: number } {
  const room = movedRoom(r, pinMove([...r.ends], aimed));
  const movedFt = Math.max(len(minus(room.ends[0], r.ends[0])), len(minus(room.ends[1], r.ends[1]))) / FT;
  return { room, movedFt };
}

/**
 * A corner room with its LEFT wall set to `D` feet; the right wall follows so
 * the two still meet square between the same two house corners.
 */
export function withCornerDepth(r: ArRoom, D: number): ArRoom {
  const c = cornerSpan(r);
  const d = Math.max(1, Math.min(c - 1, D));
  return { ...r, D: d, W: Math.sqrt(Math.max(0, c * c - d * d)) };
}

/**
 * A corner room whose two new walls meet EXACTLY at `c`, the spot the rep
 * aimed at, and run to (as near as they can) the two ends on the house.
 *
 * Before (2026-12-10) the corner was held on the circle through the two ends
 * (the walls meet square only there), so when the ends were a little off the
 * corner could not reach the spot the rep knew was right: "it won't let me
 * reach out that far". Now the corner is where they put it. The walls still
 * meet square (the renderer draws square rooms), so their directions are the
 * least-squares fit: each end moves round the corner as little as it can,
 * the end of the shorter wall more. Which side is the yard comes from the
 * corner too (it is always on the yard side of the ends), not from where the
 * rep stood, which flipped the room when they stood inside it.
 */
export function cornerRoomThrough(r: ArRoom, c: V3): ArRoom | null {
  const y = (r.ends[0][1] + r.ends[1][1]) / 2;
  let [L, R] = r.ends;
  const C: V3 = [c[0], y, c[2]];
  // Ends ordered so that out (= along x up) points at the corner.
  if (dot(flat(minus(C, L)), cross(flat(minus(R, L)), UP)) < 0) [L, R] = [R, L];
  const a = flat(minus(L, C));
  const b = flat(minus(R, C));
  const la = len(a);
  const lb = len(b);
  if (la < FT || lb < FT) return null; // a wall under a foot long is no room
  const alpha = Math.atan2(a[2], a[0]);
  const beta = Math.atan2(b[2], b[0]);
  const s = a[0] * b[2] - a[2] * b[0] >= 0 ? 1 : -1;
  let e = beta - alpha - (s * Math.PI) / 2;
  e = Math.atan2(Math.sin(e), Math.cos(e));
  const t = (e * lb * lb) / (la * la + lb * lb);
  const a2 = alpha + t;
  const b2 = a2 + (s * Math.PI) / 2;
  const L2: V3 = [C[0] + la * Math.cos(a2), y, C[2] + la * Math.sin(a2)];
  const R2: V3 = [C[0] + lb * Math.cos(b2), y, C[2] + lb * Math.sin(b2)];
  const out = unit(cross(flat(minus(R2, L2)), UP));
  return { ...r, kind: "corner", ends: [L2, R2], out, D: la / FT, W: lb / FT, slide: 0 };
}

/**
 * How far (metres) an end may give so a corner aimed a little off square
 * still goes exactly where it was aimed: taps are good to a few inches, and
 * this is what let the corner reach the spot the rep knew was right.
 */
export const CORNER_GIVE = 0.45;
/** How far (metres) past that reach the aim goes before the ends give nothing. */
const CORNER_FADE = 0.9;

/**
 * The half circle through a corner room's two ends: wherever the corner is on
 * it, the two new walls meet square with the ends exactly where they are.
 * `side` is which side of the ends it is on (+1: the side `cross(R - L, up)`
 * points to, which is `out` for a room from arRoomFromEnds). The range keeps
 * each new wall 3 ft or longer. phi runs from 0 at the second end to π at the
 * first.
 */
function cornerArc(r: ArRoom, side: 1 | -1) {
  const [L, R] = r.ends;
  const y = (L[1] + R[1]) / 2;
  const M: V3 = [(L[0] + R[0]) / 2, y, (L[2] + R[2]) / 2];
  const along = flat(minus(R, L));
  const rho = len(along) / 2;
  const u = unit(along);
  const n = scale(unit(cross(along, UP)), side);
  // The wall to R is 2·rho·sin(phi/2), the one to L 2·rho·cos(phi/2): 3 ft
  // or more, so with all the give each new wall is still over a foot.
  const k = Math.min(Math.SQRT1_2, (1.5 * FT) / Math.max(rho, 1e-6));
  const phiMin = 2 * Math.asin(k);
  const phiMax = 2 * Math.acos(k);
  /** The point `dist` from the centre at `phi` (on the curve: dist = rho). */
  const at = (phi: number, dist = rho): V3 => [
    M[0] + dist * (Math.cos(phi) * u[0] + Math.sin(phi) * n[0]),
    y,
    M[2] + dist * (Math.cos(phi) * u[2] + Math.sin(phi) * n[2]),
  ];
  /**
   * Where `p` is round the curve (phi, kept in range) and how far from the
   * centre. A point over the line on the house side counts as its mirror
   * image in the yard, so an aim crossing the line moves nothing suddenly.
   */
  const polar = (p: V3) => {
    const d = flat(minus(p, M));
    const raw = Math.abs(Math.atan2(dot(d, n), dot(d, u)));
    return { phi: Math.max(phiMin, Math.min(phiMax, raw)), raw, dist: len(d) };
  };
  return { M, n, rho, phiMin, phiMax, at, polar };
}

/**
 * Which side of its two ends a corner room's corner is going (+1: the side
 * `out` was on when the ends were set). The aim says which, but only once it
 * is well over the line between the ends, a quarter of the way across
 * (between 2 and 6.5 ft): waved back and forth over that line while the rep
 * looks around, the room stays where it is instead of flipping round into
 * the house (user, 2026-12-10: "it spins the room all around"). Standing
 * inside the room when the ends were set (out pointing at the house) is put
 * right by the first aim out in the yard.
 */
export function cornerSide(r: ArRoom, aim: V3, prev: 1 | -1): 1 | -1 {
  const [L, R] = r.ends;
  const along = flat(minus(R, L));
  const off = dot(flat(minus(aim, L)), unit(cross(along, UP))) * prev;
  const flip = Math.max(0.6, Math.min(2, len(along) / 4));
  return off < -flip ? (prev === 1 ? -1 : 1) : prev;
}

/**
 * The corner room the rep is aiming at, with its two ends HELD where they
 * set them (user, 2026-12-10: "the 2 points don't stay in place ... it spins
 * the room all around"). Before, the corner went exactly to the circle
 * wherever it was and both ends swung round it to keep the walls square
 * (cornerRoomThrough): aimed anywhere but the right spot, the ends flew feet
 * from where they were set and the room turned with them.
 *
 * Now the corner goes round the half circle through the ends (cornerArc),
 * where the walls meet square and the ends stay exactly put, to the aim's
 * bearing from the middle of the ends; then in or out from there toward the
 * aim as far as the ends can give (CORNER_GIVE). Aimed at the right spot, a
 * little off the curve because a tap was a little off, it goes exactly there,
 * as before; aimed anywhere else, it slides along the curve with the ends
 * put, and it never jumps as the aim moves.
 */
export function cornerRoomAimed(r: ArRoom, aim: V3, side: 1 | -1): ArRoom | null {
  const arc = cornerArc(r, side);
  const { phi, raw, dist } = arc.polar(aim);
  const [L, R] = r.ends;
  // s = 0: on the curve, square with the ends exactly put; s = 1: as far in
  // or out from the centre as the aim.
  const along = (s: number) => arc.at(phi, arc.rho + (dist - arc.rho) * s);
  // How far off square the two walls would meet there: it only grows going
  // in or out from the curve, so the reach below never jumps about.
  const offSquare = (c: V3) => {
    const a = flat(minus(L, c));
    const b = flat(minus(R, c));
    return Math.abs(Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b) || 1)))) - Math.PI / 2);
  };
  // The most it may be off: what moves an end CORNER_GIVE as the walls are
  // squared up (cornerRoomThrough turns the end of the longer wall by the
  // share shorter² / (sum of squares), the other end by the rest), less a
  // little because the walls' lengths change on the way out from the curve.
  const la = len(flat(minus(L, along(0))));
  const lb = len(flat(minus(R, along(0))));
  const most = Math.min(0.26, (0.85 * CORNER_GIVE * (la * la + lb * lb)) / (la * lb * Math.max(la, lb) || 1));
  let reach = 1;
  if (offSquare(along(1)) > most) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (offSquare(along(mid)) <= most) lo = mid;
      else hi = mid;
    }
    reach = lo;
  }
  // Out of reach: the further past it the aim is, the less the ends give, so
  // a look round the yard leaves them exactly where they were set.
  const past = groundFeet(arc.at(raw, dist), along(reach)) * FT;
  const s = reach * Math.max(0, 1 - past / CORNER_FADE);
  const room = cornerRoomThrough(r, along(s));
  return room && dot(room.out, arc.n) > 0 ? room : cornerRoomThrough(r, along(0));
}

/**
 * The half circle a corner room's corner meets square on, dashed on the
 * ground, so the rep can see where to aim.
 */
export function cornerArcShapes(r: ArRoom, side: 1 | -1): ArShape[] {
  const arc = cornerArc(r, side);
  if (!(arc.phiMax > arc.phiMin)) return [];
  // One dash and one gap (the native view's 15 cm and 10 cm) per piece.
  const n = Math.max(2, Math.round((arc.rho * (arc.phiMax - arc.phiMin)) / 0.25));
  const points: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const p = arc.at(arc.phiMin + ((arc.phiMax - arc.phiMin) * i) / n);
    points.push([p[0], p[1] + 0.004, p[2]]);
  }
  return [{ kind: "line", points, color: OUTLINE, width: 0.012, dashed: true }];
}

/**
 * The room with one of its points set again (0: left end, 1: right end) at
 * `p`, the rest kept: a flat room or nook keeps its depth and side, a corner
 * room keeps its corner (as near as the walls can meet square with the other
 * end where it is: the other end stays put, cornerRoomAimed).
 */
export function withEndAt(r: ArRoom, which: 0 | 1, p: V3): ArRoom | null {
  const ends: [V3, V3] = which === 0 ? [p, r.ends[1]] : [r.ends[0], p];
  if (r.kind === "corner") {
    // The corner is on the side `out` points to; an end moved past the other is no room.
    if (dot(cross(flat(minus(ends[1], ends[0])), UP), r.out) <= 0) return null;
    return cornerRoomAimed({ ...r, ends }, cornerWorld(r), 1);
  }
  const y = (ends[0][1] + ends[1][1]) / 2;
  const L: V3 = [ends[0][0], y, ends[0][2]];
  const R: V3 = [ends[1][0], y, ends[1][2]];
  const along = flat(minus(R, L));
  if (len(along) < 0.3) return null;
  const out = unit(cross(along, UP));
  // The yard stays on the side it was on: an end moved past the other is no room.
  if (dot(out, r.out) < 0) return null;
  return { ...r, ends: [L, R], out, W: roundFeet(groundFeet(L, R)), slide: 0 };
}

/**
 * Where an aim meets the ground. A hit on the plane found right there (a
 * native build from 2026-12-10 on reports it) is the best; otherwise the ray
 * meets the level of the main ground. NOT ARKit's first hit on any found
 * plane stretched to infinity: a table top or a step found anywhere in the
 * yard is "hit" first, and from across the yard 10 cm of height error moves
 * the point half a metre (user: "it doesn't put the building where those
 * are").
 */
export function groundPoint(
  a:
    | { origin?: V3; direction?: V3; hit?: V3; localHit?: V3; estHit?: V3; wallHit?: V3; meshHit?: V3; meshUp?: number }
    | null
    | undefined,
  groundY: number | null | undefined,
): V3 | null {
  if (!a) return null;
  // THE LIDAR MESH IS THE MEASURED SURFACE (builds with "mesh", 2026-12-16):
  // where the circle meets the lawn, the slab or the wall, as scanned, rather
  // than a flat plane fitted nearby. Facing up it is the ground there, unless
  // it is far off the ground's level (a table, a bench, a step: more than
  // MESH_GROUND_M). Facing sideways it is a wall, handled as wallHit below.
  let wallHit = a.wallHit;
  let meshGround: V3 | null = null;
  if (a.meshHit && a.meshUp != null) {
    if (a.meshUp >= 0.8 && (groundY == null || Math.abs(a.meshHit[1] - groundY) <= MESH_GROUND_M)) {
      meshGround = a.meshHit;
    } else if (Math.abs(a.meshUp) <= 0.35 && a.origin) {
      const nearer = !wallHit || len(minus(a.meshHit, a.origin)) < len(minus(wallHit, a.origin));
      if (nearer) wallHit = a.meshHit;
    }
  }
  let p: V3 | null = meshGround ?? a.localHit ?? null;
  if (!p && a.origin && a.direction && groundY != null) {
    // MEASUREMENTS AN INCH OR THREE LONG (user, 2026-12-13, an iPhone with
    // no LiDAR). Where no plane has been found under the circle the ray met
    // the main ground's level, and wherever the real ground there sits lower
    // (a patio edge, a dip, a lawn below a slab) the ray runs on past it:
    // every point a little further from the device than the spot aimed at,
    // so every length came out long. ARKit's own estimate of the ground right
    // there (feature points; builds with "walls") gives that spot's level,
    // when it is within 15 cm of the ground's (more is a step or a bench).
    const y = a.estHit && Math.abs(a.estHit[1] - groundY) < 0.15 ? a.estHit[1] : groundY;
    p = rayToGround(a.origin, a.direction, y);
  }
  if (!p) p = a.hit ?? null;
  // A wall found where the circle is, nearer than that ground point: the
  // circle is on the wall's foot (where the room meets the house), and the ray
  // went on through it to the ground's level under the house. The point is
  // the wall's foot, not inches inside the house: an end set there made the
  // room that much deeper, and wider when aimed at from the side.
  if (p && wallHit && a.origin) {
    const toWall = len(minus(wallHit, a.origin));
    if (toWall < len(minus(p, a.origin)) - 0.02) p = [wallHit[0], p[1], wallHit[2]];
  }
  return p;
}
/** How far (metres) an up-facing mesh hit may sit off the ground's level and still be the ground. */
export const MESH_GROUND_M = 0.4;

/**
 * WALK TO EACH POINT (user, 2026-12-13: "require being within about 6 ft and
 * looking down"). From far off, a shallow ray turns a little error in the
 * ground's height into a lot along the ground, always outward. Close and
 * steep it is a fraction of an inch. A point is set from within 7 ft, the
 * device at least 30 degrees above it.
 */
export const AIM_MAX_FT = 7;
export const AIM_MIN_STEEP = 30;
export function closeEnough(reach: { feet: number; steep: number }): boolean {
  return reach.feet <= AIM_MAX_FT && reach.steep >= AIM_MIN_STEEP;
}

/** The middle of a few aims, axis by axis: one shaky frame doesn't move the point. */
export function medianPoint(points: V3[]): V3 | null {
  if (!points.length) return null;
  const mid = (vs: number[]) => {
    const a = [...vs].sort((x, y) => x - y);
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };
  return [mid(points.map((p) => p[0])), mid(points.map((p) => p[1])), mid(points.map((p) => p[2]))];
}

/**
 * How far away an aimed point is (feet, level) and how steeply the device
 * looks down at it (degrees). A shallow look, far off, puts the point a long
 * way out for a little height error, so the rep is told to walk closer.
 */
export function aimReach(from: V3, p: V3): { feet: number; steep: number } {
  const d = Math.hypot(p[0] - from[0], p[2] - from[2]);
  return { feet: d / FT, steep: (Math.atan2(from[1] - p[1], d) * 180) / Math.PI };
}

/**
 * A flat room with its front wall moved to stand over `p`, a point on the
 * ground the rep aimed at: the depth is how far `p` is out from the house.
 */
export function withFrontAt(r: ArRoom, p: V3): ArRoom {
  const [L] = r.ends;
  const D = dot(flat(minus(p, L)), r.out) / FT;
  return { ...r, D: roundFeet(Math.max(3, Math.min(40, D))) };
}

/**
 * THE FRONT STEP'S LINE (user, 2026-12-13: on a 3-wall room "the walls that
 * come together and make the corner ... were a few inches southeast of that
 * circle"). The circle sets how far out the front wall stands, not where its
 * corners are: they stay square to the house over the two ends, so a circle
 * on a corner only lands on it when the ends and that corner are exactly
 * square. Drawn here: the front wall's line on the ground at the circle's
 * own height, run past both corners, so the circle is seen ON the line it
 * moves. Where the ground at the circle is higher or lower than the room's
 * floor (the ends' level), short plumb lines join the corners to it, so a
 * slope reads as a slope and not as the room missing the circle.
 */
export function frontLineShapes(r: ArRoom, aim: V3 | null): ArShape[] {
  if (!aim || r.kind !== "flat") return [];
  const w = (p: V3) => roomToWorld(r, p);
  const q = worldToRoom(r, aim);
  const y = q[1];
  const x0 = Math.min(0, q[0]) - 2;
  const x1 = Math.max(r.W, q[0]) + 2;
  const shapes: ArShape[] = [
    { kind: "line", points: [w([x0, y + 0.02, r.D]), w([x1, y + 0.02, r.D])], color: OUTLINE, width: 0.015, dashed: true },
  ];
  if (Math.abs(y) > 1 / 12)
    for (const x of [0, r.W])
      shapes.push({ kind: "line", points: [w([x, 0, r.D]), w([x, y, r.D])], color: OUTLINE, width: 0.012 });
  return shapes;
}

/**
 * The aim held still: the last point kept while a new one is within `tol`
 * metres of it. The status comes eight times a second and every one moved the
 * aim by a hair, so everything drawn from it (the room following the circle,
 * the trace's cross) was rebuilt each time even with the device held still.
 */
export function steadyPoint(prev: V3 | null, next: V3 | null, tol = 0.004): V3 | null {
  if (!next || !prev) return next;
  return Math.abs(next[0] - prev[0]) < tol && Math.abs(next[1] - prev[1]) < tol && Math.abs(next[2] - prev[2]) < tol ? prev : next;
}

/** A ring on the ground where the centre circle is aiming. */
export function guideShapes(aim: V3 | null): ArShape[] {
  if (!aim) return [];
  const ring: V3[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ring.push([aim[0] + 0.12 * Math.cos(a), aim[1] + 0.005, aim[2] + 0.12 * Math.sin(a)]);
  }
  return [{ kind: "line", points: ring, color: OUTLINE, width: 0.02 }];
}

/**
 * Pins where the rep set the room's points (green), kept on show while it is
 * adjusted, so a room that doesn't start where they aimed is plain to see.
 */
export function pinShapes(points: V3[]): ArShape[] {
  return points.map((p) => {
    const ring: V3[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ring.push([p[0] + 0.09 * Math.cos(a), p[1] + 0.006, p[2] + 0.09 * Math.sin(a)]);
    }
    return { kind: "line", points: ring, color: "#27ae60", width: 0.02 } as ArShape;
  });
}

/** The ground points a room was set by: its two ends, and a corner room's corner. */
export function roomPins(r: ArRoom): V3[] {
  return r.kind === "corner" ? [r.ends[0], cornerWorld(r), r.ends[1]] : [...r.ends];
}

/** A corner room's near corner (where its two new walls meet), in world metres. */
export function cornerWorld(r: ArRoom): V3 {
  return roomToWorld(r, [0, 0, r.D]);
}

/** The room's frame: origin on the ground at the left end, x along, y up, z out. */
function frame(r: ArRoom) {
  const [L, R] = r.ends;
  if (r.kind !== "corner") {
    const x = unit(flat(minus(R, L)));
    return { O: plus(L, scale(x, r.slide * FT)), x, z: r.out };
  }
  // Corner: x runs along the FRONT (right) wall, z along the LEFT wall, out
  // toward the yard; the same frame pnp.js solveCamera uses.
  const c = cornerSpan(r);
  const th = Math.atan2(r.W, r.D);
  void c;
  const along = unit(flat(minus(R, L)));
  const zc = plus(scale(along, Math.cos(th)), scale(r.out, Math.sin(th)));
  const xc = plus(scale(along, Math.sin(th)), scale(r.out, -Math.cos(th)));
  return { O: L, x: unit(xc), z: unit(zc) };
}

/** A point in the room's frame (feet) to ARKit world (metres). */
export function roomToWorld(r: ArRoom, p: V3): V3 {
  const f = frame(r);
  return plus(
    f.O,
    plus(scale(f.x, p[0] * FT), plus(scale(UP, p[1] * FT), scale(f.z, p[2] * FT))),
  );
}

/**
 * The room's corners in the order the camera screen taps them (camera.tsx
 * getPointLabels), in the room's own frame, feet. The same frames pnp.js
 * solves in, so these ARE the world points of the capture.
 *   flat:   top-left, top-right, bottom-right, bottom-left (on the house),
 *           right front corner, left front corner.
 *   corner: left house corner top, right house corner top, right house corner
 *           bottom, left house corner bottom, the near corner on the ground.
 */
export function roomCornersFt(r: ArRoom): V3[] {
  const { W, D, H } = r;
  if (r.kind === "nook") return [[0, H, 0], [W, H, 0], [W, 0, 0], [0, 0, 0]];
  if (r.kind === "flat") {
    return [[0, H, 0], [W, H, 0], [W, 0, 0], [0, 0, 0], [W, 0, D], [0, 0, D]];
  }
  return [[0, H, 0], [W, H, D], [W, 0, D], [0, 0, 0], [0, 0, D]];
}

/** Each wall as [top-a, top-b, bottom-b, bottom-a], in the room's frame, feet. */
export function roomWallsFt(r: ArRoom): V3[][] {
  const { W, D, H } = r;
  if (r.kind === "nook") return [[[0, H, 0], [W, H, 0], [W, 0, 0], [0, 0, 0]]];
  if (r.kind === "flat") {
    return [
      [[0, H, 0], [0, H, D], [0, 0, D], [0, 0, 0]],
      [[0, H, D], [W, H, D], [W, 0, D], [0, 0, D]],
      [[W, H, D], [W, H, 0], [W, 0, 0], [W, 0, D]],
    ];
  }
  return [
    [[0, H, 0], [0, H, D], [0, 0, D], [0, 0, 0]],
    [[0, H, D], [W, H, D], [W, 0, D], [0, 0, D]],
  ];
}

// ─── What the AR view draws ──────────────────────────────────────────────────

/**
 * One thing for the native view to draw, in ARKit world metres.
 * fill: a flat convex polygon. line: a polyline (dashed = broken into dashes).
 */
export type ArShape = (
  | {
      kind: "fill";
      points: V3[];
      color: string;
      opacity: number;
      /** Opaque (a panel, the roof): the native view lets it hide what is behind it. */
      solid?: boolean;
    }
  | { kind: "line"; points: V3[]; color: string; width: number; dashed?: boolean }
) & {
  /** Moves with this part when it opens (ArMotion.part). */
  part?: string;
};

/**
 * Something in the design that opens on a tap, as in the 3D view (scene.html
 * markSwing / markSlider): a door leaf swings on its hinge, a sliding door's
 * leaf or a window's sash slides over the fixed half. World metres.
 */
export type ArMotion = {
  /** The shapes that move carry this as their `part`. */
  part: string;
  /** A tap anywhere on the unit opens all of its parts (a French door's two leaves). */
  unit: string;
  kind: "swing" | "slide";
  /** swing: a point on the hinge's upright axis. */
  pivot: V3;
  /** swing: radians about world up (right-handed, as SceneKit turns), fully open. */
  angle: number;
  /** slide: the move when fully open. */
  travel: V3;
  /** The unit's opening, for finding what a tap landed on. */
  hit: V3[];
};

/** 3D view: SLIDE_MS, and the 1.45 rad a hinged door swings (markSwing). */
export const OPEN_MS = 520;
export const SWING_RAD = 1.45;

const OUTLINE = "#ffffff";
const ACCENT = "#2f80ed";

/** The live outline (step 4): see-through walls, white edges, bay lines. */
export function outlineShapes(r: ArRoom): ArShape[] {
  const w = (p: V3) => roomToWorld(r, p);
  const shapes: ArShape[] = [];
  for (const q of roomWallsFt(r)) {
    const pts = q.map(w);
    shapes.push({ kind: "fill", points: pts, color: ACCENT, opacity: 0.18 });
    shapes.push({ kind: "line", points: [...pts, pts[0]], color: OUTLINE, width: 0.025 });
    // Upright bay lines every ~4 ft, so the outline reads as a room at a glance.
    const run = Math.hypot(q[1][0] - q[0][0], q[1][2] - q[0][2]);
    const bays = Math.max(1, Math.round(run / 4));
    for (let i = 1; i < bays; i++) {
      const t = i / bays;
      const lerp = (a: V3, b: V3): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      shapes.push({ kind: "line", points: [w(lerp(q[3], q[2])), w(lerp(q[0], q[1]))], color: OUTLINE, width: 0.012 });
    }
  }
  return shapes;
}

/**
 * Step 3: the ends set so far and where the centre circle is aiming. The
 * dashed line is where the side wall will stand (flat), or the line between the
 * two house corners (corner).
 */
export function aimShapes(kind: ArKind, left: V3 | null, aim: V3 | null, out: V3 | null, depthFt: number): ArShape[] {
  const shapes: ArShape[] = [];
  const marker = (p: V3, color: string): ArShape => {
    const r = 0.12;
    const ring: V3[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ring.push([p[0] + r * Math.cos(a), p[1] + 0.005, p[2] + r * Math.sin(a)]);
    }
    return { kind: "line", points: ring, color, width: 0.02 };
  };
  if (left) {
    shapes.push(marker(left, "#27ae60"));
    if (kind === "flat" && out) {
      const tip = plus(left, scale(out, depthFt * FT));
      shapes.push({ kind: "line", points: [left, tip], color: OUTLINE, width: 0.015, dashed: true });
    }
  }
  if (aim) {
    shapes.push(marker(aim, OUTLINE));
    if (left) shapes.push({ kind: "line", points: [left, aim], color: OUTLINE, width: 0.015, dashed: true });
  }
  return shapes;
}

/** Every point of every shape, for the native "is the whole room in view" check. */
export function shapePoints(shapes: ArShape[]): V3[] {
  return shapes.flatMap((s) => s.points);
}

// ─── The camera at the shutter ───────────────────────────────────────────────

/**
 * What the native capture() reports alongside the photo.
 *   transform:  camera-to-world, ARKit axes (x right, y up, z out of the
 *               screen), column-major 4x4 (simd_float4x4's columns in order).
 *   fx..cy:     the lens, in pixels of the SENSOR image (sensorWidth x
 *               sensorHeight, always landscape).
 *   orientation:how the sensor image was turned to save it upright, as
 *               CGImagePropertyOrientation: up (landscape right), right
 *               (portrait: turned 90° clockwise), down (landscape left), left
 *               (portrait upside down).
 *   width/height: the saved photo.
 */
export type ArCameraInfo = {
  transform: number[];
  fx: number;
  fy: number;
  cx: number;
  cy: number;
  sensorWidth: number;
  sensorHeight: number;
  orientation: "up" | "right" | "down" | "left";
  width: number;
  height: number;
};

/** A world point (metres) to pixels of the SAVED photo, or null when behind the lens. */
export function projectToPhoto(cam: ArCameraInfo, X: V3): Pt | null {
  const T = cam.transform;
  // Columns of the camera-to-world rotation, and the camera's position.
  const c0: V3 = [T[0], T[1], T[2]];
  const c1: V3 = [T[4], T[5], T[6]];
  const c2: V3 = [T[8], T[9], T[10]];
  const t: V3 = [T[12], T[13], T[14]];
  const d = minus(X, t);
  // World to ARKit camera axes (Rᵀ d), then to image axes: y down, z forward.
  const x = dot(c0, d);
  const y = -dot(c1, d);
  const z = -dot(c2, d);
  if (z < 0.05) return null;
  const u = (cam.fx * x) / z + cam.cx;
  const v = (cam.fy * y) / z + cam.cy;
  const Ws = cam.sensorWidth;
  const Hs = cam.sensorHeight;
  let p: Pt;
  let rw: number;
  switch (cam.orientation) {
    case "right":
      p = { x: Hs - v, y: u };
      rw = Hs;
      break;
    case "down":
      p = { x: Ws - u, y: Hs - v };
      rw = Ws;
      break;
    case "left":
      p = { x: v, y: Ws - u };
      rw = Hs;
      break;
    default:
      p = { x: u, y: v };
      rw = Ws;
  }
  // A photo saved at another resolution than the frame's (it should not be,
  // but a resize on the way must not move the points).
  const k = cam.width / rw;
  return { x: p.x * k, y: p.y * k };
}

/** The camera's height above the room's ground, feet. */
export function cameraHeightFt(cam: ArCameraInfo, r: ArRoom): number {
  return (cam.transform[13] - r.ends[0][1]) / FT;
}

// ─── The capture ─────────────────────────────────────────────────────────────

export type ArCaptureResult = {
  /** What the camera screen would have written: _6pt or _5pt, 0-1 of the photo, plus _ar. */
  wallCorners: Record<string, unknown>;
  box: { box_x1: number; box_y1: number; box_x2: number; box_y2: number };
  /** The sizes for Configure (camera.tsx → configure ar_dims), feet. */
  dims: ArDims;
};

/**
 * What AR measured, for Configure (feet). H is the WALL height: under an
 * existing roof the eave, read off the trace. mount: Configure's mount height
 * (the roof at the house, or a gable's peak), when it was measured. Under an
 * existing roof, shape and fill: the gable or wings the trace showed, and
 * whether the rep left them filled.
 */
export type ArDims = {
  kind: ArKind;
  W: number;
  D: number;
  H: number;
  mount?: number;
  shape?: "gable" | "studio";
  fill?: boolean;
};

/** How far outside the photo a corner may land and still be marked (0-1 units). */
const EDGE = 0.02;

/**
 * The capture from the room and the camera at the shutter, or a reason in the
 * rep's words when there isn't one.
 */
export function arCapture(
  r: ArRoom,
  cam: ArCameraInfo,
  opts: { roofline?: V3[]; dims?: Partial<Omit<ArDims, "kind" | "W" | "D">> } = {},
): ArCaptureResult | { issue: string } {
  const pts: number[][] = [];
  for (const c of roomCornersFt(r)) {
    const p = projectToPhoto(cam, roomToWorld(r, c));
    if (!p) return { issue: "Part of the room was behind the camera. Step back so the whole room is in view." };
    const n = [p.x / cam.width, p.y / cam.height];
    if (n.some((v) => v < -EDGE || v > 1 + EDGE))
      return { issue: "Part of the room was outside the photo. Step back or turn so the whole room is in view." };
    pts.push(n.map((v) => Math.min(1, Math.max(0, v))));
  }
  // Under an existing roof: the traced underside, as the camera screen stores
  // it ([Top A, ...taps, Top C], 0-1 of the photo). Its ends ARE the first two
  // points, as on the camera screen. The roof edge may run a little past the
  // photo's edge; it is clamped like the corners, with more room.
  let roofline: number[][] | null = null;
  if (opts.roofline && opts.roofline.length >= 2) {
    const inner: number[][] = [];
    for (const X of opts.roofline.slice(1, -1)) {
      const p = projectToPhoto(cam, X);
      if (!p) return { issue: "Part of the roof edge was behind the camera. Step back so the whole room is in view." };
      const n = [p.x / cam.width, p.y / cam.height];
      if (n.some((v) => v < -0.1 || v > 1.1))
        return { issue: "Part of the roof edge was outside the photo. Step back or turn so it is in view." };
      inner.push(n.map((v) => Math.min(1, Math.max(0, v))));
    }
    roofline = [pts[0], ...inner, pts[1]];
  }
  const h = cameraHeightFt(cam, r);
  if (h < 1 || h > 40)
    return { issue: "The ground was lost. Point at the ground, wait for the grid, and set the ends again." };
  // The box is the structure's points only, as on the camera screen.
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const W = roundFeet(r.W);
  const D = roundFeet(r.D);
  // The points are the room as drawn (under an existing roof, its walls at
  // the trace's house ends, as the camera screen's Top A and Top C); the
  // sizes are what was measured, which can differ (the eave).
  const H = roundFeet(opts.dims?.H ?? r.H);
  const x = opts.dims ?? {};
  const extra: Partial<ArDims> = {
    ...(x.mount != null && x.mount > H + 0.1 ? { mount: roundFeet(x.mount) } : {}),
    ...(x.shape ? { shape: x.shape } : {}),
    ...(x.fill != null ? { fill: x.fill } : {}),
  };
  return {
    wallCorners: {
      [r.kind === "flat" ? "_6pt" : r.kind === "corner" ? "_5pt" : "B"]: pts,
      ...(roofline ? { _roofline: roofline } : {}),
      _ar: {
        v: 1,
        kind: r.kind,
        dims: { W, D, H, ...extra },
        // The room in the camera's frame isn't needed to redraw it: the pose
        // and lens are, so a future renderer can skip the solve.
        camera: {
          transform: cam.transform,
          fx: cam.fx,
          fy: cam.fy,
          cx: cam.cx,
          cy: cam.cy,
          sensorWidth: cam.sensorWidth,
          sensorHeight: cam.sensorHeight,
          orientation: cam.orientation,
        },
        corners: roomCornersFt(r).map((c) => roomToWorld(r, c)),
        ...(opts.roofline ? { roofline: opts.roofline } : {}),
      },
    },
    box: {
      box_x1: Math.min(...xs),
      box_y1: Math.min(...ys),
      box_x2: Math.max(...xs),
      box_y2: Math.max(...ys),
    },
    dims: { kind: r.kind, W, D, H, ...extra },
  };
}

// ─── The top: a roof edge traced above the walls, or a nook's opening ────────
//
// Under an existing roof the walls stop at the roof's underside, and on the
// camera screen the rep traces that line on the photo. Here the rep aims the
// centre circle at the underside, wall by wall. A point in the air can't be
// found by ARKit (there is no surface there), but the wall it sits above is
// known: the aim ray meets that wall's plane, extended upward, at exactly the
// point aimed at. The same goes for the top of a nook's opening.

/**
 * One aimed point on the top edge, feet: which wall (roomWallsFt order) it is
 * above, how far along that wall (0 = the end nearer the left house end, 1 =
 * the other), and its height above the ground. Kept per wall rather than as a
 * point, so it stays on its wall if the room is resized afterwards.
 */
export type TopTap = { wall: number; u: number; y: number };

/** A world point (metres) in the room's own frame (feet). */
export function worldToRoom(r: ArRoom, P: V3): V3 {
  const f = frame(r);
  const d = minus(P, f.O);
  return [dot(d, f.x) / FT, d[1] / FT, dot(d, f.z) / FT];
}

/** Each wall's run on the ground, from its first end to its second, as (x, z) feet. */
export function wallRuns(r: ArRoom): [[number, number], [number, number]][] {
  return roomWallsFt(r).map((q) => [
    [q[0][0], q[0][2]],
    [q[1][0], q[1][2]],
  ]);
}

/**
 * Where the aim ray (world origin, direction) meets wall `wall`'s plane, or
 * null when it misses the wall (aimed past either end, or behind the device)
 * or lands somewhere a roof edge can't be (under 3 ft, over 30 ft).
 */
export function topTap(r: ArRoom, wall: number, origin: V3, dir: V3): TopTap | null {
  const run = wallRuns(r)[wall];
  if (!run) return null;
  const f = frame(r);
  const o = worldToRoom(r, origin);
  const d: V3 = [dot(dir, f.x), dir[1], dot(dir, f.z)];
  const [a, b] = run;
  const e = [b[0] - a[0], b[1] - a[1]];
  // o + t d = a + u e, in x and z.
  const det = d[0] * -e[1] - d[2] * -e[0];
  if (Math.abs(det) < 1e-9) return null;
  const rx = a[0] - o[0];
  const rz = a[1] - o[2];
  const t = (rx * -e[1] - rz * -e[0]) / det;
  const u = (d[0] * rz - d[2] * rx) / det;
  if (t <= 0 || u < -0.15 || u > 1.15) return null;
  const y = o[1] + t * d[1];
  if (!(y >= 3 && y <= 30)) return null;
  return { wall, u: Math.min(1, Math.max(0, u)), y };
}

/**
 * The top edge from its taps: a point at each house end, at every join of two
 * walls (where the renderer looks for the front corners' tops) and at every
 * tap, in order round the walls, room feet. Between taps the height runs
 * straight; past the first and last it stays level. `ends` are the heights at
 * the two house ends (Top A and Top C on the camera screen). Null with no taps.
 */
/**
 * The traced top as a height along the walls: `s` runs round the walls from
 * the first house end (feet), `yAt(s)` is the height there. Between taps the
 * height runs straight; past the first and last it stays level.
 */
function traceProfile(r: ArRoom, taps: TopTap[]) {
  if (!taps.length) return null;
  const runs = wallRuns(r);
  const lens = runs.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
  const start: number[] = [];
  lens.reduce((acc, l, i) => ((start[i] = acc), acc + l), 0);
  const total = lens.reduce((a, b) => a + b, 0);
  const sOf = (t: TopTap) => (start[t.wall] ?? 0) + t.u * (lens[t.wall] ?? 0);
  const samples = taps
    .filter((t) => t.wall < runs.length)
    .map((t) => ({ s: sOf(t), y: t.y }))
    .sort((p, q) => p.s - q.s);
  if (!samples.length) return null;
  const yAt = (s: number) => {
    if (s <= samples[0].s) return samples[0].y;
    for (let i = 1; i < samples.length; i++) {
      const [p, q] = [samples[i - 1], samples[i]];
      if (s <= q.s) return q.s > p.s ? p.y + ((q.y - p.y) * (s - p.s)) / (q.s - p.s) : q.y;
    }
    return samples[samples.length - 1].y;
  };
  /** The point on the walls' line at `s`, at the trace's height there. */
  const at = (s: number, y = yAt(s)): V3 => {
    let i = 0;
    while (i < runs.length - 1 && s > start[i] + lens[i]) i++;
    const u = lens[i] ? Math.min(1, Math.max(0, (s - start[i]) / lens[i])) : 0;
    const [a, b] = runs[i];
    return [a[0] + (b[0] - a[0]) * u, y, a[1] + (b[1] - a[1]) * u];
  };
  return { runs, lens, start, total, samples, yAt, at };
}

export function topChain(r: ArRoom, taps: TopTap[]): { points: V3[]; ends: [number, number] } | null {
  const pr = traceProfile(r, taps);
  if (!pr) return null;
  const { runs, start, total, samples, yAt, at } = pr;
  const NEAR = 0.25;
  const marks = [0, total, ...samples.map((p) => p.s)];
  for (let i = 1; i < runs.length; i++)
    if (!samples.some((p) => Math.abs(p.s - start[i]) < NEAR)) marks.push(start[i]);
  const ss = marks
    .map((s) => Math.min(total, Math.max(0, s)))
    .sort((a, b) => a - b)
    .filter((s, i, all) => i === 0 || s - all[i - 1] > 1e-6);
  return { points: ss.map((s) => at(s)), ends: [yAt(0), yAt(total)] };
}

/**
 * The room with its height read off the traced top: the walls' height at the
 * house is the mean of the two house ends (the camera screen's Top A and Top C
 * share one height in the solve, too). A nook's level top: the mean of its taps.
 */
export function withTopHeight(r: ArRoom, taps: TopTap[], level: boolean): ArRoom {
  if (!taps.length) return r;
  if (level) return { ...r, H: taps.reduce((a, t) => a + t.y, 0) / taps.length };
  const chain = topChain(r, taps);
  return chain ? { ...r, H: (chain.ends[0] + chain.ends[1]) / 2 } : r;
}

/** The traced top in ARKit world metres, for arCapture's roofline. */
export function topLineWorld(r: ArRoom, taps: TopTap[]): V3[] | null {
  const chain = topChain(r, taps);
  return chain ? chain.points.map((p) => roomToWorld(r, p)) : null;
}

/**
 * MOUNT HEIGHT, AIMED (user, 2026-12-13: "is there some way we can
 * distinguish between mount height and wall height?"). Where a new roof meets
 * the house: the rep aims at the house wall there (where the ledger goes, or
 * the gable's peak) and the aim ray meets the house. A room off a flat wall:
 * the house is the plane through its two ends. A corner room: the house walls
 * run through each end, so the height is read straight above the end nearer
 * the aim. Feet above the room's ground, or null when the aim is off the
 * house (past either end by over 3 ft, behind the device) or at a height no
 * roof meets a house (under 5 ft, over 30 ft).
 */
export function mountTap(r: ArRoom, origin: V3, dir: V3): { y: number; at: V3 } | null {
  const f = frame(r);
  const o = worldToRoom(r, origin);
  const d: V3 = [dot(dir, f.x), dir[1], dot(dir, f.z)];
  if (r.kind !== "corner") {
    if (Math.abs(d[2]) < 1e-6) return null;
    const t = -o[2] / d[2];
    if (!(t > 0)) return null;
    const x = o[0] + t * d[0];
    const y = o[1] + t * d[1];
    if (x < -3 || x > r.W + 3 || !(y >= 5 && y <= 30)) return null;
    return { y, at: [x, y, 0] };
  }
  let best: { y: number; at: V3; miss: number } | null = null;
  for (const E of r.ends) {
    const e = worldToRoom(r, E);
    const h = d[0] * d[0] + d[2] * d[2];
    if (h < 1e-9) continue;
    const t = ((e[0] - o[0]) * d[0] + (e[2] - o[2]) * d[2]) / h;
    if (!(t > 0)) continue;
    const miss = Math.hypot(o[0] + t * d[0] - e[0], o[2] + t * d[2] - e[2]);
    const y = o[1] + t * d[1] - e[1];
    if (miss > 3 || !(y >= 5 && y <= 30)) continue;
    if (!best || miss < best.miss) best = { y, at: [e[0], y, e[2]], miss };
  }
  return best ? { y: best.y, at: best.at } : null;
}

/**
 * The mount step: the room's outline, the line on the house where the roof
 * would meet it (solid once set, dashed where the circle is aiming), and the
 * slope down to the walls' top at the front so the rep sees the roof's pitch.
 */
export function mountShapes(r: ArRoom, mount: number | null, aim: { y: number; at: V3 } | null): ArShape[] {
  const w = (p: V3) => roomToWorld(r, p);
  const shapes: ArShape[] = [...outlineShapes(r)];
  const ledger = (y: number, dashed: boolean, color: string) => {
    if (r.kind === "corner") {
      for (const E of r.ends) {
        const e = worldToRoom(r, E);
        shapes.push({ kind: "line", points: [w([e[0], 0, e[2]]), w([e[0], y, e[2]])], color, width: 0.02, dashed: true });
        const tick = 0.8;
        shapes.push({ kind: "line", points: [w([e[0] - tick, y, e[2]]), w([e[0] + tick, y, e[2]])], color, width: 0.03 });
      }
      return;
    }
    shapes.push({ kind: "line", points: [w([0, y, 0]), w([r.W, y, 0])], color, width: 0.03, dashed });
    // The roof's edges down to the front wall's top.
    if (y > r.H + 0.1)
      for (const x of [0, r.W])
        shapes.push({ kind: "line", points: [w([x, y, 0]), w([x, r.H, r.D])], color, width: 0.015, dashed: true });
  };
  if (mount != null) ledger(mount, false, ROOFLINE);
  if (aim) {
    ledger(aim.y, true, OUTLINE);
    const c = aim.at;
    shapes.push({ kind: "line", points: [w([c[0] - 0.5, c[1], c[2]]), w([c[0] + 0.5, c[1], c[2]])], color: OUTLINE, width: 0.03 });
    shapes.push({ kind: "line", points: [w([c[0], c[1] - 0.5, c[2]]), w([c[0], c[1] + 0.5, c[2]])], color: OUTLINE, width: 0.03 });
  }
  return shapes;
}

/** Under this much rise (feet) the existing roof reads as level: nothing to fill. */
const LEVEL_RISE = 4 / 12;

/**
 * THE EXISTING ROOF, READ OFF THE TRACE (user, 2026-12-13). A rep under a
 * studio cover set the walls to the front's height and got a box with empty
 * wings; set to the height at the house, the walls would have been right
 * only after the photo was cut to the trace. Neither is something to know.
 * The trace already says both heights, so the rep never picks:
 *   eave:  the lowest the roof comes down over the walls, the WALL height
 *          (where the walls' header goes, what Configure prices them at).
 *   mount: the highest, Configure's mount height (the top of the wings at
 *          the house, or the gable's peak).
 *   shape: where the rise is. A peak inside one wall is a gable over it; a
 *          wall rising end to end is a wing. Null when the roof is level.
 */
export function existingRoofFrom(
  r: ArRoom,
  taps: TopTap[],
): { eave: number; mount: number; shape: "gable" | "studio" | null } | null {
  const pr = traceProfile(r, taps);
  const chain = topChain(r, taps);
  if (!pr || !chain) return null;
  const ys = chain.points.map((p) => p[1]);
  const eave = Math.min(...ys);
  const mount = Math.max(...ys);
  if (mount - eave < LEVEL_RISE) return { eave, mount, shape: null };
  let gable = 0;
  let wing = 0;
  pr.runs.forEach((_, i) => {
    const s0 = pr.start[i];
    const s1 = s0 + pr.lens[i];
    const y0 = pr.yAt(s0);
    const y1 = pr.yAt(s1);
    const inside = pr.samples.filter((p) => p.s > s0 + 0.5 && p.s < s1 - 0.5).map((p) => p.y);
    if (inside.length) gable = Math.max(gable, Math.max(...inside) - Math.max(y0, y1));
    wing = Math.max(wing, Math.abs(y1 - y0));
  });
  return { eave, mount, shape: gable >= wing ? "gable" : "studio" };
}

const WING_GLASS = "#9fd3ff";

/**
 * The walls drawn up to the traced roof, as they will be built: the walls to
 * the eave (the wall height), and above it, where the roof is higher, the
 * wing or gable glass up to the roof with a rail at the eave. `fill` off is
 * "walls only": they stop at the eave and the roof above is left as it is,
 * its line dashed. Drawn in upright strips between the taps so every fill is
 * convex. `lit`: the wall being traced, drawn brighter.
 */
export function tracedWallShapes(r: ArRoom, taps: TopTap[], fill: boolean, lit = -1): ArShape[] {
  const pr = traceProfile(r, taps);
  const ex = existingRoofFrom(r, taps);
  if (!pr || !ex) return outlineShapes(r);
  const w = (p: V3) => roomToWorld(r, p);
  const shapes: ArShape[] = [];
  const eave = ex.shape ? ex.eave : ex.mount;
  const top = (s: number) => (fill || !ex.shape ? pr.yAt(s) : eave);
  pr.runs.forEach((_, i) => {
    const s0 = pr.start[i];
    const s1 = s0 + pr.lens[i];
    // Where the line bends inside this wall, and where it crosses the eave:
    // each strip is then wholly wall or wholly wing.
    const cuts = [s0, s1, ...pr.samples.map((p) => p.s).filter((s) => s > s0 && s < s1)].sort((a, b) => a - b);
    const ss: number[] = [];
    cuts.forEach((s, k) => {
      if (k > 0) {
        const p = cuts[k - 1];
        const [yp, yq] = [pr.yAt(p), pr.yAt(s)];
        if ((yp - eave) * (yq - eave) < 0) ss.push(p + ((eave - yp) / (yq - yp)) * (s - p));
      }
      ss.push(s);
    });
    const op = i === lit ? 0.3 : 0.18;
    for (let k = 1; k < ss.length; k++) {
      const [a, b] = [ss[k - 1], ss[k]];
      if (b - a < 1e-4) continue;
      const [ta, tb] = [top(a), top(b)];
      const lo = (y: number) => Math.min(y, eave);
      shapes.push({ kind: "fill", points: [pr.at(a, lo(ta)), pr.at(b, lo(tb)), pr.at(b, 0), pr.at(a, 0)].map(w), color: ACCENT, opacity: op });
      if (fill && ex.shape && (ta > eave + 0.01 || tb > eave + 0.01)) {
        const pts: V3[] = [pr.at(a, Math.max(ta, eave)), pr.at(b, Math.max(tb, eave)), pr.at(b, eave), pr.at(a, eave)];
        shapes.push({ kind: "fill", points: pts.map(w), color: WING_GLASS, opacity: 0.4 });
      }
    }
    // The wall's frame: its ends, the ground line, and the top.
    const edge = (s: number) => shapes.push({ kind: "line", points: [w(pr.at(s, 0)), w(pr.at(s, top(s)))], color: OUTLINE, width: 0.025 });
    edge(s0);
    edge(s1);
    shapes.push({ kind: "line", points: [w(pr.at(s0, 0)), w(pr.at(s1, 0))], color: OUTLINE, width: 0.025 });
    if (ex.shape) shapes.push({ kind: "line", points: [w(pr.at(s0, eave)), w(pr.at(s1, eave))], color: OUTLINE, width: fill ? 0.02 : 0.025 });
    // Upright bay lines every ~4 ft, up to the eave, as on the outline.
    const bays = Math.max(1, Math.round(pr.lens[i] / 4));
    for (let k = 1; k < bays; k++) {
      const s = s0 + (pr.lens[i] * k) / bays;
      shapes.push({ kind: "line", points: [w(pr.at(s, 0)), w(pr.at(s, Math.min(eave, top(s))))], color: OUTLINE, width: 0.012 });
    }
  });
  // The roof's underside: solid where the walls reach it, dashed where it is
  // left as it is above them.
  const chain = topChain(r, taps);
  if (chain && chain.points.length >= 2)
    shapes.push({ kind: "line", points: chain.points.map(w), color: ROOFLINE, width: 0.03, dashed: !fill && !!ex.shape });
  return shapes;
}

const ROOFLINE = "#f2994a";

/**
 * The trace step: the wall being traced lit up, the line so far in orange,
 * and a cross where the circle is aiming on that wall.
 */
export function topShapes(r: ArRoom, taps: TopTap[], wall: number, aim: TopTap | null, marksOnly = false): ArShape[] {
  const w = (p: V3) => roomToWorld(r, p);
  const shapes: ArShape[] = [];
  // marksOnly: the walls and the line are tracedWallShapes', only the taps
  // and the aim are drawn here.
  const quad = marksOnly ? null : roomWallsFt(r)[wall];
  if (quad) shapes.push({ kind: "fill", points: quad.map(w), color: ACCENT, opacity: 0.3 });
  const chain = marksOnly ? null : topChain(r, taps);
  if (chain && chain.points.length >= 2)
    shapes.push({ kind: "line", points: chain.points.map(w), color: ROOFLINE, width: 0.03 });
  const run = wallRuns(r);
  const dotAt = (t: TopTap, color: string, size: number): ArShape[] => {
    const [a, b] = run[t.wall];
    const x = a[0] + (b[0] - a[0]) * t.u;
    const z = a[1] + (b[1] - a[1]) * t.u;
    const ax = (b[0] - a[0]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    const az = (b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    return [
      { kind: "line", points: [w([x - ax * size, t.y, z - az * size]), w([x + ax * size, t.y, z + az * size])], color, width: 0.025 },
      { kind: "line", points: [w([x, t.y - size, z]), w([x, t.y + size, z])], color, width: 0.025 },
    ];
  };
  for (const t of taps) shapes.push(...dotAt(t, ROOFLINE, 0.4));
  if (aim) shapes.push(...dotAt(aim, OUTLINE, 0.6));
  return shapes;
}

// ─── Configure ───────────────────────────────────────────────────────────────

/**
 * The walls' widths and heights the capture measured, in INCHES by wall id,
 * for Configure to start from. Which wall is which:
 *   flat (3 walls): A and C are the sides (D), B runs along the house (W).
 *   corner AB: A is the left wall (D), B the right (W).
 *   corner BC: B is the left wall (D), C the right (W). The same pair the
 *   renderer reads (server.js getPnPDims).
 * Roof only: the cover's width and depth.
 */
export function wallSizesFromAr(
  dims: ArDims,
  opts: { roofOnly: boolean; combo: "AB" | "BC" | null },
): {
  walls: { id: "A" | "B" | "C"; widthIn: string; heightIn: string }[];
  /** A cover's width, depth and post height (the front beam's). */
  roofOnly?: { widthIn: string; depthIn: string; heightIn: string };
} {
  const inch = (ft: number) => String(Math.round(ft * 12));
  if (opts.roofOnly)
    return { walls: [], roofOnly: { widthIn: inch(dims.W), depthIn: inch(dims.D), heightIn: inch(dims.H) } };
  if (dims.kind === "nook") return { walls: [{ id: "B", widthIn: inch(dims.W), heightIn: inch(dims.H) }] };
  const pairs: ["A" | "B" | "C", number][] =
    dims.kind === "flat"
      ? [["A", dims.D], ["B", dims.W], ["C", dims.D]]
      : opts.combo === "AB"
        ? [["A", dims.D], ["B", dims.W]]
        : [["B", dims.D], ["C", dims.W]];
  return { walls: pairs.map(([id, ft]) => ({ id, widthIn: inch(ft), heightIn: inch(dims.H) })) };
}

/** A saved ar_dims route param, checked, or null. */
export function readArDims(raw: string | undefined | null): ArDims | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 200;
    const kindOk = d?.kind === "flat" || d?.kind === "corner" || d?.kind === "nook";
    if (!kindOk || !ok(d.W) || !(d.kind === "nook" ? d.D === 0 || ok(d.D) : ok(d.D)) || !ok(d.H)) return null;
    return {
      kind: d.kind,
      W: d.W,
      D: d.D,
      H: d.H,
      ...(ok(d.mount) && d.mount > d.H ? { mount: d.mount } : {}),
      ...(d.shape === "gable" || d.shape === "studio" ? { shape: d.shape } : {}),
      ...(typeof d.fill === "boolean" ? { fill: d.fill } : {}),
    };
  } catch {
    return null;
  }
}

/** Feet and inches for the panel, e.g. 16' 6". */
export function feetLabel(ft: number): string {
  const total = Math.round(ft * 12);
  const f = Math.floor(total / 12);
  const i = total - f * 12;
  return i ? `${f}' ${i}"` : `${f}'`;
}

// ─── See it in the yard (the finished design) ────────────────────────────────

/** What fills a unit's main opening. */
export type ArUnitKind = "glass" | "oper" | "door" | "solid" | "existing" | "screen" | "screen_door";

/** One unit of a wall, as the AR view draws it. Feet. */
export type ArDesignUnit = {
  widthFt: number;
  kind: ArUnitKind;
  /** The band across the top of the unit; 0 = none. */
  transomFt: number;
  transomSolid: boolean;
  /** The band across the bottom; 0 = none. */
  kneewallFt: number;
  solidKneewall: boolean;
  /**
   * The half an operable window's sash or a sliding door's moving leaf SITS
   * on (it travels toward the other half), or a swing door's handle side.
   * Sides as seen from the yard. Not Configure's SlideDir, which is travel.
   */
  slide: "left" | "right";
  /** A swing door (entry, storm, french) rather than a slider. */
  hinged: boolean;
  /** Which way a swing door opens: entry and French in, storm and screen doors out (scene.html). */
  swing?: "in" | "out";
  /** A French door: two leaves hinged at the jambs, meeting in the middle. */
  pair?: boolean;
};

/** One wall of the design, its units left to right as seen from the yard. */
export type ArDesignWall = {
  id: "A" | "B" | "C";
  units: ArDesignUnit[];
  /**
   * A screen room's gable or wing coming down below the eave by this much on
   * the wall that carries it (the room transom, screenGableFlatIn): the units
   * stop that much lower and the gable is five-sided. 0 or absent = none.
   */
  flatFt?: number;
};

/**
 * What the AR view needs of a configured design. W, D, H as on ArRoom (the
 * walls' sizes from Configure, not the capture's), the frame colour, each
 * wall's units, and the roof.
 */
export type ArDesign = {
  kind: ArKind;
  W: number;
  D: number;
  H: number;
  frame: string;
  /** none: under an existing roof, or a nook (the house is the roof). */
  roof: "studio" | "gable" | "none";
  roofOnly: boolean;
  walls: ArDesignWall[];
  /** The roof's height at the house (studio) or at its ridge (gable), from
   *  Configure's mount height; 0 = a standard pitch. */
  peakFt: number;
  /** Which pair a two-wall room is: it decides which way its roof runs, the
   *  same as the 3D view (scene.html, gableOnFront and the studio flip). */
  combo: "AB" | "BC" | null;
  /** What closes the gable end or the studio's wings; none = a cover's open gable. */
  gableFill: "glass" | "solid" | "screen" | "none";
  /**
   * Under an existing roof: the gable or the wings filled up to it (Configure's
   * "Add gable or wing" and the existing roof's shape), up to peakFt. Null or
   * absent: walls only.
   */
  existingFill?: "gable" | "studio" | null;
  /** How many panes the gable or the wings are split into (Configure's gableGlass.count). */
  gablePanes?: number;
  /** A screen room: mesh where a sunroom has glass. */
  screen: boolean;
  /** A new room deck: the room stands on it, this high. */
  deckFt: number;
  /** A patio cover's posts across the front, corners included. */
  posts: number;
  /** A gable cover's posts down each side, the front corner not counted; 0 = a studio's ledger. */
  postsSide?: number;
};

type SourceWall = {
  id: "A" | "B" | "C";
  widthIn: string;
  heightIn: string;
  units: number;
  panelTypes: string[];
  unitWidths?: string[];
  unitKneewallHeights?: string[];
  unitTransomHeights?: string[];
  unitMaterials?: { kneewall?: "glass" | "solid"; transom?: "glass" | "solid" }[];
  unitDoorStyles?: string[];
  unitSlideDirs?: string[];
  unitHandleSides?: string[];
  gableGlass?: { glassType: string; count?: number } | null;
};

/** The part of Configure's state the design is read from (hooks/useConfigureState). */
export type ArDesignSource = {
  roofStyle: string | null;
  roofOnlySubStyle: "gable" | "studio" | null;
  numberOfWalls: 1 | 2 | 3 | null;
  wallCombo: "AB" | "BC" | null;
  wallColor: "white" | "tan" | "bronze" | null;
  defaultKneewallHeightIn: string;
  defaultTransomHeightIn?: string;
  mountHeight?: string;
  /** Under an existing roof: fill the gable or wings up to it, and which. */
  includeGableWings?: boolean;
  underExistingShape?: "gable" | "studio" | null;
  roofOnlyWidthIn: string;
  roofOnlyDepthIn: string;
  roofOnlyWallHeightIn: string;
  roofOnlyFrontPosts?: string;
  roofOnlySidePosts?: string;
  roofOnlyGableSolid?: boolean;
  selectedProductLine?: { wall_system?: string } | null;
  walls: SourceWall[];
  screenRoom?: {
    walls: { id: string; widthIn: string; heightIn: string; unitWidths: string[]; unitTypes: string[]; gableGlass?: { glassType: string; count?: number } | null }[];
    kneewall: { enabled: boolean; heightIn: string; walls?: string[] };
    transom: { enabled: boolean; heightIn: string };
  };
};

const FRAME_HEX = { white: "#f2f2ee", tan: "#c9b48e", bronze: "#4b3a2b" } as const;

/** Configure's panel types (PANEL_TYPE_FEATURE_MAP): what each one draws. */
function unitFrom(pt: string): { kind: ArUnitKind; transom: boolean; kneewall: boolean } {
  switch (pt) {
    case "fixed_transom": return { kind: "glass", transom: true, kneewall: false };
    case "fixed_kneewall": return { kind: "glass", transom: false, kneewall: true };
    case "fixed_tk": return { kind: "glass", transom: true, kneewall: true };
    case "oper_kneewall": return { kind: "oper", transom: false, kneewall: true };
    case "oper_tk": return { kind: "oper", transom: true, kneewall: true };
    case "door": return { kind: "door", transom: false, kneewall: false };
    case "door_t": return { kind: "door", transom: true, kneewall: false };
    case "solid_panel": return { kind: "solid", transom: false, kneewall: false };
    case "existing": return { kind: "existing", transom: false, kneewall: false };
    default: return { kind: "glass", transom: false, kneewall: false };
  }
}

/**
 * The design to draw, or a reason it can't be. Under an existing roof the
 * walls are drawn without a roof: the house's own is already there.
 * `deckFt`: a new room deck's height (deckForBackend), which the room stands on.
 */
export function arDesignFrom(s: ArDesignSource, deckFt = 0): ArDesign | { issue: string } {
  const num = (v: string | undefined, fallback: number) => {
    const n = parseFloat(v ?? "");
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const frame = FRAME_HEX[s.wallColor ?? "white"];
  const mount = num(s.mountHeight, 0) / 12;
  const base = { frame, combo: s.wallCombo, deckFt: Math.max(0, deckFt), posts: 2, postsSide: 0, screen: false };
  if (s.roofStyle === "roof_only") {
    const H = num(s.roofOnlyWallHeightIn, 108) / 12;
    const W = num(s.roofOnlyWidthIn, 192) / 12;
    const D = num(s.roofOnlyDepthIn, 144) / 12;
    // The posts Configure prices (useConfigureState roofOnlyPostLayout): a
    // studio's across the front by its width, a gable's three (always odd, one
    // under the peak) and more down each side by its depth.
    const gable = s.roofOnlySubStyle === "gable";
    const typed = (v?: string) => Math.max(0, Math.floor(parseFloat(v ?? "") || 0));
    const fo = typed(s.roofOnlyFrontPosts);
    const front = gable ? (fo ? Math.max(3, fo % 2 ? fo : fo + 1) : 3) : fo ? Math.max(2, fo) : Math.max(2, Math.ceil(W / 8) + 1);
    const side = gable ? typed(s.roofOnlySidePosts) || Math.max(1, Math.ceil(D / 8)) : 0;
    return {
      ...base,
      kind: "flat",
      W,
      D,
      H,
      roof: s.roofOnlySubStyle === "gable" ? "gable" : "studio",
      roofOnly: true,
      walls: [],
      peakFt: mount > H + 0.25 ? mount : 0,
      combo: null,
      gableFill: s.roofOnlyGableSolid ? "solid" : "none",
      posts: front,
      postsSide: side,
    };
  }
  if (s.numberOfWalls !== 1 && s.numberOfWalls !== 2 && s.numberOfWalls !== 3)
    return { issue: "Choose how many walls first." };
  const existing = s.roofStyle === "under_existing";
  const ids: ("A" | "B" | "C")[] =
    s.numberOfWalls === 1 ? ["B"] : s.numberOfWalls === 3 ? ["A", "B", "C"] : s.wallCombo === "AB" ? ["A", "B"] : ["B", "C"];
  const screen = s.selectedProductLine?.wall_system === "2_inch" && !!s.screenRoom?.walls?.length;
  const kneeDefault = num(s.defaultKneewallHeightIn, 0) / 12;
  const transomDefault = num(s.defaultTransomHeightIn, 0) / 12;
  // Units sharing what the typed widths leave, as the configurator lays them out.
  const widths = (widthFt: number, n: number, typedIn: string[]) => {
    const typed = typedIn.slice(0, n).map((v) => parseFloat(v));
    const fixed = typed.filter((v) => Number.isFinite(v) && v > 0);
    const left = Math.max(0, widthFt - fixed.reduce((a, b) => a + b, 0) / 12);
    const share = left / Math.max(1, n - fixed.length);
    return Array.from({ length: n }, (_, i) => (Number.isFinite(typed[i]) && typed[i] > 0 ? typed[i] / 12 : share));
  };
  const sizeOf = (id: "A" | "B" | "C") => {
    const w = screen ? s.screenRoom!.walls.find((x) => x.id === id) : s.walls.find((x) => x.id === id);
    return { W: num(w?.widthIn, 144) / 12, H: num(w?.heightIn, 96) / 12 };
  };
  const H = sizeOf(ids[0]).H;
  const walls: ArDesignWall[] = ids.map((id) => {
    if (screen) {
      const sr = s.screenRoom!;
      const w = sr.walls.find((x) => x.id === id);
      const n = Math.max(1, w?.unitTypes?.length || w?.unitWidths?.length || 1);
      const knee = sr.kneewall.enabled && (!sr.kneewall.walls || sr.kneewall.walls.includes(id)) ? num(sr.kneewall.heightIn, 36) / 12 : 0;
      // No transom on a 7 ft room (useConfigureState NO_TRANSOM_MAX_IN and
      // screenTransomAllowed, inlined): every wall with a height 7 ft or less.
      const typedH = sr.walls.map((x) => num(x.heightIn, 0)).filter((h) => h > 0);
      const roomTransomOk = !typedH.length || typedH.some((h) => h > 84);
      const transom = sr.transom.enabled && roomTransomOk ? num(sr.transom.heightIn, 12) / 12 : 0;
      // What sits over each unit, as Configure sends it to the 3D view
      // (useConfigureState's screen wallData). On the wall that carries the
      // gable or a wing, the room transom is eaten off the wall's top as that
      // shape's flat base (screenGableFlatIn, at most half the wall); every
      // other wall has it as a band in each unit. A door is always 7 ft
      // (DOOR_MAX_IN), whatever the transom toggle says: what is left over it
      // is its own auto transom. The yard view gave doors the room transom
      // and then capped them at 6'8", so a door showed a thin band under the
      // room's band (user, 2026-12-10). Inlined: this file imports nothing.
      const carries = (id === "B" && s.roofStyle === "gable") || (id !== "B" && s.roofStyle === "studio");
      const ownH = num(w?.heightIn, 0) / 12;
      const flatFt = sr.transom.enabled && w?.gableGlass && carries ? Math.max(0, ownH > 0 ? Math.min(transom, ownH / 2) : transom) : 0;
      const bandFt = flatFt > 0 ? 0 : transom;
      const overDoorFt = Math.max(0, H - flatFt - 7);
      const ws = widths(sizeOf(id).W, n, w?.unitWidths ?? []);
      return {
        id,
        flatFt,
        units: ws.map((widthFt, i) => {
          const type = w?.unitTypes?.[i] ?? "";
          // A storm door is a glass door in a screen wall (user, 2026-11-09).
          const storm = type === "storm";
          const door = storm || /door/.test(type);
          return {
            widthFt,
            kind: storm ? "door" : door ? "screen_door" : "screen",
            transomFt: door ? overDoorFt : bandFt,
            transomSolid: false,
            kneewallFt: door ? 0 : knee,
            solidKneewall: true,
            slide: "right",
            hinged: true,
            swing: "out",
          } as ArDesignUnit;
        }),
      };
    }
    const w = s.walls.find((x) => x.id === id);
    const n = Math.max(1, w?.units ?? 1);
    const ws = widths(sizeOf(id).W, n, w?.unitWidths ?? []);
    // No transom on a wall of 7 ft or less (useConfigureState
    // NO_TRANSOM_MAX_IN, inlined), even from a design saved before the rule.
    const transomOk = !(num(w?.heightIn, 0) > 0 && num(w?.heightIn, 0) <= 84);
    return {
      id,
      units: ws.map((widthFt, i) => {
        const f = unitFrom(w?.panelTypes[i] ?? "fixed_glass");
        const door = f.kind === "door";
        const style = w?.unitDoorStyles?.[i] ?? "sliding";
        const hinged = door && style !== "sliding";
        // A hinged door's handle side is stored as a side. A slider's is
        // stored as the way it TRAVELS (SlideDir, the arrow on the walls
        // step), and its sash sits on the OTHER half: operableSideFor in
        // useConfigureState, inlined. Reading the arrow as the side drew
        // every window and sliding door in the yard mirrored (user,
        // 2026-12-13: "both arrows pointing outwards ... it's not consistent
        // with what it is in augmented reality").
        const side: "left" | "right" = hinged
          ? w?.unitHandleSides?.[i] === "left"
            ? "left"
            : "right"
          : (w?.unitSlideDirs?.[i] ?? "right") === "right"
            ? "left"
            : "right";
        return {
          widthFt,
          kind: f.kind,
          // The renderer's defaults when a height was never typed (buildPanel).
          transomFt: f.transom && transomOk ? num(w?.unitTransomHeights?.[i], 0) / 12 || transomDefault || H * 0.18 : 0,
          transomSolid: w?.unitMaterials?.[i]?.transom === "solid",
          kneewallFt: f.kneewall ? num(w?.unitKneewallHeights?.[i], 0) / 12 || kneeDefault || H * 0.22 : 0,
          solidKneewall: w?.unitMaterials?.[i]?.kneewall !== "glass",
          slide: side,
          hinged,
          ...(hinged ? { swing: style === "storm" ? "out" : "in", pair: style === "french" } : null),
        } as ArDesignUnit;
      }),
    };
  });
  // WING AND GABLE SHAPES, GLASS (AGENTS.md "WING AND GABLE SHAPES": set in
  // stone, the user's rules; scene.html's header-align is the same chain and
  // the two change together or not at all). Under a NEW studio or gable, on
  // the wall that carries the shape (a gable's B, a studio's A and C):
  //   0. a wall of 7 ft or less: a triangle, transom or not;
  //   A. it has a transom of its own: a triangle;
  //   B. a straight wall has one (B under the wings, A or C beside the
  //      gable): a right trapezoid / pentagon coming down to that transom's
  //      sill, so the frame runs level around the corner;
  //   C. no transom anywhere: what the wall stands above a 7 ft door line.
  // The yard view had none of this (user, 2026-12-15): every glass wing and
  // gable was a triangle. Screen rooms have their own rule, above.
  // Inlined: this file imports nothing.
  if (!screen && (s.roofStyle === "studio" || s.roofStyle === "gable")) {
    const carries = (id: string) => (s.roofStyle === "gable" ? id === "B" : id !== "B");
    // The transom as designShapes draws it on a wall with no flat base.
    const drawnT = (u: ArDesignUnit) => {
      const isDoor = u.kind === "door";
      const K = isDoor ? 0 : Math.min(u.kneewallFt, H * 0.6);
      const T = Math.min(u.transomFt, H * (isDoor ? 0.6 : 0.4));
      return K > 0 && T > 0 && K + T > H * 0.7 ? H * 0.25 : T;
    };
    const straights = walls.filter((w) => !carries(w.id));
    const otherT = Math.max(0, ...straights.flatMap((w) => w.units.map(drawnT)));
    if (straights.length)
      for (const w of walls) {
        if (!carries(w.id)) continue;
        w.flatFt =
          H <= 7 ? 0
          : w.units.some((u) => u.transomFt > 0) ? 0
          : otherT > 0 ? otherT
          : Math.max(0, H - 7);
      }
  }
  // Under an existing roof the gable or wings are the ones Configure adds
  // (includeGableWings), the shape its answer, up to the mount height. With
  // no mount height to go to there is nothing to draw them to: walls only.
  const fillShape = existing ? (s.underExistingShape ?? "studio") : s.roofStyle;
  const existingFill: ArDesign["existingFill"] =
    existing && s.includeGableWings && mount > H + 0.25 && (s.numberOfWalls !== 1 || fillShape === "gable")
      ? fillShape === "gable"
        ? "gable"
        : "studio"
      : null;
  // What closes the gable or the wings: the gable/wing wall's own setting.
  const gableWall = (fillShape === "gable" ? ["B"] : ["A", "C"])
    .map((id) => (screen ? s.screenRoom!.walls.find((x) => x.id === id) : s.walls.find((x) => x.id === id)))
    .find((w) => w?.gableGlass);
  const gableFill: ArDesign["gableFill"] = gableWall?.gableGlass?.glassType === "solid" ? "solid" : screen ? "screen" : gableWall ? "glass" : "solid";
  const gablePanes = Math.max(1, Math.floor(gableWall?.gableGlass?.count ?? 1) || 1);
  const common = { ...base, H, screen, gableFill, gablePanes, peakFt: mount > H + 0.25 ? mount : 0, roofOnly: false, walls, existingFill };
  // Which size is which: the same pairs as wallSizesFromAr, the other way.
  if (s.numberOfWalls === 1) return { ...common, kind: "nook", W: sizeOf("B").W, D: 0, roof: "none", deckFt: 0 };
  const roof: ArDesign["roof"] = existing ? "none" : s.roofStyle === "gable" ? "gable" : "studio";
  if (s.numberOfWalls === 3) return { ...common, kind: "flat", W: sizeOf("B").W, D: sizeOf("A").W, roof };
  return { ...common, kind: "corner", W: sizeOf(ids[1]).W, D: sizeOf(ids[0]).W, roof };
}

/** The design's room on the ends the rep set (same ends, out and slide; the design's sizes). */
export function designRoom(r: ArRoom, d: ArDesign): ArRoom {
  // The design keeps its own sizes, CENTRED between the ends the rep set
  // (before, it started at the left end and ran past the right one when the
  // two differed).
  const span = groundFeet(r.ends[0], r.ends[1]);
  if (r.kind === "corner" && d.kind === "corner") {
    const [L, R] = r.ends;
    const x = unit(flat(minus(R, L)));
    const mid = scale(plus(L, R), 0.5);
    const half = (Math.hypot(d.W, d.D) * FT) / 2;
    const ends: [V3, V3] = [plus(mid, scale(x, -half)), plus(mid, scale(x, half))];
    return { ...r, ends, W: d.W, D: d.D, H: d.H, slide: 0 };
  }
  const slide = (span - d.W) / 2;
  if (d.kind === "nook") return { ...r, kind: "nook", W: d.W, D: 0, H: d.H, slide };
  return { ...r, kind: d.kind, W: d.W, D: d.D, H: d.H, slide };
}

/**
 * The design put back where a saved room stood (services/arProgress): centred
 * where that room was along the house, so a measured room the rep slid or
 * resized, or a design put in the yard before Configure changed its width,
 * stays where it was. Null when the saved room is another kind of room (the
 * design changed from three walls to two since).
 */
export function resumeYardRoom(r: ArRoom | null, d: ArDesign): ArRoom | null {
  if (!r || r.kind !== d.kind) return null;
  const dr = designRoom(r, d);
  if (dr.kind === "corner") return dr;
  return { ...dr, slide: r.slide + (r.W - d.W) / 2 };
}

/** The step to pick up at: one point being set again goes back to adjusting. */
export function resumePhase(phase: string, hasRoom: boolean, hasFirstEnd: boolean): string {
  if (!hasRoom) return hasFirstEnd ? "ends" : "ground";
  if (phase === "end" || phase === "ends" || phase === "ground") return "adjust";
  return ["corner", "front", "adjust", "top", "shoot"].includes(phase) ? phase : "adjust";
}

// ─── How the design looks: the 3D view's colours, drawn unlit ───────────────
//
// The values are what the 3D view (scene.html) shows on screen, read off its
// renders: a grey shingle roof with a dark edge and a white fascia board under
// it, white frames and panels, pale blue glass, a floor inside the room and a
// soft shadow round it on the ground (2026-12-10: the drawing had a white roof
// and no floor or shadow, and read as "a studio, terrible and crappy").
//
// The AR view draws every fill flat, with no lights, so the light is baked in
// here instead: each face's colour is shaded by how squarely it faces a sun
// high over the yard and a little to the left, in the room's own frame. That
// is what turns three white walls and a roof into a box with sides.
const GLASS = "#b7d2df";
const SHEEN = "#ffffff";
const PANEL = "#f0f0ee"; // the system's insulated panel: white whatever the frame (scene.html kneewallHex)
const MESH = "#2b3036";
const SHINGLE = "#9d9a90";
const ROOF_EDGE = "#4d4942";
const CEILING = "#efefec";
const FLOOR = "#8c877f";
const DECK_TOP = "#76604a";
const DECK_SIDE = "#5c4836";
const EXISTING = "#a39f97";
const HARDWARE = "#26292d";
const SHADOW = "#000000";

// Mostly from the front, as the 3D view lights it: the walls the rep looks at
// stay white, the far side and the soffit go a shade down.
const SUN: V3 = unit([-0.4, 0.7, 0.6]);

/** A colour as lit by SUN on a face with normal n; strength 0 = unshaded. */
export function shadeHex(hex: string, n: V3, strength: number): string {
  const k = 1 - strength + strength * Math.max(0, dot(unit(n), SUN));
  const v = parseInt(hex.slice(1), 16);
  return (
    "#" +
    [(v >> 16) & 255, (v >> 8) & 255, v & 255]
      .map((c) => Math.round(c * k).toString(16).padStart(2, "0"))
      .join("")
  );
}

/** A flat polygon's normal, turned to face `toward`. */
function faceNormal(pts: V3[], toward: V3): V3 {
  let n: V3 = [0, 0, 0];
  for (let i = 1; i + 1 < pts.length; i++) {
    n = plus(n, cross(minus(pts[i], pts[0]), minus(pts[i + 1], pts[0])));
  }
  n = unit(n);
  return dot(n, toward) < 0 ? scale(n, -1) : n;
}

// The 3D view's roof members, feet (scene.html buildRoof).
const OH = 0.45; // eave and gable-rake overhang: the product's near-flush aluminium roof
const SIDE_OH = 0.6; // a walled studio's overhang past the side walls (STUDIO_SIDE_OH)
const ROOF_T = 0.16; // roof panel thickness: the dark edge
const FASCIA_H = 0.35; // the white board under the eave

/**
 * The finished design, full size, in ARKit world metres, as the 3D view
 * builds it (scene.html): each unit's kneewall, transom and main opening
 * (glass, an operable slider with its sash, a door with its leaves and
 * handle, a solid panel, screen), the frame round every wall, the gable end
 * or the studio's wings, the roof with its edge and fascia, a patio cover's
 * posts and beams, a deck, the floor, and a soft shadow on the ground.
 */
export function designShapes(r: ArRoom, d: ArDesign): ArShape[] {
  return designParts(r, d).shapes;
}

/** designShapes, and what opens on a tap (the doors and the windows' sashes). */
export function designParts(r: ArRoom, d: ArDesign): { shapes: ArShape[]; motions: ArMotion[] } {
  const motions: ArMotion[] = [];
  const shapes = drawDesign(r, d, motions);
  return { shapes, motions };
}

/**
 * The unit a tap's ray lands on first (it passes through glass, as the 3D
 * view's tap does), or null. World metres.
 */
export function pickMotion(motions: ArMotion[], origin: V3, dir: V3): string | null {
  let best: { unit: string; t: number } | null = null;
  const seen = new Set<string>();
  for (const m of motions) {
    if (seen.has(m.part)) continue;
    seen.add(m.part);
    const q = m.hit;
    if (q.length < 3) continue;
    const n = unit(cross(minus(q[1], q[0]), minus(q[3] ?? q[2], q[0])));
    const den = dot(n, dir);
    if (Math.abs(den) < 1e-6) continue;
    const t = dot(n, minus(q[0], origin)) / den;
    if (!(t > 0) || (best && t >= best.t)) continue;
    const p: V3 = [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
    // Inside the quad: on the inner side of each edge.
    let inside = true;
    for (let i = 0; i < q.length && inside; i++) {
      const a = q[i];
      const b = q[(i + 1) % q.length];
      const s = dot(cross(minus(b, a), minus(p, a)), n);
      if (s < -1e-6) inside = false;
    }
    if (inside) best = { unit: m.unit, t };
  }
  return best?.unit ?? null;
}

/** Where a point on a part sits with its unit opened by `k` (0 shut, 1 open). */
export function movePoint(m: ArMotion, k: number, p: V3): V3 {
  if (m.kind === "slide") return [p[0] + m.travel[0] * k, p[1] + m.travel[1] * k, p[2] + m.travel[2] * k];
  const a = m.angle * k;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x = p[0] - m.pivot[0];
  const z = p[2] - m.pivot[2];
  return [m.pivot[0] + x * c + z * s, p[1], m.pivot[2] - x * s + z * c];
}

/** The 3D view's easing for a door or sash on the move (easeInOutQuad). */
export function openEase(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
}

/** The shapes with each unit in `open` opened by its amount (for tests, previews and the web stand-in). */
export function openShapes(shapes: ArShape[], motions: ArMotion[], open: Record<string, number>): ArShape[] {
  const byPart = new Map(motions.map((m) => [m.part, m]));
  return shapes.map((sh) => {
    const m = sh.part ? byPart.get(sh.part) : undefined;
    const k = m ? open[m.unit] ?? 0 : 0;
    if (!m || !k) return sh;
    return { ...sh, points: sh.points.map((p) => movePoint(m, k, p)) };
  });
}

function drawDesign(r: ArRoom, d: ArDesign, motions: ArMotion[]): ArShape[] {
  const room = designRoom(r, d);
  const E = d.deckFt;
  const w = (p: V3) => roomToWorld(room, [p[0], p[1] + E, p[2]]);
  const onGround = (p: V3) => roomToWorld(room, p);
  const shapes: ArShape[] = [];
  const { W, D, H } = room;
  const corner = room.kind === "corner";
  const nook = room.kind === "nook";
  /** A fill; `toward` (room frame) shades it as a face looking that way. */
  // A fill at 0.95 or more is a solid thing (a panel, the roof, the deck):
  // marked so a build that knows lets it hide the members behind it.
  /** The part being drawn: whatever is drawn meanwhile moves with it. */
  let partNow: string | undefined;
  const tag = () => (partNow ? { part: partNow } : null);
  const fill = (pts: V3[], color: string, opacity: number, toward?: V3, strength = 0.14) =>
    shapes.push({
      kind: "fill",
      points: pts.map(w),
      color: toward ? shadeHex(color, faceNormal(pts, toward), strength) : color,
      opacity,
      ...(opacity >= 0.95 ? { solid: true } : null),
      ...tag(),
    });
  const bar = (a: V3, b: V3, width: number, color = d.frame) =>
    shapes.push({ kind: "line", points: [w(a), w(b)], color, width, ...tag() });
  const ring = (pts: V3[], width: number, color = d.frame) =>
    shapes.push({ kind: "line", points: [...pts, pts[0]].map(w), color, width, ...tag() });
  /** Draw `draw` as one moving part. */
  const asPart = (id: string, draw: () => void) => {
    partNow = id;
    try {
      draw();
    } finally {
      partNow = undefined;
    }
  };
  const minusW = (p: V3, q: V3): V3 => {
    const a = w(p);
    const b = w(q);
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  };
  const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const at = (p: V3, y: number): V3 => [p[0], y, p[2]];
  const UPWARD: V3 = [0, 1, 0];
  const DOWNWARD: V3 = [0, -1, 0];
  // Member sizes, metres: the 3D view's 3" frames, a little heavier at the
  // corners and the header, as they read from the yard.
  const POST = 0.12;
  const HEAD = 0.11;
  const SILL = 0.09;
  const MULL = 0.085;
  const RAIL = 0.07;
  const SASH = 0.04;

  // ── On the ground: a soft shadow, then the floor or the deck ──
  // Without them the room hovers over the lawn instead of standing on it.
  const deck = E > 0 && !nook;
  const dx0 = deck ? -0.5 : 0;
  const dx1 = deck && !corner ? W + 0.5 : W;
  const dz1 = deck ? D + 0.5 : D;
  const footprint = (grow: number): V3[] => {
    if (nook) return [[-grow * 0.25, 0, 0], [W + grow * 0.25, 0, 0], [W + grow * 0.25, 0, grow], [-grow * 0.25, 0, grow]];
    // A corner room's shadow stops at the house walls (x = W, z = 0).
    const x1 = corner ? dx1 : dx1 + grow;
    return [[dx0 - grow, 0, 0], [x1, 0, 0], [x1, 0, dz1 + grow], [dx0 - grow, 0, dz1 + grow]];
  };
  for (const [grow, a] of [[1.6, 0.05], [0.8, 0.08], [0.3, 0.14]] as const) {
    shapes.push({ kind: "fill", points: footprint(grow).map((p) => onGround([p[0], 0.02, p[2]])), color: SHADOW, opacity: a });
  }
  if (deck) {
    // The room stands on it: the top at the room's floor, skirts down to the ground.
    fill([[dx0, 0, 0], [dx1, 0, 0], [dx1, 0, dz1], [dx0, 0, dz1]], DECK_TOP, 0.95, UPWARD, 0.15);
    const skirt = (a: V3, b: V3, out: V3) => fill([a, b, [b[0], -E, b[2]], [a[0], -E, a[2]]], DECK_SIDE, 0.95, out);
    skirt([dx0, 0, dz1], [dx1, 0, dz1], [0, 0, 1]);
    skirt([dx0, 0, 0], [dx0, 0, dz1], [-1, 0, 0]);
    if (!corner) skirt([dx1, 0, 0], [dx1, 0, dz1], [1, 0, 0]);
    bar([dx0, 0, dz1], [dx1, 0, dz1], 0.03, DECK_SIDE);
  } else if (!nook) {
    fill([[0, 0.03, 0], [W, 0.03, 0], [W, 0.03, D], [0, 0.03, D]], FLOOR, 0.8);
  }

  // ── Walls ──
  // Each quad from roomWallsFt is [top-a, top-b, bottom-b, bottom-a], a to b
  // left to right as seen from the yard, the order Configure lists units in.
  const quads = d.roofOnly ? [] : roomWallsFt(room);
  /** Where each wall's units meet, for the dividers in a gable or wing above it. */
  const joints: { a: V3; b: V3; ts: number[] }[] = [];
  const pane = (a: V3, b: V3, y0: number, y1: number, what: "glass" | "screen" | "solid", out: V3) => {
    if (y1 - y0 < 0.05) return;
    const q: V3[] = [at(a, y1), at(b, y1), at(b, y0), at(a, y0)];
    if (what === "solid") return fill(q, PANEL, 0.96, out);
    if (what === "screen") return fill(q, MESH, 0.5, out, 0.1);
    fill(q, GLASS, 0.45, out, 0.12);
    // The sky in the glass: brighter across the top.
    const s0 = y1 - (y1 - y0) * 0.35;
    fill([at(a, y1), at(b, y1), at(b, s0), at(a, s0)], SHEEN, 0.14);
  };
  const glassOr = (): "glass" | "screen" => (d.screen ? "screen" : "glass");
  /** How far a wall's gable or wing comes down below the eave. */
  const flatOf = (qi: number) => Math.max(0, Math.min(d.walls[qi]?.flatFt ?? 0, H / 2));
  quads.forEach((q, qi) => {
    const wall = d.walls[qi];
    // The units' height: the wall's, less the gable's flat base on its wall.
    const Hw = H - flatOf(qi);
    const A0 = q[3];
    const B0 = q[2];
    const out = unit(cross(minus(B0, A0), UP));
    const run = Math.hypot(B0[0] - A0[0], B0[2] - A0[2]) || 1;
    const units: ArDesignUnit[] = wall?.units.length
      ? wall.units
      : [{ widthFt: run, kind: d.screen ? "screen" : "glass", transomFt: 0, transomSolid: false, kneewallFt: 0, solidKneewall: true, slide: "right", hinged: false }];
    const total = units.reduce((a, u) => a + u.widthFt, 0) || run;
    const ts: number[] = [];
    let s = 0;
    units.forEach((u, ui) => {
      const t0 = s / total;
      const t1 = (s + u.widthFt) / total;
      s += u.widthFt;
      const a = lerp(A0, B0, t0);
      const b = lerp(A0, B0, t1);
      const isDoor = u.kind === "door" || u.kind === "screen_door";
      // scene.html buildPanel: a door has no kneewall and runs up to its
      // transom (or the header); a band that would leave less than 0.7 of the
      // wall between kneewall and transom makes both a quarter of it.
      let K = isDoor ? 0 : Math.min(u.kneewallFt, Hw * 0.6);
      let T = Math.min(u.transomFt, Hw * (isDoor ? 0.6 : 0.4));
      if (K > 0 && T > 0 && K + T > Hw * 0.7) K = T = Hw * 0.25;
      const top = Hw - T;
      if (u.kind === "existing") {
        fill([at(a, Hw), at(b, Hw), b, a], EXISTING, 0.6, out);
      } else {
        if (K > 0) {
          pane(a, b, 0, K, u.solidKneewall ? "solid" : glassOr(), out);
          bar(at(a, K), at(b, K), RAIL);
        }
        if (T > 0) {
          pane(a, b, top, Hw, u.transomSolid ? "solid" : glassOr(), out);
          bar(at(a, top), at(b, top), RAIL);
        }
        if (u.kind === "solid") pane(a, b, K, top, "solid", out);
        else if (u.kind === "glass" || u.kind === "screen") pane(a, b, K, top, glassOr(), out);
        else if (u.kind === "oper") {
          // A slider: two panes split by a meeting stile; the sliding half
          // carries its own sash and a pull (buildPanel's isOper).
          // A tap slides the sash over the fixed half (markSlider: 0.86 of
          // the sash), so each half has its own glass.
          const m = lerp(a, b, 0.5);
          const [s0, s1] = u.slide === "left" ? [a, m] : [m, b];
          const [f0, f1] = u.slide === "left" ? [m, b] : [a, m];
          pane(f0, f1, K, top, "glass", out);
          bar(at(m, K), at(m, top), MULL * 0.7);
          const id = `${qi}.${ui}`;
          asPart(id, () => {
            pane(s0, s1, K, top, "glass", out);
            const inset = 0.04 / FT;
            const L0 = lerp(s0, s1, inset / (u.widthFt / 2));
            const L1 = lerp(s1, s0, inset / (u.widthFt / 2));
            ring([at(L0, top - inset), at(L1, top - inset), at(L1, K + inset), at(L0, K + inset)], SASH);
            // The pull on the sash's OUTER stile, the edge it opens from,
            // so it sits opposite the way the sash travels: a pair sliding
            // apart has its two pulls side by side in the middle (user,
            // 2026-12-13), as the 3D view puts a door's.
            const pull = lerp(u.slide === "left" ? a : b, m, 0.1);
            const py = K + (top - K) * 0.5;
            bar(at(pull, py - 0.3), at(pull, py + 0.3), 0.022, HARDWARE);
          });
          motions.push({
            part: id,
            unit: id,
            kind: "slide",
            pivot: [0, 0, 0],
            angle: 0,
            travel: minusW(lerp(s0, f0, 0.86), s0),
            hit: [at(a, top), at(b, top), at(b, K), at(a, K)].map(w),
          });
        } else if (isDoor) {
          // The door fills the opening up to its transom, as in the 3D view:
          // no 6'8" cap with a band of its own under the transom.
          const doorTop = top;
          const leaf = u.kind === "screen_door" ? "screen" : "glass";
          const id = `${qi}.${ui}`;
          const hit = [at(a, doorTop), at(b, doorTop), b, a].map(w);
          if (u.hinged || u.kind === "screen_door") {
            // A swing door: a leaf inside the opening (a French door, two
            // meeting in the middle), its handle on the latch side. A tap
            // swings it on its hinge, in or out as the 3D view does.
            const inset = 0.12 / u.widthFt;
            const l0 = lerp(a, b, inset);
            const l1 = lerp(b, a, inset);
            const swingOut = u.kind === "screen_door" || u.swing === "out";
            const leaves: [V3, V3, boolean][] = u.pair
              ? [
                  [l0, lerp(l0, l1, 0.497), true],
                  [lerp(l0, l1, 0.503), l1, false],
                ]
              : [[l0, l1, u.slide !== "left"]];
            leaves.forEach(([x0, x1, hingeAtX0], k) => {
              const part = u.pair ? `${id}.${k}` : id;
              const hinge = hingeAtX0 ? x0 : x1;
              const latch = hingeAtX0 ? x1 : x0;
              asPart(part, () => {
                pane(x0, x1, 0.15, doorTop - 0.12, leaf, out);
                ring([at(x0, doorTop - 0.12), at(x1, doorTop - 0.12), at(x1, 0.15), at(x0, 0.15)], SASH * 1.4);
                const h = lerp(latch, hinge, u.pair ? 0.12 : 0.08);
                if (u.kind === "screen_door") {
                  // A full-view screen door's one rail across the middle, the
                  // lever just above it (scene.html).
                  const mid = 0.15 + (doorTop - 0.27) * 0.5;
                  bar(at(x0, mid), at(x1, mid), SASH * 1.4);
                  const hy = mid + doorTop * 0.06;
                  bar(at(h, hy - 0.25), at(h, hy + 0.25), 0.028, HARDWARE);
                } else {
                  const hy = doorTop * 0.48;
                  bar(at(h, hy - 0.3), at(h, hy + 0.3), 0.028, HARDWARE);
                }
              });
              // Turning about world up by +a moves the free edge along
              // up x (latch - hinge); the sign sends it out or in.
              const e = minusW(latch, hinge);
              const want = minusW([hinge[0] + out[0] * (swingOut ? 1 : -1), hinge[1], hinge[2] + out[2] * (swingOut ? 1 : -1)], hinge);
              const sign = e[2] * want[0] - e[0] * want[2] >= 0 ? 1 : -1;
              motions.push({ part, unit: id, kind: "swing", pivot: w(at(hinge, 0)), angle: sign * SWING_RAD, travel: [0, 0, 0], hit });
            });
          } else {
            // A slider: a fixed leaf and a moving one, meeting in the middle.
            // A tap slides the moving leaf over the fixed one (markSlider:
            // 0.46 of the opening), so each has its own glass.
            const m = lerp(a, b, 0.5);
            const [s0, s1] = u.slide === "left" ? [a, m] : [m, b];
            const [f0, f1] = u.slide === "left" ? [m, b] : [a, m];
            pane(f0, f1, 0, doorTop, "glass", out);
            bar(at(m, 0), at(m, doorTop), MULL * 0.8);
            asPart(id, () => {
              pane(s0, s1, 0, doorTop, "glass", out);
              const i0 = lerp(s0, s1, 0.04);
              const i1 = lerp(s1, s0, 0.04);
              ring([at(i0, doorTop - 0.1), at(i1, doorTop - 0.1), at(i1, 0.1), at(i0, 0.1)], SASH * 1.2);
              // On the moving leaf's outer stile, opposite its travel
              // (scene.html: handleX on the leaf's outer stile).
              const h = lerp(u.slide === "left" ? a : b, m, 0.06);
              bar(at(h, 3.0), at(h, 3.8), 0.028, HARDWARE);
            });
            motions.push({ part: id, unit: id, kind: "slide", pivot: [0, 0, 0], angle: 0, travel: minusW(lerp(s0, f0, 0.92), s0), hit });
          }
          bar(a, b, 0.05, HARDWARE); // the dark threshold
        }
      }
      if (ui < units.length - 1) {
        bar(b, at(b, Hw), MULL);
        ts.push(t1);
      }
    });
    joints.push({ a: A0, b: B0, ts });
    // The wall's own frame: posts at both ends, the header and the sill, each
    // inside the wall's height. A header centred ON the top poked half its
    // depth up through the roof, and a build that cannot hide a member behind
    // the roof drew it there as a white line across the shingles.
    const hr = HEAD / 2 / FT;
    const sr = SILL / 2 / FT;
    bar(A0, at(A0, H), POST);
    bar(B0, at(B0, H), POST);
    // No header under a gable that comes down past the eave: its own rail,
    // at the units' top, is the frame there (scene.html: head 0).
    if (Hw === H) bar(at(A0, H - hr), at(B0, H - hr), HEAD);
    bar(at(A0, sr), at(B0, sr), SILL);
  });

  // ── Patio cover: posts and beams (scene.html buildCover) ──
  const gableRoof = d.roof === "gable";
  if (d.roofOnly) {
    const post = 0.11;
    const front = Math.max(gableRoof ? 3 : 2, d.posts);
    for (let i = 0; i < front; i++) bar([(W * i) / (front - 1), 0, D], [(W * i) / (front - 1), H, D], post);
    bar([0, H, D], [W, H, D], 0.15); // the front beam
    if (gableRoof) {
      // No ledger: the eave is level all round, on posts down both sides too.
      const side = Math.max(1, d.postsSide || Math.ceil(D / 8));
      for (let k = 1; k <= side; k++) {
        const z = D - (D * k) / side;
        bar([0, 0, z], [0, H, z], post);
        bar([W, 0, z], [W, H, z], post);
      }
      bar([0, H, 0], [0, H, D], 0.15);
      bar([W, H, 0], [W, H, D], 0.15);
    }
  }
  if (d.roof === "none" && !d.existingFill) return shapes;

  // ── Roof ──
  /**
   * A roof panel: `p` is its underside, in order; the top is ROOF_T above.
   * `open` lists the edges (i → i+1) that are free: they get the dark edge
   * and, `fascia[i]` feet deep, the white board under it.
   */
  const roofPanel = (p: V3[], open: number[], fascia: Record<number, number>) => {
    const lift = (v: V3): V3 => [v[0], v[1] + ROOF_T, v[2]];
    const mid: V3 = scale(p.reduce((a, v) => plus(a, v), [0, 0, 0] as V3), 1 / p.length);
    fill(p, CEILING, 0.96, DOWNWARD, 0.18);
    fill(p.map(lift), SHINGLE, 0.98, UPWARD, 0.3);
    for (const i of open) {
      const a = p[i];
      const b = p[(i + 1) % p.length];
      const away = minus([(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2], [mid[0], 0, mid[2]]);
      fill([lift(a), lift(b), b, a], ROOF_EDGE, 0.98);
      const h = fascia[i] ?? 0;
      if (h > 0) {
        fill([a, b, [b[0], b[1] - h, b[2]], [a[0], a[1] - h, a[2]]], d.frame, 0.97, away, 0.18);
        bar([a[0], a[1] - h, a[2]], [b[0], b[1] - h, b[2]], 0.02);
      }
    }
  };
  /**
   * The triangle (or pentagon) closing the roof over a wall: glass, solid, mesh
   * or open. `flat`: a screen room's gable or wing comes down that far below
   * the eave on its wall (scene.html buildGable's flatH): its edge along the
   * eave drops to the units' top, so the rail is there and none at the eave.
   */
  const closer = (tri: V3[], out: V3, flat = 0) => {
    if (d.gableFill === "none") return;
    const pts: V3[] = [];
    tri.forEach((p, i) => {
      pts.push(p);
      const n = tri[(i + 1) % tri.length];
      if (flat > 0 && Math.abs(p[1] - H) < 1e-9 && Math.abs(n[1] - H) < 1e-9) {
        pts.push([p[0], H - flat, p[2]], [n[0], H - flat, n[2]]);
      }
    });
    if (d.gableFill === "solid") fill(pts, PANEL, 0.96, out);
    else if (d.gableFill === "screen") fill(pts, MESH, 0.5, out, 0.1);
    else fill(pts, GLASS, 0.45, out, 0.12);
    ring(pts, RAIL);
  };
  /**
   * The panes' dividers up through a gable or wing (scene.html
   * gablePaneDividers): on the units' mullions when there are as many panes as
   * units, else evenly across the wall. A gable's centre one is its king post.
   */
  const dividers = (wallIndex: number, roofY: (p: V3) => number, skipMiddle = false) => {
    const j = joints[wallIndex];
    const y0 = H - flatOf(wallIndex);
    if (!j || d.gableFill === "none") return;
    const n = Math.max(1, Math.floor(d.gablePanes ?? 1));
    const ts = n - 1 === j.ts.length ? j.ts : Array.from({ length: n - 1 }, (_, i) => (i + 1) / n);
    for (const t of ts) {
      if (skipMiddle && Math.abs(t - 0.5) < 0.01) continue;
      const p = lerp(j.a, j.b, t);
      const y = roofY(p);
      if (y - H > 0.4) bar(at(p, y0), at(p, y), MULL * 0.8);
    }
  };
  const sideOh = d.roofOnly ? OH : SIDE_OH;
  const bc = corner && d.combo !== "AB";
  const fasciaSide = (rise: number) => Math.max(0.2, Math.min(FASCIA_H, rise * 0.15));
  if (d.roof === "none") {
    // UNDER AN EXISTING ROOF (user, 2026-12-13: "just the block rectangle box
    // with no wings that we wanted"): no roof of ours, the house's is there,
    // but the gable or the wings Configure adds go up to it, to the mount
    // height, where the new roof's would be (same walls, same shapes).
    const P = Math.max(H + 0.25, d.peakFt);
    if (d.existingFill === "gable") {
      const wi = nook || bc ? 0 : 1;
      const q = quads[wi];
      if (q) {
        const [a, b] = [q[3], q[2]];
        const m = lerp(a, b, 0.5);
        const out = unit(cross(minus(b, a), UP));
        closer([at(a, H), at(m, P), at(b, H)], out, flatOf(wi));
        if (d.gableFill !== "none") bar(at(m, H - flatOf(wi)), at(m, P), MULL * 1.2);
        const run = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
        dividers(wi, (p) => P - ((P - H) * Math.abs(Math.hypot(p[0] - m[0], p[2] - m[2]))) / (run / 2), true);
      }
    } else if (!bc) {
      // Wings on the side walls, high at the house (z = 0).
      const y = (z: number) => H + (P - H) * (1 - z / Math.max(0.5, D));
      closer([[0, H, 0], [0, P, 0], [0, H, D]], [-1, 0, 0], flatOf(0));
      dividers(0, (p) => y(p[2]));
      if (!corner) {
        closer([[W, H, D], [W, P, 0], [W, H, 0]], [1, 0, 0], flatOf(2));
        dividers(2, (p) => y(p[2]));
      }
    } else {
      // B+C: the wing on the front wall, high at the house (x = W).
      closer([[0, H, D], [W, H, D], [W, P, D]], [0, 0, 1], flatOf(1));
      dividers(1, (p) => H + ((P - H) * p[0]) / Math.max(0.5, W));
    }
    return shapes;
  }
  if (d.roof === "studio" && !bc) {
    // High at the house (z = 0), down to the eave at the front wall, past it by OH.
    const rise = d.peakFt > H ? d.peakFt - H : Math.max(0.5, D * 0.08);
    const y = (z: number) => H + rise * (1 - z / Math.max(0.5, D));
    const xL = -sideOh;
    const xR = corner ? W : W + sideOh;
    const zF = D + OH;
    roofPanel(
      [[xL, y(0), 0], [xR, y(0), 0], [xR, y(zF), zF], [xL, y(zF), zF]],
      corner ? [2, 3] : [1, 2, 3],
      { 1: fasciaSide(rise), 2: FASCIA_H, 3: fasciaSide(rise) },
    );
    if (d.roofOnly) bar([0, y(0) - 0.25, 0], [W, y(0) - 0.25, 0], 0.15); // the ledger on the house
    else {
      const roofY = (p: V3) => y(p[2]);
      closer([[0, H, 0], [0, y(0), 0], [0, H, D]], [-1, 0, 0], flatOf(0));
      dividers(0, roofY);
      if (!corner) {
        closer([[W, H, D], [W, y(0), 0], [W, H, 0]], [1, 0, 0], flatOf(2));
        dividers(2, roofY);
      }
    }
  } else if (d.roof === "studio") {
    // A B+C corner room: the slope runs along x, high at the house (x = W),
    // with its wing on the front wall (scene.html builds the shed turned).
    const rise = d.peakFt > H ? d.peakFt - H : Math.max(0.5, W * 0.08);
    const y = (x: number) => H + rise * (x / Math.max(0.5, W));
    const xE = -OH;
    const zF = D + sideOh;
    roofPanel(
      [[xE, y(xE), 0], [W, y(W), 0], [W, y(W), zF], [xE, y(xE), zF]],
      [2, 3],
      { 2: fasciaSide(rise), 3: FASCIA_H },
    );
    closer([[0, H, D], [W, H, D], [W, y(W), D]], [0, 0, 1], flatOf(1));
    dividers(1, (p) => y(p[0]));
  } else if (!bc) {
    // A gable with its end over the front wall, the ridge running out from
    // the house. The eaves taper from OH at the front to flush at the house.
    const rise = d.peakFt > H ? d.peakFt - H : H * 0.42;
    const P = H + rise;
    const z1 = D + OH;
    const xL0 = d.roofOnly ? -OH : 0;
    const xR0 = d.roofOnly ? W + OH : W;
    const rA: V3 = [W / 2, P, 0];
    const rB: V3 = [W / 2, P, z1];
    roofPanel([rA, rB, [-OH, H, z1], [xL0, H, 0]], [1, 2], { 1: 0.3, 2: FASCIA_H });
    roofPanel([rA, rB, [W + OH, H, z1], [xR0, H, 0]], [1, 2], { 1: 0.3, 2: FASCIA_H });
    // The roof's underside where it crosses the front wall's plane.
    const eaveX = (x0: number, x1: number) => x0 + ((x1 - x0) * D) / z1;
    const under = (x: number) => {
      const left = x <= W / 2;
      const e = left ? eaveX(xL0, -OH) : eaveX(xR0, W + OH);
      return H + (rise * (x - e)) / (W / 2 - e);
    };
    const gable: V3[] = [[0, H, D], [0, under(0), D], [W / 2, P, D], [W, under(W), D], [W, H, D]];
    closer(gable, [0, 0, 1], flatOf(1));
    if (d.gableFill !== "none" || d.roofOnly) bar([W / 2, H - flatOf(1), D], [W / 2, P, D], d.roofOnly ? 0.11 : MULL * 1.2); // the king post
    if (!d.roofOnly) dividers(1, (p) => under(p[0]), true);
  } else {
    // B+C: the gable end over wall B (the left side), the ridge along x at
    // half the depth; the house-side slope dies into the house wall at z = 0.
    const rise = d.peakFt > H ? d.peakFt - H : H * 0.42;
    const P = H + rise;
    const zr = D / 2;
    const s = rise / Math.max(0.5, zr);
    const zF = D + OH;
    const yF = H - s * OH;
    const xL = -OH;
    roofPanel([[xL, P, zr], [W, P, zr], [W, H, 0], [xL, H, 0]], [3], { 3: 0.3 });
    roofPanel([[xL, P, zr], [W, P, zr], [W, yF, zF], [xL, yF, zF]], [2, 3], { 2: FASCIA_H, 3: 0.3 });
    const under = (z: number) => P - s * Math.abs(z - zr);
    closer([[0, H, 0], [0, P, zr], [0, H, D]], [-1, 0, 0], flatOf(0));
    if (d.gableFill !== "none") bar([0, H - flatOf(0), zr], [0, P, zr], MULL * 1.2);
    dividers(0, (p) => under(p[2]), true);
  }
  return shapes;
}
