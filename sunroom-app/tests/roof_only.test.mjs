// Runnable checks for the roof-only patio cover (2026-09-02, revised 09-04).
//   node tests/roof_only.test.mjs
//
// Mirrors roofOnlyPostLayout / roofOnlyBilled / roofOnlySolidPanels in
// useConfigureState.ts and _draft_post_count in app/tasks.py. Three
// implementations of one rule is two too many, so if you change a rule, change
// it in all three — this file is what catches you when you don't.
import assert from "node:assert";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const ceilFt = (n) => (!n || n <= 0 ? 0 : Math.ceil(n / 12));

// ── Posts ────────────────────────────────────────────────────────────────────
// A beam spans up to 8ft between posts (user, 2026-09-04), and N posts make
// N-1 bays, so a run takes ceil(runFt / 8) + 1 posts, corners included.
//
//   STUDIO  one run across the FRONT (B)          → the WIDTH
//   GABLE   FRONT across the gable end, corners included: ODD, at least 3, and
//           3 by default -- the middle post carries the peak and the gable-end
//           beam carries no rafters (user, 2026-10-11).
//           SIDE, down each eave back to the house, the front corner NOT
//           counted: ceil(projectionFt / 8), at least 1 (user, 2026-09-06).
//           total = front + 2 x side, always odd.
//
// The rep overrides either count; floors still apply and a gable's front
// rounds UP to odd. Mirrors roofOnlyPostLayout (useConfigureState.ts) and
// _draft_post_count (app/tasks.py).
function layout(widthIn, depthIn, sub, frontOv, sideOv) {
  const ov = (v) => { const n = Math.floor(Number(v)); return isFinite(n) && n > 0 ? n : 0; };
  const run = (v) => { const f = Number(v) / 12; return isFinite(f) && f > 0 ? f : 0; };
  if (sub === "gable") {
    const d = run(depthIn);
    const sideAuto = d > 0 ? Math.max(1, Math.ceil(d / 8)) : 1;
    const fo = ov(frontOv), so = ov(sideOv);
    const front = fo ? Math.max(3, fo % 2 ? fo : fo + 1) : 3;
    const side = so || sideAuto;
    return { front, side, total: front + 2 * side };
  }
  const w = run(widthIn);
  const fo = ov(frontOv);
  const front = fo ? Math.max(2, fo) : w > 0 ? Math.max(2, Math.ceil(w / 8) + 1) : 2;
  return { front, side: 0, total: front };
}
const studio = (ft, ov) => layout(ft * 12, 99 * 12, "studio", ov).front;

// The rule stated as bays, which is what it is actually about: no gap over 8ft.
// A studio reads the width; the depth beside it must be ignored.
for (const ft of [4, 8, 8.5, 12, 16, 16.5, 20, 24, 31, 40]) {
  const n = studio(ft);
  const bay = ft / (n - 1);
  assert.ok(bay <= 8 + 1e-9, `${ft}ft on ${n} posts gives ${bay.toFixed(2)}ft bays`);
  // ...and never MORE posts than the rule needs, or a 9ft cover grows a forest.
  assert.ok(n === 2 || ft / (n - 2) > 8, `${ft}ft: ${n} posts is one more than the span rule requires`);
}
assert.strictEqual(studio(8), 2, "8ft is one 8ft bay");
assert.strictEqual(layout(8 * 12 + 1, 0, "studio").front, 3, "over 8ft splits");
for (const [ft, posts] of [[8, 2], [12, 3], [16, 3], [17, 4], [24, 4], [25, 5]])
  assert.strictEqual(studio(ft), posts, `${ft}ft studio`);
for (const w of ["", "0", "-100", "abc", null, undefined])
  assert.strictEqual(layout(w, w, "studio").front, 2, `run ${w} must still be 2`);
assert.strictEqual(layout(10 * 12, 40 * 12, "studio").front, 3, "studio follows the width");
// The studio override wins, never below the two corners.
assert.strictEqual(studio(30, "4"), 4, "override beats the formula");
assert.strictEqual(studio(8, "9"), 9, "override can add posts");
assert.strictEqual(studio(30, "1"), 2, "never below two");
for (const bad of ["", "0", "abc", null])
  assert.strictEqual(studio(24, bad), 4, `override ${bad} is not an override`);
assert.strictEqual(layout(240, 144, "studio").total, layout(240, 144, "studio").front, "a studio stands on its front");

// A GABLE's sides read the PROJECTION and ignore the width.
for (const [ft, side] of [[8, 1], [12, 2], [16, 2], [17, 3], [24, 3], [25, 4]])
  assert.strictEqual(layout(99 * 12, ft * 12, "gable").side, side, `${ft}ft gable side`);
for (const ft of [4, 12, 20, 33, 48])
  assert.ok(ft / layout(0, ft * 12, "gable").side <= 8 + 1e-9, `${ft}ft gable bay too wide`);
assert.strictEqual(layout(40 * 12, 10 * 12, "gable").side, 2, "gable sides follow the projection");
// The defaults reproduce the single count they replaced: n = ceil(proj/8)+1 a
// side INCLUDING both corners, plus the centre post = 2n + 1. So no saved quote
// gains or loses a pier footing by being reopened.
for (const ft of [6, 8, 12, 16, 17, 24, 40]) {
  const n = Math.max(2, Math.ceil(ft / 8) + 1);
  assert.strictEqual(layout(20 * 12, ft * 12, "gable").total, 2 * n + 1, `${ft}ft: same footings as before`);
}
// The front: 3 by default whatever the width, odd always, never below 3.
assert.strictEqual(layout(40 * 12, 12 * 12, "gable").front, 3, "a wide gable still fronts on three by default");
for (const [asked, got] of [["5", 5], ["4", 5], ["6", 7], ["2", 3], ["1", 3], ["", 3], ["abc", 3]])
  assert.strictEqual(layout(240, 144, "gable", asked).front, got, `front ${asked}`);
// THE rule (user, 2026-10-11): a gable's total is ALWAYS odd -- one post under
// the peak, the rest in pairs -- whatever the rep enters.
for (const f of ["", "2", "3", "4", "5", "8", "9"])
  for (const sd of ["", "1", "2", "3", "4", "7"])
    for (const d of [0, 96, 144, 300]) {
      const p = layout(240, d, "gable", f, sd);
      assert.strictEqual(p.total % 2, 1, `front ${f} side ${sd} depth ${d}: ${p.total} posts is even`);
      assert.strictEqual(p.front % 2, 1, `front ${f}: ${p.front} cannot carry the peak`);
      assert.ok(p.side >= 1, `side ${sd}: at least the post at the house`);
    }
assert.deepStrictEqual(layout(240, 144, "gable", "5", "3"), { front: 5, side: 3, total: 11 });
console.log("roof only: a studio's posts follow the width; a gable fronts on an odd row and runs ceil(proj/8) a side, odd in total whatever the rep enters");

// Evenly spaced, corners included — the layout scene.html draws from the count.
function postXs(n, widthFt) {
  return Array.from({ length: n }, (_, i) => (widthFt * i) / (n - 1));
}
for (const [n, w] of [[2, 12], [3, 12], [5, 20]]) {
  const xs = postXs(n, w);
  assert.strictEqual(xs[0], 0, "a post on the left corner");
  assert.strictEqual(xs[n - 1], w, "a post on the right corner");
  const gaps = xs.slice(1).map((x, i) => x - xs[i]);
  for (const g of gaps) assert.ok(Math.abs(g - gaps[0]) < 1e-9, `bays must be equal: ${gaps}`);
}
assert.deepStrictEqual(postXs(3, 12), [0, 6, 12]);
assert.deepStrictEqual(postXs(5, 20), [0, 5, 10, 15, 20]);

// A GABLE as scene.html's buildCover draws it, from the payload the app sends:
// postCount = side + 1 positions down each side (BOTH corners included), then
// the extra posts across the gable end, then the centre post LAST.
function gableSpots(p, widthFt, depthFt) {
  const n = p.side + 1;
  const out = [];
  for (const x of [0, widthFt])
    for (let i = 0; i < n; i++) out.push([x, depthFt - (depthFt * i) / (n - 1)]);
  for (let i = 1; i < p.front - 1; i++)
    if (2 * i !== p.front - 1) out.push([(widthFt * i) / (p.front - 1), depthFt]);
  out.push([widthFt / 2, depthFt]); // the centre post under the peak
  return out;
}
{
  const p = layout(20 * 12, 12 * 12, "gable");
  const spots = gableSpots(p, 20, 12);
  assert.strictEqual(spots.length, p.total, "the drawing stands on exactly the posts that are priced");
  assert.deepStrictEqual(spots, [
    [0, 12], [0, 6], [0, 0], [20, 12], [20, 6], [20, 0], [10, 12],
  ]);
  const frontRow = (sp, d) => sp.filter(([, z]) => Math.abs(z - d) < 1e-9).map(([x]) => x).sort((a, b) => a - b);
  assert.deepStrictEqual(frontRow(spots, 12), [0, 10, 20], "the gable end fronts on three by default");
  const five = gableSpots(layout(20 * 12, 12 * 12, "gable", "5"), 20, 12);
  assert.deepStrictEqual(frontRow(five, 12), [0, 5, 10, 15, 20], "five across, evenly, the centre among them");
  assert.strictEqual(five.length, layout(20 * 12, 12 * 12, "gable", "5").total);
  for (const x of [0, 20])
    for (const z of [0, 12])
      assert.ok(spots.some(([sx, sz]) => sx === x && Math.abs(sz - z) < 1e-9), `no corner post at (${x}, ${z})`);
  const zs = spots.filter(([x]) => x === 0).map(([, z]) => z).sort((a, b) => a - b);
  const gaps = zs.slice(1).map((z, i) => z - zs[i]);
  for (const g of gaps) assert.ok(Math.abs(g - gaps[0]) < 1e-9 && g <= 8 + 1e-9, `bays ${gaps}`);
}
// The app must send those two fields, in those meanings.
{
  const hook = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
  assert.match(hook, /\? \{ postCount: p\.side \+ 1, frontPosts: p\.front \}/,
    "a gable sends its side positions (both corners) and its front row");
  const scene = readFileSync(new URL("../sunroom-backend/sunroom-3d/scene.html", APP_ROOT), "utf8");
  assert.match(scene, /opts\.frontPosts/, "and the renderer reads frontPosts");
}
console.log("roof only: studio posts span the front, gable posts run each side and an odd row crosses the gable end");

// ── The billed roof ──────────────────────────────────────────────────────────
// (post width + 2) x (post projection + 1), in ceiled feet (user, 2026-09-04).
// The same overhang allowance a walled room's roof carries, because it is the
// same roof: the panels run past the posts and that material is real.
function billed(widthIn, depthIn) {
  const w = ceilFt(Number(widthIn));
  const d = ceilFt(Number(depthIn));
  if (w <= 0 || d <= 0) return { w: 0, d: 0, sqft: 0 };
  return { w: w + 2, d: d + 1, sqft: (w + 2) * (d + 1) };
}
assert.deepStrictEqual(billed(240, 144), { w: 22, d: 13, sqft: 286 }, "20 x 12 bills as 22 x 13");
// Ceil to feet BEFORE the overhang, so a 143in projection bills as 12+1 and not
// 12.9+1 — every other sq ft quantity in this file rounds the same way.
assert.deepStrictEqual(billed(241, 143), { w: 23, d: 13, sqft: 299 });
assert.strictEqual(billed(240, 144).sqft, 22 * 13);
// Always MORE than the footprint between the posts — that is the whole point,
// and a rep asked "why 286 and not 240" needs the answer to be a rule.
for (const [wi, di] of [[240, 144], [120, 96], [360, 180]]) {
  const b = billed(wi, di);
  assert.ok(b.sqft > ceilFt(wi) * ceilFt(di), `${wi}x${di}: billed must exceed the footprint`);
}
// A half-filled form prices at nothing rather than at the bare overhang: 0 x 0
// must not bill 2 x 1 = 2 sq ft.
for (const [wi, di] of [[0, 144], [240, 0], [0, 0], ["", ""]])
  assert.deepStrictEqual(billed(wi, di), { w: 0, d: 0, sqft: 0 }, `${wi}x${di} must price at zero`);
console.log("roof only: roof bills on (width + 2) x (projection + 1), zero until both are entered");

// ── Solid wings / solid gable ────────────────────────────────────────────────
// Priced off the SAME option and counts as a walled room (gableLineFor): a
// gable is 2 pieces, each wing is 1. DERIVED at pricing time, never stored —
// the lesson from the 14 saved drafts a stored gable count undercharged by
// $42,920.
function solidPanels(s) {
  if (s.roofStyle !== "roof_only") return 0;
  if (s.roofOnlySubStyle === "gable") return s.roofOnlyGableSolid ? 2 : 0;
  return (s.roofOnlyWingLeft ? 1 : 0) + (s.roofOnlyWingRight ? 1 : 0);
}
const cover = (o) => ({ roofStyle: "roof_only", ...o });
assert.strictEqual(solidPanels(cover({ roofOnlySubStyle: "gable", roofOnlyGableSolid: true })), 2);
assert.strictEqual(solidPanels(cover({ roofOnlySubStyle: "gable", roofOnlyGableSolid: false })), 0);
assert.strictEqual(solidPanels(cover({ roofOnlySubStyle: "studio", roofOnlyWingLeft: true })), 1);
assert.strictEqual(
  solidPanels(
    cover({ roofOnlySubStyle: "studio", roofOnlyWingLeft: true, roofOnlyWingRight: true }),
  ),
  2,
  "each side is its own panel — a cover can be closed at one end and open at the other",
);
// A wing is STUDIO and a solid gable is GABLE, so a toggle left over from the
// other sub-style can never bill for a panel that is not drawn.
assert.strictEqual(
  solidPanels(cover({ roofOnlySubStyle: "gable", roofOnlyWingLeft: true, roofOnlyWingRight: true })),
  0,
  "wings must not bill on a gable",
);
assert.strictEqual(
  solidPanels(cover({ roofOnlySubStyle: "studio", roofOnlyGableSolid: true })),
  0,
  "a solid gable must not bill on a studio",
);
// And nothing at all on a walled room, which prices these through gableLineFor.
assert.strictEqual(
  solidPanels({ roofStyle: "studio", roofOnlySubStyle: "studio", roofOnlyWingLeft: true }),
  0,
);
console.log("roof only: solid panels priced 2 for a gable, 1 per wing, never across sub-styles");

// ── The cover's CEILING follows the roof colour ──────────────────────────────
// The catalog sells White and Tan roofs ('Roof 4" Tan Studio'), and the
// renderer never sees the catalog, so useConfigureState reads the colour off
// the roof option's NAME. That test was written `/\btan\b/i` and the file held a
// literal BACKSPACE (0x08) where the `\b` belonged — an invisible character
// that can never match, so every tan cover shipped a white ceiling. Found
// 2026-09-16 while editing the same file.
const ceilingFor = (roofName) => (/\btan\b/i.test(roofName ?? "") ? "tan" : "white");
assert.strictEqual(ceilingFor('Roof 4" Tan Studio'), "tan");
assert.strictEqual(ceilingFor('Roof 6" Tan Gable'), "tan");
assert.strictEqual(ceilingFor('Roof 4" White Studio'), "white");
assert.strictEqual(ceilingFor(null), "white");
// "Tan" is a whole word, not a substring — no catalog name should match by
// accident (this is what the \b is FOR, and why losing it is silent).
assert.strictEqual(ceilingFor("Rolled Roofing Titanium"), "white");

// STRUCTURAL: no invisible control characters in the hook. This is the only way
// to catch the bug above — the source LOOKS right in every editor and diff.
{
  const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
  const bad = src.split("\n").findIndex((l) => /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(l));
  assert.strictEqual(bad, -1, `control character on line ${bad + 1} of useConfigureState.ts`);
}
console.log("roof only: a tan roof gives a tan ceiling, and the source has no invisible characters");
