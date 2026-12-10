// A SCREEN ROOM CAN DROP THE RAIL UNDER ITS GABLE/WING (user, 2026-10-28).
//   node tests/test_screen_open_gable.js
//
// screenOptions.gableRail === false: the wall's top rail on the wing walls
// becomes screen, so each bay runs straight up into the wing. Absent = the rail.
// Rays from outside wall A, through the rail's height mid-bay, read what is hit
// first: frame-coloured (light) with the rail, screen (dark) without it. The
// front wall B carries no wing on a studio and keeps its rail either way (probed
// from INSIDE: the dark eave bar hangs in front of it outside).
const assert = require("assert");
const path = require("path");
const puppeteer = require("puppeteer");

const SCENE = path.resolve(__dirname, "..", "scene.html");
const W = 900, H = 650;
const unit = (w) => ({ panel_type: "screen", width_in: w, door_style: "screen",
  transom_mat: "screen", kneewall_mat: "screen", transom_h_in: 0, kneewall_h_in: 0 });
const wall = (id, widthFt, wing) => ({
  wall_id: id, width_in: widthFt * 12, height_in: 96, frame_width_in: 2,
  units: [0, 1, 2].map(() => unit((widthFt * 12) / 3)),
  split_transom: false, split_kneewall: false, gable_flat_in: 0,
  gable_glass: wing ? { glassType: "uninsulated", count: 3 } : null,
  solid_style: "panel", kneewall_solid_style: "panel", transom_solid_style: "panel",
});
const payload = (rail) => ({
  viewer: true,
  camera: { position: { x: -14, y: 6, z: 30 }, target: { x: 9, y: 4, z: 6 }, up: { x: 0, y: 1, z: 0 },
    fovY: 50, aspect: W / H, near: 0.1, far: 500, solvedHeight: 8 },
  walls: [wall("A", 12, true), wall("B", 18, false), wall("C", 12, true)],
  roof: { style: "studio", mount_height_in: 120, colour: "white" },
  frameColour: "white", photoW: W, photoH: H, wallCombo: "ABC", threeWall: true, singleWall: false,
  dropFt: 0, roofline: null, includeGableWings: true, repaintMode: "gpt", isScreenRoom: true,
  screenOptions: rail ? {} : { gableRail: false },
});

(async () => {
  const browser = await puppeteer.launch({ headless: "new", args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-webgl"] });
  const probe = async (rail) => {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H });
    await page.goto("file://" + SCENE + "?config=" + encodeURIComponent(Buffer.from(JSON.stringify(payload(rail))).toString("base64")), { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, { timeout: 60000 });
    assert(!(await page.evaluate(() => window.__error)), "scene error");
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + (rail ? "-rail.png" : "-open.png") });
    const out = await page.evaluate(() => {
      const THREE = window.THREE;
      window.__scene.updateMatrixWorld(true);
      const ray = new THREE.Raycaster();
      // Light (frame) or dark (screen) first hit, just under the wall top.
      const first = (o, d) => {
        ray.set(new THREE.Vector3(...o), new THREE.Vector3(...d).normalize());
        const h = ray.intersectObject(window.__scene, true).find((i) => i.object.visible && i.object.isMesh);
        if (!h) return null;
        const c = h.object.material.color;
        return c.r + c.g + c.b > 1.5 ? "frame" : "screen";
      };
      const y = 8 - 0.13;
      // A is the wing wall: its rail sits one 0.35ft header lower.
      return { A: first([-6, y - 0.35, 2], [1, 0, 0]), B: first([2, y, 6], [0, 0, 1]) };
    });
    await page.close();
    return out;
  };
  try {
    const railed = await probe(true), open = await probe(false);
    assert.strictEqual(railed.A, "frame", "default must keep the rail under the wing");
    assert.strictEqual(open.A, "screen", "gableRail false must open the wing wall's top");
    assert.strictEqual(open.B, "frame", "a wall with no wing keeps its top rail");
  } finally {
    await browser.close();
  }
  console.log("screen open gable: rail by default, screen straight up when off, wingless wall untouched");
})().catch((e) => { console.error(e); process.exit(1); });
