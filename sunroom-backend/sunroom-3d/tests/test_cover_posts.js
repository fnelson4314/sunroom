// Roof only: the renderer reports how many cover posts the camera SEES.
//
// Session e4f77f4d (user, 2026-10-07): a 12x12 gable cover drew six posts in
// view and gpt-image-2 painted four, one per corner, with the centre post cut
// down to a king-post stub above the beam. The instruction never said how many
// posts there were, so the model drew its prior. The prompt now states the
// count, and this is where the count comes from: coverPostsInView() in
// scene.html, reported as window.__result.coverPosts.
//
// Two things pinned, both measured on a real render rather than on arithmetic:
//   1. A clear view counts every post, and the gable's centre post among them.
//   2. A camera standing on the line of a side run sees that run's front post
//      and NOT the ones lined up behind it. Counting those would tell the model
//      to paint posts the composite does not show -- the door-on-a-hidden-wall
//      failure (eaf356c5) one member over.
//   3. (and 4.) the rep's count across the gable end lays an odd row.
//
//   node tests/test_cover_posts.js
const assert = require("assert");
const path = require("path");
const puppeteer = require("puppeteer");

const W = 900, H = 675;
const DEPTH_FT = 12, WIDTH_FT = 12, POST_FT = 8, LEDGER_FT = 8;
const PER_SIDE = 3; // ceil(12/8)+1 -- e4f77f4d's own count
const PHOTO_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ" +
  "AAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const spec = (id, widthFt) => ({
  wall_id: id, width_in: widthFt * 12, height_in: LEDGER_FT * 12,
  frame_width_in: 2, units: [], gable_glass: null, gable_flat_in: 0,
});
const payload = (eye, target, depthFt = DEPTH_FT, widthFt = WIDTH_FT, extra = {}) => ({
  photoDataUrl: PHOTO_URL,
  camera: {
    position: { x: eye[0], y: eye[1], z: eye[2] },
    target: { x: target[0], y: target[1], z: target[2] },
    up: { x: 0, y: 1, z: 0 }, fovY: 55, aspect: W / H, near: 0.1, far: 500,
  },
  walls: [spec("A", depthFt), spec("B", widthFt), spec("C", depthFt)],
  roof: { style: "gable", width_in: widthFt * 12, depth_in: depthFt * 12,
          wall_height_in: LEDGER_FT * 12, mount_height_in: LEDGER_FT * 12 },
  frameColour: "white", shingleRGB: null, photoW: W, photoH: H, debug: false,
  dropFt: 0, roofline: null, includeGableWings: true, wallCombo: "ABC",
  threeWall: true, screenOptions: null, repaintMode: "gpt",
  roofOnly: true, roofOnlyRoof: "gable", roofOnlyPostFt: POST_FT,
  roofOnlyOpts: { postCount: PER_SIDE, solidStyle: "panel", wingLeft: false,
                  wingRight: false, gableSolid: false, ceiling: "white", gutter: false,
                  ...extra },
});

async function render(browser, eye, target, depthFt, widthFt, extra) {
  const b64 = Buffer.from(JSON.stringify(payload(eye, target, depthFt, widthFt, extra))).toString("base64");
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  await page.goto(
    `file://${path.resolve(__dirname, "..", "scene.html")}?config=${encodeURIComponent(b64)}`,
    { waitUntil: "networkidle0", timeout: 30000 },
  );
  await page.waitForFunction(
    () => window.__result !== undefined || window.__error !== undefined,
    { timeout: 30000 },
  );
  const err = await page.evaluate(() => window.__error);
  assert(!err, `scene error: ${err}`);
  const out = await page.evaluate(() => ({
    report: window.__result.coverPosts,
    posts: COVER_POSTS.map((p) => {
      p.mesh.updateMatrixWorld(true);
      const e = p.mesh.matrixWorld.elements;
      return { x: e[12], z: e[14], centre: p.centre };
    }),
  }));
  await page.close();
  return out;
}

async function run() {
  const browser = await puppeteer.launch({
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage",
           "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader",
           "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  try {
    // 1. Clear view: well back, off to one side and high enough that no post
    //    lines up behind another. (At eye height from [-14, 5.5, 34] one does,
    //    and the first version of this check only passed because the count
    //    ran on stale world matrices -- see case 3.)
    const a = await render(browser, [-14, 16, 40], [6, 4, 6]);
    console.log("clear view:", JSON.stringify(a.report));
    assert.strictEqual(a.posts.length, 2 * PER_SIDE + 1, "a gable draws 2n+1 posts");
    assert.strictEqual(a.report.total, a.posts.length, a.report);
    assert.strictEqual(a.report.inView, a.posts.length, `every post is clear here: ${JSON.stringify(a.report)}`);
    assert.strictEqual(a.report.centreInView, true, a.report);
    console.log("ok — a clear view counts every post, the centre post among them");

    // 2. Stand on the line of one side run, out past its front post. The run's
    //    other posts are then directly behind that one.
    const run0 = a.posts.filter((p) => !p.centre && Math.abs(p.x - a.posts[0].x) < 1e-6);
    assert.strictEqual(run0.length, PER_SIDE, run0);
    const front = run0.reduce((m, p) => (Math.abs(p.z) > Math.abs(m.z) ? p : m));
    const back = run0.reduce((m, p) => (Math.abs(p.z) < Math.abs(m.z) ? p : m));
    const dir = Math.sign(front.z - back.z);
    const b = await render(
      browser,
      [front.x, 4, front.z + dir * 25],
      [front.x, 4, back.z],
    );
    console.log("down a side run:", JSON.stringify(b.report));
    assert.strictEqual(
      b.report.inView, b.report.total - (PER_SIDE - 1),
      `the ${PER_SIDE - 1} posts lined up behind the run's front post must not count: ` +
        JSON.stringify(b.report),
    );
    console.log("ok — posts hidden behind another post are not counted");

    // 3. e4f77f4d itself: the fitted footprint (14.4 x 9.6ft) and the solved
    //    camera position. One side run's middle post stands behind the centre
    //    post with only its foot peeking out; the composite reads as six posts.
    //    This is the case that caught the count running before the first
    //    render, when no world matrix had been propagated: every post read as
    //    clear and it reported 7.
    const c = await render(browser, [-9.7, 5.91, 21.73], [7.2, 4, 4.8], 9.6, 14.4);
    console.log("e4f77f4d geometry:", JSON.stringify(c.report));
    assert.deepStrictEqual(
      [c.report.inView, c.report.total, c.report.centreInView], [6, 7, true],
      `e4f77f4d's composite shows six posts, the centre one among them: ${JSON.stringify(c.report)} ` +
        JSON.stringify(c.posts),
    );
    console.log("ok — e4f77f4d counts the six posts the composite shows");

    // 4. The rep's count across the gable end (user, 2026-10-11): frontPosts,
    //    corners included and always odd. Five puts a pair between the corners
    //    and the centre post, evenly spaced, and the centre post stays LAST
    //    (coverPostsInView reads it from there). An even number rounds up, so
    //    the peak always has its post.
    for (const [asked, drawn] of [[5, 5], [4, 5], [7, 7]]) {
      const d = await render(browser, [-14, 16, 40], [6, 4, 6], DEPTH_FT, WIDTH_FT, { frontPosts: asked });
      const frontZ = Math.max(...d.posts.map((p) => p.z));
      const row = d.posts.filter((p) => Math.abs(p.z - frontZ) < 1e-6).map((p) => +p.x.toFixed(4)).sort((x, y) => x - y);
      const want = Array.from({ length: drawn }, (_, i) => +((WIDTH_FT * i) / (drawn - 1)).toFixed(4));
      assert.deepStrictEqual(row, want, `frontPosts ${asked}: front row ${row}`);
      assert.strictEqual(d.posts.length, 2 * PER_SIDE + 1 + (drawn - 3), `frontPosts ${asked}: total`);
      assert.strictEqual(d.posts[d.posts.length - 1].centre, true, "the centre post stays last");
      assert.strictEqual(d.posts.filter((p) => p.centre).length, 1);
    }
    console.log("ok — frontPosts spaces an odd row across the gable end, centre post last");
  } finally {
    await browser.close();
  }
}

run().catch((e) => { console.error(e.message); process.exit(1); });
