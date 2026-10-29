// The 3D VIEWER on three.js r186 with ambient occlusion.
//   node tests/test_viewer_r186.js
//
// scene.html loads r128, and every other renderer test runs it on r128, which is
// what the AI composite uses. The viewer instead runs the r186 bundle that
// SceneViewer inlines (sunroom-app/public/viewer/three-viewer.js, built by
// scripts/build-viewer-three.mjs). So nothing else here would notice the viewer
// breaking on r186: an API rename, a shader hook that stopped matching, the AO
// chain failing. This serves the bundle in place of the cdnjs r128 request and
// checks the things that matter to a rep: it draws, AO is ON, the sky is the
// same blue, a door still opens on a tap, a sliding door still slides, and an
// under-existing room is still cut at its roofline.
//
// It FAILS if the bundle is missing rather than skipping: a check that skips
// is a check that cannot fail.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

const SCENE = path.resolve(__dirname, "..", "scene.html");
const BUNDLE = path.resolve(__dirname, "../../../sunroom-app/public/viewer/three-viewer.js");
assert(fs.existsSync(BUNDLE), `viewer bundle missing: ${BUNDLE} (run node scripts/build-viewer-three.mjs in sunroom-app)`);
const THREE_JS = fs.readFileSync(BUNDLE);

// SceneViewer swaps the bundle in by finding scene.html's r128 tag VERBATIM.
// Change that tag (a version bump, a quote style) and the swap silently stops:
// the viewer falls back to r128 with no AO and nothing on screen says so.
{
  const viewer = fs.readFileSync(path.resolve(__dirname, "../../../sunroom-app/components/SceneViewer.tsx"), "utf8");
  const m = viewer.match(/const R128_TAG =\s*'([^']+)'/);
  assert(m, "SceneViewer.tsx must define R128_TAG");
  assert(fs.readFileSync(SCENE, "utf8").includes(m[1]), "scene.html no longer contains SceneViewer's R128_TAG: the r186 swap would silently stop");
}

const W = 900, H = 600;
const unit = (panel_type, w, extra = {}) => ({
  panel_type, width_in: w, door_style: "sliding", transom_mat: "glass",
  kneewall_mat: "solid", transom_h_in: 16, kneewall_h_in: 20, ...extra,
});
const wall = (id, units) => ({
  wall_id: id, width_in: units.reduce((s, u) => s + u.width_in, 0), height_in: 96,
  frame_width_in: 2, units, split_transom: false, split_kneewall: false,
  gable_flat_in: 0, solid_style: "panel", kneewall_solid_style: "panel", transom_solid_style: "panel",
});
const payload = (extra = {}) => ({
  viewer: true,
  camera: { position: { x: 10, y: 5.5, z: 34 }, target: { x: 10, y: 4, z: 6 }, up: { x: 0, y: 1, z: 0 },
    fovY: 50, aspect: W / H, near: 0.1, far: 500, solvedHeight: 8 },
  walls: [
    wall("A", [unit("oper_tk", 48), unit("oper_tk", 48), unit("oper_tk", 48)]),
    wall("B", [unit("oper_tk", 60), unit("door_t", 72), unit("door", 36, { door_style: "entry", kneewall_mat: "glass" }), unit("oper_tk", 72)]),
    wall("C", [unit("oper_tk", 48), unit("oper_tk", 48), unit("oper_tk", 48)]),
  ],
  roof: { style: "studio", mount_height_in: 132, colour: "white" },
  frameColour: "white", photoW: W, photoH: H, wallCombo: "ABC", threeWall: true,
  singleWall: false, dropFt: 0, roofline: null, includeGableWings: true,
  repaintMode: "gpt", isScreenRoom: false, ...extra,
});

const open = async (browser, p, before) => {
  const page = await browser.newPage();
  if (before) await page.evaluateOnNewDocument(before);
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (/post-processing/.test(m.text())) errors.push(m.text()); });
  await page.setRequestInterception(true);
  page.on("request", (r) =>
    r.url().includes("three.min.js")
      ? r.respond({ status: 200, contentType: "application/javascript", body: THREE_JS })
      : r.continue());
  const b64 = Buffer.from(JSON.stringify(p)).toString("base64");
  await page.goto(`file://${SCENE}?config=${encodeURIComponent(b64)}`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, { timeout: 90000 });
  assert(!(await page.evaluate(() => window.__error)), "scene error");
  return { page, errors };
};

// Where on screen a unit's moving part is, so the tap goes through the real
// raycast path rather than calling the animation directly.
const tapPoint = (page, pick) => page.evaluate((pick) => {
  const e = window.__slideUnits.find(pick === "swing" ? (u) => u.swing != null : (u) => u.leaf || u.travel);
  if (!e) return null;
  const box = new THREE.Box3().setFromObject(e.moving || e.panel);
  const c = box.getCenter(new THREE.Vector3());
  const cam = window.__viewerCam;
  const p = c.clone().project(cam);
  const r = document.getElementById("c").getBoundingClientRect();
  return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
}, pick);

(async () => {
  const browser = await puppeteer.launch({
    headless: "new",
    args: ["--no-sandbox", "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  try {
    {
      const { page, errors } = await open(browser, payload());
      const rev = await page.evaluate(() => THREE.REVISION);
      assert.strictEqual(rev, "186", "the viewer must be running the r186 bundle");
      assert(await page.evaluate(() => window.__viewerFx()), "ambient occlusion must be ON in the viewer");

      // The sky: cleared transparent, painted by a CSS gradient (2026-10-21).
      const s = await page.evaluate(async () => {
        const src = window.__snap();
        const img = new Image();
        await new Promise((r) => { img.onload = r; img.src = src; });
        const g = document.createElement("canvas");
        g.width = img.width; g.height = img.height;
        const x = g.getContext("2d");
        x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, g.width, g.height).data;
        let drawn = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 0) drawn++;
        return {
          topAlpha: x.getImageData(g.width / 2, 2, 1, 1).data[3],
          drawn: drawn / (d.length / 4),
          bg: getComputedStyle(document.getElementById("c")).backgroundImage,
          // The AO chain hands over STRAIGHT alpha: a premultiplied canvas turned
          // the lawn's fade into a white band over the sky.
          premul: document.getElementById("c").getContext("webgl2").getContextAttributes().premultipliedAlpha,
        };
      });
      assert.strictEqual(s.topAlpha, 0, "the sky must be left to the CSS background, not tone mapped");
      assert(/linear-gradient/.test(s.bg), `the sky must be the CSS gradient (${s.bg})`);
      assert.strictEqual(s.premul, false, "AO path must not use a premultiplied canvas");
      assert(s.drawn > 0.3, `the viewer drew too little: ${(s.drawn * 100).toFixed(1)}%`);

      // The fresnel hook must match r186's chunk name, or the glass silently
      // goes back to a flat sheet.
      const hooked = await page.evaluate(() => {
        let ok = false;
        window.__scene.traverse((o) => {
          const m = o.material;
          if (m && m.userData && m.userData.isGlass && m.onBeforeCompile) {
            const sh = { fragmentShader: THREE.ShaderLib.physical.fragmentShader };
            m.onBeforeCompile(sh);
            if (sh.fragmentShader.includes("glassFres")) ok = true;
          }
        });
        return ok;
      });
      assert(hooked, "the Fresnel glass shader hook must match on r186");

      // No door threshold in the viewer (user, 2026-10-20). The composite
      // keeps it; test_door_threshold.js pins that side.
      const thresholds = await page.evaluate(() => {
        let n = 0;
        window.__scene.traverse((o) => { if (o.material && o.material.userData && o.material.userData.isThreshold) n++; });
        return n;
      });
      assert.strictEqual(thresholds, 0, `the viewer still draws ${thresholds} door threshold(s)`);

      // A door opens on a real tap, and the next tap shuts it.
      const swing = await tapPoint(page, "swing");
      assert(swing, "the entry door must register as a swinging door");
      await page.evaluate((x, y) => window.__playSliderAt(x, y), swing.x, swing.y);
      await page.waitForFunction(() => window.__slidesRunning() === 0, { timeout: 20000 });
      const rot = await page.evaluate(() => window.__slideUnits.find((u) => u.swing != null).moving.rotation.y);
      assert(Math.abs(rot) > 1, `a tap must swing the entry door open (rotation ${rot})`);

      // A sliding door slides on a tap.
      const slide = await tapPoint(page, "slide");
      assert(slide, "the sliding door must register");
      await page.evaluate((x, y) => window.__playSliderAt(x, y), slide.x, slide.y);
      await page.waitForFunction(() => window.__slidesRunning() === 0, { timeout: 20000 });
      const moved = await page.evaluate(() =>
        window.__slideUnits.filter((u) => u.swing == null).some((u) => Math.abs(u.moving.position.x) > 0.5));
      assert(moved, "a tap must slide a sliding door open");

      assert.deepStrictEqual(errors, [], `errors: ${errors.join("; ")}`);
      await page.close();
    }
    {
      // Under-existing: still cut at its roofline, with its head bars.
      const { page, errors } = await open(browser, payload({
        roof: { style: "under_existing", mount_height_in: 96, colour: "white" },
        roofline: [[0.1, 0.4], [0.9, 0.4]],
        clipPlane: { normal: [0, -1, 0], constant: 8, level: true },
      }));
      const r = await page.evaluate(() => {
        let heads = 0;
        window.__scene.traverse((o) => { if (o.userData.isUnderExistingHead) heads++; });
        return { heads, fx: window.__viewerFx() };
      });
      assert(r.fx, "AO must be on under an existing roof too");
      assert(r.heads >= 3, `under-existing head bars missing (${r.heads})`);
      assert.deepStrictEqual(errors, [], `errors: ${errors.join("; ")}`);
      await page.close();
    }
    // A GPU that cannot render to half-float targets (a Surface, 2026-10-21):
    // the AO chain must be skipped, not left drawing a transparent canvas.
    // `lie` claims the extension anyway, which is what the pixel probe is for.
    for (const lie of [false, true]) {
      const { page } = await open(browser, payload(), new Function(`
        for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
          const g = C.prototype.getExtension;
          C.prototype.getExtension = function (n) {
            if (${lie} && n === "EXT_color_buffer_float") return {};
            return /color_buffer_(half_)?float|texture_float_linear/i.test(n) ? null : g.call(this, n);
          };
          const gs = C.prototype.getSupportedExtensions;
          C.prototype.getSupportedExtensions = function () {
            return (gs.call(this) || []).filter((n) => !/color_buffer_(half_)?float|texture_float_linear/i.test(n));
          };
        }`));
      assert(!(await page.evaluate(() => window.__viewerFx())), `no-float GPU (lie=${lie}) must drop AO`);
      const opaque = await page.evaluate(async () => {
        const img = new Image();
        await new Promise((r) => { img.onload = r; img.src = window.__snap(); });
        const g = document.createElement("canvas");
        g.width = img.width; g.height = img.height;
        const x = g.getContext("2d"); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, g.width, g.height).data;
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
        return n / (d.length / 4);
      });
      assert(opaque > 0.5, `no-float GPU (lie=${lie}) drew nothing (${opaque})`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log("viewer on r186: no-float GPUs fall back, no door thresholds, draws, AO on, sky gradient, straight alpha, Fresnel hook matches, doors swing and slide, under-existing cut holds");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
