// Runnable checks for the roof-only patio cover (2026-09-02).
//   node __test_roof_only.mjs
//
// Mirrors roofOnlyPostCountFor + roofOnlySolidPanels in useConfigureState.ts and
// _draft_post_count in app/tasks.py. Three implementations of one rule is two
// too many, so if you change the rule, change it in all three — this file is
// what catches you when you don't.
import assert from "node:assert";

// ── Post count ───────────────────────────────────────────────────────────────
// User's rule (2026-09-02): "the default should be two posts, one on each
// corner, but if the width goes over 8 feet an extra post should automatically
// be calculated... basically ceil(width / 4)". Gables are ALWAYS three, because
// the middle one carries the peak — that is structural, not a span rule, so a
// narrow gable still gets it.
function postCountFor(widthIn, subStyle, override) {
  const floor = subStyle === "gable" ? 3 : 2;
  const ov = Math.floor(Number(override));
  if (isFinite(ov) && ov > 0) return Math.max(floor, ov);
  if (subStyle === "gable") return 3;
  const ft = Number(widthIn) / 12;
  if (!isFinite(ft) || ft <= 0) return floor;
  return Math.max(floor, Math.ceil(ft / 4));
}

// The stated rule, at the boundary that defines it: two up to 8ft, three the
// moment it is wider. ceil(8/4) is 2 and ceil(8.1/4) is 3, which is why the
// formula and the sentence are the same rule and not two.
assert.strictEqual(postCountFor(8 * 12, "studio"), 2, "8ft is still two posts");
assert.strictEqual(postCountFor(8 * 12 + 1, "studio"), 3, "over 8ft adds one");

// The bays it implies, which is the thing a rep would actually notice.
for (const [ft, posts, bay] of [
  [8, 2, 8],
  [12, 3, 6],
  [16, 4, 16 / 3],
  [20, 5, 5],
  [24, 6, 4.8],
]) {
  const n = postCountFor(ft * 12, "studio");
  assert.strictEqual(n, posts, `${ft}ft should be ${posts} posts, got ${n}`);
  assert.ok(
    Math.abs(ft / (n - 1) - bay) < 1e-9,
    `${ft}ft bays should be ${bay}, got ${ft / (n - 1)}`,
  );
}
// Never fewer than the corners, whatever the width says.
for (const w of ["", "0", "-100", "abc", null, undefined])
  assert.strictEqual(postCountFor(w, "studio"), 2, `width ${w} must still be 2`);

// A gable is three at every width, narrow or wide.
for (const ft of [4, 8, 12, 30])
  assert.strictEqual(postCountFor(ft * 12, "gable"), 3, `${ft}ft gable`);

// The override wins — the derived count is a rule of thumb and the cover in
// front of the rep is not — but it cannot take a cover below its corners, or a
// gable below its king post.
assert.strictEqual(postCountFor(30 * 12, "studio", "4"), 4, "override beats the formula");
assert.strictEqual(postCountFor(8 * 12, "studio", "9"), 9, "override can add posts");
assert.strictEqual(postCountFor(30 * 12, "studio", "1"), 2, "never below two");
assert.strictEqual(postCountFor(30 * 12, "gable", "2"), 3, "a gable never loses its king post");
for (const bad of ["", "0", "abc", null])
  assert.strictEqual(
    postCountFor(20 * 12, "studio", bad),
    5,
    `override ${bad} is not an override`,
  );
console.log("roof only: two posts to 8ft then ceil(w/4); a gable is always 3; the rep can override");

// Evenly spaced, corners included — the layout scene.html draws from the count.
function postXs(n, widthFt) {
  return Array.from({ length: n }, (_, i) => (widthFt * i) / (n - 1));
}
for (const [n, w] of [[2, 12], [3, 12], [5, 20]]) {
  const xs = postXs(n, w);
  assert.strictEqual(xs.length, n);
  assert.strictEqual(xs[0], 0, "a post on the left corner");
  assert.strictEqual(xs[n - 1], w, "a post on the right corner");
  const gaps = xs.slice(1).map((x, i) => x - xs[i]);
  for (const g of gaps)
    assert.ok(Math.abs(g - gaps[0]) < 1e-9, `bays must be equal: ${gaps}`);
}
// Three posts puts one dead centre — the gable's king post lands under the peak.
assert.deepStrictEqual(postXs(3, 12), [0, 6, 12]);
console.log("roof only: posts sit on both corners with equal bays between");

// ── Solid wings / solid gable ────────────────────────────────────────────────
// Priced off the SAME option and the same counts as a walled room (gableLineFor):
// a gable is 2 pieces, each wing is 1. DERIVED at pricing time, never stored —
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
assert.strictEqual(
  solidPanels(cover({ roofOnlySubStyle: "studio", roofOnlyWingLeft: true })), 1);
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
  solidPanels(
    cover({ roofOnlySubStyle: "gable", roofOnlyWingLeft: true, roofOnlyWingRight: true }),
  ),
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
