// A STUDIO ROOF MUST CLEAR THE TOP OF THE WALL IT LANDS ON.
//   node tests/test_eave_clear.js
//
// The bug: a shed roof crosses y=wallH at z=depth, which is the wall's CENTRE
// plane — and every member at the top of that wall is drawn PROUD of it (the
// corner posts by CORNER_HALF, the top rail by half its own depth). So their
// outer halves stood ABOVE the roof and z-fought through it, as a white line
// along the eave that appeared in patches (user, 2026-09-22: "on studio type
// roofs I see this happen a lot where the white frame pokes through a little").
//
// Measured on a 20x12ft studio with 2ft of rise, BEFORE the fix:
//   corner posts   0.0164 ft (0.20in) above the plane
//   wall top rail  0.0099 ft (0.12in)
// and the strip of post top left exposed past the crossing is 0.05ft wide —
// a hairline in plan, a bright one against dark shingle.
//
// TWO assertions, and the second is why this is not a one-liner: the wing fills
// the triangle between a SIDE wall's top and the roof, and its hypotenuse lies
// exactly ON the plane. Lift the roof without lifting the wing and the white
// line is replaced by a slit of sky the same width. Both halves have to move,
// so both halves are measured here.
//
// Measured on REAL transformed vertices, never bounding boxes: a wing is a
// triangle, and its bbox corner is empty space that reads as a poke.
const assert = require("node:assert");
const path = require("node:path");
const puppeteer = require("puppeteer");
const { solveCameraAutoFit, projectPoint } = require("../pnp.js");

const W = 900,
  H = 675;
const DEPTH_FT = 12,
  WIDTH_FT = 20,
  WALL_FT = 8,
  RISE_FT = 2;

const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a) => {
  const n = Math.hypot(...a);
  return a.map((v) => v / n);
};
const lookAtRc = (eye, c) => {
  const zc = unit(sub(eye, c)),
    xc = unit(cross([0, 1, 0], zc)),
    yc = cross(zc, xc);
  return [
    [xc[0], yc[0], zc[0]],
    [xc[1], yc[1], zc[1]],
    [xc[2], yc[2], zc[2]],
  ];
};

// Synthetic capture through the REAL solver, same method as test_studio_wing.
function makeCapture(wallW_B, wallW_C, wallH) {
  const eye = [-wallW_C * 0.4, wallH * 0.75, wallW_B + wallW_C * 1.2];
  const Rc = lookAtRc(eye, [wallW_C / 2, wallH / 2, wallW_B / 2]);
  const proj = (p) => projectPoint(eye, Rc, 55, W / H, W, H, p);
  const pts = [
    [0, wallH, 0],
    [wallW_C, wallH, wallW_B],
    [wallW_C, 0, wallW_B],
    [0, 0, 0],
    [0, 0, wallW_B],
  ].map((p) => {
    const [x, y] = proj(p);
    return [x / W, y / H];
  });
  return solveCameraAutoFit(pts, { wallW_B, wallW_C, wallH }, W, H);
}

const glassWall = (id, widthIn, n) => ({
  wall_id: id,
  width_in: widthIn,
  height_in: WALL_FT * 12,
  frame_width_in: 4,
  units: Array.from({ length: n }, () => ({
    panel_type: "oper_tk",
    width_in: widthIn / n,
    door_style: "sliding",
    transom_mat: "glass",
    kneewall_mat: "solid",
    transom_h_in: 0,
    kneewall_h_in: 18,
  })),
  split_transom: false,
  split_kneewall: false,
  gable_glass: { glassType: "glass", count: 2 },
  gable_flat_in: 0,
});

const PHOTO_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ" +
  "AAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const payload = (camera, cDepthFt = DEPTH_FT) => ({
  photoDataUrl: PHOTO_URL,
  camera,
  // VIEWER mode is what exposes window.__scene. Every VIEWER branch in the
  // BUILD phase only ever SKIPS work (no photo, no occluder, no mask passes) —
  // which is what tests/test_viewer.js exists to hold — so the structure
  // measured here is the structure the composite renders.
  viewer: true,
  walls: [
    glassWall("A", DEPTH_FT * 12, 2),
    glassWall("B", WIDTH_FT * 12, 4),
    glassWall("C", cDepthFt * 12, 2),
  ],
  roof: {
    style: "studio",
    width_in: WIDTH_FT * 12,
    depth_in: DEPTH_FT * 12,
    wall_height_in: WALL_FT * 12,
    mount_height_in: (WALL_FT + RISE_FT) * 12,
  },
  frameColour: "white",
  shingleRGB: null,
  photoW: W,
  photoH: H,
  debug: false,
  dropFt: 0,
  roofline: null,
  includeGableWings: true,
  wallCombo: "ABC",
  screenOptions: null,
  isScreenRoom: false,
  repaintMode: "gpt",
});

// Everything above the roof, and everything that should be touching it, in one
// pass over the built scene. Runs IN THE PAGE.
function measure() {
  const scene = window.__scene;
  const planes = [];
  scene.traverse((o) => {
    const m = o.material;
    if (!o.isMesh || !m || Array.isArray(m)) return;
    if (!m.userData.isRoof || m.userData.isRoofEdge) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    const p = g.attributes.position;
    const v = (i) => new THREE.Vector3().fromBufferAttribute(p, i);
    const a = v(0);
    const n = new THREE.Vector3()
      .subVectors(v(1), a)
      .cross(new THREE.Vector3().subVectors(v(2), a))
      .normalize();
    if (n.y < 0) n.negate();
    const box = new THREE.Box3().setFromBufferAttribute(g.attributes.position);
    planes.push({
      n: n.toArray(),
      d: -n.dot(a),
      box: [box.min.toArray(), box.max.toArray()],
    });
  });
  const rows = [];
  scene.traverse((o) => {
    const m = o.material;
    if (!o.isMesh || !m || Array.isArray(m)) return;
    if (m.userData.isRoof || m.userData.isRoofEdge) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    const p = g.attributes.position;
    for (const pl of planes) {
      let worst = -1e9,
        at = null;
      for (let i = 0; i < p.count; i++) {
        const c = [p.getX(i), p.getY(i), p.getZ(i)];
        // Only where the member actually sits under the roof's footprint.
        if (c[0] < pl.box[0][0] - 0.01 || c[0] > pl.box[1][0] + 0.01) continue;
        if (c[2] < pl.box[0][2] - 0.01 || c[2] > pl.box[1][2] + 0.01) continue;
        const dist = pl.n[0] * c[0] + pl.n[1] * c[1] + pl.n[2] * c[2] + pl.d;
        if (dist > worst) {
          worst = dist;
          at = c;
        }
      }
      if (at) rows.push({ kind: o.userData.isWingStrip ? "WingStrip" : o.geometry.type, above: worst, at });
    }
  });
  return { planes: planes.length, rows };
}

(async () => {
  const browser = await puppeteer.launch({
    headless: "new",
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--enable-webgl",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ],
  });
  try {
    // Equal sides, then a JOG: wall C 4ft shorter than A (user, 2026-10-20,
    // "Hailey draft"). The short wing used to rise the full mount height over
    // its own 8ft and stick out through a roof that falls over 12.
    for (const cDepth of [DEPTH_FT, DEPTH_FT - 4]) {
    const cam = makeCapture(DEPTH_FT, WIDTH_FT, WALL_FT);
    const b64 = Buffer.from(JSON.stringify(payload(cam, cDepth))).toString("base64");
    const url = `file://${path.resolve(__dirname, "..", "scene.html")}?config=${encodeURIComponent(b64)}`;
    const page = await browser.newPage();
    await page.setCacheEnabled(false);
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    if (process.env.SCENE_LOG) {
      page.on("console", (m) => console.log("[browser]", m.text()));
      page.on("pageerror", (e) => console.log("[pageerror]", e.message));
    }
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForFunction(
      () => window.__viewerReady || window.__error,
      { timeout: 60000 },
    );
    const err = await page.evaluate(() => window.__error);
    assert.ok(!err, `scene error: ${err}`);
    const { planes, rows } = await page.evaluate(measure);
    assert.strictEqual(planes, 1, `expected one studio roof plane, found ${planes}`);

    // ── 1. NOTHING stands above the roof ──────────────────────────────────
    // 1e-4 ft is a thousandth of an inch: floating point, not a member. The
    // bug was 100x that.
    const proud = rows
      .filter((r) => r.above > 1e-4)
      .sort((a, b) => b.above - a.above);
    assert.strictEqual(
      proud.length,
      0,
      "these stand ABOVE the studio roof and z-fight through it as a white line:\n" +
        proud
          .slice(0, 6)
          .map(
            (r) =>
              `  ${r.kind} ${(r.above * 12).toFixed(2)}in above, at ` +
              `[${r.at.map((v) => v.toFixed(2)).join(", ")}]`,
          )
          .join("\n"),
    );

    // ── 2. ...and the wing still REACHES it ───────────────────────────────
    // The wing is the triangle between a side wall's top and the roof. Lift the
    // roof and leave the wing behind and the white line becomes a slit of sky,
    // which is the same bug wearing the other colour. What meets the roof is the
    // frame strip over the wing (the triangle sits one header below it).
    const wings = rows.filter((r) => r.kind === "WingStrip");
    assert.ok(wings.length >= 2, `expected the studio wings, found ${wings.length}`);
    // EVERY wing, not just the closest one: a jogged room's two wings are
    // different shapes, and each has to meet the roof.
    const slit = Math.max(...wings.map((r) => -r.above));
    assert.ok(
      slit < 1e-4,
      `a wing top stops ${(slit * 12).toFixed(2)}in under the roof — that gap is sky`,
    );

    const highest = Math.max(...rows.map((r) => r.above));
    console.log(
      `${cDepth === DEPTH_FT ? "equal sides" : "jogged side"}: nothing proud (highest point under the roof is ` +
        `${(highest * 12).toFixed(3)}in), wings still reaching it (${(slit * 12).toFixed(3)}in)`,
    );
    await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
