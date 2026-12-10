// WHICH WAY IS STRAIGHT UP, read off the photo's own edges (windows, doors,
// house corners, fence posts). The room outline used to take it from the two
// clicked house corners alone and stretch it across the photo, so a 7px slip in
// one click leaned the far front corner 22px (user's screenshot, 2026-11-24).
//
// Pure: takes grey pixels, so tests and tools can run it.

/** How far a plumb line leans, in degrees (+ = its top goes right), at a
 *  point x across the photo: roll + spread * (x / width - 0.5). */
export type Plumb = { roll: number; spread: number };

const MAX_ROLL = 5;
const MAX_SPREAD = 14;
const TOL = 1; // degrees: how near an edge must be to a guess to back it

/** null when the photo has too little that is upright to trust. */
export function photoPlumb(grey: ArrayLike<number>, w: number, h: number): Plumb | null {
  // Structure tensor over a tall thin window: the orientation of a pixel's edge
  // averaged up and down it. One pixel's gradient is only good to several degrees.
  const R = 7;
  const xx = new Float64Array((h + 1) * w), xy = new Float64Array((h + 1) * w), yy = new Float64Array((h + 1) * w);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, o = i + w;
      let gx = 0, gy = 0;
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        gx = grey[i - w + 1] + 2 * grey[i + 1] + grey[i + w + 1] - grey[i - w - 1] - 2 * grey[i - 1] - grey[i + w - 1];
        gy = grey[i + w - 1] + 2 * grey[i + w] + grey[i + w + 1] - grey[i - w - 1] - 2 * grey[i - w] - grey[i - w + 1];
      }
      xx[o] = xx[i] + gx * gx;
      xy[o] = xy[i] + gx * gy;
      yy[o] = yy[i] + gy * gy;
    }
  // Upright edges, binned by where they are and how they lean.
  const XB = 40, LB = 80, LMAX = 12;
  const bins = new Float64Array(XB * LB);
  for (let y = R + 1; y < h - R - 1; y++)
    for (let x = 2; x < w - 2; x++) {
      let a = 0, b = 0, c = 0;
      for (let dx = -1; dx <= 1; dx++) {
        const lo = (y - R) * w + x + dx, hi = (y + R + 1) * w + x + dx;
        a += xx[hi] - xx[lo]; b += xy[hi] - xy[lo]; c += yy[hi] - yy[lo];
      }
      const n = 3 * (2 * R + 1);
      if (a / n < 2500) continue; // faint
      const coh = Math.hypot(a - c, 2 * b) / (a + c);
      if (coh < 0.9) continue; // grass, leaves, corners
      const lean = ((0.5 * Math.atan2(2 * b, a - c)) * 180) / Math.PI;
      if (Math.abs(lean) >= LMAX) continue;
      bins[Math.floor((x / w) * XB) * LB + Math.floor(((lean + LMAX) / (2 * LMAX)) * LB)] += 1;
    }
  // One strong edge must not outvote the rest of the photo.
  const cap = 0.6 * h;
  const pts: [number, number, number][] = [];
  for (let i = 0; i < bins.length; i++)
    if (bins[i] > 8)
      pts.push([
        (Math.floor(i / LB) + 0.5) / XB - 0.5,
        (((i % LB) + 0.5) / LB) * 2 * LMAX - LMAX,
        Math.min(bins[i], cap),
      ]);
  let best = { roll: 0, spread: 0 }, top = 0;
  const score = (roll: number, spread: number) => {
    let s = 0;
    for (const [x, l, k] of pts) {
      const d = Math.abs(l - roll - spread * x);
      if (d < TOL) s += k * (1 - d / TOL);
    }
    // A phone is held close to level; breaks near-ties only.
    return s * (1 - 0.01 * Math.abs(roll) - 0.004 * Math.abs(spread));
  };
  for (let r = -MAX_ROLL; r <= MAX_ROLL; r += 0.2)
    for (let g = -MAX_SPREAD; g <= MAX_SPREAD; g += 0.5) {
      const s = score(r, g);
      if (s > top) { top = s; best = { roll: r, spread: g }; }
    }
  return top > 2 * h ? best : null;
}

/** Reads the photo through a canvas. Web only; null whenever it cannot. */
export async function readPlumb(uri: string): Promise<Plumb | null> {
  if (typeof document === "undefined") return null;
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => {
      const i = new window.Image();
      i.crossOrigin = "anonymous";
      i.onload = () => ok(i);
      i.onerror = no;
      i.src = uri;
    });
    // The thresholds above were measured at 640 wide.
    const w = 640, h = Math.round((img.naturalHeight * 640) / img.naturalWidth);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    if (!g) return null;
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    const grey = new Float32Array(w * h);
    for (let i = 0; i < grey.length; i++)
      grey[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
    return photoPlumb(grey, w, h);
  } catch {
    return null;
  }
}
