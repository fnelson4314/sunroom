// The house's siding colour, from one tap on the photo. Pure: the card hands
// in pixels, this hands back a hex. Ported from sunroom-backend/tools/
// siding_sample.py, where every rule here was measured on saved jobs
// (CLAUDE.md, "SIDING MATCH").
//
// Why a tap and not the photo read automatically: on real jobs the area the
// room covers is the patio, strips beside it hit neighbours and windows, and
// brick reads dull grey-brown that no colour rule flags. The rep points, and
// on a brick or stone house does not use it at all.

// BEING TESTED, NOT LIVE (user, 2026-10-27). Off unless the build sets it;
// production's deploy task does not.
export const SIDING_MATCH = process.env.EXPO_PUBLIC_SIDING_MATCH === "1";

export type Pixels = {
  data: ArrayLike<number>;
  width: number;
  height: number;
};

// Per DESIGN, not per photo: a retake is the same house, and the photo's
// string changes on upload anyway. `tap` is 0-1 photo space, kept so the
// picker can show where the colour came from.
// `auto` is what the tap computed, before the rep picked a chip or nudged it:
// the suggestions are ranked off it, so they stay put while the rep chooses.
export type SidingMatch = { tap: [number, number]; hex: string; auto?: string };

// What painted white trim actually is. Dividing by the trim the tap sits
// beside cancels shade (darker AND bluer) and the camera's white balance.
const TRIM_WHITE = [238, 238, 234];

const lin = (c: number) => {
  const v = c / 255;
  return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92;
};
const srgb = (l: number) => {
  const v = Math.min(1, Math.max(0, l));
  return 255 * (v > 0.0031308 ? 1.055 * v ** (1 / 2.4) - 0.055 : 12.92 * v);
};

export function toLab([r, g, b]: number[]): [number, number, number] {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
  const y = f(R * 0.2126 + G * 0.7152 + B * 0.0722);
  const z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export const toHex = (c: number[]) =>
  "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();

const px = (img: Pixels, x: number, y: number) => {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};

// Radii are measured on a 900px photo; scale them to whatever size is handed in.
const scale = (img: Pixels) => Math.max(img.width, img.height) / 900;

/** The colour under a tap: a small patch's median, after dropping its darkest
 *  and brightest fifth, so a lap course's shadow line or a glint is not it. */
export function patchColor(img: Pixels, x: number, y: number): number[] {
  const r = Math.max(2, Math.round(10 * scale(img)));
  const p: number[][] = [];
  for (let j = Math.max(0, y - r); j <= Math.min(img.height - 1, y + r); j++)
    for (let i = Math.max(0, x - r); i <= Math.min(img.width - 1, x + r); i++)
      p.push(px(img, i, j));
  const luma = (c: number[]) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  p.sort((a, b) => luma(a) - luma(b));
  const k = p.slice(Math.floor(p.length * 0.2), Math.ceil(p.length * 0.8));
  return [0, 1, 2].map((c) => {
    const v = k.map((q) => q[c]).sort((a, b) => a - b);
    return v[v.length >> 1];
  });
}

/** White trim near (x, y): the median of the brightest near-white pixels
 *  within `reach` (measured on a 900px photo). Trim is a few pixels wide, so a
 *  plain patch around it would average in siding and over-correct.
 *
 *  It has to be clearly BRIGHTER than the siding (`minL`): a grey house's
 *  siding is itself neutral, and without the floor the search took the siding
 *  as its own trim and corrected it to white (caught by
 *  tests/siding_color.test.mjs). The tint limit stays at the measured chroma
 *  8, except for a BLUE tint: widening it in every direction let real photos
 *  pick coloured things (one house came out pink), but shade only ever turns
 *  white blue, so a blue-tinted white is still trim.
 *
 *  Null when nothing in reach qualifies (a white house, no trim nearby). A
 *  rep-movable trim mark was built and REMOVED (user, 2026-10-27: confusing);
 *  the search can land on a slab, sky or window, and then the colour is off
 *  and the rep taps elsewhere. */
export function findTrim(
  img: Pixels, x: number, y: number, minL: number, reach = 110,
): { rgb: number[]; at: [number, number] } | null {
  const rad = Math.max(3, Math.round(reach * scale(img)));
  const cand: { L: number; c: number[]; x: number; y: number }[] = [];
  for (let j = Math.max(0, y - rad); j < Math.min(img.height, y + rad); j++)
    for (let i = Math.max(0, x - rad); i < Math.min(img.width, x + rad); i++) {
      const c = px(img, i, j);
      const [L, a, b] = toLab(c);
      // Shade is skylight, so white trim in shade goes BLUE, never pink or
      // green: a blue tint counts (d1ad538b's gable, 2026-11-03), any other
      // tint does not (the pink house).
      const blueShade = Math.abs(a) < 6 && b < 0 && b > -25;
      if ((Math.hypot(a, b) < 8 || blueShade) && L > minL && L < 99.5) cand.push({ L, c, x: i, y: j });
    }
  if (cand.length < 30) return null;
  cand.sort((p, q) => p.L - q.L);
  const top = cand.slice(Math.floor(cand.length * 0.95));
  if (!top.length) return null;
  const mid = top[top.length >> 1];
  return {
    rgb: [0, 1, 2].map((k) => top.map((p) => p.c[k]).sort((a, b) => a - b)[top.length >> 1]),
    at: [mid.x, mid.y],
  };
}

/** Siding colour as if lit the way the trim is painted (linear light). */
export function shadeCorrect(siding: number[], trim: number[]): number[] {
  return siding.map((s, c) =>
    srgb((lin(s) / Math.max(lin(trim[c]), 1e-4)) * lin(TRIM_WHITE[c])),
  );
}

/** One tap, 0-1 photo space, to the colour the siding is drawn in. */
export function matchFromPixels(img: Pixels, tap: [number, number]): string {
  const tx = Math.round(tap[0] * (img.width - 1));
  const ty = Math.round(tap[1] * (img.height - 1));
  const siding = patchColor(img, tx, ty);
  // Trim must be clearly lighter than the siding it corrects.
  const t = findTrim(img, tx, ty, toLab(siding)[0] + 8);
  return toHex(t ? shadeCorrect(siding, t.rgb) : siding);
}

/** The common siding colours, EXACTLY prompt_builder.SIDING_NAMES (the test
 *  reads both): a chip the rep picks is sent as its own hex, so the AI is told
 *  that chip's name. The automatic colour is only a starting point, because a
 *  photo holds colour times light, and at dusk or in shade the pixel is not the
 *  colour the rep sees standing there (d1ad538b, 2026-11-03). */
export const SIDING_PALETTE: { name: string; hex: string }[] = [
  ["white", "#F2F2EE"], ["cream", "#EDE3C8"], ["almond", "#D9CBB0"],
  ["beige", "#D2C5AB"], ["tan", "#C8B08A"], ["khaki", "#B7AB8D"], ["clay", "#B3A38A"],
  ["light greige (a pale warm grey-beige)", "#C9C4B7"],
  ["greige (a warm grey-beige)", "#A8A396"],
  ["taupe (a warm brown-grey)", "#8B8276"],
  ["dark taupe (a deep warm brown-grey)", "#665E55"],
  ["light grey", "#C8CACA"],
  ["grey", "#9A9E9F"], ["dark grey", "#6C7073"], ["charcoal", "#4F5355"],
  ["blue-grey", "#8E9CA6"], ["navy blue", "#34425A"],
  ["slate blue", "#6D7F91"], ["light blue", "#A9BFCF"], ["sage green", "#A3AE94"],
  ["olive green", "#787759"], ["green", "#6F7F62"], ["dark green", "#46523F"],
  ["pale yellow", "#ECE2B6"], ["yellow", "#E6D48F"], ["brown", "#7A5E45"],
  ["dark brown", "#4E3B2C"], ["barn red", "#8E3B2E"], ["brick red", "#9C5240"],
].map(([name, hex]) => ({ name, hex }));

export const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** A chip's label: the name without the gloss the AI gets ("greige"). */
export const shortName = (name: string) => name.replace(/ \(.*\)$/, "");

/** The palette nearest to `hex`, closest first. */
export function nearestColors(hex: string, n = 4) {
  const lab = toLab(hexRgb(hex));
  const d = (h: string) => {
    const q = toLab(hexRgb(h));
    return Math.hypot(q[0] - lab[0], q[1] - lab[1], q[2] - lab[2]);
  };
  return [...SIDING_PALETTE].sort((a, b) => d(a.hex) - d(b.hex)).slice(0, n);
}

/** One step lighter (k > 1) or darker (k < 1): scales the LIGHT, in linear
 *  light, so the hue stays put. */
export const nudge = (hex: string, k: number) => toHex(hexRgb(hex).map((c) => srgb(lin(c) * k)));
