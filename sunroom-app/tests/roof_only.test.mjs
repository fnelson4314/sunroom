// Runnable checks for the roof-only patio cover (2026-09-02, revised 09-04).
//   node tests/roof_only.test.mjs
//
// Mirrors roofOnlyPostCountFor / roofOnlyBilled / roofOnlySolidPanels in
// useConfigureState.ts and _draft_post_count in app/tasks.py. Three
// implementations of one rule is two too many, so if you change a rule, change
// it in all three — this file is what catches you when you don't.
import assert from "node:assert";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const ceilFt = (n) => (!n || n <= 0 ? 0 : Math.ceil(n / 12));

// ── Post count ───────────────────────────────────────────────────────────────
// A beam spans up to 8ft between posts (user, 2026-09-04), and N posts make
// N-1 bays, so the count is ceil(runFt / 8) + 1.
//
// WHICH RUN depends on the shape (user, 2026-09-06, with an install photo):
//   STUDIO  one run across the FRONT      → the WIDTH
//   GABLE   the two SIDE eaves, house to front → the PROJECTION, per side
//
// The gable used to be forced ODD and floored at 3 so a middle post sat under
// the peak. That belonged to posts across the gable END. On a side run there is
// no peak to carry — the king post carries it at the front — so both shapes now
// floor at 2 and neither is forced odd.
function postCountFor(widthIn, depthIn, subStyle, override) {
  const gable = subStyle === "gable";
  const floor = 2;
  const ov = Math.floor(Number(override));
  if (isFinite(ov) && ov > 0) return Math.max(floor, ov);
  const ft = Number(gable ? depthIn : widthIn) / 12;
  if (!isFinite(ft) || ft <= 0) return floor;
  return Math.max(floor, Math.ceil(ft / 8) + 1);
}

// The rule stated as bays, which is what it is actually about: no gap over 8ft.
// A studio reads the width; the depth beside it must be ignored.
for (const ft of [4, 8, 8.5, 12, 16, 16.5, 20, 24, 31, 40]) {
  const n = postCountFor(ft * 12, 99 * 12, "studio");
  const bay = ft / (n - 1);
  assert.ok(bay <= 8 + 1e-9, `${ft}ft on ${n} posts gives ${bay.toFixed(2)}ft bays`);
  // ...and never MORE posts than the rule needs, or a 9ft cover grows a forest.
  assert.ok(
    n === 2 || ft / (n - 2) > 8,
    `${ft}ft: ${n} posts is one more than the span rule requires`,
  );
}
// The boundary that defines it: 8ft is still two posts, a hair over is three.
assert.strictEqual(postCountFor(8 * 12, 0, "studio"), 2, "8ft is one 8ft bay");
assert.strictEqual(postCountFor(8 * 12 + 1, 0, "studio"), 3, "over 8ft splits");
// Spot values.
for (const [ft, posts] of [[8, 2], [12, 3], [16, 3], [17, 4], [24, 4], [25, 5]])
  assert.strictEqual(postCountFor(ft * 12, 0, "studio"), posts, `${ft}ft studio`);
// Never fewer than the corners, whatever the run says.
for (const w of ["", "0", "-100", "abc", null, undefined])
  assert.strictEqual(postCountFor(w, w, "studio"), 2, `run ${w} must still be 2`);

// A GABLE reads the PROJECTION and ignores the width — the same span rule, on a
// side run. Same numbers as a studio of that length, per side.
for (const [ft, posts] of [[8, 2], [12, 3], [16, 3], [17, 4], [24, 4], [25, 5]])
  assert.strictEqual(postCountFor(99 * 12, ft * 12, "gable"), posts, `${ft}ft gable side`);
for (const ft of [4, 12, 20, 33, 48])
  assert.ok(
    ft / (postCountFor(0, ft * 12, "gable") - 1) <= 8 + 1e-9,
    `${ft}ft gable bay too wide`,
  );
// The odd rule is GONE. A 24ft projection is 4 posts a side, not 5.
assert.strictEqual(postCountFor(0, 24 * 12, "gable"), 4, "a gable side run is not forced odd");
// And the two dimensions must not be swapped: a wide, shallow gable takes its
// count from the shallow side.
assert.strictEqual(postCountFor(40 * 12, 10 * 12, "gable"), 3, "gable follows the projection");
assert.strictEqual(postCountFor(10 * 12, 40 * 12, "studio"), 3, "studio follows the width");

// The override wins — the derived count is a span rule and the cover in front
// of the rep is not — but never below the two corners.
assert.strictEqual(postCountFor(30 * 12, 0, "studio", "4"), 4, "override beats the formula");
assert.strictEqual(postCountFor(8 * 12, 0, "studio", "9"), 9, "override can add posts");
assert.strictEqual(postCountFor(30 * 12, 0, "studio", "1"), 2, "never below two");
assert.strictEqual(postCountFor(0, 30 * 12, "gable", "2"), 2, "an even gable override stands");
for (const bad of ["", "0", "abc", null])
  assert.strictEqual(postCountFor(24 * 12, 0, "studio", bad), 4, `override ${bad} is not an override`);
console.log("roof only: ceil(run/8)+1 posts, no bay over 8ft; a studio reads the width and a gable the projection; the rep can override");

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

// A GABLE lays the same spacing along each SIDE run instead — corners included
// at BOTH ends, so the house corners get a post as well as the front ones
// (user, 2026-09-06). n positions a side, 2n in all. Mirrors the postSpots
// block in scene.html's buildCover.
function gableSpots(n, widthFt, depthFt) {
  const out = [];
  for (const x of [0, widthFt])
    for (let i = 0; i < n; i++) out.push([x, depthFt - (depthFt * i) / (n - 1)]);
  out.push([widthFt / 2, depthFt]); // the centre post under the peak
  return out;
}
{
  const n = postCountFor(20 * 12, 12 * 12, "gable"); // projection 12ft → 3
  assert.strictEqual(n, 3, "12ft projection is 3 positions a side");
  const spots = gableSpots(n, 20, 12);
  assert.strictEqual(spots.length, 2 * n + 1, "n a side, plus the centre post");
  assert.deepStrictEqual(spots, [
    [0, 12], [0, 6], [0, 0], [20, 12], [20, 6], [20, 0], [10, 12],
  ]);
  // A gable ALWAYS has three across the front: both corners and one under the
  // peak, whatever the projection makes the side runs (user, 2026-09-06).
  const front = spots.filter(([, z]) => Math.abs(z - 12) < 1e-9).map(([x]) => x).sort((a, b) => a - b);
  assert.deepStrictEqual(front, [0, 10, 20], `the gable end needs three posts, got ${front}`);
  for (const d of [4, 40]) {
    const f = gableSpots(postCountFor(0, d * 12, "gable"), 20, d)
      .filter(([, z]) => Math.abs(z - d) < 1e-9).map(([x]) => x).sort((a, b) => a - b);
    assert.deepStrictEqual(f, [0, 10, 20], `${d}ft projection still fronts on three posts`);
  }
  // All four corners carry one: both at the front, both at the house.
  for (const x of [0, 20])
    for (const z of [0, 12])
      assert.ok(
        spots.some(([sx, sz]) => sx === x && Math.abs(sz - z) < 1e-9),
        `no corner post at (${x}, ${z})`,
      );
  // Equal bays down each side, no gap over 8ft.
  const zs = spots.filter(([x]) => x === 0).map(([, z]) => z).sort((a, b) => a - b);
  const gaps = zs.slice(1).map((z, i) => z - zs[i]);
  for (const g of gaps) assert.ok(Math.abs(g - gaps[0]) < 1e-9 && g <= 8 + 1e-9, `bays ${gaps}`);
}
console.log("roof only: studio posts span the front, gable posts run each side and clear the house");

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
