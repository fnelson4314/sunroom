// Siding match (being tested, NOT live): the colour the rep tapped is the
// colour the composite shows. The light rig lifts and warms a mid colour on
// its way to the picture (measured dE 12-19 on real jobs), and scene.html's
// correctSiding measures what landed and scales it back. This renders a vinyl
// cover wing in three tapped colours and measures each one off the composite.
//
//   node tests/test_siding_match.js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");
const { projectPoint } = require("../pnp.js");

const W = 900, H = 675;
const WIDTH_FT = 16;   // along the house
const DEPTH_FT = 12;   // how far it projects
const LEDGER_FT = 10;  // where the roof meets the house — the HIGH end
const POST_FT = 8;     // ground → front eave
const RISE_FT = LEDGER_FT - POST_FT;
const FRAME_IN = 2;
const POST_W = Math.max(FRAME_IN / 12, 0.42); // buildCover's floor

const PHOTO_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ" +
  "AAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

// Hand-built camera: this test is about the material, not the solver, so there
// is nothing to gain from a synthetic capture and a PnP round trip.
const EYE = [-15, 5.5, 27];
const TARGET = [WIDTH_FT / 2, 5, DEPTH_FT / 2];
const FOVY = 55;

const sub = (a, b) => a.map((v, i) => v - b[i]);
const unit = (a) => { const n = Math.hypot(...a); return a.map((v) => v / n); };
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const zc = unit(sub(EYE, TARGET));
const xc = unit(cross([0, 1, 0], zc));
const yc = cross(zc, xc);
const RC = [[xc[0], yc[0], zc[0]], [xc[1], yc[1], zc[1]], [xc[2], yc[2], zc[2]]];
const proj = (p) => projectPoint(EYE, RC, FOVY, W / H, W, H, p);

// server.js synthesizes A/B/C from the cover's own dimensions — `walls` is
// empty for this style — and every slot downstream then works unchanged. The
// specs carry NO units, so nothing draws them; `roofOnly` routes the drawing to
// buildCover. Their height is the LEDGER, not the posts.
const spec = (id, widthFt) => ({
  wall_id: id,
  width_in: widthFt * 12,
  height_in: LEDGER_FT * 12,
  frame_width_in: FRAME_IN,
  units: [],
  gable_glass: null,
  gable_flat_in: 0,
});

const payload = {
  photoDataUrl: PHOTO_URL,
  camera: {
    position: { x: EYE[0], y: EYE[1], z: EYE[2] },
    target: { x: TARGET[0], y: TARGET[1], z: TARGET[2] },
    up: { x: 0, y: 1, z: 0 },
    fovY: FOVY,
    aspect: W / H,
    near: 0.1,
    far: 500,
  },
  walls: [spec("A", DEPTH_FT), spec("B", WIDTH_FT), spec("C", DEPTH_FT)],
  roof: {
    style: "studio",
    width_in: WIDTH_FT * 12,
    depth_in: DEPTH_FT * 12,
    wall_height_in: LEDGER_FT * 12,
    mount_height_in: LEDGER_FT * 12,
  },
  frameColour: "white",
  shingleRGB: null,
  photoW: W,
  photoH: H,
  debug: false,
  dropFt: 0,
  roofline: null,
  includeGableWings: true,
  wallCombo: "ABC",
  threeWall: true,
  screenOptions: null,
  // gpt reads PIXELS, so readsPixels() is true and the lap texture is in play.
  // Canny keeps the flat face on purpose — a different assertion, not this one.
  repaintMode: "gpt",
  roofOnly: true,
  roofOnlyRoof: "studio",
  roofOnlyPostFt: POST_FT,
  roofOnlyOpts: {
    postCount: 3,
    solidStyle: "vinyl", // 4in courses
    wingLeft: true,
    wingRight: false,
    gableSolid: false,
    ceiling: "white",
    gutter: false,
  },
};


// The colour the rep tapped, rendered: the siding pixels found with a magenta
// probe (they are the only ones that turn magenta), then their median after
// dropping the darkest and brightest fifth, the rule the tap itself uses.
const lin = (c) => { const v = c / 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
function lab([r, g, b]) {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
  const y = f(R * 0.2126 + G * 0.7152 + B * 0.0722);
  const z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dE = (a, b) => { const [p, q] = [lab(a), lab(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

async function render(browser, sidingHex) {
  const p = sidingHex ? { ...payload, sidingHex } : payload;
  const b64 = Buffer.from(JSON.stringify(p)).toString("base64");
  const url = `file://${path.resolve(__dirname, "..", "scene.html")}?config=${encodeURIComponent(b64)}`;
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  let target = null, gains = [1, 1, 1];
  page.on("console", (m) => {
    if (process.env.SCENE_LOG) console.log("[browser]", m.text());
    const t = m.text().match(/siding: .* target rgb\((\d+),(\d+),(\d+)\)/);
    if (t) target = t.slice(1).map(Number);
    const g = m.text().match(/tone-match: .* gains ([\d.]+)\/([\d.]+)\/([\d.]+)/);
    if (g) gains = g.slice(1).map(Number);
  });
  await page.goto(url, { waitUntil: "networkidle0", timeout: 30000 });
  await page.waitForFunction(() => window.__result !== undefined || window.__error !== undefined, { timeout: 60000 });
  const err = await page.evaluate(() => window.__error);
  assert(!err, `scene error: ${err}`);
  const px = await page.evaluate(async () => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = window.__result.composite; });
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    c.getContext("2d").drawImage(img, 0, 0);
    return Array.from(c.getContext("2d").getImageData(0, 0, img.width, img.height).data);
  });
  await page.close();
  px.target = target;
  px.gains = gains;
  return px;
}

async function run() {
  // A patio cover has no walls, so its colour rides in roofOnlyOpts; the
  // renderer must look there too (the app's wiring is pinned in its own test).
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert(/body\.roofOnlyOpts && body\.roofOnlyOpts\.sidingHex/.test(server), "server.js reads a cover's sidingHex");

  const browser = await puppeteer.launch({
    headless: "new",
    args: [
      "--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage",
      "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
    ],
  });
  try {
    const base = await render(browser, null);
    const probe = await render(browser, "#FF00FF");
    const mask = [];
    for (let i = 0; i < base.length; i += 4)
      if (base[i + 1] - probe[i + 1] > 60 && probe[i] - probe[i + 1] > 60) mask.push(i);
    assert(mask.length > 300, `probe found only ${mask.length} siding pixels`);
    // A dark slate, a saturated blue and a mid greige: the colours the
    // lighting lifted and warmed hardest before the correction (dE 12-19).
    for (const hex of ["#3A4043", "#5A6B97", "#A3978A"]) {
      const px = await render(browser, hex);
      const luma = (i) => px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
      const s = [...mask].sort((a, b) => luma(a) - luma(b));
      const mid = s.slice(Math.floor(s.length * 0.2), Math.ceil(s.length * 0.8));
      const landed = [0, 1, 2].map((ch) => mid.map((i) => px[i + ch]).sort((a, b) => a - b)[mid.length >> 1]);
      // The target is the swatch the rep saw, exactly (user, 2026-11-06).
      const want = px.target;
      assert(want, "correctSiding logged no target -- it is not running");
      assert.deepStrictEqual(want, rgb(hex), `${hex}: target rgb(${want}) is not the tapped colour`);
      const d = dE(landed, want);
      console.log(`${hex} landed rgb(${landed.join(",")}) target rgb(${want}) dE ${d.toFixed(1)}`);
      assert(d < 4, `${hex} landed ${d.toFixed(1)} dE off its target -- correctSiding is not running`);
    }
    console.log("ok -- the matched siding lands on the colour the rep tapped");
  } finally {
    await browser.close();
  }
}

run().catch((e) => { console.error(e.message); process.exit(1); });
