// The 3D VIEWER: the same scene, live and orbitable instead of composited.
//   node tests/test_viewer.js
//
// Two things have to hold and neither is obvious from reading the file.
//
// 1. The viewer DRAWS. It reuses renderScene, which is built around a house
//    photo, an interior occluder and four canvas export passes — every one of
//    which is skipped here. A guard in the wrong place leaves a blank blue
//    canvas, and "blank" is exactly what a failed render looks like too.
//
// 2. The composite is UNTOUCHED. That is the whole safety argument for putting
//    the viewer inside the shipping scene.html rather than in a copy: one
//    geometry, one set of build functions, no second sunroom to keep in step.
//    (A byte-for-byte parity check across three scene configurations was run by
//    hand when this landed — composite and all three masks identical. This
//    pins the structure of it so the next edit cannot quietly break it.)
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

const SCENE = path.resolve(__dirname, "..", "scene.html");
const W = 800,
  H = 600;

// A 3-wall glass room, built the way parseConfig hands it over. Small on
// purpose: this test is about the viewer's plumbing, not the geometry, which
// every other renderer test already covers.
const WALL_FT = 8,
  DEPTH_FT = 12,
  WIDTH_FT = 20;
const wall = (id, widthIn) => ({
  wall_id: id,
  width_in: widthIn,
  height_in: WALL_FT * 12,
  frame_width_in: 2,
  units: [0, 1, 2].map(() => ({
    panel_type: "fixed_glass",
    width_in: widthIn / 3,
    door_style: "sliding",
    transom_mat: "glass",
    kneewall_mat: "glass",
    transom_h_in: 0,
    kneewall_h_in: 0,
  })),
  split_transom: false,
  split_kneewall: false,
  gable_flat_in: 0,
  solid_style: "panel",
  kneewall_solid_style: "panel",
  transom_solid_style: "panel",
});

const basePayload = (extra) => ({
  viewer: true,
  camera: {
    position: { x: 30, y: 5.5, z: 26 },
    target: { x: WIDTH_FT / 2, y: WALL_FT / 2, z: DEPTH_FT / 2 },
    up: { x: 0, y: 1, z: 0 },
    fovY: 50,
    aspect: W / H,
    near: 0.1,
    far: 500,
    solvedHeight: WALL_FT,
  },
  walls: [wall("A", DEPTH_FT * 12), wall("B", WIDTH_FT * 12), wall("C", DEPTH_FT * 12)],
  roof: { style: "studio", mount_height_in: (WALL_FT + 2) * 12, colour: "white" },
  frameColour: "white",
  photoW: W,
  photoH: H,
  wallCombo: "ABC",
  threeWall: true,
  singleWall: false,
  dropFt: 0,
  roofline: null,
  includeGableWings: true,
  repaintMode: "gpt",
  isScreenRoom: false,
  ...extra,
});

const open = async (browser, payload) => {
  const b64 = Buffer.from(JSON.stringify(payload)).toString("base64");
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (process.env.SCENE_LOG) page.on("console", (m) => console.log("[browser]", m.text()));
  await page.goto(`file://${SCENE}?config=${encodeURIComponent(b64)}`, {
    waitUntil: "networkidle0",
    timeout: 60000,
  });
  await page
    .waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, {
      timeout: 60000,
    })
    .catch(() => {});
  const err = await page.evaluate(() => window.__error);
  assert(!err, `scene error: ${err}`);
  assert(errors.length === 0, `page errors: ${errors.join("; ")}`);
  return page;
};

// How much of the frame is NOT the flat sky. The viewer paints a plain sky
// colour and a ground plane; structure is everything else.
// Goes through window.__snap: the viewer does not preserve its drawing buffer,
// so reading the canvas at any other moment returns a cleared one — which looks
// exactly like a viewer that drew nothing.
const structureFraction = (page) =>
  page.evaluate(async () => {
    const url = window.__snap();
    const img = new Image();
    await new Promise((r) => {
      img.onload = r;
      img.src = url;
    });
    const g = document.createElement("canvas");
    g.width = img.width;
    g.height = img.height;
    const x = g.getContext("2d");
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, g.width, g.height).data;
    // The sky is 0xbdd7ee and the ground 0x8faa72, both flat and unlit.
    let other = 0;
    for (let i = 0; i < d.length; i += 4) {
      const [r, gr, b] = [d[i], d[i + 1], d[i + 2]];
      const sky = Math.abs(r - 0xbd) < 14 && Math.abs(gr - 0xd7) < 14 && Math.abs(b - 0xee) < 14;
      const grd = Math.abs(r - 0x8f) < 30 && Math.abs(gr - 0xaa) < 30 && Math.abs(b - 0x72) < 30;
      if (!sky && !grd) other++;
    }
    return other / (d.length / 4);
  });

(async () => {
  const browser = await puppeteer.launch({
    headless: "new",
    args: [
      "--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage",
      "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
    ],
  });
  try {
    // ── It draws, and it never produces a composite ──────────────────────────
    {
      const page = await open(browser, basePayload());
      const seen = await structureFraction(page);
      assert(
        seen > 0.05,
        `the viewer drew nothing recognisable: ${(seen * 100).toFixed(1)}% of the frame is structure`,
      );
      // The export passes must not have run. window.__result is what the
      // Celery path waits on, and producing one here would mean the viewer had
      // fallen through into the composite.
      const result = await page.evaluate(() => window.__result);
      assert.strictEqual(result, undefined, "the viewer must not build a composite");
      console.log(
        `viewer: draws the structure (${(seen * 100).toFixed(1)}% of frame), no composite built`,
      );
      await page.close();
    }

    // ── Rotating changes the picture, and reset puts it back EXACTLY ─────────
    // Snap back is not an approximation: the solved camera is in the payload,
    // so it restores the view the composite was rendered from.
    {
      const page = await open(browser, basePayload());
      const shot = () => page.evaluate(() => window.__snap());
      const home = await shot();
      await page.evaluate(() => {
        // Drag most of the way round the room.
        const el = document.getElementById("c");
        const down = new PointerEvent("pointerdown", { pointerId: 1, clientX: 400, clientY: 300, bubbles: true });
        el.setPointerCapture = () => {};
        el.dispatchEvent(down);
        el.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 100, clientY: 300, bubbles: true }));
        el.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
      });
      await new Promise((r) => setTimeout(r, 300));
      const turned = await shot();
      assert.notStrictEqual(turned, home, "dragging must rotate the view");

      await page.evaluate(() => window.postMessage({ sunroom: "reset" }, "*"));
      await new Promise((r) => setTimeout(r, 300));
      const back = await shot();
      assert.strictEqual(back, home, "reset must restore the solved camera exactly");
      console.log("viewer: dragging rotates, reset snaps back to the solved camera");
      await page.close();
    }

    // ── Under-existing is CUT in 3D, not left standing through the roof ──────
    // Those walls are built deliberately too tall and the composite hides the
    // excess by painting the photo back over it — which only works from the
    // solved camera. Without the clip plane the viewer shows walls growing up
    // through a roof that is not in the scene. See underExistingClipPlane.
    {
      const tall = {
        roof: { style: "under_existing", mount_height_in: WALL_FT * 12, colour: "white" },
        roofline: [[0.1, 0.4], [0.9, 0.4]],
      };
      const uncut = await open(browser, basePayload(tall));
      const before = await structureFraction(uncut);
      await uncut.close();

      const cut = await open(
        browser,
        basePayload({
          ...tall,
          // A level cut at the header, which is what a trace with no roof-edge
          // clicks produces.
          clipPlane: { normal: [0, 1, 0], constant: -WALL_FT, level: true },
        }),
      );
      const after = await structureFraction(cut);
      await cut.close();
      assert(
        after < before,
        `the clip plane must remove the over-tall build: ${before.toFixed(3)} -> ${after.toFixed(3)}`,
      );
      assert(after > 0.02, "it must cut the walls back, not erase the room");
      console.log(
        `viewer: under-existing is cut in 3D (${(before * 100).toFixed(1)}% -> ${(after * 100).toFixed(1)}% of frame)`,
      );
    }
  } finally {
    await browser.close();
  }

  // ── STRUCTURAL: the viewer only ever SKIPS work ─────────────────────────────
  // Every VIEWER branch in scene.html must be a guard that turns something OFF.
  // The moment one changes what is BUILT, the rep is rotating a different
  // structure from the one that gets rendered, and the parity this whole design
  // rests on is gone.
  const src = fs.readFileSync(SCENE, "utf8");
  const build = src.slice(0, src.indexOf("if (VIEWER) {"));
  // Code lines only. The guards are each explained in a comment that names
  // VIEWER, and those comments are not what this is checking.
  const guards = (build.match(/^.*\bVIEWER\b.*$/gm) || []).filter(
    (l) => !/^\s*(\/\/|\*|\/\*)/.test(l),
  );
  assert(guards.length >= 3, "expected the VIEWER guards to still be there");
  for (const g of guards) {
    const ok =
      /const VIEWER = payload\.viewer === true;/.test(g) ||
      /VIEWER \? /.test(g) || // a size or pixel ratio, not geometry
      /if \(!VIEWER\)/.test(g) ||
      /&& !VIEWER\)/.test(g);
    assert(ok, `VIEWER branch changes what is built rather than skipping work:\n  ${g.trim()}`);
  }
  console.log("viewer: every VIEWER branch skips work rather than changing the structure");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
