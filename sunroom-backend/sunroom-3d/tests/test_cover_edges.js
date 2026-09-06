// Roof only, studio: the roof's side edges must be FINISHED.
//
// buildCover's fascia block draws a gable side eaves and rake boards down both
// slopes, and used to draw a studio exactly one board, along the front eave. So
// a studio's two house→front edges ended as a bare cut through the roof slab.
// The left one sits over the yard and reads as nothing much; the right one
// lands edge-on against the house siding and reads as the roof being sliced off
// (user, 2026-09-05).
//
// It was NOT a mask. Measured on session 322b6521: the composite, the structure
// mask and the raw gpt-image-2 output all stopped at x≈795 together, so nothing
// was clipping the roof and nothing was missing except this board.
//
// The board sits INSIDE the silhouette — the roof slab's own thickness already
// fills that space — so the mask cannot see it and the first assertion reads
// COLOUR off the composite instead. Present, the edge is frame white; absent,
// it is the slab's own side face. Measured on this fixed scene: 196 vs 184.
//
// The second assertion IS a silhouette question, and it is the one that catches
// the easy mistake: a studio falls along Z, not across X like a gable, so the
// board tilts about X. Get the sign backwards and it rises ABOVE the roof near
// the front, where there is only sky.
//
//   node tests/test_cover_edges.js          # asserts, exits nonzero on failure
//   node tests/test_cover_edges.js --save   # also writes cover_edges.jpg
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
    solidStyle: "panel",
    // No wing: a solid panel under the roof is white in the structure mask and
    // would answer the rake probe below for it.
    wingLeft: false,
    wingRight: false,
    gableSolid: false,
    ceiling: "white",
    gutter: false,
  },
};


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
    const structURL = await page.evaluate(() => window.__result.mask);
    const compURL = await page.evaluate(() => window.__result.composite);
    const cpx = await page.evaluate(async (src) => {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      c.getContext("2d").drawImage(img, 0, 0);
      return Array.from(c.getContext("2d").getImageData(0, 0, img.width, img.height).data);
    }, compURL);
    const spx = await page.evaluate(async (src) => {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      c.getContext("2d").drawImage(img, 0, 0);
      return Array.from(c.getContext("2d").getImageData(0, 0, img.width, img.height).data);
    }, structURL);
    await page.close();

    if (SAVE)
      fs.writeFileSync(
        path.join(__dirname, "cover_edges.jpg"),
        Buffer.from(compURL.replace(/^data:image\/\w+;base64,/, ""), "base64"),
      );

    // A studio slopes along Z: high at the house (wallH + rise at z=0), low at
    // the front.
    const OH = 0.45, FASCIA_H = 0.55;
    const RAKE_X = -OH, RUN = DEPTH_FT + OH;      // the near side edge
    const rakeY = (z) => POST_FT + RISE_FT * (1 - z / RUN) - 0.25;

    // The board is INSIDE the silhouette — the roof slab's own thickness already
    // fills that space — so the mask cannot see it and this half reads COLOUR
    // off the composite. Present, the edge is frame white; absent, it is the
    // slab's own side face. Measured on this fixed scene: 196 vs 184.
    const rakeLuma = [0.3, 0.55, 0.8].map((f) => {
      const z = f * RUN;
      const [sx, sy] = proj([RAKE_X, rakeY(z), z]);
      return lumaAt(cpx, sx, sy);
    });

    // Sign check, and this one IS a silhouette question: a board tilted the
    // wrong way rises ABOVE the roof near the front, where there is only sky.
    const zc = 0.85 * RUN;
    const [wx, wy] = proj([RAKE_X, POST_FT + RISE_FT * (zc / RUN) - FASCIA_H / 2, zc]);
    const wrongSlope = lumaAt(spx, wx, wy);

    console.log(
      `rake luma ${rakeLuma.map((v) => v.toFixed(0)).join(", ")} (bare slab reads ~184)` +
        `  |  wrong-slope ${wrongSlope.toFixed(0)}`,
    );
    rakeLuma.forEach((v, i) =>
      assert(
        v > 190,
        `no rake board on the studio roof's side edge at sample ${i} (luma ${v.toFixed(0)}, ` +
          `bare slab is ~184) — the roof terminates as a cut through the slab and reads ` +
          `as sliced off where that edge meets the house.`,
      ),
    );
    assert(
      wrongSlope < 60,
      `the rake board is tilted the WRONG way (luma ${wrongSlope.toFixed(0)} above the roof ` +
        `surface near the front) — rotation.x must drop the +z end, the way a studio falls.`,
    );
    console.log("ok — the studio roof's side edges are finished");
  } finally {
    await browser.close();
  }
}

run().catch((e) => { console.error(e.message); process.exit(1); });
