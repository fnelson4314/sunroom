// THE WING'S HOUSE END HAS A POST UP TO THE ROOF (user, 2026-10-28).
//   node tests/test_wing_end_post.js
//
// On a studio screen room the side wall's house-end post stopped at the wall
// top and the wing above it had no edge, plain in the 3D viewer. buildWing now
// continues that post to just under the roof. Measured in WORLD space on both
// side walls (wall C is the mirrored slot): a slim member at the house end
// that starts at the wall top and reaches the roof, and still nothing above it.
const assert = require("assert");
const path = require("path");
const puppeteer = require("puppeteer");

const SCENE = path.resolve(__dirname, "..", "scene.html");
const W = 900, H = 650, WALL_FT = 8, RISE_FT = 2, DEPTH_FT = 12, WIDTH_FT = 20;
const wall = (id, widthFt, wing) => ({
  wall_id: id, width_in: widthFt * 12, height_in: WALL_FT * 12, frame_width_in: 2,
  units: [{ panel_type: "screen", width_in: widthFt * 12, door_style: "sliding",
    transom_mat: "screen", kneewall_mat: "screen", transom_h_in: 0, kneewall_h_in: 0 }],
  split_transom: false, split_kneewall: false, gable_flat_in: 0,
  gable_glass: wing ? { glassType: "screen", count: 2 } : null,
  solid_style: "panel", kneewall_solid_style: "panel", transom_solid_style: "panel",
});
const payload = {
  viewer: true,
  camera: {
    position: { x: -14, y: 6, z: -10 }, target: { x: WIDTH_FT / 2, y: 5, z: DEPTH_FT / 2 },
    up: { x: 0, y: 1, z: 0 }, fovY: 50, aspect: W / H, near: 0.1, far: 500, solvedHeight: WALL_FT,
  },
  walls: [wall("A", DEPTH_FT, true), wall("B", WIDTH_FT, false), wall("C", DEPTH_FT, true)],
  roof: { style: "studio", mount_height_in: (WALL_FT + RISE_FT) * 12, colour: "white" },
  frameColour: "white", photoW: W, photoH: H, wallCombo: "ABC", threeWall: true,
  singleWall: false, dropFt: 0, roofline: null, includeGableWings: true,
  repaintMode: "gpt", isScreenRoom: true,
};

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-webgl"] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("file://" + SCENE + "?config=" + encodeURIComponent(Buffer.from(JSON.stringify(payload)).toString("base64")), { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, { timeout: 60000 });
    assert(!(await page.evaluate(() => window.__error)) && !errors.length, "scene error: " + errors.join("; "));
    // Slim members (under 0.6ft across in both plan axes) near each side
    // wall's house end (world z ~ 0), with their top and bottom heights.
    const ends = await page.evaluate((WIDTH) => {
      const THREE = window.THREE, out = { A: [], C: [] };
      window.__scene.updateMatrixWorld(true);
      window.__scene.traverse((o) => {
        if (!o.isMesh) return;
        const b = new THREE.Box3().setFromObject(o);
        if (b.max.x - b.min.x > 0.6 || b.max.z - b.min.z > 0.6 || b.max.z > 0.8 || b.min.z < -0.6) return;
        const side = b.max.x < 0.6 ? "A" : b.min.x > WIDTH - 0.6 ? "C" : null;
        if (side) out[side].push([b.min.y, b.max.y]);
      });
      return out;
    }, WIDTH_FT);
    for (const side of ["A", "C"]) {
      const roofAtHouse = WALL_FT + RISE_FT;
      const post = ends[side].find(([y0, y1]) => y0 <= WALL_FT + 0.05 && y1 > roofAtHouse - 0.3);
      assert(post, `wall ${side}: a post at the house end runs from the wall top to the roof (${JSON.stringify(ends[side])})`);
      assert(post[1] <= roofAtHouse + 0.3, `wall ${side}: and stops at the roof (${post[1].toFixed(2)})`);
    }
  } finally {
    await browser.close();
  }
  console.log("wing end post: both side walls carry their house-end post up to the roof");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
