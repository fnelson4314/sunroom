// Runnable check for the 36in door rule + handrail quantity. Mirrors
// distributeUnitWidths / handrailLinFt in useConfigureState.ts — if you change
// the rule there, change it here.
//   node tests/units.test.mjs
import assert from "node:assert";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);
const DOOR_UNIT_IN = 36, MAX_UNIT_IN = 48;
const ceilFt = (n) => (!n || n <= 0 ? 0 : Math.ceil(n / 12));

function distribute(totalIn, isDoor) {
  const n = isDoor.length;
  if (n === 0 || totalIn <= 0) return [];
  const doors = isDoor.filter(Boolean).length, others = n - doors;
  const remaining = totalIn - doors * DOOR_UNIT_IN;
  if (others > 0 && remaining <= 0)
    return Array(n).fill(Math.round((totalIn / n) * 10) / 10);
  if (others === 0) return Array(n).fill(Math.round((totalIn / n) * 10) / 10);
  const each = remaining / others;
  return isDoor.map((d) => (d ? DOOR_UNIT_IN : Math.round(each * 10) / 10));
}

// Doors are always exactly 36in; the rest share what's left and the wall is filled.
for (const [total, flags] of [[144,[0,1,0]], [240,[0,0,1,0,0]], [180,[1,0,0]]]) {
  const w = distribute(total, flags.map(Boolean));
  flags.forEach((f, i) => { if (f) assert.strictEqual(w[i], DOOR_UNIT_IN, `door must be 36in: ${w}`); });
  assert.ok(Math.abs(w.reduce((a,b)=>a+b,0) - total) < 0.5, `must fill the wall: ${w} vs ${total}`);
}
// No doors -> untouched even split, each within the 48in max after auto-divide.
const plain = distribute(144, [false, false, false]);
assert.deepStrictEqual(plain, [48, 48, 48]);
// All doors -> share the wall (never leave a gap).
assert.deepStrictEqual(distribute(96, [true]), [96]);
console.log("unit widths: doors fixed at 36in, others absorb, wall always filled");

// railOnWall: THE per-wall rail rule. The price, the 2D wall drawing and
// scene.html all go through it, so unselecting a wall cannot drop the cost while
// the rail stays drawn. A MISSING walls key is an old draft (= every wall); an
// EMPTY list is the rep unselecting them all (= none).
const railOnWall = (rail, wallId) =>
  !!rail?.enabled &&
  (!Array.isArray(rail.walls) || rail.walls.includes(wallId));

assert.ok(railOnWall({ enabled: true, walls: ["A", "C"] }, "A"));
assert.ok(!railOnWall({ enabled: true, walls: ["A", "C"] }, "B"), "unselected wall must not draw");
assert.ok(!railOnWall({ enabled: true, walls: [] }, "A"), "all unselected -> none drawn");
assert.ok(railOnWall({ enabled: true }, "A"), "old draft with no list -> every wall");
assert.ok(!railOnWall({ enabled: false, walls: ["A"] }, "A"));
console.log("rail per wall: drawing follows the same list the price does");

// Handrail: only selected walls, minus a 36in door leaf per door, ceiled per wall.
function handrailLinFt(walls, on) {
  return walls.filter((w) => railOnWall({ enabled: true, walls: on }, w.id)).reduce((s, w) => {
    const doors = w.unitTypes.filter((t) => t === "door").length;
    return s + ceilFt(Math.max(0, w.widthIn - doors * DOOR_UNIT_IN));
  }, 0);
}
const walls = [
  { id: "A", widthIn: 120, unitTypes: ["screen", "door"] },   // 120-36=84 -> 7ft
  { id: "B", widthIn: 240, unitTypes: ["screen", "screen"] }, // 240      -> 20ft
  { id: "C", widthIn: 96,  unitTypes: ["door"] },             // 96-36=60 -> 5ft
];
assert.strictEqual(handrailLinFt(walls, ["A", "B", "C"]), 32);
assert.strictEqual(handrailLinFt(walls, ["B"]), 20, "unselected walls must not be charged");
assert.strictEqual(handrailLinFt(walls, []), 0, "no walls selected -> no charge");
console.log("handrail lin ft: per-wall selection honoured, 36in removed per door");

// ── The unit COUNT has to account for doors (user 2026-08-31) ───────────────
// A door is a fixed 36in leaf, so it neither obeys nor consumes the 48in panel
// rule: only what is LEFT of the wall gets divided. Counting units as
// ceil(width / 48) before knowing about doors made a 96in wall with one door
// come out as [36, 60] - two units, one of them a foot over the maximum.
function unitCountFor(totalIn, doors, override) {
  const asked = Math.floor(Number(override));
  if (Number.isFinite(asked) && asked > 0) return Math.max(asked, doors, 1);
  const remaining = totalIn - doors * DOOR_UNIT_IN;
  if (remaining <= 0) return Math.max(1, doors);
  return doors + Math.max(1, Math.ceil(remaining / MAX_UNIT_IN));
}

function relayout(totalIn, types, override) {
  const doors = types.filter((t) => t === "door").length;
  const count = unitCountFor(totalIn, doors, override);
  const slots = Array.from({ length: count }, () => null);
  const n = types.length;
  types.forEach((t, oldIndex) => {
    if (t !== "door") return;
    const target = n > 1
      ? Math.min(count - 1, Math.max(0, Math.round((oldIndex * (count - 1)) / (n - 1))))
      : 0;
    for (let step = 0; step < count; step++) {
      const cands = step === 0 ? [target] : [target + step, target - step];
      const free = cands.find((i) => i >= 0 && i < count && slots[i] === null);
      if (free !== undefined) { slots[free] = "door"; return; }
    }
  });
  const out = slots.map((t) => t ?? "screen");
  return { types: out, widths: distribute(totalIn, out.map((t) => t === "door")) };
}

// THE reported case: 8ft wall, two units, one turned into a door.
{
  const { types, widths } = relayout(96, ["door", "screen"]);
  assert.deepStrictEqual(types, ["door", "screen", "screen"], "96in + door => 3 units");
  assert.deepStrictEqual(widths, [36, 30, 30], `expected [36,30,30], got ${widths}`);
}

// A door on the RIGHT stays on the right when the wall grows a unit. Appending
// new panels at the end used to push it into the middle - the rep placed the
// door where the doorway is and the app moved it (user 2026-08-31).
{
  const { types, widths } = relayout(96, ["screen", "door"]);
  assert.deepStrictEqual(types, ["screen", "screen", "door"], `right door must stay right: ${types}`);
  assert.deepStrictEqual(widths, [30, 30, 36]);
}

// ...and a door on the LEFT stays on the left.
{
  const { types } = relayout(96, ["door", "screen"]);
  assert.deepStrictEqual(types, ["door", "screen", "screen"], `left door must stay left: ${types}`);
}

// A door in the middle of three stays around the middle when a fourth is added.
{
  const { types } = relayout(160, ["screen", "door", "screen"]);
  assert.strictEqual(types.filter((t) => t === "door").length, 1);
  const at = types.indexOf("door");
  assert.ok(at > 0 && at < types.length - 1, `middle door should not go to an edge: ${types}`);
}

// Two doors both survive even when they scale onto the same slot.
{
  const { types } = relayout(200, ["door", "door", "screen"]);
  assert.strictEqual(types.filter((t) => t === "door").length, 2, `both doors kept: ${types}`);
}

// No door: unchanged behaviour, still ceil(width / 48).
{
  const { types, widths } = relayout(96, ["screen", "screen"]);
  assert.deepStrictEqual(types, ["screen", "screen"]);
  assert.deepStrictEqual(widths, [48, 48]);
}

// Every layout obeys BOTH rules across a sweep: doors exactly 36, panels <= 48,
// and the widths always add up to the wall.
for (let total = 40; total <= 400; total += 7) {
  for (const doors of [0, 1, 2]) {
    const seed = [...Array(doors).fill("door"), "screen"];
    const { types, widths } = relayout(total, seed);
    const sum = widths.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - total) < 0.5, `must fill ${total}: ${widths}`);
    types.forEach((t, i) => {
      if (t === "door" && total > doors * DOOR_UNIT_IN) {
        assert.strictEqual(widths[i], DOOR_UNIT_IN, `door 36in at ${total}: ${widths}`);
      }
      if (t === "screen") {
        assert.ok(widths[i] <= MAX_UNIT_IN + 0.05,
          `panel over 48in at total=${total} doors=${doors}: ${widths}`);
      }
    });
  }
}

// A door wider than the wall still produces something usable, never a negative.
{
  const { widths } = relayout(30, ["door"]);
  assert.ok(widths.every((x) => x > 0), `no negative widths: ${widths}`);
}

// relayoutGlassWidths: removing the LAST fixed-width door must re-share the wall.
// entry/storm take a 36in leaf; switching that unit back to sliding used to leave
// it stuck at 36in because the "no fixed doors" early return skipped the relayout.
const isFixedWidthDoor = (pt, ds) =>
  String(pt).includes("door") && (ds === "entry" || ds === "storm");
const flagsOf = (w) => w.panelTypes.map((pt, i) => isFixedWidthDoor(pt, w.unitDoorStyles[i]));
const relayoutGlass = (w, prev) => {
  const total = parseFloat(w.widthIn) || 0;
  const flags = flagsOf(w);
  if (!flags.some(Boolean) && !(prev && flagsOf(prev).some(Boolean))) return w.unitWidths;
  return distribute(total, flags);
};
const doorWall = (styles) => ({
  widthIn: "144",
  panelTypes: ["door", "fixed_glass", "fixed_glass"],
  unitDoorStyles: styles,
  unitWidths: [48, 48, 48],
});
const withEntry = { ...doorWall(["entry", "sliding", "sliding"]), unitWidths: relayoutGlass(doorWall(["entry", "sliding", "sliding"]), doorWall(["sliding", "sliding", "sliding"])) };
assert.deepStrictEqual(withEntry.unitWidths, [36, 54, 54], "entry door takes 36in");
const backToSliding = relayoutGlass(doorWall(["sliding", "sliding", "sliding"]), withEntry);
assert.deepStrictEqual(backToSliding, [48, 48, 48], "sliding must go back to auto width");
// A plain resize (no prev) still leaves hand-tuned widths alone.
assert.deepStrictEqual(relayoutGlass({ ...doorWall(["sliding", "sliding", "sliding"]), unitWidths: [60, 42, 42] }), [60, 42, 42]);
console.log("door widths: removing the last fixed-width door re-shares the wall");

// ── The rep may pick the panel count themselves (user, 2026-09-17) ───────────
// Auto is ceil(remaining / 48in) and is right nearly always, but how a porch is
// divided is also a LOOK. The override is the same shape as the patio cover's
// post count: a number that wins, with floors, and EMPTY means auto.
{
  // Auto is untouched by every value that is not a positive number, so a
  // half-typed or cleared box can never silently restructure the wall.
  for (const empty of ["", null, undefined, "abc", "0", "-3", 0, NaN]) {
    assert.strictEqual(
      unitCountFor(144, 0, empty),
      unitCountFor(144, 0),
      `"${empty}" must fall back to auto`,
    );
  }

  // The whole point: FEWER panels than the 48in rule wants, and MORE.
  assert.strictEqual(unitCountFor(144, 0), 3, "144in auto is 3 panels");
  assert.strictEqual(unitCountFor(144, 0, "2"), 2, "the rep may ask for 2");
  assert.strictEqual(unitCountFor(144, 0, "6"), 6, "...or for 6");

  // A door IS a unit, so the count can never drop below the doors already on
  // the wall — that would delete one the rep placed.
  assert.strictEqual(unitCountFor(144, 2, "1"), 2, "never fewer units than doors");
  assert.strictEqual(unitCountFor(144, 0, "1"), 1, "...and never zero");

  // An override still goes through the SAME relayout, so doors keep their fixed
  // 36in leaf and their position along the wall. Choosing how the glass is
  // divided is not opting out of the door rules.
  const { types, widths } = relayout(240, ["door", "screen", "screen"], "5");
  assert.strictEqual(types.length, 5, `override must set the count: ${types}`);
  assert.strictEqual(types[0], "door", `an edge door stays on its edge: ${types}`);
  assert.strictEqual(widths[0], DOOR_UNIT_IN, `the door stays 36in: ${widths}`);
  assert.ok(
    Math.abs(widths.reduce((a, b) => a + b, 0) - 240) < 0.5,
    `the wall is still filled: ${widths}`,
  );

  // Asking for FEWER than the rule wants really does produce over-wide panels.
  // That is allowed and is what the builder's notice is for -- if this ever
  // stops being true the notice is dead code lying to the rep.
  const wide = relayout(240, ["screen"], "2").widths;
  assert.ok(
    wide.some((w) => w > MAX_UNIT_IN),
    `2 panels across 240in must exceed the ${MAX_UNIT_IN}in max: ${wide}`,
  );
}
console.log("panel count: auto by default, the rep's number wins, doors still fixed");

// The mirror above can drift from the real hook, and the way it drifts is a NEW
// caller that forgets to pass the override -- silently putting that path back on
// auto while the rep's number sits in the state doing nothing. Structural, over
// the real source: every relayout/recalc call must hand the count through.
{
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
  const CALL = /(?:relayoutScreenUnits|recalcScreenUnits)\(([\s\S]*?)\);/g;
  const calls = [...src.matchAll(CALL)]
    // Skip the declarations themselves - only a call has no type annotations.
    .filter((m) => m[1].trim() && !m[1].includes(": "));
  assert.ok(calls.length >= 3, `expected the known call sites, found ${calls.length}`);
  for (const m of calls) {
    assert.ok(
      m[1].split(",").length >= 3,
      `a layout call must pass the panel-count override: ${m[0].replace(/\s+/g, " ")}`,
    );
  }
  assert.ok(
    /export function unitCountFor\(\s*totalIn: number,\s*doors: number,\s*override/.test(src),
    "unitCountFor must still take the override",
  );
  console.log(`panel count: all ${calls.length} layout call sites pass the override`);
}
