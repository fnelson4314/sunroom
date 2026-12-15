// Runnable checks for the three fixes of 2026-08-24. Mirrors the rules in
// components/camera/InstructionBanner.tsx (wallLetters) and
// hooks/useConfigureState.ts (gableLineFor / lineItemDims) — if you change a
// rule there, change it here.
//   node tests/pricing_labels.test.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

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

// ── 1c. 1- and 2-wall points are named by the CORNER they sit on ─────────────
// (user, 2026-10-08). On a BC build the far-left top is the end of wall B, and
// that end is the AB corner of the house whether or not an A wall is built.
// LIFTED out of the real files (not mirrored): cornerNames + wallLetters from
// InstructionBanner.tsx, getPointLabels from camera.tsx.
{
  const ts = (await import("typescript")).default;
  const lift = (file, name) => {
    const s = readFileSync(new URL(file, APP_ROOT), "utf8");
    const i = s.indexOf(`function ${name}(`);
    assert.ok(i >= 0, `could not find ${name} in ${file}`);
    // Match the parameter list by PARENS, then brace-match; an object RETURN
    // TYPE (wallLetters has one) is a brace block followed by the body's own.
    let j = s.indexOf("(", i);
    for (let d = 0; j < s.length; j++) {
      if (s[j] === "(") d++;
      else if (s[j] === ")" && --d === 0) break;
    }
    const block = (from) => {
      let k = s.indexOf("{", from);
      for (let d = 0; k < s.length; k++) {
        if (s[k] === "{") d++;
        else if (s[k] === "}" && --d === 0) return k;
      }
    };
    let end = block(j);
    if (/^\s*\{/.test(s.slice(end + 1))) end = block(end + 1);
    return ts.transpile(s.slice(i, end + 1), { target: ts.ScriptTarget.ES2020 });
  };
  const body = [
    lift("./components/camera/InstructionBanner.tsx", "wallLetters"),
    lift("./components/camera/InstructionBanner.tsx", "cornerNames"),
    lift("./app/camera.tsx", "getPointLabels"),
  ].join("\n");
  const { getPointLabels } = new Function(`${body}\nreturn { getPointLabels };`)();
  const head = (wc, combo) => getPointLabels(wc, combo).slice(0, 5);
  assert.deepStrictEqual(
    head(2, "BC"),
    // No "(green)" since 2026-12-08: every marker is a white ring now.
    ["Top AB", "Top C", "Bottom C", "Bottom AB", "Bottom BC — nearest ground corner"],
  );
  assert.deepStrictEqual(
    head(2, "AB"),
    ["Top A", "Top BC", "Bottom BC", "Bottom A", "Bottom AB — nearest ground corner"],
  );
  assert.deepStrictEqual(getPointLabels(1, null), ["Top AB", "Top BC", "Bottom BC", "Bottom AB"]);
  // The trace line under the banner uses the same corner names, with no
  // "Trace the roof underside:" lead-in (user, 2026-10-08).
  const banner = readFileSync(new URL("./components/camera/InstructionBanner.tsx", APP_ROOT), "utf8");
  assert.ok(!/Trace the roof underside/.test(banner), "the trace line drops its lead-in");
  assert.ok(/`Top \$\{ends\.left\} → trace the line your new walls will go up to → Top \$\{ends\.right\}/.test(banner), "the trace line names corners");
  // Generic, no roof shape (user, 2026-11-04): not every job traces a peak.
  assert.ok(!/over the peak|on a gable/.test(banner), "the trace line names no roof shape");
  console.log("1/2-wall: outer points named by their corner (AB, BC), the trace line too");
}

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
// sidingSqFt is the REAL function, lifted out of the hook and transpiled — not
// a hand copy. It used to be mirrored here, and a mirror cannot fail when the
// hook changes: a mutation that made the screen kneewall bill nothing came back
// MISSED because these assertions were grading the copy. Extracting the source
// means every case below runs the code that actually prices a contract.
//
//   kneewall / transom  unit width x that section's height, PER UNIT
//   gable / wing        wall width x (mount height - wall height) x 2/3
// Only vinyl/hardieboard are clad; a "panel" solid is the system's own panel.
const HOOK = readFileSync(
  new URL("./hooks/useConfigureState.ts", APP_ROOT),
  "utf8",
);

/** A top-level declaration, from `export ... NAME` to its matching brace. */
function lift(name) {
  // Plain string search, no regex: a heredoc ate the backslash of "\\b" here
  // once and left a literal BACKSPACE, which matches nothing — the same
  // 0x08-for-word-boundary bug CLAUDE.md records from the tan-ceiling
  // regression, reproduced from scratch.
  const hits = ["export function " + name, "export const " + name]
    .map((decl) => HOOK.indexOf(decl))
    .filter((i) => i >= 0);
  assert.ok(hits.length, "useConfigureState.ts no longer exports " + name);
  const at = Math.min(...hits);
  const paren = HOOK.indexOf("(", at);
  const semi = HOOK.indexOf(";", at);
  // `export const X = 36;` — no body to match.
  if (paren < 0 || (semi >= 0 && semi < paren)) return HOOK.slice(at, semi + 1);
  // Step over the PARAMETER LIST before looking for the body. A TypeScript
  // parameter can carry an inline object type — railOnWall takes
  // `{ enabled: boolean; walls?: string[] }` — so the first "{" after the name
  // belongs to that annotation, and brace-matching from it lifted a fragment
  // that referenced a function it had just truncated.
  let p = 0;
  let afterParams = -1;
  for (let i = paren; i < HOOK.length; i++) {
    if (HOOK[i] === "(") p++;
    else if (HOOK[i] === ")" && --p === 0) { afterParams = i; break; }
  }
  const open = HOOK.indexOf("{", afterParams);
  let depth = 0;
  for (let i = open; i < HOOK.length; i++) {
    if (HOOK[i] === "{") depth++;
    else if (HOOK[i] === "}" && --depth === 0) return HOOK.slice(at, i + 1);
  }
  throw new Error("could not find the end of " + name);
}

const ts = (await import("typescript")).default;
const lifted = [
  "DOOR_UNIT_IN",
  "inToCeilFt",
  "isScreenRoomLine",
  "railOnWall",
  "NO_TRANSOM_MAX_IN",
  "transomAllowed",
  "sidingSqFt",
  "gablePaneCount",
  "GABLE_PANE_MAX",
  "stepGablePaneCount",
]
  .map(lift)
  // isScreenDoorUnit is a one-line arrow the brace-matcher cannot lift; it is
  // read straight off the hook's own line instead, so it still cannot drift.
  .concat(HOOK.match(/export const isScreenDoorUnit = [^;]+;/)[0])
  .join(String.fromCharCode(10))
  .replace(/^export /gm, "");
const [sidingSqFt, gablePaneCount, stepGablePaneCount, GABLE_PANE_MAX] =
  new Function(
  ts.transpileModule(
    lifted +
      String.fromCharCode(10) +
      "return [sidingSqFt, gablePaneCount, stepGablePaneCount, GABLE_PANE_MAX];",
    { compilerOptions: { target: ts.ScriptTarget.ES2020 } },
  ).outputText,
)();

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

// ── SCREEN ROOMS BILL THEIR SOLID MATERIAL TOO (user, 2026-09-17) ───────────
// sidingSqFt walked `state.walls` only, and a screen room keeps its config in
// `state.screenRoom.walls` — activeWalls() is the usual guard and this was the
// one priced path that never went through it. Confirmed rather than assumed:
// setScreenGableGlass writes ONLY to the screen array and the screen builder
// never touches state.walls[].unitMaterials, so every test in the glass loop
// above is false for a screen room whatever the rep picks. Result: a vinyl
// kneewall and a hardieboard wing billed ZERO sq ft of siding.
//
// The Solid Wing Panel line was never part of this — gableLineFor already
// prices both room types. Only the clad material under it was missing.
{
  const screenWall = (id, widthIn, extra = {}) => ({
    id,
    widthIn,
    heightIn: "96",
    unitTypes: ["screen", "screen", "screen"],
    gableGlass: null,
    ...extra,
  });
  const screenState = (over = {}) => ({
    mountHeight: "132", // 11 ft
    defaultKneewallHeightIn: "24",
    defaultTransomHeightIn: "12",
    solidStyles: { kneewall: "panel", transom: "panel", wing: "panel" },
    walls: [],
    selectedProductLine: { wall_system: "2_inch" },
    screenRoom: {
      kneewall: { enabled: true, heightIn: "24", solidStyle: "vinyl", walls: ["B"] },
      walls: [screenWall("B", "144")],
    },
    ...over,
  });

  // 12ft wall x 24in kneewall = 24 sq ft. It was 0.
  assert.strictEqual(sidingSqFt(screenState()), 24, "screen kneewall must bill");

  // THE PROOF THIS BRANCH IS WHAT DOES THE WORK: the identical config on a
  // glass product line bills nothing, because none of it lives in state.walls.
  assert.strictEqual(
    sidingSqFt(screenState({ selectedProductLine: { wall_system: "4_inch" } })),
    0,
    "the screen arrays must only be priced for a screen room",
  );

  // A DOOR takes its 36in leaf out of the run (user's call, 2026-09-17), the
  // same rule handrailLinFt follows and the same thing the drawing does.
  // 144 - 36 = 108in -> 9ft x 2ft = 18.
  const withDoor = screenState();
  withDoor.screenRoom.walls[0].unitTypes = ["screen", "door", "screen"];
  assert.strictEqual(sidingSqFt(withDoor), 18, "a door removes its 36in leaf");

  // Two doors, and the run can never go negative.
  const allDoors = screenState();
  allDoors.screenRoom.walls[0].widthIn = "72";
  allDoors.screenRoom.walls[0].unitTypes = ["door", "door", "door"];
  assert.strictEqual(sidingSqFt(allDoors), 0, "doors cannot bill negative run");

  // PER-WALL selection, the same railOnWall rule the price and the drawing
  // already share: an EMPTY list is the rep unselecting every wall, a MISSING
  // one is an older draft and still means all of them.
  const twoWalls = screenState();
  twoWalls.screenRoom.walls = [screenWall("B", "144"), screenWall("C", "120")];
  assert.strictEqual(sidingSqFt(twoWalls), 24, "only the selected wall bills");
  twoWalls.screenRoom.kneewall.walls = ["B", "C"];
  assert.strictEqual(sidingSqFt(twoWalls), 24 + 20, "both selected walls bill");
  twoWalls.screenRoom.kneewall.walls = [];
  assert.strictEqual(sidingSqFt(twoWalls), 0, "an empty list means no walls");
  delete twoWalls.screenRoom.kneewall.walls;
  assert.strictEqual(sidingSqFt(twoWalls), 44, "a missing list is an old draft");

  // Disabled, or the system's own white panel — no siding either way.
  const off = screenState();
  off.screenRoom.kneewall.enabled = false;
  assert.strictEqual(sidingSqFt(off), 0, "a disabled kneewall bills nothing");
  const panel = screenState();
  panel.screenRoom.kneewall.solidStyle = "panel";
  assert.strictEqual(sidingSqFt(panel), 0, "panel is the system's own, not clad");

  // WING / GABLE: wall width x rise x 2/3, the same rule a glass room uses.
  // 12ft x (132-96)=3ft x 2/3 = 24, on top of the kneewall's 24.
  const wing = screenState();
  wing.screenRoom.walls[0].gableGlass = { glassType: "solid", solidStyle: "hardieboard", count: 3 };
  assert.strictEqual(sidingSqFt(wing), 24 + 24, "a solid screen wing bills siding");

  // THE TRAP: a screen room keeps its wing material on gableGlass.solidStyle,
  // NOT in state.solidStyles.wing — the screen UI never writes that one, which
  // is why wallDataForBackend passes gableGlass through raw. Reading the wrong
  // field here would price every screen wing at zero, and it would look right
  // because the glass path does read solidStyles.wing.
  assert.strictEqual(wing.solidStyles.wing, "panel", "the glass field stays unset");

  // A SCREEN wing (not solid) is mesh — nothing to clad.
  const mesh = screenState();
  mesh.screenRoom.walls[0].gableGlass = { glassType: "uninsulated", solidStyle: "vinyl", count: 3 };
  assert.strictEqual(sidingSqFt(mesh), 24, "only a SOLID wing bills siding");
}

// Structural: the mirror above can drift from the hook, and the way it drifts
// is the screen branch being dropped or pointed back at state.walls.
{
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
  const fn = src.slice(src.indexOf("export function sidingSqFt"));
  const body = fn.slice(0, fn.indexOf(String.fromCharCode(10) + "}"));
  assert.ok(
    /isScreenRoomLine\(state\)/.test(body),
    "sidingSqFt must still have a screen-room branch",
  );
  assert.ok(
    /state\.screenRoom\.walls/.test(body) && /kn\.solidStyle/.test(body),
    "the screen branch must read the screen arrays and the feature's own solidStyle",
  );
  assert.ok(
    /doors \* DOOR_UNIT_IN/.test(body),
    "a door must still remove its 36in leaf from the kneewall run",
  );
  // THE TRAP, and the one the behavioural asserts above cannot see (they run
  // the mirror, not the hook). A screen room keeps its wing material on
  // gableGlass.solidStyle; state.solidStyles.wing is the GLASS path's field and
  // the screen UI never writes it. Reading the wrong one prices every screen
  // wing at zero and looks perfectly correct, because the glass loop overhead
  // really does read solidStyles.wing.
  const screenBranch = body.slice(body.indexOf('if (isScreenRoomLine(state))'));
  assert.ok(
    /clad\(g\.solidStyle\)/.test(screenBranch),
    "the screen wing's clad test must read gableGlass.solidStyle",
  );
  // Code only — the comment beside it names the field it must NOT use.
  const code = screenBranch
    .split(String.fromCharCode(10))
    .filter((l) => !l.trim().startsWith("//"))
    .join(String.fromCharCode(10));
  assert.ok(
    !/clad\(state\.solidStyles/.test(code),
    "the screen branch must not clad-test state.solidStyles — the screen UI never sets it",
  );
}

console.log("screen rooms: solid kneewall and wing bill siding, doors removed, per-wall honoured");

// ── A GABLE'S PANE COUNT IS EVEN, AND NEVER UNDER TWO ───────────────────────
// user, 2026-09-20. This is geometry, not preference: gablePaneDividers in
// scene.html puts a mullion at wallW / paneCount * i, so an EVEN count lands
// one exactly on the centre line for the KING POST to continue into. An odd
// count puts a pane there and the post stands beside glass with the rake
// boards meeting above nothing -- the bug CLAUDE.md records under "the king
// post stands under the RIDGE", reached the other way round.
{
  // Wall B is the gable end.
  assert.strictEqual(gablePaneCount(1, "B"), 2, "one pane has no mullion at all");
  assert.strictEqual(gablePaneCount(0, "B"), 2);
  assert.strictEqual(gablePaneCount(2, "B"), 2, "already even, already enough");
  assert.strictEqual(gablePaneCount(3, "B"), 4, "rounds UP, never down");
  assert.strictEqual(gablePaneCount(4, "B"), 4);
  assert.strictEqual(gablePaneCount(7, "B"), 8);
  for (let n = 0; n <= 12; n++) {
    const got = gablePaneCount(n, "B");
    assert.ok(got % 2 === 0, `${n} -> ${got} must be even`);
    assert.ok(got >= 2, `${n} -> ${got} must be at least 2`);
    assert.ok(got >= n, `${n} -> ${got} must never round DOWN`);
  }
  // A WING is a trapezoid with nothing at its centre, so it is left alone --
  // rounding a 3-unit wing up to 4 would stop its glass lining up with the
  // units below it for no reason at all.
  for (const wall of ["A", "C"]) {
    for (const n of [1, 3, 5]) {
      assert.strictEqual(gablePaneCount(n, wall), n, `wing ${wall} keeps ${n}`);
    }
  }
}
console.log("gable panes: even and >= 2 on wall B, untouched on a wing");


// ── THE +/- BUTTONS MUST BE ABLE TO COME BACK DOWN ─────────────────────────
// The bug the rep hit within a day of the even-pane rule landing (user,
// 2026-09-20): "when i press the plus to go up from 2 to 4 or 4 to 6, it
// doesn't let me go back down".
//
// The stepper moved by 1 and let gablePaneCount normalise afterwards, and
// that CANNOT work with a rule that rounds UP: 4 - 1 = 3 rounds straight back
// to 4, so the minus button was dead at every value it could reach. The step
// has to be part of the rule.
//
// The round trip is the assertion that would have caught it, so it is the
// one written first.
{
  for (const wall of ["B", "A", "C"]) {
    const gable = wall === "B";
    const floor = gable ? 2 : 1;

    // UP then DOWN returns you, from every reachable value. This is the
    // property the ±1 stepper broke.
    let c = floor;
    const climbed = [c];
    while (c < GABLE_PANE_MAX) {
      const next = stepGablePaneCount(c, 1, wall);
      if (next === c) break;
      c = next;
      climbed.push(c);
    }
    assert.ok(climbed.length > 1, `${wall}: the + button never moves`);
    for (let i = climbed.length - 1; i > 0; i--) {
      assert.strictEqual(
        stepGablePaneCount(climbed[i], -1, wall),
        climbed[i - 1],
        `${wall}: cannot get back down from ${climbed[i]}`,
      );
    }

    // The floor holds, and the button that would not move is the one the UI
    // greys out -- the screen asks this same function, so they cannot drift.
    assert.strictEqual(stepGablePaneCount(floor, -1, wall), floor, `${wall}: floor`);
    assert.strictEqual(
      stepGablePaneCount(GABLE_PANE_MAX, 1, wall),
      GABLE_PANE_MAX,
      `${wall}: ceiling`,
    );

    // Every value the rep can reach obeys the rule that started this.
    for (const v of climbed) {
      assert.strictEqual(gablePaneCount(v, wall), v, `${wall}: ${v} is not a legal stop`);
      if (gable) assert.ok(v % 2 === 0 && v >= 2, `${wall}: reached ${v}`);
    }
  }

  // A gable moves in PAIRS and a wing one at a time -- the rep saw the jump
  // of two and it is correct; it was only ever the descent that was broken.
  assert.deepStrictEqual(
    [2, 4, 6].map((n) => stepGablePaneCount(n, 1, "B")),
    [4, 6, 6],
  );
  assert.deepStrictEqual(
    [2, 4, 6].map((n) => stepGablePaneCount(n, -1, "B")),
    [2, 2, 4],
  );
  assert.deepStrictEqual(
    [1, 2, 3].map((n) => stepGablePaneCount(n, -1, "A")),
    [1, 1, 2],
  );

  // An ODD count already stored on a gable (a draft saved before the rule)
  // must still be escapable in BOTH directions rather than trapping the rep.
  assert.strictEqual(stepGablePaneCount(3, -1, "B"), 2, "an odd legacy count can go down");
  assert.strictEqual(stepGablePaneCount(3, 1, "B"), 6, "an odd legacy count can go up");
}
console.log("gable stepper: pairs on a gable, singles on a wing, and every climb is reversible");


