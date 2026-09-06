// Roof only: a vinyl/hardieboard solid wing must show LAP COURSES, and they
// must run horizontal.
//
// buildCover reached for kneewallMat, which is the SMOOTH-PANEL material — flat
// colour plus a faint brushed streak. The courses live in lapSkirtMat (what
// buildWall gives a wall's solid kneewall), so a wing configured as vinyl
// rendered as one blank sheet: "I picked vinyl and it's just flat solid" (user,
// 2026-09-05). The two functions differ by one word at the call site and the
// wrong one still draws a plausible white panel, so nothing else catches it.
//
// The second half matters as much: the wing is a `quad`, whose default UVs run
// corner to corner with no relation to which way is up. Tiling a course texture
// through those runs the boards diagonally, which is not siding either. The
// panel therefore passes its own world→uv map, and this test pins the RESULT:
//
//   luma varies going UP the panel        → the courses exist
//   luma is flat going ACROSS it at one height → they are horizontal
//
// Both are read off the composite, so it measures the picture rather than the
// code that made it.
//
//   node tests/test_cover_siding.js          # asserts, exits nonzero on failure
//   node tests/test_cover_siding.js --save   # also writes cover_siding.jpg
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
const SAVE = process.argv.includes("--save");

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

// Sample points on the LEFT wing's face. It stands just inside the corner post
// so the post still reads in front of it, and its top falls from the ledger at
// the house to the eave at the front — so a sample is only ON the panel when it
// clears that slope.
const XF = POST_W * 0.7;
const topAt = (z) => POST_FT + RISE_FT * (1 - z / DEPTH_FT);

function lumaAt(px, x, y) {
  let s = 0, n = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const i = ((Math.round(y) + dy) * W + Math.round(x) + dx) * 4;
      if (i < 0 || i + 2 >= px.length) continue;
      s += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      n++;
    }
  return s / n;
}

async function run() {
  const browser = await puppeteer.launch({
    headless: "new",
    args: [
      "--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage",
      "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
    ],
  });
  try {
    const b64 = Buffer.from(JSON.stringify(payload)).toString("base64");
    const url = `file://${path.resolve(__dirname, "..", "scene.html")}?config=${encodeURIComponent(b64)}`;
    const page = await browser.newPage();
    await page.setCacheEnabled(false);
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    if (process.env.SCENE_LOG) {
      page.on("console", (m) => console.log("[browser]", m.text()));
      page.on("pageerror", (e) => console.log("[pageerror]", e.message));
    }
    await page.goto(url, { waitUntil: "networkidle0", timeout: 30000 });
    await page.waitForFunction(
      () => window.__result !== undefined || window.__error !== undefined,
      { timeout: 30000 },
    );
    const err = await page.evaluate(() => window.__error);
    assert(!err, `scene error: ${err}`);
    const compURL = await page.evaluate(() => window.__result.composite);
    const px = await page.evaluate(async (src) => {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      c.getContext("2d").drawImage(img, 0, 0);
      return Array.from(c.getContext("2d").getImageData(0, 0, img.width, img.height).data);
    }, compURL);
    await page.close();

    if (SAVE)
      fs.writeFileSync(
        path.join(__dirname, "cover_siding.jpg"),
        Buffer.from(compURL.replace(/^data:image\/\w+;base64,/, ""), "base64"),
      );

    // A grid of rows (world height) by columns (distance out from the house),
    // kept clear of the sloping top edge and of the corner post.
    const zs = [0.18, 0.26, 0.34, 0.42].map((f) => f * DEPTH_FT);
    const yTop = Math.min(...zs.map(topAt)) - 0.12;
    const rows = [];
    for (let y = POST_FT + 0.08; y < yTop; y += 0.055) rows.push(y);
    assert(rows.length >= 8, `probe grid too small (${rows.length} rows)`);

    const rowMeans = [];
    let withinVar = 0;
    for (const y of rows) {
      const vals = zs.map((z) => {
        const [sx, sy] = proj([XF, y, z]);
        return lumaAt(px, sx, sy);
      });
      const m = vals.reduce((a, b) => a + b, 0) / vals.length;
      rowMeans.push(m);
      withinVar += vals.reduce((a, v) => a + (v - m) ** 2, 0) / vals.length;
    }
    withinVar /= rows.length;
    const gm = rowMeans.reduce((a, b) => a + b, 0) / rowMeans.length;
    const acrossVar =
      rowMeans.reduce((a, v) => a + (v - gm) ** 2, 0) / rowMeans.length;

    console.log(
      `wing: ${rows.length} heights x ${zs.length} depths — ` +
        `variance ACROSS heights ${acrossVar.toFixed(1)} (the courses), ` +
        `WITHIN one height ${withinVar.toFixed(1)} (should be flat), ` +
        `ratio ${(acrossVar / Math.max(withinVar, 0.01)).toFixed(1)}`,
    );
    assert(
      acrossVar > 4,
      `the vinyl wing has no lap courses (variance up the panel ${acrossVar.toFixed(2)}) — ` +
        `buildCover is drawing it with the smooth-panel material`,
    );
    assert(
      acrossVar > withinVar * 3,
      `the wing's courses are not horizontal (across ${acrossVar.toFixed(2)} vs ` +
        `within ${withinVar.toFixed(2)}) — the panel's uv map is not world-vertical`,
    );
    console.log("ok — the vinyl wing shows horizontal lap courses");
  } finally {
    await browser.close();
  }
}

run().catch((e) => { console.error(e.message); process.exit(1); });
