// Runnable checks for the three fixes of 2026-08-24. Mirrors the rules in
// components/camera/InstructionBanner.tsx (wallLetters) and
// hooks/useConfigureState.ts (gableLineFor / lineItemDims) — if you change a
// rule there, change it here.
//   node __test_pricing_labels.mjs
import assert from "node:assert";

// ── 1. Camera wall letters ───────────────────────────────────────────────────
// A = left side wall, B = FRONT wall (parallel to the house), C = right side.
// The combo says which corner you're standing at, so left/right (where the wall
// is in the PHOTO) and side/front (what the wall IS) are different questions.
const wallLetters = (combo) =>
  combo === "AB"
    ? { left: "A", right: "B", side: "A", front: "B" }
    : { left: "B", right: "C", side: "C", front: "B" };

// B is the wall parallel to the house in BOTH combos. This is the bug: BC used
// to call B the side wall.
for (const combo of ["AB", "BC"]) {
  assert.strictEqual(
    wallLetters(combo).front,
    "B",
    `${combo}: B must be the FRONT wall (parallel to the house)`,
  );
}
assert.strictEqual(wallLetters("BC").side, "C", "BC: C runs back to the house");
assert.strictEqual(wallLetters("AB").side, "A", "AB: A runs back to the house");
// Point labels are positional and must NOT change — point 1 is the far top-left.
assert.deepStrictEqual(wallLetters("AB"), {
  left: "A",
  right: "B",
  side: "A",
  front: "B",
});
assert.deepStrictEqual(wallLetters("BC"), {
  left: "B",
  right: "C",
  side: "C",
  front: "B",
});
console.log("camera: B is the parallel/front wall in both combos; A/C run back");

// ── 1b. A 3-wall capture has NO combo ────────────────────────────────────────
// app/camera.tsx getPointLabels + the picker in camera.tsx / Step1Setup, both
// now 2-wall only. server.js forces combo="ABC" on a `threeWall` payload and
// never reads `wallCombo`, so on three walls the question had no consequence:
// all three walls are drawn either way (user, 2026-09-02). It used to survive
// as guidance, tagging one ground flag as the near one.
//
// Labels are short because reps know the terms — a point is named by the corner
// it IS. "Top A" is the house-side top of wall A, "Bottom AB" the ground corner
// where A meets B. That naming is what replaced the near/far tag: the letters
// identify a flag from anywhere the rep is standing, which is more than "near"
// ever did.
//
// The tap ORDER is the thing that must never move. solveCameraThreeWall maps
// each index to a fixed world point ([Wb,0,D] for the right flag, [0,0,D] for
// the left), so reordering taps to suit a viewpoint would mirror the whole
// footprint while every reprojection still looked fine.
const threeWallLabels = (combo) => {
  void combo; // takes it, ignores it — that IS the invariant
  return ["Top A", "Top C", "Bottom C", "Bottom A", "Bottom BC", "Bottom AB"];
};

for (const combo of ["AB", "BC", null]) {
  const l = threeWallLabels(combo);
  assert.strictEqual(l.length, 6, `${combo}: a 3-wall capture is always 6 points`);
  // Index 4 is ALWAYS the right/B-C flag and index 5 ALWAYS the left/A-B one.
  assert.strictEqual(l[4], "Bottom BC", `${combo}: pt5 slot`);
  assert.strictEqual(l[5], "Bottom AB", `${combo}: pt6 slot`);
  // Every point names its wall(s). The letters ARE the instruction now, so a
  // future trim must not reach them.
  for (const t of l)
    assert.ok(/(A|B|C)$|^(Top|Bottom) (left|right)$/.test(t), `${combo}: "${t}" names no wall`);
}
// Nothing about the combo may reach these labels — not one of the six.
assert.deepStrictEqual(
  threeWallLabels("AB"), threeWallLabels("BC"),
  "a 3-wall capture must read identically from either corner",
);
console.log("3-wall: no combo — labels name the walls and never vary by viewpoint");

// ── 2. Gable/wing pricing is DERIVED from the wall's own config ──────────────
const OPTS = {
  g1: { name: "Gable or Wing Glass Comfort G1 (8ft max)", unit_price: 3065 },
  uni: {
    name: "Gable or Wing Glass Uninsulated Single Pane (8ft max)",
    unit_price: 2538,
  },
  solid: { name: "Solid Wing Panel (per wall)", unit_price: 970 },
};
function gableLineFor(wallId, config, priceGlass) {
  if (!config) return null;
  if (config.glassType === "solid")
    return { option: OPTS.solid, qty: wallId === "B" ? 2 : 1 };
  if (!priceGlass) return null;
  const option = config.glassType === "g1" ? OPTS.g1 : OPTS.uni;
  return { option, qty: config.count };
}

// The reported bug: setWallUnits raises gableGlass.count with the unit count.
// Pricing must follow it with no separate write, because there is no longer a
// second copy to forget. Real case from the draft scan: 9f8f730c, wall B, 4
// panes charged as 1 (undercharged $7,614).
let wall = { id: "B", units: 1, gableGlass: { glassType: "uninsulated", count: 1 } };
assert.strictEqual(gableLineFor(wall.id, wall.gableGlass, true).qty, 1);
wall = { ...wall, units: 4, gableGlass: { ...wall.gableGlass, count: 4 } };
const line = gableLineFor(wall.id, wall.gableGlass, true);
assert.strictEqual(line.qty, 4, "pane count must follow the unit count");
assert.strictEqual(line.option.unit_price * line.qty, 10152);

// No gable configured -> no charge (the ghost-gable direction).
assert.strictEqual(gableLineFor("B", null, true), null);
// Screen rooms: mesh gable is not glass and has no catalog line; solid still is.
assert.strictEqual(
  gableLineFor("B", { glassType: "uninsulated", count: 3 }, false),
  null,
);
assert.strictEqual(gableLineFor("B", { glassType: "solid", count: 3 }, false).qty, 2);
assert.strictEqual(gableLineFor("C", { glassType: "solid", count: 3 }, false).qty, 1);
console.log("gable: qty derived from gableGlass; solid B=2/wing=1; screen glass free");

// ── 3. Line-item dimension inputs survive a remount ──────────────────────────
// The row is unmounted every time the rep leaves the step, so the raw W/L must
// live in configure state. The derived quantity cannot be inverted back into
// them, which is why storing only the quantity lost the numbers.
const sqFtQty = (w, l) =>
  Math.ceil((parseFloat(w) || 0) / 12) * Math.ceil((parseFloat(l) || 0) / 12);
const dims = ["30", "40"];
assert.strictEqual(sqFtQty(...dims), 12);
// 12 sq ft is also 3x4, 2x6, 1x12 — the inputs are NOT recoverable from it.
const inversions = [
  ["36", "48"],
  ["24", "72"],
  ["12", "144"],
].filter((d) => sqFtQty(...d) === 12);
assert.ok(
  inversions.length > 1,
  "quantity must be many-to-one, so raw dims have to be stored",
);
console.log("line items: raw sq_ft/lin_ft inputs must be stored, not derived");


// ── 4. Bead Board / Soffit / Vinyl Siding is DERIVED, not typed ──────────────
// Mirrors sidingSqFt in hooks/useConfigureState.ts (user rule, 2026-09-01):
//   kneewall / transom  unit width x that section's height, PER UNIT
//   gable / wing        wall width x (mount height - wall height) x 2/3
// Only vinyl/hardieboard are clad; a "panel" solid is the system's own panel.
const ceilFt = (v) => (parseFloat(v) > 0 ? Math.ceil(parseFloat(v) / 12) : 0);
function sidingSqFt(state) {
  const clad = (m) => m === "vinyl" || m === "hardieboard";
  const area = (w, h) => ceilFt(w) * ceilFt(h);
  const mountIn = parseFloat(state.mountHeight) || 0;
  let sqft = 0;
  for (const wall of state.walls) {
    const wallWIn = parseFloat(wall.widthIn) || 0;
    const wallHIn = parseFloat(wall.heightIn) || 0;
    const raw =
      wall.unitWidths.length === wall.units
        ? wall.unitWidths.map((w) => parseFloat(w) || 0)
        : [];
    const rawSum = raw.reduce((a, b) => a + b, 0);
    const widths =
      rawSum > 0
        ? raw.map((w) => (w * wallWIn) / rawSum)
        : Array.from({ length: wall.units }, () => wallWIn / wall.units);
    wall.unitMaterials.forEach((mat, i) => {
      if (clad(state.solidStyles.kneewall) && mat.kneewall === "solid")
        sqft += area(
          widths[i],
          wall.unitKneewallHeights[i] || state.defaultKneewallHeightIn,
        );
      if (clad(state.solidStyles.transom) && mat.transom === "solid")
        sqft += area(
          widths[i],
          wall.unitTransomHeights[i] || state.defaultTransomHeightIn,
        );
    });
    if (
      wall.gableGlass?.glassType === "solid" &&
      clad(state.solidStyles.wing) &&
      mountIn > wallHIn
    )
      sqft += area(wallWIn, mountIn - wallHIn) * (2 / 3);
  }
  return Math.round(sqft * 100) / 100;
}

const kOnly = { transom: "glass", kneewall: "solid" };
const both = { transom: "solid", kneewall: "solid" };
const glass = { transom: "glass", kneewall: "glass" };
const baseState = {
  mountHeight: "132", // 11 ft
  defaultKneewallHeightIn: "24",
  defaultTransomHeightIn: "12",
  solidStyles: { kneewall: "vinyl", transom: "vinyl", wing: "vinyl" },
  walls: [
    {
      id: "B",
      widthIn: "144",
      heightIn: "96",
      units: 2,
      unitWidths: [],
      unitMaterials: [kOnly, glass],
      unitKneewallHeights: ["", ""],
      unitTransomHeights: ["", ""],
      gableGlass: null,
    },
  ],
};

// One solid kneewall on a 2-unit 12ft wall: 6ft x 24in(=2ft) = 12 sq ft.
assert.strictEqual(sidingSqFt(baseState), 12);

// The unclad "panel" style is the system's own panel — no siding at all.
assert.strictEqual(
  sidingSqFt({
    ...baseState,
    solidStyles: { kneewall: "panel", transom: "panel", wing: "panel" },
  }),
  0,
);
// Glass sections are never clad either.
assert.strictEqual(
  sidingSqFt({
    ...baseState,
    walls: [{ ...baseState.walls[0], unitMaterials: [glass, glass] }],
  }),
  0,
);

// Per UNIT and per SECTION: both units clad, kneewall (6x2) + transom (6x1).
assert.strictEqual(
  sidingSqFt({
    ...baseState,
    walls: [{ ...baseState.walls[0], unitMaterials: [both, both] }],
  }),
  (12 + 6) * 2,
);

// Width overrides are followed, not the even split: a 96/48 split makes the
// solid-kneewall unit 8ft wide, so 8 x 2 = 16.
assert.strictEqual(
  sidingSqFt({
    ...baseState,
    walls: [{ ...baseState.walls[0], unitWidths: ["96", "48"] }],
  }),
  16,
);

// A solid wing: 12ft wide x (132-96 = 36in = 3ft) x 2/3 = 24, on top of the 12.
assert.strictEqual(
  sidingSqFt({
    ...baseState,
    walls: [
      {
        ...baseState.walls[0],
        gableGlass: { glassType: "solid", solidStyle: "vinyl", count: 2 },
      },
    ],
  }),
  12 + 24,
);
// Glass gable, or a mount height that isn't above the wall, charges nothing.
assert.strictEqual(
  sidingSqFt({
    ...baseState,
    walls: [
      {
        ...baseState.walls[0],
        gableGlass: { glassType: "g1", solidStyle: "vinyl", count: 2 },
      },
    ],
  }),
  12,
);
console.log("siding: derived per unit + per wing from vinyl/hardieboard solids");
