// A NARROW UNIT KEEPS ITS GLASS, and typed FRAME WIDTHS lay out where the rep
// put them (user, 2026-10-08, session 1118cc83).
//
// An 11in fixed pane beside a 96in operable, at the house end of wall C, drew
// as solid frame: every unit lost a fixed 4in side frame per side, and the
// units started at x = fw while summing to the wall, so the last one ran 2in
// past the wall end and its remaining glass went under the corner post. One
// inch of glass in the composite, nothing in the render.
//
// Lifts sideFw / frameGapsFt / unitLayoutFt out of scene.html and runs them,
// plus structural guards that buildWall and existingSpansFt actually use them.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const src = fs.readFileSync(path.resolve(__dirname, "..", "scene.html"), "utf8");
const lift = (name) => {
  const i = src.indexOf(`function ${name}(`);
  assert.ok(i > 0, `could not find ${name}`);
  let depth = 0;
  for (let j = src.indexOf("{", src.indexOf(")", i)); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(i, j + 1);
  }
  throw new Error(`unterminated ${name}`);
};
const SIDE_FW = +src.match(/const SIDE_FW = ([\d.]+);/)[1];
const { sideFw, unitLayoutFt } = new Function(
  "SIDE_FW",
  "POST_MULT",
  `${lift("sideFw")}\n${lift("frameGapsFt")}\n${lift("unitLayoutFt")}\nreturn { sideFw, unitLayoutFt };`,
)(SIDE_FW, 1); // screen-room scale; 4in/6in are wider on purpose

const fw = 2 / 12; // thinFw on a 4in system
const structFw = 4 / 12;

// ── the reported wall: 96 + 11 on 107in ──────────────────────────────────────
const wallC = { width_in: 107, units: [{ width_in: 96 }, { width_in: 11 }] };
const lay = unitLayoutFt(wallC);
assert.ok(Math.abs(lay[0].x0) < 1e-9, "units start at the wall's own x = 0");
assert.ok(Math.abs(lay[1].x1 - 107 / 12) < 1e-9, "the last unit ends AT the wall end, not past it");
// Glass of the 11in end unit: its inner side frame on the left, the corner
// post on the right.
const glassIn = (lay[1].x1 - structFw - (lay[1].x0 + sideFw(fw, 11 / 12))) * 12;
assert.ok(glassIn > 4, `the 11in pane must keep visible glass, got ${glassIn.toFixed(2)}in`);
// Ordinary units are untouched by the narrow rule.
assert.strictEqual(sideFw(fw, 20 / 12), fw * SIDE_FW, "a 20in unit keeps the full side frame");
assert.strictEqual(sideFw(fw, 96 / 12), fw * SIDE_FW, "a wide unit keeps the full side frame");

// ── typed frames sit in the gaps ─────────────────────────────────────────────
const framed = {
  width_in: 107,
  units: [{ width_in: 50 }, { width_in: 50 }],
  frame_widths_in: [2, 3, 2],
};
const fl = unitLayoutFt(framed);
assert.ok(Math.abs(fl[0].x0 * 12 - 2) < 1e-9, "left end frame comes first");
assert.ok(Math.abs((fl[1].x0 - fl[0].x1) * 12 - 3) < 1e-9, "the between frame is the gap");
assert.ok(Math.abs(fl[1].x1 * 12 - 105) < 1e-9, "the right end frame is what is left");
// A wrong-length list is ignored rather than mis-assigned.
const bad = unitLayoutFt({ ...framed, frame_widths_in: [5, 5] });
assert.ok(Math.abs(bad[0].x0) < 1e-9, "a frame list of the wrong length draws as no frames");

// ── structural: the drawing and the rails read the one layout ────────────────
const bw = src.slice(src.indexOf("function buildWall("), src.indexOf("function buildWall(") + 40000);
assert.ok(/const layout = unitLayoutFt\(wall\)/.test(bw), "buildWall must lay units out with unitLayoutFt");
assert.ok(!/let curX = fw;/.test(src), "units must not start at x = fw again");
assert.ok(/sideFw\(fw, \(wall\.units\[i\]\.width_in/.test(bw), "the post between units must size from each unit's own side frame");
assert.ok(/unitLayoutFt\(wall\)/.test(lift("existingSpansFt")), "existingSpansFt must share the layout");
assert.ok(/const sfw = sideFw\(fw, w\)/.test(lift("frameBorder")), "frameBorder must use the narrow-unit rule");

console.log(`narrow unit: an 11in pane keeps ${glassIn.toFixed(1)}in of glass; typed frames sit in the gaps`);
