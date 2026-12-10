// A SCREEN DOOR'S TRANSOM DOES NOT RAISE THE WING (user, 2026-10-28).
//   node tests/test_screen_door_wing.js
//
// On a screen room the wing/gable gets a flat base ONLY from the room transom
// (screen_t). An 8ft front wall with a door carries screen_door_t (the foot left
// over above the 7ft door), and that was read as the room transom, turning a
// studio wing into a right trapezoid. Reads the renderer's own header-align log.
const assert = require("assert");
const path = require("path");
const puppeteer = require("puppeteer");

const SCENE = path.resolve(__dirname, "..", "scene.html");
const W = 900, H = 650;
const unit = (pt, w) => ({ panel_type: pt, width_in: w, door_style: "screen",
  transom_mat: "screen", kneewall_mat: "screen", transom_h_in: pt.endsWith("_t") ? 12 : 0, kneewall_h_in: 0 });
const wall = (id, widthFt, types, wing) => ({
  wall_id: id, width_in: widthFt * 12, height_in: 96, frame_width_in: 2,
  units: types.map((t) => unit(t, (widthFt * 12) / types.length)),
  split_transom: false, split_kneewall: false, gable_flat_in: 0,
  gable_glass: wing ? { glassType: "screen", count: 3 } : null,
  solid_style: "panel", kneewall_solid_style: "panel", transom_solid_style: "panel",
});
const payload = (frontTypes) => ({
  viewer: true,
  camera: { position: { x: -14, y: 6, z: 30 }, target: { x: 9, y: 4, z: 6 }, up: { x: 0, y: 1, z: 0 },
    fovY: 50, aspect: W / H, near: 0.1, far: 500, solvedHeight: 8 },
  walls: [wall("A", 12, ["screen", "screen", "screen"], true), wall("B", 18, frontTypes, false),
    wall("C", 12, ["screen", "screen", "screen"], true)],
  roof: { style: "studio", mount_height_in: 120, colour: "white" },
  frameColour: "white", photoW: W, photoH: H, wallCombo: "ABC", threeWall: true, singleWall: false,
  dropFt: 0, roofline: null, includeGableWings: true, repaintMode: "gpt", isScreenRoom: true,
});

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-webgl"] });
  const flatFor = async (frontTypes) => {
    const page = await browser.newPage();
    const flats = [];
    page.on("console", (m) => { const r = /header-align: carrier=\w+ → flat=([\d.]+)in/.exec(m.text()); if (r) flats.push(+r[1]); });
    await page.goto("file://" + SCENE + "?config=" + encodeURIComponent(Buffer.from(JSON.stringify(payload(frontTypes))).toString("base64")), { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, { timeout: 60000 });
    assert(!(await page.evaluate(() => window.__error)), "scene error");
    await page.close();
    assert(flats.length, "no header-align log line");
    return flats[0];
  };
  try {
    const door = await flatFor(["screen", "screen_door_t", "screen", "screen"]);
    assert.strictEqual(door, 0, `door transom raised the wing: flat ${door}in`);
    const room = await flatFor(["screen_t", "screen_door_t", "screen_t", "screen_t"]);
    // 12in of transom hanging under the 4.2in header
    assert.strictEqual(+room.toFixed(1), 16.2, `room transom must still raise the wing: flat ${room}in`);
  } finally {
    await browser.close();
  }
  console.log("screen wing: a door's transom leaves it a triangle, the room transom still raises it");
})().catch((e) => { console.error(e); process.exit(1); });
