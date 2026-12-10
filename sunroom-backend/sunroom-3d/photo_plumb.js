// WHICH WAY IS STRAIGHT UP in the house photo, read off its own edges. The same
// rule the camera screen's outline uses (sunroom-app/utils/photoPlumb.ts, which
// has the reasoning); tests/test_photo_plumb.js holds the two equal.
const MAX_ROLL = 5;
const MAX_SPREAD = 14;
const TOL = 1;

// { roll, spread } in degrees: a plumb line at x leans roll + spread * (x/W - 0.5),
// + = its top goes right. null when too little in the photo is upright.
function photoPlumb(grey, w, h) {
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
  const pts = [];
  for (let i = 0; i < bins.length; i++)
    if (bins[i] > 8)
      pts.push([
        (Math.floor(i / LB) + 0.5) / XB - 0.5,
        (((i % LB) + 0.5) / LB) * 2 * LMAX - LMAX,
        Math.min(bins[i], cap),
      ]);
  let best = { roll: 0, spread: 0 }, top = 0;
  const score = (roll, spread) => {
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

// For a capture: the photo's reading, unless it contradicts the rep. A house
// corner clicked more than 4 deg off it means one of the two is wrong and the
// clicks win (worst real disagreement over 56 photos: 3.1). null on any failure.
async function plumbFor(photoBase64, pts, W, H) {
  try {
    if (!photoBase64 || !pts || pts.length < 4) return null;
    const { data, info } = await require("sharp")(Buffer.from(photoBase64, "base64"))
      .resize(640).greyscale().raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 1) return null;
    const p = photoPlumb(data, info.width, info.height);
    if (!p) return null;
    for (const [t, b] of [[0, 3], [1, 2]]) {
      const lean = (Math.atan2((pts[t][0] - pts[b][0]) * W, (pts[b][1] - pts[t][1]) * H) * 180) / Math.PI;
      const x = (pts[t][0] + pts[b][0]) / 2 - 0.5;
      if (Math.abs(lean - p.roll - p.spread * x) > 4) return null;
    }
    return p;
  } catch (e) {
    console.warn(`[render] photo plumb skipped: ${e.message}`);
    return null;
  }
}

module.exports = { photoPlumb, plumbFor };
