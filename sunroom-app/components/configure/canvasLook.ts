// THE 2D WALL DRAWINGS' LOOK (user, 2026-10-15, second pass: "presentable to
// other people", not "too crazy", and solids "more white like we end up
// having in most sunrooms"). An architectural elevation, not a render: flat
// frames, crisp edge lines, calm glass, warm-white solids.
//
// SURFACES ONLY. Every width, height and position is still computed by
// WallCanvas / ScreenWallCanvas exactly as before; these are style objects
// layered over them. The edge lines are BORDERS (a border is inside the box
// in react-native's layout, so it moves nothing, and it snaps to whole device
// pixels, so every line draws at one weight at any zoom).
//
// No imports, so tests that load the builders with stubbed dependencies load
// this for real. Web CSS (backgroundImage, string boxShadow) passes through
// react-native-web and html-to-image (the contract's page 5).

/** Lighten (amt > 0) or darken (amt < 0) a #rrggbb. */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  const ch = (v: number) =>
    Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
  return `#${((1 << 24) | (ch((n >> 16) & 255) << 16) | (ch((n >> 8) & 255) << 8) | ch(n & 255)).toString(16).slice(1)}`;
}

/** The line every opening is outlined with, so a white frame and a white
 *  panel never melt into each other. */
export const EDGE = "rgba(28,40,52,0.22)";

/** Glass is a mirror of what is in front of it: sky at the head of a wall,
 *  yard and shade lower down. Every pane in a wall is in ONE plane, so the
 *  light-to-dark runs across the WHOLE wall (gable included) and a frame only
 *  covers a strip of it. Per-pane gradients restarted at every pane and read
 *  as stripes (user, 2026-10-15). t = 0 at the top of the wall's glass,
 *  1 at the floor. */
const GLASS_STOPS: [number, string][] = [[0, "#dde9f1"], [0.55, "#c4d7e4"], [1, "#b1c8d8"]];

function glassTone(t: number): string {
  const x = Math.min(1, Math.max(0, t));
  let i = 0;
  while (i < GLASS_STOPS.length - 2 && x > GLASS_STOPS[i + 1][0]) i++;
  const [t0, a] = GLASS_STOPS[i];
  const [t1, b] = GLASS_STOPS[i + 1];
  const k = (x - t0) / (t1 - t0);
  const ch = (h: string, o: number) => parseInt(h.slice(o, o + 2), 16);
  const mix = (o: number) => Math.round(ch(a, o) + (ch(b, o) - ch(a, o)) * k);
  return `#${((1 << 24) | (mix(1) << 16) | (mix(3) << 8) | mix(5)).toString(16).slice(1)}`;
}

/** On an iPhone or iPad, not in a browser. React Native sets this; no
 *  import, so the tests' bare load of this file still works. */
const NATIVE =
  (globalThis as { navigator?: { product?: string } }).navigator?.product === "ReactNative";

/** The slice of the wall's one gradient between t0 (pane top) and t1 (pane
 *  bottom), outlined. Exact colours, no background-position, so it rasterizes
 *  the same in html-to-image (the contract's page 5). On a device the same
 *  gradient goes to React Native's own key (it has no backgroundImage, so the
 *  glass drew flat there); its parser reads this exact string. */
export function glassSlice(t0: number, t1: number) {
  const span = t1 - t0;
  const inner = GLASS_STOPS.filter(([t]) => t > t0 && t < t1).map(
    ([t, c]) => `${c} ${(((t - t0) / span) * 100).toFixed(1)}%`,
  );
  const gradient = `linear-gradient(180deg, ${[`${glassTone(t0)} 0%`, ...inner, `${glassTone(t1)} 100%`].join(", ")})`;
  return {
    backgroundColor: glassTone((t0 + t1) / 2),
    ...(NATIVE ? { experimental_backgroundImage: gradient } : { backgroundImage: gradient }),
    borderWidth: 1,
    borderColor: EDGE,
  };
}

/** A pane on its own (no wall to sit in): the whole gradient. */
export const glass = glassSlice(0, 1);

/** Warm white, the colour most rooms' panels and siding actually are. */
export const SOLID = "#f3f1ec";

/** A solid section's outline (SolidFill draws the fill and the seams). */
export const solidEdge = { borderWidth: 1, borderColor: EDGE } as const;

/** Insect screen: charcoal, outlined. NO weave pattern: a fine repeating
 *  line is exactly what renders unevenly at a fractional zoom (the siding
 *  seams' bug), so a 3px weave would shimmer on a 125% laptop. */
/** mesh()'s border as it renders over the mesh, opaque: what a screen edge
 *  looks like wherever it has to be drawn on something else. */
export const MESH_EDGE = "#474a4d";

export function mesh(base = "#62676b") {
  return {
    backgroundColor: base,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.28)",
  };
}

/** A kept bay (stone column, chimney): flat stone with the drafting hatch
 *  for "existing". */
export const existing = {
  backgroundColor: "#a39f97",
  backgroundImage:
    "repeating-linear-gradient(45deg, rgba(255,255,255,0.14) 0 1.5px, transparent 1.5px 7px)",
} as const;

/** The outer frame: square corners, a crisp outline and a soft shadow.
 *
 *  The outline is drawn INSIDE the box (inset shadows), exactly like the
 *  gable rake's, so a gable's sides run straight down into the wall's sides
 *  with nothing stepping out. With `openTop` (a gable or wing sits on it) the
 *  top edge gets no line at all, so the two frames read as one member (user,
 *  2026-10-15: "no lines separating them"). Never a border: on the frame a
 *  border would take 2px out of the scale drawing inside it. */
export function frameBody(color: string, openTop = false) {
  const c = shade(color, -0.32);
  const ring = [`inset 1px 0 0 ${c}`, `inset -1px 0 0 ${c}`, `inset 0 -1px 0 ${c}`];
  if (!openTop) ring.push(`inset 0 1px 0 ${c}`);
  return {
    backgroundColor: color,
    borderRadius: openTop ? 0 : 2,
    boxShadow: [...ring, "0 6px 14px -8px rgba(16,24,32,0.35)"].join(", "),
  };
}

/** A gable/wing polygon (percent of its box): the clipPath string and the
 *  same points in pixels, so a frame drawn along the edge can never sit off
 *  the clipped shape. */
export function polygon(pts: [number, number][], w: number, h: number) {
  return {
    clipPath: `polygon(${pts.map(([x, y]) => `${x}% ${y}%`).join(", ")})`,
    px: pts.map(([x, y]) => [(x / 100) * w, (y / 100) * h] as [number, number]),
  };
}

/** The gable/wing outline in percent, the same five shapes the builders
 *  always clipped to. `triangle` = no flat sides; `e` is where the
 *  slope meets them. */
export function gablePoints(
  wallId: "A" | "B" | "C",
  roofStyle: string | null,
  triangle: boolean,
  e: number,
): [number, number][] {
  if (wallId === "B")
    return triangle ? [[50, 0], [100, 100], [0, 100]] : [[50, 0], [100, e], [100, 100], [0, 100], [0, e]];
  // A wing is tall at the house end: A's left under a studio, C's right.
  const tallLeft = (wallId === "A") === (roofStyle === "studio");
  if (tallLeft) return triangle ? [[0, 0], [100, 100], [0, 100]] : [[100, e], [100, 100], [0, 100], [0, 0]];
  return triangle ? [[100, 0], [100, 100], [0, 100]] : [[100, 0], [100, 100], [0, 100], [0, e]];
}

/** THE ROOF MEMBER ON A GABLE OR WING, AND ITS OVERHANG (user, 2026-10-17:
 *  the rake ran down INTO the wing and pinched its thin end to nothing, and
 *  stopped dead at the wall's corner). Each sloped edge of the shape gets a
 *  band of the frame's width sitting ON it, outside the panel, so the panel
 *  keeps its whole shape; the band carries on past the wall's LOW corner by
 *  `overhang` px, as a real eave does. A wing's tall end is the house, so it
 *  stops there; a gable's two bands meet at the peak. Every end is a plumb
 *  (vertical) cut. Pixels, relative to the shape's box: x may run below 0 or
 *  past `width`, y above 0 or below `height`. */
export function eaveBands(
  px: [number, number][],
  width: number,
  height: number,
  member: number,
  overhang: number,
) {
  const bands: {
    x0: number; x1: number; y0: number; y1: number; d: number;
    cut0: boolean; cut1: boolean;
  }[] = [];
  const n = px.length;
  for (let i = 0; i < n; i++) {
    const a = px[i];
    const b = px[(i + 1) % n];
    if (a[0] === b[0] || (a[1] === height && b[1] === height)) continue;
    const [l, r] = a[0] < b[0] ? [a, b] : [b, a];
    const s = (r[1] - l[1]) / (r[0] - l[0]);
    // The LOW end (larger y) on the box's side wall is a wall corner: eave.
    let x0 = l[0];
    let x1 = r[0];
    if (l[1] > r[1] && l[0] <= 0) x0 -= overhang;
    if (r[1] > l[1] && r[0] >= width) x1 += overhang;
    // Dropped half a frame onto the panel (user, 2026-10-17): sitting exactly
    // on the slope, the band met the wall's top corner at a knife point; this
    // way it laps over the corner the way a real eave sits on the wall.
    const at = (x: number) => l[1] + s * (x - l[0]) + member / 2;
    bands.push({
      x0, x1, y0: at(x0), y1: at(x1),
      // Measured square to the slope, so it reads the width of the posts.
      d: member * Math.sqrt(1 + s * s),
      // An end at the peak is a joint, not an edge: no outline there.
      cut0: !(l[0] > 0 && l[0] < width),
      cut1: !(r[0] > 0 && r[0] < width),
    });
  }
  const ys = bands.flatMap((b) => [b.y0 - b.d, b.y1 - b.d, b.y0, b.y1]);
  return {
    bands,
    top: Math.max(0, -Math.min(0, ...ys)),
    bottom: Math.max(height, ...ys),
    left: Math.max(0, -Math.min(0, ...bands.map((b) => b.x0))),
    right: Math.max(0, Math.max(width, ...bands.map((b) => b.x1)) - width),
  };
}

/** The eave's reach past the wall: about 9in at the drawing's own scale (a
 *  studio's real overhang is about a foot), kept between 1.25 and 2.5 frame
 *  widths so it reads as an eave on a short wall and never as a shelf. */
export function eaveOverhang(pxPerFt: number, member: number) {
  return Math.round(Math.min(Math.max(pxPerFt * 0.75, member * 1.25), member * 2.5));
}
