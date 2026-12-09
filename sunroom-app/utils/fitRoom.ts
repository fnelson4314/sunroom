// FIT THE ROOM (test build 2026-12-09, behind EXPO_PUBLIC_FIT_ROOM=1).
//
// The six (or five) plotted points ask the rep to tap corners that are not
// there yet: two ground flags in bare lawn and wall tops in mid-air. Fit the
// Room asks for what a person CAN see instead (where the room's two ends meet
// the bottom of the house) and works the rest out from things the app already
// knows or can find:
//
//   • the room's size, picked before the photo is fitted;
//   • the lens: the photo's own details (EXIF 35 mm-equivalent focal length),
//     or a typical phone/tablet lens when the photo has none;
//   • which way is UP in the photo: the iPad's tilt sensor for a photo taken
//     in the app, two upright edges the rep lines up for an uploaded one, or a
//     level camera when neither is given;
//   • the two taps at the house, which fix where the room is and how big a
//     foot is in the picture.
//
// From those the camera is fully determined: the taps are rays that meet the
// ground plane, the known length between them fixes the scale (how high the
// camera was), and the line between them fixes which way the house runs. No
// solving, no guessing: one pass of arithmetic, so the outline redraws on every
// button press.
//
// What leaves this file is the SAME point set the rep would have tapped by
// hand, projected from the fitted room (`fitPoints`). The renderer
// (sunroom-3d/pnp.js) solves its camera from those exactly as before, so
// nothing past the camera screen changes. tests/fit_room.test.mjs checks the
// round trip through the real solver.
//
// Pure, so the test can load it with no React Native around it.

export const FIT_ROOM = process.env.EXPO_PUBLIC_FIT_ROOM === "1";

export type Pt = { x: number; y: number };
export type V3 = [number, number, number];
export type Face = { poly: Pt[]; bays: [Pt, Pt][] };

/**
 * flat:   3 walls (or a patio cover) on a flat run of house wall. The camera
 *         solver's _6pt capture.
 * corner: 2 walls tucked into an inside corner of the house; the two ends meet
 *         real house corners. The solver's _5pt capture.
 */
export type FitKind = "flat" | "corner";

export type TiltSource = "sensor" | "edges" | "level";

/**
 * Everything a fit is made of, saved beside the points (wall_corners._fit) so
 * reopening a design puts the rep back on the same fit, not on six bare dots.
 * Photo positions are 0-1 of the photo, so a resized copy still fits.
 */
export type FitState = {
  v: 1;
  kind: FitKind;
  /** Focal length as a fraction of the photo's DIAGONAL (35 mm equivalent / 43.27). */
  lens: number;
  lensFrom: "photo" | "typical";
  /** World up, in camera axes (x right, y down, z into the scene). Unit. */
  up: V3;
  tiltFrom: TiltSource;
  /** The two upright edges, when the tilt came from them. */
  edges: [Pt, Pt][] | null;
  /**
   * The two taps at the house, left then right. flat: where the room's two
   * ends meet the bottom of the house wall. corner: the bottoms of the two
   * house corners the room's walls run to.
   */
  anchors: [Pt, Pt] | null;
  /** flat only: the width the taps were made at. They mark x = 0 and x = span. */
  span: number;
  /**
   * Feet. flat: W = width along the house (the solver's wallW_C), D = how far
   * it comes out (wallW_B). corner: W = the RIGHT wall in the photo (wallW_C),
   * D = the LEFT wall (wallW_B). H = wall height at the house.
   */
  W: number;
  D: number;
  H: number;
  /** flat only: how far the room has been slid along the house since the taps, feet. */
  move: number;
  /** "Lean back / lean forward": degrees added to the camera's tilt. */
  lean: number;
};

// A typical phone or tablet main camera is a 24-29 mm equivalent lens. The
// middle of that, as a fraction of the diagonal.
export const TYPICAL_LENS = 27 / 43.27;

export function newFit(kind: FitKind, size?: { W: number; D: number; H: number }): FitState {
  return {
    v: 1,
    kind,
    lens: TYPICAL_LENS,
    lensFrom: "typical",
    up: [0, -1, 0],
    tiltFrom: "level",
    edges: null,
    anchors: null,
    span: size?.W ?? 16,
    W: size?.W ?? 16,
    D: size?.D ?? 12,
    H: size?.H ?? 8,
    move: 0,
    lean: 0,
  };
}

/** Starting places for the two upright-edge lines, before the rep moves them. */
export function defaultEdges(): [Pt, Pt][] {
  return [
    [{ x: 0.3, y: 0.22 }, { x: 0.3, y: 0.68 }],
    [{ x: 0.7, y: 0.22 }, { x: 0.7, y: 0.68 }],
  ];
}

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
const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
  const n = norm(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;

/** How far `up` is from a perfectly level camera's up, in degrees. */
export function tiltOf(up: V3): number {
  return deg(Math.acos(Math.max(-1, Math.min(1, -unit(up)[1]))));
}

// A photo of a house is never taken with the camera tipped further than this.
// An "up" beyond it is a misread sensor or edges on something that is not
// upright, and drawing a room from it would only confuse.
export const MAX_TILT_DEG = 35;

// ─── Where "up" comes from ───────────────────────────────────────────────────

/**
 * UP FROM TWO UPRIGHT EDGES. Things that are truly vertical (a house corner, a
 * door frame, a downspout) all point at one spot in the photo, the vertical
 * vanishing point; how far and which way it sits from the middle of the photo
 * IS the camera's tilt. Edges in photo pixels; null when the edges cannot be
 * upright (crossing in the picture, or implying a tilt no hand-held photo has).
 */
export function upFromEdges(edges: [Pt, Pt][], w: number, h: number, lens: number): V3 | null {
  if (edges.length < 2) return null;
  const f = lens * Math.hypot(w, h);
  const cx = w / 2, cy = h / 2;
  const line = ([a, b]: [Pt, Pt]): V3 => cross([a.x, a.y, 1], [b.x, b.y, 1]);
  const [e1, e2] = edges;
  if (Math.hypot(e1[1].x - e1[0].x, e1[1].y - e1[0].y) < 8) return null;
  if (Math.hypot(e2[1].x - e2[0].x, e2[1].y - e2[0].y) < 8) return null;
  const v = cross(line(e1), line(e2));
  // The vanishing point as a direction from the lens. A VP at infinity (the
  // edges parallel in the photo: a level camera) comes out with z = 0, which is
  // exactly right: up then lies in the picture plane.
  let d: V3 = [v[0] - cx * v[2], v[1] - cy * v[2], f * v[2]];
  if (norm(d) < 1e-12) return null;
  d = unit(d);
  // Up points to the top of the photo, so its y (down) is negative.
  if (d[1] > 0) d = scale(d, -1);
  if (tiltOf(d) > MAX_TILT_DEG) return null;
  return d;
}

/**
 * UP FROM THE TABLET'S TILT SENSOR, for the REAR camera.
 *
 * beta and gamma are the browser's deviceorientation angles (degrees), and
 * screenAngle is the screen's rotation (screen.orientation.angle, or
 * window.orientation on older Safari): 0 portrait, 90 when the device is turned
 * so its top points LEFT, -90 / 270 the other way.
 *
 * In the device's own axes (x right, y to its top, z out of the screen) world
 * up is (-cos b sin g, sin b, cos b cos g): the W3C rotation, inverted, applied
 * to straight up. The screen's axes are the device's turned by screenAngle,
 * and the rear camera looks out of the back, so the photo's x is the screen's
 * x, its y is the screen's down, and its z is into the screen.
 */
export function upFromSensor(beta: number, gamma: number, screenAngle: number): V3 | null {
  if (![beta, gamma, screenAngle].every(Number.isFinite)) return null;
  const b = rad(beta), g = rad(gamma), t = rad(screenAngle);
  const dx = -Math.cos(b) * Math.sin(g);
  const dy = Math.sin(b);
  const dz = Math.cos(b) * Math.cos(g);
  const sx = dx * Math.cos(t) - dy * Math.sin(t);
  const sy = dx * Math.sin(t) + dy * Math.cos(t);
  const up = unit([sx, -sy, -dz]);
  return tiltOf(up) > MAX_TILT_DEG ? null : up;
}

/**
 * LEAN: tip the camera a little further back or forward than the sensor or the
 * edges said. Positive = "lean back": the camera tipped UP more, which in the
 * camera's axes turns world-up towards the viewer.
 */
export function leaned(up: V3, leanDeg: number): V3 {
  if (!leanDeg) return unit(up);
  const a = rad(leanDeg);
  const [x, y, z] = up;
  return unit([x, y * Math.cos(a) + z * Math.sin(a), -y * Math.sin(a) + z * Math.cos(a)]);
}

// ─── The lens, from the photo's details ──────────────────────────────────────

/**
 * The 35 mm-equivalent focal length a camera wrote into a JPEG
 * (Exif FocalLengthIn35mmFilm, 0xA405). Phones and iPads write it into every
 * photo; screenshots, edited and re-sent copies usually lose it. null when it
 * is not there or the bytes are not a JPEG.
 */
export function focal35FromJpeg(b: Uint8Array): number | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 10 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    // Start of the picture data, or the end: no metadata past here.
    if (marker === 0xda || marker === 0xd9) return null;
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return null;
    const isExif =
      marker === 0xe1 &&
      b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66 &&
      b[i + 8] === 0 && b[i + 9] === 0;
    if (isExif) return tiffFocal35(b, i + 10, Math.min(b.length, i + 2 + len));
    i += 2 + len;
  }
  return null;
}

function tiffFocal35(b: Uint8Array, t: number, end: number): number | null {
  const le = b[t] === 0x49;
  const ok = (o: number, n: number) => o >= t && o + n <= end;
  const u16 = (o: number) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
  const u32 = (o: number) =>
    (le
      ? b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)
      : (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  if (!ok(t, 8) || u16(t + 2) !== 42) return null;
  const find = (ifd: number, tag: number): number | null => {
    if (!ok(ifd, 2)) return null;
    const n = u16(ifd);
    for (let k = 0; k < n; k++) {
      const e = ifd + 2 + k * 12;
      if (!ok(e, 12)) return null;
      if (u16(e) === tag) return e;
    }
    return null;
  };
  const exifPtr = find(t + u32(t + 4), 0x8769);
  if (exifPtr === null) return null;
  const e = find(t + u32(exifPtr + 8), 0xa405);
  if (e === null) return null;
  const v = u16(e + 8);
  return v >= 8 && v <= 400 ? v : null;
}

/** The lens fraction (see FitState.lens) for a 35 mm-equivalent focal length. */
export const lensFrom35 = (mm: number) => mm / 43.27;

// ─── The camera, from the taps ───────────────────────────────────────────────

/** The two taps' places in the room (y = 0, on the ground at the house). */
function anchorWorld(fit: FitState): [V3, V3] {
  return fit.kind === "flat"
    ? [[0, 0, 0], [fit.span, 0, 0]]
    : // The two house corners: the left wall runs out from the first along z,
      // the right wall from the near corner to the second along x. The same
      // frame pnp.js solveCamera uses for the _5pt capture.
      [[0, 0, 0], [fit.W, 0, fit.D]];
}

export type FitCamera = {
  /** Photo pixels for a point in the room (feet), or null when it is behind the lens. */
  project: (p: V3) => Pt | null;
  /** How high the lens was, feet. */
  height: number;
};

/**
 * The camera the taps and the size imply, in photo pixels (w x h). null when
 * there is none: no taps yet, or a tap at or above the horizon, which no point
 * on the ground can be.
 */
export function fitCamera(fit: FitState, w: number, h: number): FitCamera | null {
  if (!fit.anchors) return null;
  const f = fit.lens * Math.hypot(w, h);
  const cx = w / 2, cy = h / 2;
  const up = leaned(fit.up, fit.lean);
  // Each tap is a ray from the lens; it meets the ground (one unit below the
  // lens for now) where up . P = -1.
  const ground = (a: Pt): V3 | null => {
    const r: V3 = [(a.x * w - cx) / f, (a.y * h - cy) / f, 1];
    const den = dot(up, r);
    if (den > -1e-3) return null; // at or above the horizon
    return scale(r, -1 / den);
  };
  const p1 = ground(fit.anchors[0]);
  const p2 = ground(fit.anchors[1]);
  if (!p1 || !p2) return null;
  const [g1, g2] = anchorWorld(fit);
  const across = norm(minus(p2, p1));
  const real = Math.hypot(g2[0] - g1[0], g2[2] - g1[2]);
  if (across < 1e-9 || real < 1e-9) return null;
  // THE SCALE: the taps are `real` feet apart, so the lens is this high.
  const s = real / across;
  const P1 = scale(p1, s);
  const P2 = scale(p2, s);
  // The room's axes in the camera's: y is up, and the taps fix which way the
  // ground line between them runs.
  const e = unit(minus(P2, P1));
  const phi = Math.atan2(g2[2] - g1[2], g2[0] - g1[0]);
  const f2 = cross(up, e);
  const X = plus(scale(e, Math.cos(phi)), scale(f2, Math.sin(phi)));
  const Z = minus(scale(e, Math.sin(phi)), scale(f2, Math.cos(phi)));
  const Y = up;
  const O = minus(P1, plus(scale(X, g1[0]), scale(Z, g1[2])));
  return {
    height: s,
    project: ([x, y, z]) => {
      const P = plus(O, plus(scale(X, x), plus(scale(Y, y), scale(Z, z))));
      if (P[2] < 0.05) return null;
      return { x: cx + (f * P[0]) / P[2], y: cy + (f * P[1]) / P[2] };
    },
  };
}

// ─── The room ────────────────────────────────────────────────────────────────

/**
 * The room's corners in the order the camera screen taps them
 * (camera.tsx getPointLabels), so the result IS a capture.
 *   flat:   top-left, top-right, bottom-right, bottom-left (on the house),
 *           right front corner, left front corner (the two "ground flags").
 *   corner: left house corner top, right house corner top, right house corner
 *           bottom, left house corner bottom, the near corner on the ground.
 */
export function roomCorners(fit: FitState): V3[] {
  const { W, D, H } = fit;
  if (fit.kind === "flat") {
    const m = fit.move;
    return [
      [m, H, 0],
      [m + W, H, 0],
      [m + W, 0, 0],
      [m, 0, 0],
      [m + W, 0, D],
      [m, 0, D],
    ];
  }
  return [
    [0, H, 0],
    [W, H, D],
    [W, 0, D],
    [0, 0, 0],
    [0, 0, D],
  ];
}

// Each wall as [top-a, top-b, bottom-b, bottom-a], back to front: the same
// shape captureAssist's outline uses, so RoomOutline draws either.
function roomWalls(fit: FitState): V3[][] {
  const { W, D, H } = fit;
  if (fit.kind === "flat") {
    const m = fit.move;
    return [
      [[m, H, 0], [m, H, D], [m, 0, D], [m, 0, 0]],
      [[m + W, H, 0], [m + W, H, D], [m + W, 0, D], [m + W, 0, 0]],
      [[m, H, D], [m + W, H, D], [m + W, 0, D], [m, 0, D]],
    ];
  }
  return [
    [[0, H, 0], [0, H, D], [0, 0, D], [0, 0, 0]],
    [[W, H, D], [0, H, D], [0, 0, D], [W, 0, D]],
  ];
}

const lerp3 = (a: V3, b: V3, t: number): V3 => plus(a, scale(minus(b, a), t));

export type FitOutline = {
  /** Wall faces in photo pixels, ready for RoomOutline. */
  faces: Face[];
  walls: Pt[][];
  /** The top of the room, outline only. */
  top: Pt[] | null;
  /** The capture (see roomCorners) in photo pixels. */
  corners: Pt[];
  /** What is wrong, in the rep's words, or null. */
  issue: string | null;
};

export function fitOutline(fit: FitState, w: number, h: number): FitOutline | null {
  const cam = fitCamera(fit, w, h);
  if (!cam) return null;
  const pr = (p: V3) => cam.project(p);
  const corners = roomCorners(fit).map(pr);
  if (corners.some((c) => !c)) return null;
  const faces: Face[] = [];
  const walls: Pt[][] = [];
  for (const q of roomWalls(fit)) {
    const poly = q.map(pr);
    if (poly.some((c) => !c)) return null;
    walls.push(poly as Pt[]);
    // Bay lines placed in the ROOM and then projected, so they bunch up with
    // distance the way real ones do.
    const bays = [0.25, 0.5, 0.75].map((t): [Pt, Pt] => [
      pr(lerp3(q[3], q[2], t))!,
      pr(lerp3(q[0], q[1], t))!,
    ]);
    faces.push({ poly: poly as Pt[], bays });
  }
  let top: Pt[] | null = null;
  if (fit.kind === "flat") {
    const m = fit.move, { W, D, H } = fit;
    const t = ([[m, H, 0], [m + W, H, 0], [m + W, H, D], [m, H, D]] as V3[]).map(pr);
    top = t.some((c) => !c) ? null : (t as Pt[]);
  }
  let issue: string | null = null;
  // A real lens is a few feet off the ground. Far outside that, a tap is not
  // where it should be (most often one tap well above the bottom of the wall).
  if (cam.height < 1.5 || cam.height > 40)
    issue = "That doesn't fit. Check both taps are right at the bottom of the house wall.";
  else if (fit.anchors && fit.anchors[0].x >= fit.anchors[1].x)
    issue = "The left end should be the left tap. Swap them with Start over.";
  return { faces, walls, top, corners: corners as Pt[], issue };
}

/** The capture, 0-1 of the photo, or null when the fit cannot make one. */
export function fitPoints(fit: FitState, w: number, h: number): number[][] | null {
  const o = fitOutline(fit, w, h);
  if (!o) return null;
  return o.corners.map((c) => [c.x / w, c.y / h]);
}

/**
 * Taps for the room as it stands NOW (after moves and resizes), so going back
 * to the taps step shows the markers at the room's current ends instead of
 * where they were first put. flat only; a corner fit's taps are house corners
 * and never move.
 */
export function rebaseAnchors(fit: FitState, w: number, h: number): FitState {
  if (fit.kind !== "flat" || !fit.anchors) return fit;
  const cam = fitCamera(fit, w, h);
  if (!cam) return fit;
  const a = cam.project([fit.move, 0, 0]);
  const b = cam.project([fit.move + fit.W, 0, 0]);
  if (!a || !b) return fit;
  return {
    ...fit,
    anchors: [{ x: a.x / w, y: a.y / h }, { x: b.x / w, y: b.y / h }],
    span: fit.W,
    move: 0,
  };
}

/** A saved fit, checked, or null. Anything malformed means "no fit". */
export function readFit(raw: unknown): FitState | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Partial<FitState>;
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  const pt = (p: unknown) => !!p && num((p as Pt).x) && num((p as Pt).y);
  if (f.v !== 1 || (f.kind !== "flat" && f.kind !== "corner")) return null;
  if (![f.lens, f.span, f.W, f.D, f.H, f.move, f.lean].every(num)) return null;
  if (!Array.isArray(f.up) || f.up.length !== 3 || !f.up.every(num)) return null;
  if (f.anchors !== null && !(Array.isArray(f.anchors) && f.anchors.length === 2 && f.anchors.every(pt)))
    return null;
  const edges =
    Array.isArray(f.edges) && f.edges.every((e) => Array.isArray(e) && e.length === 2 && e.every(pt))
      ? (f.edges as [Pt, Pt][])
      : null;
  return {
    v: 1,
    kind: f.kind,
    lens: f.lens!,
    lensFrom: f.lensFrom === "photo" ? "photo" : "typical",
    up: f.up as V3,
    tiltFrom: f.tiltFrom === "sensor" || f.tiltFrom === "edges" ? f.tiltFrom : "level",
    edges,
    anchors: (f.anchors as [Pt, Pt] | null) ?? null,
    span: f.span!,
    W: f.W!,
    D: f.D!,
    H: f.H!,
    move: f.move!,
    lean: f.lean!,
  };
}
