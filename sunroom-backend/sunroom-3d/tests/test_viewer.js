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

// How much of the frame the ROOM covers. The sky is the canvas's CSS
// background (the canvas clears transparent) and the lawn is tagged isGround,
// so hide the lawn and count what is left. Colour-matching the backdrop broke
// the day it stopped being flat (2026-10-21).
// Goes through window.__snap: the viewer does not preserve its drawing buffer,
// so reading the canvas at any other moment returns a cleared one — which looks
// exactly like a viewer that drew nothing.
const structureFraction = (page) =>
  page.evaluate(async () => {
    const hidden = [];
    window.__scene.traverse((o) => {
      if (o.userData.isGround && o.visible) { o.visible = false; hidden.push(o); }
    });
    const url = window.__snap();
    for (const o of hidden) o.visible = true;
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
    let other = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 8) other++;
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
          // Normal points DOWN: THREE.Plane keeps the POSITIVE half-space, so
          // this is the room. Written the other way up it keeps the SKY and
          // throws the room away, which is what shipped (user, 2026-09-18).
          clipPlane: { normal: [0, -1, 0], constant: WALL_FT, level: true },
        }),
      );
      const after = await structureFraction(cut);
      await cut.close();
      assert(
        after < before,
        `the clip plane must remove the over-tall build: ${before.toFixed(3)} -> ${after.toFixed(3)}`,
      );
      // The ROOM must survive, not the sky. An upside-down plane still passes
      // `after < before` — it removes far more — and leaves a couple of thin
      // lines where a sunroom should be. That is what shipped, so the bound is
      // on how much is KEPT, measured at 83.6% -> 62.9% on this scene.
      assert(
        after > before * 0.5,
        `the cut must keep the room, not the sky: ${before.toFixed(3)} -> ${after.toFixed(3)}`,
      );
      console.log(
        `viewer: under-existing is cut in 3D (${(before * 100).toFixed(1)}% -> ${(after * 100).toFixed(1)}% of frame)`,
      );
    }

    // ── ...and the cut carries a HEAD MEMBER, because the 2D one cannot ──────
    // The walls run PAST the roofline on purpose, so a head member built with
    // them is above the line and goes with the excess. applyUnderExisting
    // strokes one in 2D along the traced line instead -- and the viewer runs no
    // 2D pass, so the top of the room was raw glass and sliced framing with the
    // units' own top rail stopping below it. Same "the frames are sagging"
    // failure the 2D stroke exists for.
    //
    // Both a LEVEL and a SLOPED cut, because a level one cannot catch a flipped
    // rotation: a horizontal bar is the same either way up.
    for (const [label, plane] of [
      ["level", { normal: [0, -1, 0], constant: WALL_FT, level: true }],
      [
        "sloped",
        (() => {
          const m = 1 / DEPTH_FT,
            len = Math.hypot(1, m);
          return { normal: [0, -1 / len, m / len], constant: WALL_FT / len, level: false };
        })(),
      ],
    ]) {
      const page = await open(
        browser,
        basePayload({
          roof: { style: "under_existing", mount_height_in: WALL_FT * 12, colour: "white" },
          roofline: [[0.1, 0.4], [0.9, 0.4]],
          clipPlane: plane,
        }),
      );
      const bars = await page.evaluate(() => {
        const out = [];
        window.__scene.traverse((o) => {
          if (!o.userData || !o.userData.isUnderExistingHead) return;
          o.updateMatrixWorld(true);
          const p = o.geometry.parameters;
          // Both ends of the bar's own long axis, in world space.
          const axis = p.width > p.depth ? "x" : "z";
          const half = (axis === "x" ? p.width : p.depth) / 2;
          out.push(
            [-half, half].map((d) => {
              const v = new THREE.Vector3(
                axis === "x" ? d : 0,
                p.height / 2, // the bar's TOP face, which is what sits on the cut
                axis === "x" ? 0 : d,
              ).applyMatrix4(o.matrixWorld);
              return [v.x, v.y, v.z];
            }),
          );
        });
        return out;
      });
      await page.close();

      assert.strictEqual(bars.length, 3, `${label}: one head member per wall, not the house`);
      const dist = (p) =>
        plane.normal[0] * p[0] + plane.normal[1] * p[1] + plane.normal[2] * p[2] + plane.constant;
      for (const ends of bars)
        for (const e of ends) {
          assert(
            dist(e) > 0 && dist(e) < 0.1,
            `${label}: a head member's top must lie ON the cut, not ${dist(e).toFixed(2)}ft off it`,
          );
          assert(
            e[0] > -0.3 && e[0] < WIDTH_FT + 0.3 && e[2] > -0.3 && e[2] < DEPTH_FT + 0.3,
            `${label}: it must follow the room, not overhang to ${JSON.stringify(e.map((n) => +n.toFixed(2)))}`,
          );
        }
      // The three bars are the two side walls and the front -- never the house
      // side, where the room meets the siding and there is no roofline.
      const zs = bars.flat().map((e) => e[2]);
      assert(Math.max(...zs) > DEPTH_FT - 0.3, `${label}: the front wall must carry one`);
      console.log(`viewer: the ${label} under-existing cut carries a head member on it`);
    }

    // ── Head bars only on walls that EXIST; none over an existing bay; no
    //    corner post where two existing bays meet (user, 2026-09-29) ─────────
    // A two-wall under-existing room showed a bar across the top of a third
    // wall nobody configured. Existing bays (a kept stone column) must be a
    // straight gap, and a corner where BOTH walls end in one is a pillar.
    const level = { normal: [0, -1, 0], constant: WALL_FT, level: true };
    const ue = { style: "under_existing", mount_height_in: WALL_FT * 12, colour: "white" };
    const probe = (page) =>
      page.evaluate((DEPTH) => {
        const bars = [];
        let cornerPosts = 0;
        window.__scene.traverse((o) => {
          if (!o.isMesh || !o.geometry || !o.geometry.parameters) return;
          o.updateMatrixWorld(true);
          const p = o.geometry.parameters;
          if (o.userData && o.userData.isUnderExistingHead) {
            const axis = p.width > p.depth ? "x" : "z";
            const half = (axis === "x" ? p.width : p.depth) / 2;
            bars.push(
              [-half, half].map((d) => {
                const v = new THREE.Vector3(axis === "x" ? d : 0, 0, axis === "x" ? 0 : d)
                  .applyMatrix4(o.matrixWorld);
                return [v.x, v.z];
              }),
            );
            return;
          }
          // ANY framing box that reaches the A/B corner column. Not just a
          // full-height post: the first version of this check passed while a
          // 2in stub of sill and top rail, and the eave beam running into the
          // corner, were all still drawn there (user, 2026-09-29).
          if (o.geometry.type !== "BoxGeometry") return;
          const bb = new THREE.Box3().setFromObject(o);
          if (bb.min.x < 0.3 && bb.max.x > -0.3 && bb.min.z < DEPTH + 0.3 && bb.max.z > DEPTH - 0.3)
            cornerPosts++;
        });
        return { bars, cornerPosts };
      }, DEPTH_FT);

    {
      // Two walls, AB: a side wall and the front. No far wall, no far bar.
      const page = await open(
        browser,
        basePayload({
          walls: [wall("A", DEPTH_FT * 12), wall("B", WIDTH_FT * 12)],
          wallCombo: "AB",
          threeWall: false,
          roof: ue,
          roofline: [[0.1, 0.4], [0.9, 0.4]],
          clipPlane: level,
        }),
      );
      const { bars } = await probe(page);
      await page.close();
      assert.strictEqual(bars.length, 2, `2-wall: one head bar per wall, got ${bars.length}`);
      // A bar RUNNING ALONG the far side has both ends there; the front bar
      // only touches it at one end, which is correct.
      assert(
        !bars.some(([[xa], [xb]]) => xa > WIDTH_FT - 0.5 && xb > WIDTH_FT - 0.5),
        "2-wall: a head bar stands on the far side, where there is no wall",
      );
      console.log("viewer: a two-wall room gets two head bars, not three");
    }

    {
      // Wall A ends in an existing bay, the front wall starts with one: a
      // pillar at the A/B corner.
      const withEnd = (w, end) => {
        const i = end === 0 ? 0 : w.units.length - 1;
        w.units[i] = { ...w.units[i], panel_type: "existing" };
        return w;
      };
      const plain = await open(
        browser,
        basePayload({ roof: ue, roofline: [[0.1, 0.4], [0.9, 0.4]], clipPlane: level }),
      );
      const before = await probe(plain);
      await plain.close();
      const page = await open(
        browser,
        basePayload({
          walls: [
            withEnd(wall("A", DEPTH_FT * 12), 1),
            withEnd(wall("B", WIDTH_FT * 12), 0),
            wall("C", DEPTH_FT * 12),
          ],
          roof: ue,
          roofline: [[0.1, 0.4], [0.9, 0.4]],
          clipPlane: level,
        }),
      );
      const after = await probe(page);
      await page.close();
      assert(before.cornerPosts > 0, "premise: a plain corner has a post");
      assert.strictEqual(after.cornerPosts, 0, "a pillar corner must draw no corner post");
      // Wall A's last third (8..12ft along z) and the front's first third
      // (0..6.67ft along x) are gaps: no head bar may run over them.
      for (const [[x0, z0], [x1, z1]] of after.bars) {
        if (Math.abs(x0) < 0.3 && Math.abs(x1) < 0.3)
          assert(Math.max(z0, z1) < DEPTH_FT * (2 / 3) + 0.3, "head bar runs over wall A's existing bay");
        if (Math.abs(z0 - DEPTH_FT) < 0.3 && Math.abs(z1 - DEPTH_FT) < 0.3)
          assert(Math.min(x0, x1) > WIDTH_FT / 3 - 0.3, "head bar runs over the front's existing bay");
      }
      console.log("viewer: existing bays are a straight gap, and a pillar corner has no post");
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
      // The canvas alpha mode for the AO chain; false (the old premultiplied
      // canvas) whenever VIEWER is false, so the composite is unchanged.
      /const fxCanRun = VIEWER$/.test(g.trim()) ||
      /if \(!VIEWER\)/.test(g) ||
      /&& !VIEWER\)/.test(g);
    assert(ok, `VIEWER branch changes what is built rather than skipping work:\n  ${g.trim()}`);
  }
  console.log("viewer: every VIEWER branch skips work rather than changing the structure");

  // The transparent ground must draw BEFORE the glass (2026-10-26). Sorted by
  // centre distance with the panes, it lost to the far wall from the house
  // side and that wall's panes went solid blue. renderOrder outranks distance.
  {
    const vs = src.slice(src.indexOf("function startViewer("));
    const ground = vs.match(/ground\.renderOrder = (-?\d+);/);
    const puddle = vs.match(/if \(o\.userData\.isShadow\) o\.renderOrder = (-?\d+);/);
    assert(ground && +ground[1] < 0, "the viewer's ground must render before the glass (negative renderOrder)");
    assert(puddle && +puddle[1] < 0, "the viewer's shadow puddle must render before the glass");
    assert(vs.indexOf("o.renderOrder = ") < vs.indexOf("o.parent.add(o.clone())"),
      "the puddle's order is set before the AO path clones it");
    console.log("viewer: ground and shadow draw before the glass, so no pane goes solid");
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
