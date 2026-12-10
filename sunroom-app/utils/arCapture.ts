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
 * The room with one of its points set again (0: left end, 1: right end) at
 * `p`, the rest kept: a flat room or nook keeps its depth and side, a corner
 * room keeps its corner.
 */
export function withEndAt(r: ArRoom, which: 0 | 1, p: V3): ArRoom | null {
  const ends: [V3, V3] = which === 0 ? [p, r.ends[1]] : [r.ends[0], p];
  if (r.kind === "corner") return cornerRoomThrough({ ...r, ends }, cornerWorld(r));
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
  a: { origin?: V3; direction?: V3; hit?: V3; localHit?: V3 } | null | undefined,
  groundY: number | null | undefined,
): V3 | null {
  if (!a) return null;
  if (a.localHit) return a.localHit;
  if (a.origin && a.direction && groundY != null) return rayToGround(a.origin, a.direction, groundY);
  return a.hit ?? null;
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
export type ArShape =
  | { kind: "fill"; points: V3[]; color: string; opacity: number }
  | { kind: "line"; points: V3[]; color: string; width: number; dashed?: boolean };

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
  dims: { kind: ArKind; W: number; D: number; H: number };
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
  opts: { roofline?: V3[] } = {},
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
  const H = roundFeet(r.H);
  return {
    wallCorners: {
      [r.kind === "flat" ? "_6pt" : r.kind === "corner" ? "_5pt" : "B"]: pts,
      ...(roofline ? { _roofline: roofline } : {}),
      _ar: {
        v: 1,
        kind: r.kind,
        dims: { W, D, H },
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
    dims: { kind: r.kind, W, D, H },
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
export function topChain(r: ArRoom, taps: TopTap[]): { points: V3[]; ends: [number, number] } | null {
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
  const at = (s: number): V3 => {
    let i = 0;
    while (i < runs.length - 1 && s > start[i] + lens[i]) i++;
    const u = lens[i] ? Math.min(1, Math.max(0, (s - start[i]) / lens[i])) : 0;
    const [a, b] = runs[i];
    return [a[0] + (b[0] - a[0]) * u, yAt(s), a[1] + (b[1] - a[1]) * u];
  };
  const NEAR = 0.25;
  const marks = [0, total, ...samples.map((p) => p.s)];
  for (let i = 1; i < runs.length; i++)
    if (!samples.some((p) => Math.abs(p.s - start[i]) < NEAR)) marks.push(start[i]);
  const ss = marks
    .map((s) => Math.min(total, Math.max(0, s)))
    .sort((a, b) => a - b)
    .filter((s, i, all) => i === 0 || s - all[i - 1] > 1e-6);
  return { points: ss.map(at), ends: [yAt(0), yAt(total)] };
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

const ROOFLINE = "#f2994a";

/**
 * The trace step: the wall being traced lit up, the line so far in orange,
 * and a cross where the circle is aiming on that wall.
 */
export function topShapes(r: ArRoom, taps: TopTap[], wall: number, aim: TopTap | null): ArShape[] {
  const w = (p: V3) => roomToWorld(r, p);
  const shapes: ArShape[] = [];
  const quad = roomWallsFt(r)[wall];
  if (quad) shapes.push({ kind: "fill", points: quad.map(w), color: ACCENT, opacity: 0.3 });
  const chain = topChain(r, taps);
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
  dims: { kind: ArKind; W: number; D: number; H: number },
  opts: { roofOnly: boolean; combo: "AB" | "BC" | null },
): { walls: { id: "A" | "B" | "C"; widthIn: string; heightIn: string }[]; roofOnly?: { widthIn: string; depthIn: string } } {
  const inch = (ft: number) => String(Math.round(ft * 12));
  if (opts.roofOnly) return { walls: [], roofOnly: { widthIn: inch(dims.W), depthIn: inch(dims.D) } };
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
export function readArDims(raw: string | undefined | null): { kind: ArKind; W: number; D: number; H: number } | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 200;
    const kindOk = d?.kind === "flat" || d?.kind === "corner" || d?.kind === "nook";
    if (!kindOk || !ok(d.W) || !(d.kind === "nook" ? d.D === 0 || ok(d.D) : ok(d.D)) || !ok(d.H)) return null;
    return { kind: d.kind, W: d.W, D: d.D, H: d.H };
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

/** One wall of the design, as the AR view draws it. Feet. */
export type ArDesignWall = {
  id: "A" | "B" | "C";
  /** Each unit's width in feet, left to right as seen from the yard. */
  units: { widthFt: number; door: boolean; kneewallFt: number; solidKneewall: boolean }[];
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
};

/** The part of Configure's state the design is read from (hooks/useConfigureState). */
export type ArDesignSource = {
  roofStyle: string | null;
  roofOnlySubStyle: "gable" | "studio" | null;
  numberOfWalls: 1 | 2 | 3 | null;
  wallCombo: "AB" | "BC" | null;
  wallColor: "white" | "tan" | "bronze" | null;
  defaultKneewallHeightIn: string;
  roofOnlyWidthIn: string;
  roofOnlyDepthIn: string;
  roofOnlyWallHeightIn: string;
  walls: {
    id: "A" | "B" | "C";
    widthIn: string;
    heightIn: string;
    units: number;
    panelTypes: string[];
    unitWidths?: string[];
    unitKneewallHeights?: string[];
    unitMaterials?: { kneewall: "glass" | "solid" }[];
  }[];
};

const FRAME_HEX = { white: "#f2f2ee", tan: "#c9b48e", bronze: "#4b3a2b" } as const;

/**
 * The design to draw, or a reason it can't be. Under an existing roof the
 * walls are drawn without a roof: the house's own is already there.
 */
export function arDesignFrom(s: ArDesignSource): ArDesign | { issue: string } {
  const num = (v: string | undefined, fallback: number) => {
    const n = parseFloat(v ?? "");
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const frame = FRAME_HEX[s.wallColor ?? "white"];
  if (s.roofStyle === "roof_only") {
    return {
      kind: "flat",
      W: num(s.roofOnlyWidthIn, 192) / 12,
      D: num(s.roofOnlyDepthIn, 144) / 12,
      H: num(s.roofOnlyWallHeightIn, 108) / 12,
      frame,
      roof: s.roofOnlySubStyle === "gable" ? "gable" : "studio",
      roofOnly: true,
      walls: [],
    };
  }
  if (s.numberOfWalls !== 1 && s.numberOfWalls !== 2 && s.numberOfWalls !== 3)
    return { issue: "Choose how many walls first." };
  const existing = s.roofStyle === "under_existing";
  const ids: ("A" | "B" | "C")[] =
    s.numberOfWalls === 1 ? ["B"] : s.numberOfWalls === 3 ? ["A", "B", "C"] : s.wallCombo === "AB" ? ["A", "B"] : ["B", "C"];
  const kneeDefault = num(s.defaultKneewallHeightIn, 0);
  const walls: ArDesignWall[] = ids.map((id) => {
    const w = s.walls.find((x) => x.id === id);
    const widthFt = num(w?.widthIn, 144) / 12;
    const n = Math.max(1, w?.units ?? 1);
    const typed = (w?.unitWidths ?? []).map((v) => parseFloat(v));
    const free = typed.slice(0, n).filter((v) => Number.isFinite(v) && v > 0);
    const left = Math.max(0, widthFt - free.reduce((a, b) => a + b, 0) / 12);
    const share = left / Math.max(1, n - free.length);
    const units = Array.from({ length: n }, (_, i) => {
      const t = typed[i];
      const door = w?.panelTypes[i] === "door" || w?.panelTypes[i] === "door_t";
      return {
        widthFt: Number.isFinite(t) && t > 0 ? t / 12 : share,
        door,
        kneewallFt: door ? 0 : num(w?.unitKneewallHeights?.[i], kneeDefault) / 12,
        solidKneewall: w?.unitMaterials?.[i]?.kneewall === "solid",
      };
    });
    return { id, units };
  });
  const byId = (id: "A" | "B" | "C") => num(s.walls.find((x) => x.id === id)?.widthIn, 144) / 12;
  const H = num(s.walls.find((x) => x.id === ids[0])?.heightIn, 96) / 12;
  // Which size is which: the same pairs as wallSizesFromAr, the other way.
  if (s.numberOfWalls === 1) return { kind: "nook", W: byId("B"), D: 0, H, frame, roof: "none", roofOnly: false, walls };
  if (s.numberOfWalls === 3)
    return {
      kind: "flat", W: byId("B"), D: byId("A"), H, frame,
      roof: existing ? "none" : s.roofStyle === "gable" ? "gable" : "studio",
      roofOnly: false, walls,
    };
  return { kind: "corner", W: byId(ids[1]), D: byId(ids[0]), H, frame, roof: existing ? "none" : "studio", roofOnly: false, walls };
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

const GLASS = "#9cc9e6";
const ROOF = "#e9e9e6";

/**
 * The finished design, full size, in ARKit world metres: kneewalls (solid in
 * the frame colour, or glass), glass above, doors to the ground, the frame
 * between units, and the roof. A studio roof falls 2.5 in 12 away from the
 * house; a gable rises 6 in 12 to a ridge running out from the house.
 */
export function designShapes(r: ArRoom, d: ArDesign): ArShape[] {
  const room = designRoom(r, d);
  const w = (p: V3) => roomToWorld(room, p);
  const shapes: ArShape[] = [];
  const { W, D, H } = room;
  const frameLine = (a: V3, b: V3, width = 0.05) =>
    shapes.push({ kind: "line", points: [w(a), w(b)], color: d.frame, width });

  // Walls: each quad from roomWallsFt is [top-a, top-b, bottom-b, bottom-a].
  const quads = roomWallsFt(room);
  const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  if (!d.roofOnly) {
    quads.forEach((q, qi) => {
      const wall = d.walls[qi];
      const run = Math.hypot(q[1][0] - q[0][0], q[1][2] - q[0][2]) || 1;
      const units = wall?.units.length ? wall.units : [{ widthFt: run, door: false, kneewallFt: 0, solidKneewall: false }];
      const total = units.reduce((a, u) => a + u.widthFt, 0) || run;
      let at = 0;
      for (const u of units) {
        const t0 = at / total;
        const t1 = (at + u.widthFt) / total;
        at += u.widthFt;
        const b0 = lerp(q[3], q[2], t0);
        const b1 = lerp(q[3], q[2], t1);
        const up = (p: V3, y: number): V3 => [p[0], y, p[2]];
        const k = Math.min(u.kneewallFt, H - 1);
        if (k > 0) {
          shapes.push({
            kind: "fill",
            points: [up(b0, k), up(b1, k), b1, b0].map(w),
            color: u.solidKneewall ? d.frame : GLASS,
            opacity: u.solidKneewall ? 0.92 : 0.3,
          });
          frameLine(up(b0, k), up(b1, k), 0.035);
        }
        shapes.push({ kind: "fill", points: [up(b0, H), up(b1, H), up(b1, k), up(b0, k)].map(w), color: GLASS, opacity: 0.28 });
        if (u.door) {
          // A door reads by its frame: a second line just inside the unit.
          const inset = (a: V3, b: V3, s: number) => lerp(a, b, s);
          const l = inset(b0, b1, 0.06);
          const rr = inset(b0, b1, 0.94);
          shapes.push({ kind: "line", points: [l, up(l, Math.min(6.7, H - 0.2)), up(rr, Math.min(6.7, H - 0.2)), rr].map(w), color: d.frame, width: 0.03 });
        }
        frameLine(b1, up(b1, H));
      }
      frameLine(q[3], q[0]);
      frameLine(q[0], q[1]);
      frameLine(q[3], q[2], 0.06);
    });
  } else {
    // Patio cover: a post at each front corner and every ~8 ft between.
    const posts = Math.max(2, Math.round(W / 8) + 1);
    for (let i = 0; i < posts; i++) {
      const x = (W * i) / (posts - 1);
      frameLine([x, 0, D], [x, H, D], 0.1);
    }
    frameLine([0, H, D], [W, H, D], 0.12);
    frameLine([0, H, 0], [0, H, D], 0.08);
    frameLine([W, H, 0], [W, H, D], 0.08);
  }

  // Roof, with a foot of overhang past the walls.
  if (d.roof === "none") return shapes;
  const o = 1;
  const roof = (pts: V3[]) => {
    shapes.push({ kind: "fill", points: pts.map(w), color: ROOF, opacity: 0.85 });
    shapes.push({ kind: "line", points: [...pts, pts[0]].map(w), color: d.frame, width: 0.03 });
  };
  if (room.kind === "corner") {
    // Over the rectangle between the house walls and the two room walls,
    // highest at the house's inside corner (W, 0), falling toward the near corner.
    const a = 2.5 / 12;
    const y = (x: number, z: number) => H + (a * (x + (D - z))) / 2;
    roof([
      [-o, y(-o, 0), 0],
      [W, y(W, 0), 0],
      [W, y(W, D + o), D + o],
      [-o, y(-o, D + o), D + o],
    ]);
  } else if (d.roof === "gable") {
    const rise = (W / 2 + o) * 0.5;
    const ridge = H + rise - o * 0.5;
    const eave = H - o * 0.5;
    roof([[-o, eave, 0], [W / 2, ridge, 0], [W / 2, ridge, D + o], [-o, eave, D + o]]);
    roof([[W / 2, ridge, 0], [W + o, eave, 0], [W + o, eave, D + o], [W / 2, ridge, D + o]]);
    // The gable end above the front wall.
    shapes.push({ kind: "fill", points: ([[0, H, D], [W / 2, H + (W / 2) * 0.5, D], [W, H, D]] as V3[]).map(w), color: d.roofOnly ? ROOF : GLASS, opacity: d.roofOnly ? 0.6 : 0.3 });
  } else {
    const fall = (2.5 / 12) * (D + o);
    roof([[-o, H + fall, 0], [W + o, H + fall, 0], [W + o, H, D + o], [-o, H, D + o]]);
  }
  return shapes;
}
