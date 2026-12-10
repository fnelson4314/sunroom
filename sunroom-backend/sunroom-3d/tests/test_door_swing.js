// HINGED DOORS IN 3D MATCH THE 2D, AND SWING (user, 2026-10-20).
//   node tests/test_door_swing.js
//
// For an entry and a storm door on each of the three walls, with the hardware
// on either side, standing square-on OUTSIDE the wall:
//   - the hardware (knob/lever, in the frame-matched colour) sits on the side
//     the rep picked, as the customer sees it;
//   - a real TAP swings the leaf: an ENTRY door opens INTO the room, a STORM
//     door OUT of it, and the hinge is the side opposite the hardware;
//   - the next tap shuts it.
// Wall C's local +x runs leftward (xRight -1), which is why all three walls
// are checked: a side mistake there looks right on A and B.
const assert = require("assert");
const path = require("path");
const puppeteer = require("puppeteer");

const SCENE = path.resolve(__dirname, "..", "scene.html");
const W = 900, H = 650, WALL_FT = 8, DEPTH_FT = 12, WIDTH_FT = 20, EYE = 4;
const CAMS = {
  A: { pos: [-26, EYE, DEPTH_FT / 2], tgt: [0, EYE, DEPTH_FT / 2], out: [-1, 0, 0] },
  B: { pos: [WIDTH_FT / 2, EYE, DEPTH_FT + 26], tgt: [WIDTH_FT / 2, EYE, DEPTH_FT], out: [0, 0, 1] },
  C: { pos: [WIDTH_FT + 26, EYE, DEPTH_FT / 2], tgt: [WIDTH_FT, EYE, DEPTH_FT / 2], out: [1, 0, 0] },
};
const unit = (pt, extra = {}) => ({
  panel_type: pt, width_in: 40, door_style: "sliding", transom_mat: "glass",
  kneewall_mat: "glass", transom_h_in: 0, kneewall_h_in: 0, ...extra,
});
const wall = (id, widthFt, door) => ({
  wall_id: id, width_in: widthFt * 12, height_in: WALL_FT * 12, frame_width_in: 2,
  units: door
    ? [unit("fixed_glass", { width_in: (widthFt * 12 - 40) / 2 }), unit("door", door), unit("fixed_glass", { width_in: (widthFt * 12 - 40) / 2 })]
    : [unit("fixed_glass", { width_in: widthFt * 12 })],
  split_transom: false, split_kneewall: false, gable_flat_in: 0,
  solid_style: "panel", kneewall_solid_style: "panel", transom_solid_style: "panel",
});
const payloadFor = (wallId, door) => {
  const c = CAMS[wallId];
  return {
    viewer: true,
    camera: {
      position: { x: c.pos[0], y: c.pos[1], z: c.pos[2] },
      target: { x: c.tgt[0], y: c.tgt[1], z: c.tgt[2] },
      up: { x: 0, y: 1, z: 0 }, fovY: 50, aspect: W / H, near: 0.1, far: 500,
      solvedHeight: WALL_FT,
    },
    walls: ["A", "B", "C"].map((id) =>
      wall(id, id === "B" ? WIDTH_FT : DEPTH_FT, id === wallId ? door : null)),
    roof: { style: "studio", mount_height_in: (WALL_FT + 2) * 12, colour: "white" },
    frameColour: "white", photoW: W, photoH: H, wallCombo: "ABC", threeWall: true,
    singleWall: false, dropFt: 0, roofline: null, includeGableWings: true,
    repaintMode: "gpt", isScreenRoom: false,
  };
};

// Screen x of the hardware against the leaf, and the leaf's centre in world.
const PROBE = `(cam) => {
  const THREE = window.THREE;
  const c = new THREE.PerspectiveCamera(cam.fovY, ${W} / ${H}, 0.1, 5000);
  c.position.set(cam.position.x, cam.position.y, cam.position.z);
  c.lookAt(cam.target.x, cam.target.y, cam.target.z);
  c.updateMatrixWorld(true); c.updateProjectionMatrix();
  const e = window.__slideUnits.find((u) => u.swing != null);
  if (!e) return null;
  e.moving.updateMatrixWorld(true);
  const hw = [];
  e.moving.traverse((o) => { if (o.isMesh && o.material.color && o.material.color.getHex() === 0x26292d) hw.push(o); });
  const ctr = (o) => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
  const leaf = ctr(e.moving);
  const hx = hw.length ? hw.map((o) => ctr(o).project(c).x).reduce((a, b) => a + b) / hw.length : NaN;
  const p = leaf.clone().project(c);
  const r = document.querySelector("canvas").getBoundingClientRect();
  return {
    hw: hw.length, hwX: hx, leafX: p.x, leaf: [leaf.x, leaf.y, leaf.z],
    rot: e.moving.rotation.y, swing: e.swing,
    tap: [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height],
  };
}`;

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-webgl"] });
  let n = 0;
  try {
    for (const wallId of ["A", "B", "C"])
      for (const style of ["entry", "storm"])
        for (const side of ["left", "right"]) {
          const payload = payloadFor(wallId, { door_style: style, handle_side: side });
          const page = await browser.newPage();
          await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
          const errors = [];
          page.on("pageerror", (e) => errors.push(e.message));
          await page.goto("file://" + SCENE + "?config=" + encodeURIComponent(Buffer.from(JSON.stringify(payload)).toString("base64")), { waitUntil: "domcontentloaded", timeout: 60000 });
          await page.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, { timeout: 60000 });
          assert(!(await page.evaluate(() => window.__error)) && !errors.length, "scene error: " + errors.join("; "));
          const probe = () => page.evaluate((src, cam) => eval("(" + src + ")")(cam), PROBE, payload.camera);
          const tag = `${style} door, handle ${side}, wall ${wallId}`;

          const shut = await probe();
          assert(shut, `${tag}: registered as a swinging door`);
          assert(shut.hw >= 2, `${tag}: hardware drawn in the frame-matched colour (${shut.hw})`);
          assert((shut.hwX < shut.leafX) === (side === "left"), `${tag}: hardware on the ${side} as seen from outside`);

          // A REAL tap on the door.
          await page.evaluate((x, y) => window.__playSliderAt(x, y), shut.tap[0], shut.tap[1]);
          await page.waitForFunction(() => window.__slidesRunning() === 0, { timeout: 20000 });
          const open = await probe();
          assert(Math.abs(open.rot - open.swing) < 1e-6 && Math.abs(open.swing) > 1, `${tag}: a tap swings it fully open`);
          const out = CAMS[wallId].out;
          const along = (a, b) => (a[0] - b[0]) * out[0] + (a[2] - b[2]) * out[2];
          const moved = along(open.leaf, shut.leaf);
          if (style === "entry") assert(moved < -0.3, `${tag}: an entry door swings IN (${moved.toFixed(2)}ft)`);
          else assert(moved > 0.3, `${tag}: a storm door swings OUT (${moved.toFixed(2)}ft)`);
          // Swung about the HINGE, the side opposite the handle: from outside
          // the leaf's centre moves toward the hinge.
          assert((open.leafX < shut.leafX) === (side === "right"), `${tag}: hinged opposite the handle`);

          // Tap the LEAF where it now is: its old spot is an open doorway.
          await page.evaluate((x, y) => window.__playSliderAt(x, y), open.tap[0], open.tap[1]);
          await page.waitForFunction(() => window.__slidesRunning() === 0, { timeout: 20000 });
          assert(Math.abs((await probe()).rot) < 1e-6, `${tag}: the next tap shuts it`);
          await page.close();
          n++;
        }
    // A FRENCH door is two entry doors (user, 2026-10-26): two leaves on one
    // unit, hinged at the jambs, each with its knob and deadbolt on the stile
    // where they meet; one tap swings BOTH in, the next shuts both.
    const FR = `(cam) => {
      const THREE = window.THREE;
      const c = new THREE.PerspectiveCamera(cam.fovY, ${W} / ${H}, 0.1, 5000);
      c.position.set(cam.position.x, cam.position.y, cam.position.z);
      c.lookAt(cam.target.x, cam.target.y, cam.target.z);
      c.updateMatrixWorld(true); c.updateProjectionMatrix();
      const ctr = (o) => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      const r = document.querySelector("canvas").getBoundingClientRect();
      return window.__slideUnits.filter((u) => u.swing != null).map((e) => {
        e.moving.updateMatrixWorld(true);
        const hw = [];
        e.moving.traverse((o) => { if (o.isMesh && o.material.color && o.material.color.getHex() === 0x26292d) hw.push(o); });
        const leaf = ctr(e.moving), p = leaf.clone().project(c);
        return {
          hw: hw.length, panel: e.panel.uuid,
          hwX: hw.length ? hw.map((o) => ctr(o).project(c).x).reduce((a, b) => a + b) / hw.length : NaN,
          leafX: p.x, leaf: [leaf.x, leaf.y, leaf.z], rot: e.moving.rotation.y, swing: e.swing,
          tap: [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height],
        };
      });
    }`;
    for (const wallId of ["A", "B", "C"]) {
      const payload = payloadFor(wallId, { door_style: "french", width_in: 72 });
      const page = await browser.newPage();
      await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("file://" + SCENE + "?config=" + encodeURIComponent(Buffer.from(JSON.stringify(payload)).toString("base64")), { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, { timeout: 60000 });
      assert(!(await page.evaluate(() => window.__error)) && !errors.length, "scene error: " + errors.join("; "));
      const probe = () => page.evaluate((src, cam) => eval("(" + src + ")")(cam), FR, payload.camera);
      const tag = `french door, wall ${wallId}`;
      // Registration order is stable across probes, so leaf i shut is leaf i open.
      const shut = await probe();
      assert.strictEqual(shut.length, 2, `${tag}: two leaves`);
      assert.strictEqual(shut[0].panel, shut[1].panel, `${tag}: both leaves are one unit`);
      for (const l of shut) assert(l.hw >= 2, `${tag}: knob and deadbolt on each leaf (${l.hw})`);
      // Hardware on the MEETING stiles: whichever leaf is on the left (as seen
      // from outside) carries it on its right, and the other on its left.
      const [L, R] = [...shut].sort((a, b) => a.leafX - b.leafX);
      assert(L.hwX > L.leafX && R.hwX < R.leafX, `${tag}: handles where the leaves meet`);
      await page.evaluate((x, y) => window.__playSliderAt(x, y), shut[0].tap[0], shut[0].tap[1]);
      await page.waitForFunction(() => window.__slidesRunning() === 0, { timeout: 20000 });
      const open = await probe();
      const out = CAMS[wallId].out;
      const along = (a, b) => (a[0] - b[0]) * out[0] + (a[2] - b[2]) * out[2];
      for (let i = 0; i < 2; i++) {
        assert(Math.abs(open[i].rot - open[i].swing) < 1e-6 && Math.abs(open[i].swing) > 1, `${tag}: one tap opens BOTH leaves`);
        assert(along(open[i].leaf, shut[i].leaf) < -0.3, `${tag}: leaf ${i} swings IN`);
        // Hinged at its jamb: from outside, each leaf's centre moves outward,
        // away from the middle.
        const wasLeft = shut[i].leafX < (L.leafX + R.leafX) / 2;
        assert((open[i].leafX < shut[i].leafX) === wasLeft, `${tag}: leaf ${i} hinged at its own jamb`);
      }
      await page.evaluate((x, y) => window.__playSliderAt(x, y), open[0].tap[0], open[0].tap[1]);
      await page.waitForFunction(() => window.__slidesRunning() === 0, { timeout: 20000 });
      for (const l of await probe()) assert(Math.abs(l.rot) < 1e-6, `${tag}: the next tap shuts both`);
      n++;
      await page.close();
    }
    // A SCREEN DOOR (user, 2026-10-28): its lever was on the INSIDE of every
    // mirrored wall and it did not move. Lever on the outside face, and a tap
    // swings it OUT (user, 2026-11-24), on all three walls.
    const SC = `(cam) => {
      const THREE = window.THREE;
      const c = new THREE.PerspectiveCamera(cam.fovY, ${W} / ${H}, 0.1, 5000);
      c.position.set(cam.position.x, cam.position.y, cam.position.z);
      c.lookAt(cam.target.x, cam.target.y, cam.target.z);
      c.updateMatrixWorld(true); c.updateProjectionMatrix();
      const e = window.__slideUnits.find((u) => u.swing != null);
      if (!e) return null;
      e.moving.updateMatrixWorld(true);
      const ctr = (o) => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      let lever = null;
      e.moving.traverse((o) => { if (o.isMesh && o.material.color && o.material.color.getHex() === 0x888888) lever = o; });
      const leaf = ctr(e.moving), p = leaf.clone().project(c);
      const r = document.querySelector("canvas").getBoundingClientRect();
      return {
        lever: lever ? ctr(lever).toArray() : null, leaf: leaf.toArray(),
        rot: e.moving.rotation.y, swing: e.swing,
        tap: [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height],
      };
    }`;
    for (const wallId of ["A", "B", "C"]) {
      const payload = payloadFor(wallId, {});
      payload.isScreenRoom = true;
      payload.walls = payload.walls.map((w) => ({
        ...w,
        units: w.units.map((u) => ({
          ...u,
          panel_type: u.panel_type === "door" ? "screen_door" : "screen",
        })),
      }));
      const page = await browser.newPage();
      await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("file://" + SCENE + "?config=" + encodeURIComponent(Buffer.from(JSON.stringify(payload)).toString("base64")), { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, { timeout: 60000 });
      assert(!(await page.evaluate(() => window.__error)) && !errors.length, "scene error: " + errors.join("; "));
      const probe = () => page.evaluate((src, cam) => eval("(" + src + ")")(cam), SC, payload.camera);
      const tag = `screen door, wall ${wallId}`;
      const out = CAMS[wallId].out;
      const along = (a, b) => (a[0] - b[0]) * out[0] + (a[2] - b[2]) * out[2];
      const shut = await probe();
      assert(shut && shut.lever, `${tag}: registered as a swinging door, with its lever`);
      assert(along(shut.lever, shut.leaf) > 0.03, `${tag}: the lever is on the OUTSIDE face`);
      await page.evaluate((x, y) => window.__playSliderAt(x, y), shut.tap[0], shut.tap[1]);
      await page.waitForFunction(() => window.__slidesRunning() === 0, { timeout: 20000 });
      const open = await probe();
      assert(Math.abs(open.rot - open.swing) < 1e-6 && Math.abs(open.swing) > 1, `${tag}: a tap swings it open`);
      assert(along(open.leaf, shut.leaf) > 0.3, `${tag}: it swings OUT (${along(open.leaf, shut.leaf).toFixed(2)}ft)`);
      await page.evaluate((x, y) => window.__playSliderAt(x, y), open.tap[0], open.tap[1]);
      await page.waitForFunction(() => window.__slidesRunning() === 0, { timeout: 20000 });
      assert(Math.abs((await probe()).rot) < 1e-6, `${tag}: the next tap shuts it`);
      n++;
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`door swing: ${n} cases -- hardware on the picked side, entry in, storm out, hinged opposite, tap toggles; french: two leaves, handles in the middle, both open on one tap; screen doors: lever outside, swing out`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
