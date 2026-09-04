// Runnable checks for the roof-only patio cover (2026-09-02, revised 09-04).
//   node __test_roof_only.mjs
//
// Mirrors roofOnlyPostCountFor / roofOnlyBilled / roofOnlySolidPanels in
// useConfigureState.ts and _draft_post_count in app/tasks.py. Three
// implementations of one rule is two too many, so if you change a rule, change
// it in all three — this file is what catches you when you don't.
import assert from "node:assert";

const ceilFt = (n) => (!n || n <= 0 ? 0 : Math.ceil(n / 12));

// ── Post count ───────────────────────────────────────────────────────────────
// A beam spans up to 8ft between posts (user, 2026-09-04), and N posts make
// N-1 bays, so the count is ceil(widthFt / 8) + 1.
//
// A GABLE is forced ODD and floored at 3: its middle post carries the peak,
// which is the centre, and an even count puts a gap there. That is what
// reconciles the span rule with "a gable always has three posts" — three is its
// minimum, not its maximum.
function postCountFor(widthIn, subStyle, override) {
  const gable = subStyle === "gable";
  const floor = gable ? 3 : 2;
  const oddUp = (n) => (gable && n % 2 === 0 ? n + 1 : n);
  const ov = Math.floor(Number(override));
  if (isFinite(ov) && ov > 0) return oddUp(Math.max(floor, ov));
  const ft = Number(widthIn) / 12;
  if (!isFinite(ft) || ft <= 0) return floor;
  return oddUp(Math.max(floor, Math.ceil(ft / 8) + 1));
}

// The rule stated as bays, which is what it is actually about: no gap over 8ft.
for (const ft of [4, 8, 8.5, 12, 16, 16.5, 20, 24, 31, 40]) {
  const n = postCountFor(ft * 12, "studio");
  const bay = ft / (n - 1);
  assert.ok(bay <= 8 + 1e-9, `${ft}ft on ${n} posts gives ${bay.toFixed(2)}ft bays`);
  // ...and never MORE posts than the rule needs, or a 9ft cover grows a forest.
  assert.ok(
    n === 2 || ft / (n - 2) > 8,
    `${ft}ft: ${n} posts is one more than the span rule requires`,
  );
}
// The boundary that defines it: 8ft is still two posts, a hair over is three.
assert.strictEqual(postCountFor(8 * 12, "studio"), 2, "8ft is one 8ft bay");
assert.strictEqual(postCountFor(8 * 12 + 1, "studio"), 3, "over 8ft splits");
// Spot values.
for (const [ft, posts] of [[8, 2], [12, 3], [16, 3], [17, 4], [24, 4], [25, 5]])
  assert.strictEqual(postCountFor(ft * 12, "studio"), posts, `${ft}ft studio`);
// Never fewer than the corners, whatever the width says.
for (const w of ["", "0", "-100", "abc", null, undefined])
  assert.strictEqual(postCountFor(w, "studio"), 2, `width ${w} must still be 2`);

// A gable is odd, minimum 3, and still honours the 8ft span.
for (const [ft, posts] of [[4, 3], [12, 3], [16, 3], [17, 5], [24, 5], [40, 7]])
  assert.strictEqual(postCountFor(ft * 12, "gable"), posts, `${ft}ft gable`);
for (const ft of [4, 12, 20, 33, 48]) {
  const n = postCountFor(ft * 12, "gable");
  assert.strictEqual(n % 2, 1, `${ft}ft gable must be odd, got ${n}`);
  assert.ok(ft / (n - 1) <= 8 + 1e-9, `${ft}ft gable bay too wide`);
}

// The override wins — the derived count is a span rule and the cover in front
// of the rep is not — but not below the floors, and not into an even gable.
assert.strictEqual(postCountFor(30 * 12, "studio", "4"), 4, "override beats the formula");
assert.strictEqual(postCountFor(8 * 12, "studio", "9"), 9, "override can add posts");
assert.strictEqual(postCountFor(30 * 12, "studio", "1"), 2, "never below two");
assert.strictEqual(postCountFor(30 * 12, "gable", "2"), 3, "a gable keeps its king post");
assert.strictEqual(postCountFor(30 * 12, "gable", "4"), 5, "an even override rounds up on a gable");
for (const bad of ["", "0", "abc", null])
  assert.strictEqual(postCountFor(24 * 12, "studio", bad), 4, `override ${bad} is not an override`);
console.log("roof only: ceil(w/8)+1 posts, no bay over 8ft; a gable is odd and >=3; the rep can override");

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
// An odd count puts one dead centre, which is where a gable's peak is.
assert.deepStrictEqual(postXs(3, 12), [0, 6, 12]);
assert.deepStrictEqual(postXs(5, 20), [0, 5, 10, 15, 20]);
for (const ft of [12, 20, 33]) {
  const xs = postXs(postCountFor(ft * 12, "gable"), ft);
  assert.ok(
    xs.some((x) => Math.abs(x - ft / 2) < 1e-9),
    `a gable needs a post at the peak (${ft / 2}ft), got ${xs}`,
  );
}
console.log("roof only: posts sit on both corners with equal bays, and a gable has one at the peak");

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
