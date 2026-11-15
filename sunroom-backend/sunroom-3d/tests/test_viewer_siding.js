// The 3D VIEWER shows a matched siding colour as the colour the rep tapped
// (user, 2026-11-05: a greige tap showed as near-white in the viewer).
//   node tests/test_viewer_siding.js
// Samples the middle of each lap board on the r186 AO path, the viewer the
// reps see. Needs the bundle sunroom-app/public/viewer/three-viewer.js.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");
process.on("unhandledRejection", (e) => { console.error(e); process.exit(1); });

const SCENE = path.resolve(__dirname, "..", "scene.html");
const THREE_JS = fs.readFileSync(path.resolve(__dirname, "../../../sunroom-app/public/viewer/three-viewer.js"));
const W = 900, H = 600;
const unit = (w) => ({ panel_type: "oper_tk", width_in: w, door_style: "sliding", transom_mat: "glass", kneewall_mat: "solid",
  transom_h_in: 16, kneewall_h_in: 24, kneewall_solid_style: "hardieboard", transom_solid_style: "panel" });
const wall = (id, ws, hex) => ({ wall_id: id, width_in: ws.reduce((a, b) => a + b, 0), height_in: 96, frame_width_in: 2,
  units: ws.map(unit), split_transom: false, split_kneewall: false, gable_flat_in: 0, solid_style: "panel",
  kneewall_solid_style: "hardieboard", transom_solid_style: "panel", sidingHex: hex });
const payload = (hex) => ({ viewer: true, sidingHex: hex,
  camera: { position: { x: 10, y: 5.5, z: 34 }, target: { x: 10, y: 4, z: 6 }, up: { x: 0, y: 1, z: 0 },
    fovY: 50, aspect: W / H, near: 0.1, far: 500, solvedHeight: 8 },
  walls: [wall("A", [48, 48, 48], hex), wall("B", [60, 72, 72], hex), wall("C", [48, 48, 48], hex)],
  roof: { style: "gable", mount_height_in: 132, colour: "white" }, frameColour: "tan", photoW: W, photoH: H,
  wallCombo: "ABC", threeWall: true, singleWall: false, dropFt: 0, roofline: null, includeGableWings: true,
  repaintMode: "gpt", isScreenRoom: false });

async function boards(browser, hex) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on("request", (r) => r.url().includes("three.min.js")
    ? r.respond({ status: 200, contentType: "application/javascript", body: THREE_JS }) : r.continue());
  const b64 = Buffer.from(JSON.stringify(payload(hex))).toString("base64");
  await page.goto(`file://${SCENE}?config=${encodeURIComponent(b64)}`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, { timeout: 90000 });
  await new Promise((r) => setTimeout(r, 1500));
  // Each board's face, 45% up (clear of the butt shadow), keeping only points
  // whose nearest hit IS that board (a glass pane in front would lie).
  const pts = await page.evaluate(() => {
    const cam = window.__viewerCam, rect = document.getElementById("c").getBoundingClientRect();
    const ray = new THREE.Raycaster(), out = [];
    window.__scene.traverse((o) => {
      if (!o.isMesh || !o.userData.isLap) return;
      const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3());
      c.y = b.min.y + (b.max.y - b.min.y) * 0.45;
      const q = c.clone().project(cam);
      if (Math.abs(q.x) > 0.95 || Math.abs(q.y) > 0.95) return;
      ray.setFromCamera(new THREE.Vector2(q.x, q.y), cam);
      const hit = ray.intersectObjects(window.__scene.children, true).find((h) => h.object.visible);
      if (hit && hit.object.userData.isLap) out.push([Math.round(((q.x + 1) / 2) * rect.width), Math.round(((1 - q.y) / 2) * rect.height)]);
    });
    return out;
  });
  const shot = await page.screenshot({ encoding: "base64" });
  const px = await page.evaluate(async (b64, pts) => {
    const im = new Image(); im.src = "data:image/png;base64," + b64; await im.decode();
    const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
    const x = c.getContext("2d"); x.drawImage(im, 0, 0);
    return pts.map(([u, v]) => Array.from(x.getImageData(u, v, 1, 1).data.slice(0, 3)));
  }, shot, pts);
  await page.close();
  assert(px.length >= 4, `too few board samples (${px.length})`);
  // per-channel median
  return [0, 1, 2].map((ch) => px.map((p) => p[ch]).sort((a, b) => a - b)[px.length >> 1]);
}

(async () => {
  const browser = await puppeteer.launch({ headless: "new", args: ["--no-sandbox", "--enable-webgl", "--use-gl=angle",
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  try {
    // Mid tones are what reps tap; very dark colours land a little darker.
    for (const hex of ["#B8B1A8", "#A8A396", "#C9C4B7"]) {
      const want = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const got = await boards(browser, hex);
      const off = Math.max(...got.map((v, i) => Math.abs(v - want[i])));
      console.log(`${hex}: viewer shows rgb(${got.join(",")}), off by ${off}`);
      assert(off <= 12, `${hex} shows as rgb(${got.join(",")}) in the viewer`);
    }
    // The dark "reveal" strip under the cap rail is not drawn over lap boards.
    const src = fs.readFileSync(SCENE, "utf8");
    assert(/if \(!lapped\)\s*g\.add\(\s*box\(\s*bw,\s*fw \* 0\.3/.test(src), "no reveal strip over real lap boards");
    console.log("viewer siding: a matched colour shows as the tap");
  } finally {
    await browser.close();
  }
})();
