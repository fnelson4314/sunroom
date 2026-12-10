// The 2D wall drawings line up (audit, 2026-10-15): the king post widens about
// its own centre, gable mullions sit on whole pixels over the dividers below,
// and siding is whole, evenly spaced boards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const mod = { exports: {} };
new Function("module", "exports", ts.transpileModule(read("./components/configure/wallCanvasMath.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText)(mod, mod.exports);
const { kingPostPx, fillPx, slopeLayers } = mod.exports;

// iOS has no clip-path, so PolygonClip clips each slope with a turned box
// (user, 2026-12-10: the gable drew as a rectangle over the panels). Walk the
// transforms the way React Native applies them (rotation about each box's
// centre): content must land where it was drawn, and a point must be hidden
// exactly when it is above a slope.
{
  const rot = (a, [x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const inside = (pts, [x, y]) => {
    // Convex, either winding: same side of every edge.
    let sgn = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
      const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (Math.abs(c) < 1e-6) continue;
      if (sgn && Math.sign(c) !== sgn) return false;
      sgn = Math.sign(c);
    }
    return true;
  };
  const W = 400, H = 90;
  const shapes = {
    gableTriangle: [[50, 0], [100, 100], [0, 100]],
    gablePentagon: [[50, 0], [100, 60], [100, 100], [0, 100], [0, 60]],
    wingTallLeft: [[100, 40], [100, 100], [0, 100], [0, 0]],
    wingTallRight: [[100, 0], [100, 100], [0, 100], [0, 40]],
    wingTriangle: [[100, 0], [100, 100], [0, 100]],
  };
  for (const [name, pct] of Object.entries(shapes)) {
    const px = pct.map(([x, y]) => [(x / 100) * W, (y / 100) * H]);
    const layers = slopeLayers(px, W, H);
    assert.equal(layers.length, name.startsWith("gable") ? 2 : 1, `${name}: one box per slope`);
    for (let k = 0; k < 400; k++) {
      const p = [((k * 37) % 101) / 100 * W, ((k * 53) % 97) / 96 * H];
      // Content point p, drawn innermost, out to the page through each layer.
      let q = p, shown = true;
      for (const l of [...layers].reverse()) {
        const S = l.outer.size;
        const innerC = [l.inner.left + W / 2, l.inner.top + H / 2];
        const r = rot(-l.angle, [q[0] - W / 2, q[1] - H / 2]);
        const local = [innerC[0] + r[0], innerC[1] + r[1]];
        if (local[0] < 0 || local[0] > S || local[1] < 0 || local[1] > S) shown = false;
        const o = rot(l.angle, [local[0] - S / 2, local[1] - S / 2]);
        q = [l.outer.left + S / 2 + o[0], l.outer.top + S / 2 + o[1]];
      }
      assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6, `${name}: content stays where drawn`);
      const want = inside(px, p);
      const nearEdge = px.some((a, i) => {
        const b = px[(i + 1) % px.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / len < 1e-3;
      });
      if (!nearEdge) assert.equal(shown, want, `${name}: (${p.map((v) => v.toFixed(1))}) shown ${shown}`);
    }
  }
}

for (const fw of [4, 7, 11]) {
  const k = kingPostPx(fw);
  assert.equal(k.width - fw, 2 * k.half, `fw ${fw}: the extra splits evenly either side`);
  assert.ok(Math.abs(k.width - fw * 1.7) <= 1.5, `fw ${fw}: still about 1.7x a plain divider`);
}

for (const [f, fw] of [
  ["./components/configure/WallBuilder.tsx", "frameWidth"],
  ["./components/configure/ScreenRoomBuilder.tsx", "DIVIDER_PX"],
]) {
  const s = read(f);
  // The widening is paid for by the two units beside the post, so nothing
  // right of the peak moves. Without this every later unit slid 5px.
  assert.ok(
    /unitPixelWidths\[kingDivIdx\] -= king\.half;\s*unitPixelWidths\[kingDivIdx \+ 1\] -= king\.half;/.test(s),
    `${f}: the king post takes its width from both neighbours`,
  );
  assert.ok(s.includes(`const king = kingPostPx(${fw})`), `${f}: one king width`);
  assert.ok(!/Math\.round\(\w+ \* 1\.7\)/.test(s), `${f}: no second king width`);
  // Half-pixel mullions render blurred and fatter than the divider below.
  assert.ok(!/translateX: -\(?\w+\.?\w* \/ 2\)?/.test(s), `${f}: mullions on whole pixels`);
  assert.ok(!/push\(Math\.round\(cumX \+ gap \/ 2\)\)/.test(s), `${f}: exact divider centres`);
  // Solid gables space their siding over the whole shape, not the rise alone.
  assert.ok(/areaHeightIn=\{String\(Math\.round\(\(shapeHeight \/ pxPerFt\) \* 12\)\)\}/.test(s), `${f}: gable siding over the full shape`);
}

const solids = read("./components/configure/solids.tsx");
assert.ok(/const boards = Math\.max\(1, Math\.round\(areaH \/ boardIn\)\)/.test(solids), "whole boards");
assert.ok(/top: Math\.round\(\(\(i \+ 1\) \/ boards\) \* \(height - 2\)\)/.test(solids), "evenly spaced seams");

// Thin lines are BORDERS: a 1.5px box rounds to 1 or 2 device pixels
// depending on where it lands at a fractional zoom, so identical seams drew
// at different weights (measured 0.78 vs 1.55 at 1x). Border widths snap.
assert.ok(/borderTopWidth: 1\.5,\s*borderTopColor: lineColor/.test(solids), "siding seams are borders");
assert.ok(!/height: 1\.5/.test(solids), "no box-drawn seams");
assert.ok(/borderLeftWidth: 2,\s*borderLeftColor: resolvedFrameColor/.test(read("./components/configure/ScreenRoomBuilder.tsx")), "balusters are borders");

// The gable/wing frame is the SAME visible width as the wall frame under it
// (user, 2026-10-15: it read thinner). Glass: the perimeter is the canvas
// padding plus the unit's 3px border; a mullion carries both units' borders.
const wbs = read("./components/configure/WallBuilder.tsx");
assert.ok(wbs.includes("member: CANVAS_PADDING + UNIT_BORDER + 1,"), "glass rake = wall perimeter");
assert.ok(wbs.includes("const pad = 2 * UNIT_BORDER + 2;"), "glass gable mullion = divider + unit borders");
const srs = read("./components/configure/ScreenRoomBuilder.tsx");
assert.ok(srs.includes("member: framePerimeterPx + 1,") && srs.includes("framePerimeterPx={PADDING_PX}"), "screen rake = wall perimeter");
// The rake is clipped to the SAME polygon, or its outer half spills off
// the slope and the outline lands mid-member.
assert.ok(/const rake = \{\s*clipPath,/.test(wbs) && /const rake = \{\s*clipPath,/.test(srs), "rake clipped to the shape");
// The edge line goes UNDER the mullions and the band OVER them, so a mullion
// runs into the rake instead of stopping at a line (user, iPhone screenshot).
for (const [f, src] of [["WallBuilder", wbs], ["ScreenRoomBuilder", srs]]) {
  const edge = src.indexOf('<RakeFrame {...rake} layer="edge" />');
  const band = src.indexOf("<RakeFrame {...rake} />");
  assert.ok(edge > 0 && band > edge, `${f}: edge layer before the band`);
  // The mullions themselves, or the variable that holds them, between the two.
  const m = Math.min(...["kingPostPx(", "mullions}", "postRow}"].map((k) => { const i = src.indexOf(k, edge); return i < 0 ? Infinity : i; }));
  assert.ok(m < band, `${f}: mullions drawn between the two layers`);
}

// The wall and its gable/wing read as ONE frame (user, 2026-10-15: "no lines
// separating them"): the wall's outline is inset like the rake's, open at the
// top under a gable, and the wall tucks 1px under the gable's soft clip edge.
{
  const m = { exports: {} };
  new Function("module", "exports", ts.transpileModule(read("./components/configure/canvasLook.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText)(m, m.exports);
  const open = m.exports.frameBody("#d0d0d0", true).boxShadow;
  const shut = m.exports.frameBody("#d0d0d0", false).boxShadow;
  assert.ok(!/inset 0 1px 0/.test(open), "no line along the top under a gable");
  assert.ok(/inset 0 1px 0/.test(shut), "a plain wall keeps its top line");
  assert.ok(!/(^|, )0 0 0 1px/.test(shut), "the outline is inset, never an outer ring");
  // ONE glass gradient per wall (user, 2026-10-15: per-pane gradients read as
  // stripes). Where one pane's slice ends, the next one down starts.
  const end = (st) => st.backgroundImage.match(/(#[0-9a-f]{6}) 100%\)$/)[1];
  const start = (st) => st.backgroundImage.match(/\(180deg, (#[0-9a-f]{6}) 0%/)[1];
  for (const [a, b, c] of [[0, 0.2, 0.5], [0.3, 0.55, 0.9], [0.6, 0.8, 1]])
    assert.equal(end(m.exports.glassSlice(a, b)), start(m.exports.glassSlice(b, c)), `glass continuous at ${b}`);
  const unit = wbs.slice(wbs.indexOf("function PanelUnit("), wbs.indexOf("function HeightOverrideBlock("));
  assert.ok(!/look\.glass(?!Slice)/.test(unit), "every pane takes its slice of the wall's gradient");
  {
    // Every unit (and the drag ghost) takes its props from unitProps.
    const up = wbs.slice(wbs.indexOf("const unitProps = "), wbs.indexOf("const swapping = "));
    assert.ok(/\n\s*glassSpan,\s*\n/.test(up) && wbs.includes("glassTotalPx={glassSpan.total}"), "units and gable share one span");
  }
  assert.ok(wbs.includes("look.frameBody(frameColor, !!wall.gableGlass)"), "glass wall opens its top");
  assert.ok(wbs.includes("...(wall.gableGlass ? { marginTop: -1 } : {})"), "glass wall tucks under the gable");
  assert.ok(srs.includes("look.frameBody(frameColor, !!(canHaveGableScreen && wall.gableGlass))"), "screen wall opens its top");
}

// THE ROOF MEMBER SITS ON THE SLOPE AND OVERHANGS THE LOW CORNER (user,
// 2026-10-17: the rake ate the wing's thin end and stopped at the corner).
{
  const m = { exports: {} };
  new Function("module", "exports", ts.transpileModule(read("./components/configure/canvasLook.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText)(m, m.exports);
  const L = m.exports;
  const W = 400, H = 100, M = 15, OH = 30;
  const px = (wallId, roof, tri, e = 60) => L.polygon(L.gablePoints(wallId, roof, tri, e), W, H).px;
  // Studio wing A: tall at the house (left). One band, from the house out past
  // the right corner, never back past the house.
  let e = L.eaveBands(px("A", "studio", true), W, H, M, OH);
  assert.equal(e.bands.length, 1);
  assert.equal(e.bands[0].x0, 0, "a wing stops at the house");
  assert.equal(e.bands[0].y0, M / 2, "dropped half a frame onto the panel, so it laps the wall corner instead of meeting it at a point");
  assert.equal(e.bands[0].x1, W + OH, "and overhangs the low corner");
  assert.ok(e.bands[0].y1 > H, "the overhang carries the slope on down past the wall top");
  assert.ok(e.bands[0].d > M, "the band is the frame's width measured SQUARE to the slope");
  // Wing C mirrors it.
  e = L.eaveBands(px("C", "studio", false), W, H, M, OH);
  assert.deepEqual([e.bands[0].x0, e.bands[0].x1], [-OH, W]);
  // A gable: two bands meeting at the peak, both low ends overhanging; the
  // peak is a joint (no cut line), the eave tips are cut.
  for (const tri of [true, false]) {
    e = L.eaveBands(px("B", "gable", tri), W, H, M, OH);
    assert.equal(e.bands.length, 2);
    const xs = e.bands.map((b) => [b.x0, b.x1]).sort((a, b) => a[0] - b[0]);
    assert.deepEqual(xs, [[-OH, W / 2], [W / 2, W + OH]]);
    for (const b of e.bands) assert.equal(b.cut0 && b.cut1, false, "the peak end is not cut");
    assert.ok(e.left === OH && e.right === OH && e.top > 0, "the extent covers the overhangs and the band above the peak");
  }
  // Only SLOPED edges become the member: the vertical sides stay the posts.
  assert.ok(L.eaveOverhang(40, 15) >= 15 * 1.25 && L.eaveOverhang(400, 15) <= Math.round(15 * 2.5), "overhang reads as an eave, never a shelf");
  const rf = read("./components/configure/RakeFrame.tsx");
  assert.ok(/e\.bands\.sort\(\(a, b\) => a\.x0 - b\.x0\);\s*const joined =/.test(rf) && rf.includes("{!joined && <Polygon"),
    "a gable's two slopes are drawn as ONE shape (two left a white sliver at the peak)");
  assert.ok(/if \(a\[0\] !== b\[0\]\) continue;/.test(rf), "the clipped rake draws vertical edges only");
  for (const src of [wbs, srs])
    assert.ok(src.includes("rake.overhang = look.eaveOverhang(pxPerFt, rake.member);") && src.includes("marginTop: eaveTop,"),
      "both builders overhang the eave and make room above it");
}

// The units fill the row EXACTLY, so both side frames are the padding.
// Rounding each unit alone dumped the error into the right-hand frame
// (12/13/16px against 14 on the left), and a gable side stepped over it.
for (const [ws, target] of [[[72, 72, 72], 600], [[90, 30, 54, 60], 517], [[43.2, 43.2, 43.2, 43.2, 43.2], 631], [[11, 96], 303]]) {
  const px = fillPx(ws, target, 1);
  assert.equal(px.reduce((a, b) => a + b, 0), target, `fillPx ${ws} sums to ${target}`);
  assert.ok(px.every((p, i) => Math.abs(p - (ws[i] * target) / ws.reduce((a, b) => a + b, 0)) <= 1), "each within a pixel of its share");
}
assert.ok(/fillPx\(/.test(wbs) && /fillPx\(/.test(srs), "both builders fill the row exactly");
// A typed frame carries up into the gable mullion over it.
assert.ok(wbs.includes("(dividerExtraPx[i] ?? 0)") && wbs.includes("? framePx.slice(1, wall.units)"), "glass gable mullion takes the typed frame");
assert.ok(srs.includes("(dividerExtraPx[i] ?? 0)") && srs.includes("dividerExtraPx={framePx.slice(1, unitWidths.length)}"), "screen gable mullion takes the typed frame");
// The mesh is a sibling of the screen gable's mullions, never their parent:
// absolute children sit inside a parent's border, and its 1px outline put
// every mullion 1px off its divider.
assert.ok(!srs.includes("<View style={{ flex: 1, ...look.mesh() }}>"), "mullions are not children of the bordered mesh");
// Mullions are built like dividers: edge lines as borders on the glass side.
assert.ok(/<GableMullion/.test(wbs), "the glass gable uses GableMullion");
// A SCREEN gable is built the way the screen wall is (2026-10-28): a frame-
// coloured row with ONE MESH PANE PER BAY, the posts being the gaps. Over one
// mesh sheet, a post's antialiased edge on a fractional device pixel blended
// frame with mesh and drew a device pixel narrower than the wall's post
// (which blends frame with frame) at 1.25x. Then the posts again, above the
// rake's edge line.
{
  const pane = srs.slice(srs.indexOf("const paneRow = bayRow("), srs.indexOf("const postRow ="));
  assert.ok(/\.\.\.look\.mesh\(\)/.test(pane) && /frameColor,\s*\);/.test(pane), "screen gable: a mesh pane per bay, on frame colour");
  assert.ok(!/<GableMullion/.test(srs), "screen gable posts are in flow, not laid over one mesh sheet");
  // The side's inner line is the colour the wall's screen edge shows in that
  // column; look.EDGE on the frame-coloured side came out 168 against 71.
  assert.ok(srs.includes("edge: look.MESH_EDGE,"), "screen rake's inner edge is the mesh edge");
  // The posts are frame-coloured boxes BETWEEN the panes, in the wall's paint
  // order. An empty gap, or a second post layer on top, each left some post a
  // device pixel off the wall's at 1.25x.
  assert.ok(pane.includes("(width) => <View style={{ width, backgroundColor: frameColor }} />,"), "screen gable: frame posts between the panes");
  const meshBranch = srs.slice(srs.indexOf(") : (", srs.indexOf("{isSolid ? (")), srs.indexOf("<RakeFrame {...rake} />"));
  assert.ok(meshBranch.includes("{paneRow}") && !meshBranch.includes("{postRow}"), "screen gable: no second post layer over the mesh");
}

// THE PANE COUNT SHOWS WHATEVER THE MATERIAL, on a gable and a wing (user,
// 2026-10-19 for wings, 2026-10-20 for gables: a solid gable stayed one sheet
// however the rep stepped the panes). 2D both builders, and the render.
assert.ok(!/!isSolid \|\| wallId !== "B"/.test(wbs), "glass builder: a solid gable draws its panes");
{
  const solidBranch = srs.slice(srs.indexOf("{isSolid ? ("), srs.indexOf(") : (", srs.indexOf("{isSolid ? (")));
  assert.ok(/\{postRow\}/.test(solidBranch) && !/wallId !== "B" && postRow/.test(srs), "screen builder: a solid gable draws its panes");
}
const scene = readFileSync(new URL("../sunroom-backend/sunroom-3d/scene.html", APP_ROOT), "utf8");
const wing = scene.slice(scene.indexOf("function buildWing("), scene.indexOf("function camAboveRoofPlane("));
const gableFn = scene.slice(scene.indexOf("function buildGable("), scene.indexOf("function buildWing("));
assert.ok(gableFn.includes("if (gableGlass) {") && !gableFn.includes("if (isGlass) {\n          // Panes == units"), "the render draws gable panes for every material");
assert.ok(/const wingMx = gablePaneDividers\(/.test(wing) && !/if \(isGlass[^)]*\)\s*\{?\s*const wingMx/.test(wing), "the render draws wing panes for every material");

// A solid split transom/kneewall must split the unit's INNER width around the
// divider like the flex:1 glass halves do; half the OUTER width put the split
// ~6px off the operable's meeting stile above it (user, 2026-10-20).
assert.ok(/const halfInnerW = \(innerW - frameWidth\) \/ 2;/.test(wbs) && /innerW = \(unitWidthPx \?\? 80\) - 2 \* UNIT_BORDER/.test(wbs), "solid halves sized from the inner width");
assert.ok(!/width=\{\(unitWidthPx \?\? 80\) \/ 2\}/.test(wbs), "no solid half sized from the outer width");


// The gable's sides are NOT shaved by the anti-aliased shape clip: their own
// clip pushes the vertical edges out, or a side on a half pixel lost its 1px
// outline (user, 2026-10-20: the line stopped short on the right side).
{
  const rake = read("./components/configure/RakeFrame.tsx");
  assert.ok(/x <= 0 \? x - 8 : x >= width \? x \+ 8 : x/.test(rake) && /clipPath=\{sideClip\}/.test(rake), "gable sides use the widened clip");
  assert.ok(/const w = member \+ \(isLeft \? ends\[0\] : ends\[1\]\);/.test(rake) && /width: w,/.test(rake), "gable sides widen with a typed end frame");
  // The FOOT (2026-10-28): the shape ends on a half pixel inside the wall's
  // top row, and there the panel's bottom edge under a side bled through the
  // clip as a grey line across the post (208 -> 170 at 2x). The side clip
  // runs 1px past the bottom and a frame-coloured foot, drawn BEFORE the side
  // and starting 1px above the bottom, fills that row.
  assert.ok(/y >= height \? y \+ 1 : y/.test(rake), "side clip runs 1px past the shape's bottom");
  const foot = rake.indexOf("top: height - 1,"), sideBox = rake.indexOf("top: v.y0,");
  assert.ok(foot > 0 && sideBox > foot && rake.includes("height: 2,"), "foot drawn behind the side, overlapping the joint row");
  // A plumb cut sits half a pixel INSIDE the band's end, so it continues the
  // side member's crisp outline instead of landing half outside it, faint.
  assert.ok(rake.includes("[p0[0] + 0.5, p0[1]]") && rake.includes("[p1[0] - 0.5, p1[1]]"), "plumb cuts inset half a pixel");
}
// A typed END frame carries up the gable's sides, in both builders, and the
// whole gable remounts on any change (the stale-streak fix).
assert.ok(wbs.includes("endExtraPx={[framePx[0], framePx[wall.units]]}"), "glass builder passes its end frames up");
assert.ok(srs.includes("endExtraPx={[framePx[0] ?? 0, framePx[unitWidths.length] ?? 0]}"), "screen builder passes its end frames up");
for (const s of [wbs, srs]) assert.ok(/key=\{JSON\.stringify\(\[dividerXPositions, dividerExtraPx, endExtraPx/.test(s), "the whole gable remounts on change");

console.log("wall canvas lines: king post centred, mullions on whole pixels, even siding");
