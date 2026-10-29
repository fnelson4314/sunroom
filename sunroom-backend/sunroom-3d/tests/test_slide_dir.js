// WHICH WAY AN OPERABLE PANEL SLIDES, and that it is the same left and right
// the REP sees.
//   node tests/test_slide_dir.js
//
// The rep picks a direction per unit (user, 2026-09-19) and the composite draws
// the moving sash on the matching half. The whole risk is in one word: LEFT.
//
// Local +x is NOT the viewer's right on every wall. The far side wall is drawn
// rot.y=PI/2 with scale.x=-1, which sends local +x to world +z while its outside
// face is +x — so on that wall local +x runs LEFTWARD. Get it wrong and every
// operable on wall C opens the wrong way, on a drawing that otherwise looks
// completely correct, in front of the customer. It is the same family as the
// `mirrored` trap that put wall C's door handle inside the room for two years.
//
// So this measures the thing the rep actually sees: it stands a camera square
// on OUTSIDE each wall in turn and asks which side of its own unit the sash
// projects to. Nothing here re-derives the transform being tested.
const assert = require("assert");
const path = require("path");
const puppeteer = require("puppeteer");

const SCENE = path.resolve(__dirname, "..", "scene.html");
const W = 900,
  H = 650;
const WALL_FT = 8,
  DEPTH_FT = 12, // wallW_B: the room's depth, along world z
  WIDTH_FT = 20; // wallW_C: the room's width, along world x
const EYE = WALL_FT / 2;

/** A wall whose units are all operable, each sliding the given way. */
const wall = (id, widthFt, slideSide, panelType) => ({
  wall_id: id,
  width_in: widthFt * 12,
  height_in: WALL_FT * 12,
  frame_width_in: 2,
  units: [0, 1, 2].map(() => ({
    panel_type: panelType,
    width_in: (widthFt * 12) / 3,
    door_style: "sliding",
    // Absent on purpose in one case below, to pin the default.
    ...(slideSide === undefined ? {} : { slide_side: slideSide }),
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

/** Square on, outside the wall, at eye height. */
const CAMS = {
  A: { pos: [-26, EYE, DEPTH_FT / 2], tgt: [0, EYE, DEPTH_FT / 2] },
  B: { pos: [WIDTH_FT / 2, EYE, DEPTH_FT + 26], tgt: [WIDTH_FT / 2, EYE, DEPTH_FT] },
  C: { pos: [WIDTH_FT + 26, EYE, DEPTH_FT / 2], tgt: [WIDTH_FT, EYE, DEPTH_FT / 2] },
};

const payloadFor = (wallId, slideSide, panelType) => {
  const c = CAMS[wallId];
  const plain = (id, widthFt) => wall(id, widthFt, undefined, "fixed_glass");
  return {
    viewer: true,
    camera: {
      position: { x: c.pos[0], y: c.pos[1], z: c.pos[2] },
      target: { x: c.tgt[0], y: c.tgt[1], z: c.tgt[2] },
      up: { x: 0, y: 1, z: 0 },
      fovY: 50,
      aspect: W / H,
      near: 0.1,
      far: 500,
      solvedHeight: WALL_FT,
    },
    walls: ["A", "B", "C"].map((id) => {
      const widthFt = id === "B" ? WIDTH_FT : DEPTH_FT;
      return id === wallId
        ? wall(id, widthFt, slideSide, panelType)
        : plain(id, widthFt);
    }),
    roof: {
      style: "studio",
      mount_height_in: (WALL_FT + 2) * 12,
      colour: "white",
    },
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
  };
};

/**
 * For every registered sliding unit: where its MOVING half projects, against
 * where the unit itself projects, in normalised screen x (-1 is screen LEFT).
 */
const MEASURE = `(cam) => {
  const THREE = window.THREE;
  const c = new THREE.PerspectiveCamera(cam.fovY, ${W} / ${H}, 0.1, 5000);
  c.position.set(cam.position.x, cam.position.y, cam.position.z);
  c.up.set(0, 1, 0);
  c.lookAt(cam.target.x, cam.target.y, cam.target.z);
  c.updateMatrixWorld(true);
  c.updateProjectionMatrix();
  const mid = (o) => {
    const b = new THREE.Box3().setFromObject(o);
    return b.getCenter(new THREE.Vector3());
  };
  return (window.__slideUnits || []).map((u) => ({
    sash: mid(u.moving).project(c).x,
    unit: mid(u.panel).project(c).x,
    travel: u.travel,
    // The pull's x extent inside the stile's, in the PANEL's own frame, so no
    // wall transform or camera comes into it. null = no stile/pull (a window).
    pullInStile: u.stile && u.pull ? (() => {
      const ext = (o) => {
        const b = new THREE.Box3().setFromObject(o);
        let lo = Infinity, hi = -Infinity;
        for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
          const v = u.panel.worldToLocal(new THREE.Vector3(x, y, z));
          lo = Math.min(lo, v.x); hi = Math.max(hi, v.x);
        }
        return [lo, hi];
      };
      const [s0, s1] = ext(u.stile), [p0, p1] = ext(u.pull);
      return p0 > s0 && p1 < s1;
    })() : null,
  }));
}`;

/**
 * Tap the centre of every sliding unit's MOVING half, the way a rep does.
 * The moving half, not the unit's, because once it is open the middle of the
 * unit is a hole and the ray goes straight through to the wall behind.
 */
const TAP = `(cam) => {
  const THREE = window.THREE;
  const c = new THREE.PerspectiveCamera(cam.fovY, ${W} / ${H}, 0.1, 5000);
  c.position.set(cam.position.x, cam.position.y, cam.position.z);
  c.up.set(0, 1, 0);
  c.lookAt(cam.target.x, cam.target.y, cam.target.z);
  c.updateMatrixWorld(true);
  c.updateProjectionMatrix();
  const r = document.querySelector("canvas").getBoundingClientRect();
  let hits = 0;
  for (const u of window.__slideUnits) {
    const p = new THREE.Box3()
      .setFromObject(u.moving)
      .getCenter(new THREE.Vector3())
      .project(c);
    if (
      window.__playSliderAt(
        r.left + (p.x * 0.5 + 0.5) * r.width,
        r.top + (0.5 - p.y * 0.5) * r.height,
      )
    )
      hits++;
  }
  return hits;
}`;

(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-webgl"],
  });
  try {
    const measure = async (wallId, slideSide, panelType) => {
      const payload = payloadFor(wallId, slideSide, panelType);
      const b64 = Buffer.from(JSON.stringify(payload)).toString("base64");
      const page = await browser.newPage();
      await page.setCacheEnabled(false);
      await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(
        "file://" + SCENE + "?config=" + encodeURIComponent(b64),
        { waitUntil: "domcontentloaded", timeout: 60000 },
      );
      await page.waitForFunction(
        () => window.__viewerReady === true || window.__error !== undefined,
        { timeout: 60000 },
      );
      const err = await page.evaluate(() => window.__error);
      assert(!err, "scene error: " + err);
      assert(errors.length === 0, "page errors: " + errors.join("; "));
      const out = await page.evaluate(
        (src, cam) => eval("(" + src + ")")(cam),
        MEASURE,
        payload.camera,
      );
      await page.close();
      return out;
    };

    for (const panelType of ["oper_tk", "door"]) {
      for (const wallId of ["A", "B", "C"]) {
        // measure() takes the side the sash SITS on, which is what the
        // payload carries. It is the OPPOSITE of the travel the rep picked:
        // a sash on the left can only open by running right. Naming both
        // ends of that inversion here on purpose -- getting it backwards is
        // the single likeliest way this feature ships mirrored.
        const travelsRight = await measure(wallId, "left", panelType);
        const travelsLeft = await measure(wallId, "right", panelType);
        assert.ok(
          travelsRight.length === 3 && travelsLeft.length === 3,
          `${panelType} wall ${wallId}: expected 3 sliding units, got ${travelsRight.length}/${travelsLeft.length}`,
        );

        for (let i = 0; i < 3; i++) {
          const L = travelsRight[i],
            R = travelsLeft[i];
          assert.ok(
            L.sash < L.unit,
            `${panelType} wall ${wallId} unit ${i}: a panel that travels RIGHT must sit on the viewer's LEFT (sash ${L.sash.toFixed(3)} vs unit ${L.unit.toFixed(3)})`,
          );
          assert.ok(
            R.sash > R.unit,
            `${panelType} wall ${wallId} unit ${i}: a panel that travels LEFT must sit on the viewer's RIGHT (sash ${R.sash.toFixed(3)} vs unit ${R.unit.toFixed(3)})`,
          );
          // ...and the two choices are mirror images about the unit's centre,
          // not merely "different". A sash that moved a little would satisfy
          // the ordering above while barely changing the drawing.
          assert.ok(
            Math.abs(L.unit - L.sash - (R.sash - R.unit)) <
              Math.abs(L.unit - L.sash) * 0.35,
            `${panelType} wall ${wallId} unit ${i}: the two directions must mirror each other`,
          );
          // THE PULL IS ON THE FRAME, NOT THE GLASS (user, 2026-10-28). A
          // sliding door draws its moving leaf's outer stile and centres the
          // pull on it; before, the composite had no stile there at all.
          if (panelType === "door") {
            assert.ok(
              L.pullInStile === true && R.pullInStile === true,
              `door wall ${wallId} unit ${i}: the pull must sit inside its stile (${L.pullInStile}/${R.pullInStile})`,
            );
          }
          // The sash travels TOWARD the fixed half, so its travel always points
          // back across the unit centre. Opposite signs, every time.
          assert.ok(
            Math.sign(L.travel) === -Math.sign(R.travel) && L.travel !== 0,
            `${panelType} wall ${wallId} unit ${i}: travel must reverse with the choice`,
          );
        }
        console.log(
          `  ${panelType} wall ${wallId}: travels right -> sits left (${travelsRight[0].sash.toFixed(2)} < ${travelsRight[0].unit.toFixed(2)}), travels left -> sits right`,
        );
      }
    }

    // THE DEFAULT IS THE OLD DRAWING. Every wall saved before this existed has
    // no slide_side at all, and must render exactly what it always rendered:
    // the sash on the viewer's left, which is travel = right.
    for (const wallId of ["A", "B", "C"]) {
      const none = await measure(wallId, undefined, "oper_tk");
      const explicit = await measure(wallId, "left", "oper_tk");
      for (let i = 0; i < 3; i++) {
        assert.ok(
          Math.abs(none[i].sash - explicit[i].sash) < 1e-9,
          `wall ${wallId} unit ${i}: an absent slide_side must draw exactly what "left" draws`,
        );
        assert.ok(
          none[i].sash < none[i].unit,
          `wall ${wallId} unit ${i}: the default sash must sit on the viewer's LEFT`,
        );
      }
    }
    console.log("  default: an absent slide_side draws the pre-2026-09-19 sash");
    // ONE TAP OPENS IT AND IT STAYS OPEN, AND WHAT IT OPENS IS A HOLE.
    // Both of these were wrong on the first build (user, 2026-09-19). The
    // composite draws ONE pane across the whole opening, because nothing in a
    // still image slides -- so the sash ran aside and revealed glass that had
    // never moved, and the doorway read as shut. And the tap played out AND
    // BACK, so the customer was looking at a closed door again before anyone
    // could say a word about it.
    for (const panelType of ["oper_tk", "door"]) {
      const payload = payloadFor("B", "left", panelType);
      const b64 = Buffer.from(JSON.stringify(payload)).toString("base64");
      const page = await browser.newPage();
      await page.setCacheEnabled(false);
      await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(
        "file://" + SCENE + "?config=" + encodeURIComponent(b64),
        { waitUntil: "domcontentloaded", timeout: 60000 },
      );
      await page.waitForFunction(
        () => window.__viewerReady === true || window.__error !== undefined,
        { timeout: 60000 },
      );
      assert(errors.length === 0, "page errors: " + errors.join("; "));

      // In panel-LOCAL x, so no camera and no handedness comes into it: the
      // kept half of the glass must sit on the side the sash travels TOWARD,
      // which is the definition of "the sash is not sliding in front of it".
      const halves = await page.evaluate(() => {
        const midX = (g) => {
          let lo = Infinity, hi = -Infinity;
          g.traverse((o) => {
            if (o.isMesh) {
              lo = Math.min(lo, o.position.x);
              hi = Math.max(hi, o.position.x);
            }
          });
          return (lo + hi) / 2;
        };
        return window.__slideUnits.map((u) => ({
          scaleX: u.pane.mesh.scale.x,
          paneX: u.pane.mesh.position.x,
          sashX: midX(u.moving),
          travel: u.travel,
        }));
      });
      assert.strictEqual(halves.length, 3, `${panelType}: expected 3 sliding units`);
      for (const [i, h] of halves.entries()) {
        assert.ok(
          Math.abs(h.scaleX - 0.5) < 1e-9,
          `${panelType} unit ${i}: the fixed pane must be cut to HALF the opening (scale.x ${h.scaleX})`,
        );
        assert.ok(
          (h.paneX - h.sashX) * h.travel > 0,
          `${panelType} unit ${i}: the kept glass must sit on the side the sash travels toward (pane ${h.paneX.toFixed(3)}, sash ${h.sashX.toFixed(3)}, travel ${h.travel.toFixed(3)})`,
        );
      }

      // THE PULL RIDES THE LEAF (user, 2026-09-19: "the door handle stays
      // attached to the frame, not the one sliding"). A gpt sliding door has
      // no proud leaf in the composite, so buildPanel draws the C-pull onto
      // the PANEL and startViewer builds the leaf as a new group -- which left
      // the handle behind on the jamb the moment the door opened. At rest it
      // looks perfect, so only the animation exposes it.
      const pulls = await page.evaluate(() =>
        window.__slideUnits.map((u) => {
          if (!u.pull) return null;
          let under = false;
          for (let n = u.pull.parent; n; n = n.parent) if (n === u.moving) under = true;
          return {
            under,
            x: u.pull.getWorldPosition(new THREE.Vector3()).x,
            leaf: u.moving.getWorldPosition(new THREE.Vector3()).x,
          };
        }),
      );
      const isDoor = panelType === "door";
      for (const [i, pu] of pulls.entries()) {
        assert.strictEqual(
          !!pu, isDoor,
          `${panelType} unit ${i}: only a sliding DOOR carries a pull`,
        );
        if (pu)
          assert.ok(
            pu.under,
            `${panelType} unit ${i}: the pull must hang off the MOVING leaf, not the panel`,
          );
      }

      // Tap each unit, wait the slide out, and it must STILL be open.
      const tapAll = async () => {
        const hits = await page.evaluate(
          (src, cam) => eval("(" + src + ")")(cam),
          TAP,
          payload.camera,
        );
        assert.strictEqual(hits, 3, `${panelType}: every unit must be tappable`);
        // WAIT FOR THE ANIMATION, do not sleep through it. `running` is
        // spliced when a panel lands EXACTLY on its end state, so this is
        // the only signal that says "settled". A fixed 900ms against the
        // 520ms slide looked like plenty and was not: the animation is
        // driven by requestAnimationFrame, and under software WebGL with
        // the rest of the suite running, rAF stalls -- this failed
        // intermittently at 0.0168 of travel, i.e. 98% shut and still
        // moving, on the UNMODIFIED renderer.
        await page.waitForFunction(
          () => typeof window.__slidesRunning === "function" && window.__slidesRunning() === 0,
          { timeout: 15000, polling: 16 },
        );
        return page.evaluate(() =>
          window.__slideUnits.map((u) => u.moving.position.x / u.travel),
        );
      };
      for (const [i, f] of (await tapAll()).entries())
        assert.ok(
          Math.abs(f - 1) < 1e-9,
          `${panelType} unit ${i}: ONE tap must leave it open and stay there (at ${f} of travel)`,
        );

      // ...and with it open, the handle has gone WITH it. Measured in world
      // space rather than trusting the parenting above: a reparent that is
      // undone, or a second handle left on the panel, both still satisfy the
      // structural check while the customer watches a handle sit still.
      if (isDoor) {
        const moved = await page.evaluate(() =>
          window.__slideUnits.map((u) => ({
            pull: u.pull.getWorldPosition(new THREE.Vector3()).x,
            leaf: u.moving.getWorldPosition(new THREE.Vector3()).x,
          })),
        );
        for (const [i, m] of moved.entries()) {
          // DELTAS on both sides. A world POSITION carries the wall's own
          // transform -- two of the three slots are drawn with scale.x = -1 --
          // so the absolute numbers are not comparable and only the movement
          // is. (Comparing one against the other is how this assertion was
          // first written, and it failed on a correct fix.)
          const dPull = m.pull - pulls[i].x;
          const dLeaf = m.leaf - pulls[i].leaf;
          assert.ok(
            Math.abs(dPull) > 0.1,
            `${panelType} unit ${i}: the pull must travel with the leaf, moved ${dPull.toFixed(4)}ft`,
          );
          assert.ok(
            Math.abs(dPull - dLeaf) < 1e-6,
            `${panelType} unit ${i}: the pull must move exactly as far as the leaf ` +
              `(pull ${dPull.toFixed(4)}, leaf ${dLeaf.toFixed(4)})`,
          );
        }
      }
      for (const [i, f] of (await tapAll()).entries())
        assert.ok(
          Math.abs(f) < 1e-9,
          `${panelType} unit ${i}: the NEXT tap must shut it (at ${f} of travel)`,
        );
      await page.close();
      console.log(
        `  ${panelType}: the kept glass is half-width on the far side, and a tap toggles`,
      );
    }

  } finally {
    await browser.close();
  }

  console.log(
    "slide direction: left and right are the REP's, on all three walls, and the default is unchanged",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
