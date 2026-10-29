// A SCREEN ROOM'S POSTS RUN DOWN THROUGH ITS KNEEWALL ON EVERY WALL
// (user, 2026-10-28).   node tests/test_screen_post_kneewall.js
//
// The screen post's depth offset was a fixed +0.03 in LOCAL z, which is the
// outside face on some wall slots and the inside on others. So on one wall the
// post stood proud of the kneewall skirt and on the next the skirt covered it.
// Measured from OUTSIDE each of the three walls: a ray at each between-unit
// divider, half way up the kneewall, must hit the tall post first, for both a
// smooth panel skirt and lap siding.
const assert = require("assert");
const path = require("path");
const puppeteer = require("puppeteer");

const SCENE = path.resolve(__dirname, "..", "scene.html");
const W = 900, H = 650, WALL_FT = 8, DEPTH_FT = 12, WIDTH_FT = 18, KNEE_IN = 24;
const wall = (id, widthFt) => ({
  wall_id: id, width_in: widthFt * 12, height_in: WALL_FT * 12, frame_width_in: 2,
  units: [0, 1, 2].map(() => ({ panel_type: "screen", width_in: (widthFt * 12) / 3, door_style: "sliding",
    transom_mat: "screen", kneewall_mat: "screen", transom_h_in: 0, kneewall_h_in: 0 })),
  split_transom: false, split_kneewall: false, gable_flat_in: 0, gable_glass: null,
  solid_style: "panel", kneewall_solid_style: "panel", transom_solid_style: "panel",
});
const payload = (style) => ({
  viewer: true,
  camera: {
    position: { x: -14, y: 6, z: 30 }, target: { x: WIDTH_FT / 2, y: 4, z: DEPTH_FT / 2 },
    up: { x: 0, y: 1, z: 0 }, fovY: 50, aspect: W / H, near: 0.1, far: 500, solvedHeight: WALL_FT,
  },
  walls: [wall("A", DEPTH_FT), wall("B", WIDTH_FT), wall("C", DEPTH_FT)],
  roof: { style: "studio", mount_height_in: (WALL_FT + 2) * 12, colour: "white" },
  frameColour: "white", photoW: W, photoH: H, wallCombo: "ABC", threeWall: true,
  singleWall: false, dropFt: 0, roofline: null, includeGableWings: false,
  repaintMode: "gpt", isScreenRoom: true,
  screenOptions: { kneewall: { enabled: true, heightIn: String(KNEE_IN), solidStyle: style } },
});

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-webgl"] });
  try {
    for (const style of ["panel", "vinyl"]) {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("file://" + SCENE + "?config=" + encodeURIComponent(Buffer.from(JSON.stringify(payload(style))).toString("base64")), { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, { timeout: 60000 });
      assert(!(await page.evaluate(() => window.__error)) && !errors.length, "scene error: " + errors.join("; "));
      const hits = await page.evaluate((Wd, D, y) => {
        const THREE = window.THREE;
        window.__scene.updateMatrixWorld(true);
        const ray = new THREE.Raycaster();
        const first = (o, d) => {
          ray.set(new THREE.Vector3(...o), new THREE.Vector3(...d).normalize());
          const h = ray.intersectObject(window.__scene, true).find((i) => i.object.visible && i.object.isMesh);
          if (!h) return null;
          const b = new THREE.Box3().setFromObject(h.object);
          return +(b.max.y - b.min.y).toFixed(2);
        };
        const out = {};
        for (const f of [1 / 3, 2 / 3]) {
          out["A" + f.toFixed(2)] = first([-6, y, D * f], [1, 0, 0]);
          out["C" + f.toFixed(2)] = first([Wd + 6, y, D * f], [-1, 0, 0]);
          out["B" + f.toFixed(2)] = first([Wd * f, y, D + 6], [0, 0, -1]);
        }
        return out;
      }, WIDTH_FT, DEPTH_FT, KNEE_IN / 24);
      for (const [k, h] of Object.entries(hits))
        assert(h !== null && h > KNEE_IN / 12 + 1, `${style}: at ${k} the post is in front of the kneewall (first hit ${h} ft tall)`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log("screen posts: every between-unit post runs down through the kneewall on all three walls");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
