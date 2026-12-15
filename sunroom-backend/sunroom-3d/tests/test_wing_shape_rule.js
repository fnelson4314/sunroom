// WING AND GABLE SHAPES: THE SAME RULE ON EVERY WALL THAT CARRIES ONE (user,
// 2026-12-15: a studio with a transom on B, one wing a trapezoid and the other
// a triangle). The rule is AGENTS.md "WING AND GABLE SHAPES" and is set in
// stone; this test pins it.
//   node tests/test_wing_shape_rule.js
//
// The rule (scene.html header-align), glass:
//   0. a 7ft-or-shorter wall: a triangle, transom or not;
//   A. a wall with its OWN transom: a triangle;
//   B. otherwise, a transom on a STRAIGHT wall (B under a studio's wings, A or
//      C beside a gable): a right trapezoid / pentagon whose base is that
//      transom's sill;
//   C. no transom anywhere: the excess over a 7ft door line.
// Screen: the room transom on the straight wall(s) = the flat, at any height;
// none = a triangle; a screen door's transom never counts.
// BOTH wings of a 3-wall studio get it: only wall A ever did, wall C drew what
// the app sent. Reads the renderer's own header-align log.
const assert = require("assert");
const path = require("path");
const puppeteer = require("puppeteer");

const SCENE = path.resolve(__dirname, "..", "scene.html");
const W = 900, H = 650;
const unit = (pt, w, screen) => ({
  panel_type: pt, width_in: w, door_style: screen ? "screen" : "sliding",
  transom_mat: screen ? "screen" : "glass", kneewall_mat: "glass",
  transom_h_in: /(_tk?|_transom)$/.test(pt) ? 12 : 0, kneewall_h_in: /kneewall|_tk$/.test(pt) ? 16 : 0,
});
const wall = (id, widthFt, hIn, types, wing, screen) => ({
  wall_id: id, width_in: widthFt * 12, height_in: hIn, frame_width_in: screen ? 2 : 4,
  units: types.map((t) => unit(t, (widthFt * 12) / types.length, screen)),
  split_transom: false, split_kneewall: false,
  // What the app sends for a glass wing wall: the deepest transom anywhere,
  // units with one or not. The renderer must not need it.
  gable_flat_in: wing ? 12 : 0,
  gable_glass: wing ? { glassType: screen ? "screen" : "g1", count: 2 } : null,
  solid_style: "panel", kneewall_solid_style: "panel", transom_solid_style: "panel",
});
const room = ({ roof, combo = "ABC", hIn, A, B, C, screen = false }) => {
  const carries = (id) => (roof === "gable" ? id === "B" : id !== "B");
  const ids = combo === "AB" ? ["A", "B"] : combo === "BC" ? ["B", "C"] : ["A", "B", "C"];
  const types = { A, B, C };
  const width = { A: 12, B: 18, C: 12 };
  return {
    viewer: true,
    camera: { position: { x: -14, y: 6, z: 30 }, target: { x: 9, y: 4, z: 6 }, up: { x: 0, y: 1, z: 0 },
      fovY: 50, aspect: W / H, near: 0.1, far: 500, solvedHeight: hIn / 12 },
    walls: ids.map((id) => wall(id, width[id], hIn, types[id], carries(id), screen)),
    roof: { style: roof, mount_height_in: hIn + (roof === "gable" ? 48 : 36), colour: "white" },
    frameColour: "white", photoW: W, photoH: H, wallCombo: combo, threeWall: combo === "ABC", singleWall: false,
    dropFt: 0, roofline: null, includeGableWings: true, repaintMode: "gpt", isScreenRoom: screen,
  };
};

const K = ["oper_kneewall", "oper_kneewall"]; // no transom
const T = ["oper_tk", "oper_tk"]; // transom + kneewall
const DT = ["door_t", "door_t"]; // doors under a transom
const D = ["door", "door"];
// 12in of transom + the 1in rail offset of a 4in system + the 4.2in header.
const BORROW = 17.2;
const CASES = [
  ["3-wall studio, 7ft, transom on B: both wings triangles (rule 0)", { roof: "studio", hIn: 84, A: K, B: DT, C: K }, { A: 0, C: 0 }],
  ["3-wall studio, 8ft, transom on B only: both wings trapezoids", { roof: "studio", hIn: 96, A: K, B: DT, C: K }, { A: BORROW, C: BORROW }],
  ["3-wall studio, 10ft, transom on B only", { roof: "studio", hIn: 120, A: K, B: DT, C: K }, { A: BORROW, C: BORROW }],
  ["3-wall studio, fixed transom units on B (a transom, as the 2D draws it)", { roof: "studio", hIn: 96, A: K, B: ["fixed_transom", "fixed_transom"], C: K }, { A: BORROW, C: BORROW }],
  ["3-wall studio, A has its own transom: A triangle, C trapezoid", { roof: "studio", hIn: 96, A: T, B: DT, C: K }, { A: 0, C: BORROW }],
  ["3-wall studio, transom on every wall: triangles", { roof: "studio", hIn: 96, A: T, B: DT, C: T }, { A: 0, C: 0 }],
  ["3-wall studio, 7ft, no transom anywhere: triangles", { roof: "studio", hIn: 84, A: K, B: D, C: K }, { A: 0, C: 0 }],
  ["3-wall studio, 8ft, no transom anywhere: the excess", { roof: "studio", hIn: 96, A: K, B: D, C: K }, { A: 12, C: 12 }],
  ["3-wall gable, 7ft, transom on A and C: triangle (rule 0)", { roof: "gable", hIn: 84, A: T, B: K, C: T }, { B: 0 }],
  ["3-wall gable, 8ft, transom on A and C: pentagon", { roof: "gable", hIn: 96, A: T, B: K, C: T }, { B: BORROW }],
  ["3-wall gable, 8ft, transom on C only: pentagon", { roof: "gable", hIn: 96, A: K, B: K, C: T }, { B: BORROW }],
  ["3-wall gable, B has its own transom: triangle", { roof: "gable", hIn: 96, A: T, B: T, C: T }, { B: 0 }],
  ["3-wall gable, 8ft, no transom anywhere: the excess", { roof: "gable", hIn: 96, A: K, B: K, C: K }, { B: 12 }],
  ["2-wall AB studio, 8ft, transom on B", { roof: "studio", combo: "AB", hIn: 96, A: K, B: DT }, { A: BORROW }],
  ["2-wall BC studio, 8ft, transom on B", { roof: "studio", combo: "BC", hIn: 96, B: DT, C: K }, { C: BORROW }],
  ["2-wall BC gable, 8ft, transom on C", { roof: "gable", combo: "BC", hIn: 96, B: K, C: T }, { B: BORROW }],
  ["3-wall screen studio, room transom: both wings", { roof: "studio", hIn: 96, screen: true,
    A: ["screen", "screen"], B: ["screen_t", "screen_door_t", "screen_t"], C: ["screen", "screen"] }, { A: 16.2, C: 16.2 }],
  ["3-wall screen studio, 7ft, room transom: both wings (no 7ft rule for screens)", { roof: "studio", hIn: 84, screen: true,
    A: ["screen", "screen"], B: ["screen_t", "screen_t"], C: ["screen", "screen"] }, { A: 16.2, C: 16.2 }],
  ["3-wall screen studio, only a door transom: triangles", { roof: "studio", hIn: 96, screen: true,
    A: ["screen", "screen"], B: ["screen", "screen_door_t", "screen"], C: ["screen", "screen"] }, { A: 0, C: 0 }],
];

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-webgl"] });
  const flatsFor = async (spec) => {
    const page = await browser.newPage();
    const flats = {};
    page.on("console", (m) => {
      const r = /header-align: carrier=(\w+) → flat=([\d.]+)in/.exec(m.text());
      if (r) flats[r[1]] = +r[2];
    });
    await page.goto("file://" + SCENE + "?config=" + encodeURIComponent(Buffer.from(JSON.stringify(room(spec))).toString("base64")), { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, { timeout: 60000 });
    const err = await page.evaluate(() => window.__error);
    await page.close();
    assert(!err, `scene error: ${err}`);
    return flats;
  };
  const failed = [];
  try {
    for (const [why, spec, want] of CASES) {
      const got = await flatsFor(spec);
      const ok = Object.entries(want).every(([id, f]) => got[id] !== undefined && Math.abs(got[id] - f) < 0.05);
      console.log(`${ok ? "ok  " : "FAIL"} ${why}: ${JSON.stringify(got)}`);
      if (!ok) failed.push(`${why}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    }
  } finally {
    await browser.close();
  }
  assert.deepStrictEqual(failed, [], failed.join("\n"));
  console.log(`wing/gable shape rule: all ${CASES.length} cases, every carrying wall, glass and screen`);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
