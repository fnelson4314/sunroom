// ENGINEERING LIMITS: the sizes engineering will actually build, checked as
// the rep types (user, 2026-09-21).
//   node tests/engineering_limits.test.mjs
//
// `engineeringFlags` is LIFTED out of hooks/useConfigureState.ts and
// transpiled, never mirrored. A mirror here could not fail when the rule
// changed -- which is exactly how tests/pricing_labels.test.mjs came back MISSED
// on a change that made a screen kneewall bill nothing, and is the pattern
// CLAUDE.md already collects five instances of. The hook's only module-level
// import is `react`, so a three-line shim is the whole cost of running the
// real thing.
import assert from "node:assert";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const ts = (await import("typescript")).default;
const src = readFileSync(
  new URL("./hooks/useConfigureState.ts", APP_ROOT),
  "utf8",
);
const mod = { exports: {} };
new Function(
  "require",
  "module",
  "exports",
  ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText,
)((name) => (name === "react" ? { useState: () => [] } : {}), mod, mod.exports);

const { ENGINEERING_LIMITS: L, engineeringFlags, flagFor, ftInLabel } =
  mod.exports;

// ── The state these rules read, and nothing else ──────────────────────────
// A wall as the configurator holds it. Only the fields engineeringFlags
// touches; a partial wall is also what the rule has to survive, since a rep
// reaches step 5 with half of this blank.
const wall = (id, heightIn, over = {}) => ({
  id,
  widthIn: "240",
  heightIn,
  units: 2,
  panelTypes: ["fixed_glass", "fixed_glass"],
  unitDoorStyles: ["sliding", "sliding"],
  unitWidths: ["120", "120"],
  ...over,
});

const design = (over = {}) => ({
  selectedProductLine: { wall_system: "4_inch" },
  roofStyle: "studio",
  mountHeight: "132", // 11 ft, inside every limit
  walls: [wall("B", "96")], // 8 ft, inside every limit
  ...over,
});

const flags = (over) => engineeringFlags(design(over));
const messages = (over) => flags(over).map((f) => f.message);
const none = (over, label) => {
  const got = messages(over);
  assert.deepStrictEqual(got, [], `${label}: expected no flag, got ${got}`);
};
const only = (over, label, match) => {
  const got = flags(over);
  assert.strictEqual(got.length, 1, `${label}: expected 1 flag, got ${got.length}`);
  assert.ok(
    match.test(got[0].message),
    `${label}: "${got[0].message}" does not match ${match}`,
  );
  return got[0];
};

// ── A clean design trips nothing ──────────────────────────────────────────
// The first thing to get wrong is a rule that fires on an ordinary room, and
// a warning every rep sees on every job is one they stop reading.
for (const roofStyle of ["studio", "gable", "under_existing"])
  for (const sys of ["4_inch", "6_inch"])
    none(
      { roofStyle, selectedProductLine: { wall_system: sys } },
      `${sys} ${roofStyle}`,
    );

// ── MOUNT HEIGHT: 13 ft max, studio and gable, WITH OVERRIDE ──────────────
{
  for (const roofStyle of ["studio", "gable"]) {
    none({ roofStyle, mountHeight: String(L.mountHeightMaxIn) }, `${roofStyle} at the limit`);
    const f = only(
      { roofStyle, mountHeight: String(L.mountHeightMaxIn + 1) },
      `${roofStyle} over the limit`,
      /Mount height 13 ft 1 in is over the 13 ft maximum/,
    );
    assert.strictEqual(f.field, "mountHeight");
    assert.strictEqual(f.step, 1);
    // THE OVERRIDE HALF IS THE POINT, not a detail: the user gave this rule
    // "with manual override", so it must never reach generateBlockers.
    assert.strictEqual(f.override, true, "the mount height is overridable");
  }

  // A SCREEN ROOM GETS THIS ONE AND ONLY THIS ONE. Its walls are the 2in
  // system's own problem (unitCountFor's 48in panel rule) and no limit was
  // given for them, so a screen wall of any height must stay silent.
  const screen = {
    selectedProductLine: { wall_system: "2_inch" },
    mountHeight: "180",
    walls: [wall("B", "60")], // 5 ft: under every glass-room minimum
  };
  only(screen, "screen room", /Mount height 15 ft is over the 13 ft maximum/);

  // UNDER AN EXISTING ROOF THERE IS NO MOUNT HEIGHT LIMIT. The rep is not
  // choosing the height -- the customer's roof is -- so flagging it would be
  // a red field with nothing behind it to change.
  none(
    { roofStyle: "under_existing", mountHeight: "240" },
    "under-existing mount height",
  );
  // ...and a PATIO COVER is out of scope entirely: no rule was given for one.
  none(
    { roofStyle: "roof_only", mountHeight: "240", walls: [] },
    "patio cover",
  );
}

// ── WALL HEIGHT: a maximum per system on a new build, WITH OVERRIDE ───────
{
  const cases = [
    ["4_inch", 102, "3-season", "8 ft 6 in"],
    ["6_inch", 108, "all-season", "9 ft"],
  ];
  for (const [sys, max, season, label] of cases) {
    const line = { wall_system: sys };
    for (const roofStyle of ["studio", "gable"]) {
      none(
        { roofStyle, selectedProductLine: line, walls: [wall("B", String(max))] },
        `${sys} ${roofStyle} at the max`,
      );
      const f = only(
        { roofStyle, selectedProductLine: line, walls: [wall("A", String(max + 6))] },
        `${sys} ${roofStyle} over the max`,
        new RegExp(`Wall A at .* is over the ${label} maximum for a ${season} new build`),
      );
      assert.strictEqual(f.field, "wallHeight");
      assert.strictEqual(f.wallId, "A");
      assert.strictEqual(f.step, 5);
      assert.strictEqual(f.override, true, "the wall-height maximum is overridable");
    }
    // NO MAXIMUM UNDER AN EXISTING ROOF. The existing roof sets the height
    // and the rep cannot choose otherwise, so a ceiling there would be the
    // app arguing with the house.
    none(
      {
        roofStyle: "under_existing",
        selectedProductLine: line,
        walls: [wall("B", String(max + 24))],
      },
      `${sys} under-existing has no maximum`,
    );
  }
}

// ── WALL HEIGHT: a minimum, and it MOVES with the build ───────────────────
{
  const cases = [
    ["studio", "4_inch", L.wallHeightMinNewIn, "7 ft", "3-season new build"],
    ["gable", "6_inch", L.wallHeightMinNewIn, "7 ft", "all-season new build"],
    ["under_existing", "4_inch", 79, "6 ft 7 in", "3-season room under an existing roof"],
    ["under_existing", "6_inch", 82, "6 ft 10 in", "all-season room under an existing roof"],
  ];
  for (const [roofStyle, sys, min, label, who] of cases) {
    const line = { wall_system: sys };
    none(
      { roofStyle, selectedProductLine: line, walls: [wall("B", String(min))] },
      `${sys} ${roofStyle} exactly at the minimum`,
    );
    const f = only(
      { roofStyle, selectedProductLine: line, walls: [wall("C", String(min - 1))] },
      `${sys} ${roofStyle} under the minimum`,
      new RegExp(`Wall C at .* is under the ${label} minimum for a ${who}`),
    );
    assert.strictEqual(f.wallId, "C");
    // HARD: there is no signing this off, so it has to reach generateBlockers.
    assert.strictEqual(f.override, false, "a wall below the minimum is not overridable");
  }
  // The two under-existing minimums are DIFFERENT, and a single shared number
  // would pass every test above that only ever looks at one system. 6 ft 8 in
  // is legal on a 3-season room and illegal on an all-season one.
  none(
    {
      roofStyle: "under_existing",
      selectedProductLine: { wall_system: "4_inch" },
      walls: [wall("B", "80")],
    },
    "6 ft 8 in is fine on 3-season",
  );
  only(
    {
      roofStyle: "under_existing",
      selectedProductLine: { wall_system: "6_inch" },
      walls: [wall("B", "80")],
    },
    "6 ft 8 in is short on all-season",
    /under the 6 ft 10 in minimum/,
  );
}

// ── A BLANK FIELD IS NOT A SHORT ONE ──────────────────────────────────────
// An empty height already has a blocker of its own ("wall B needs a height").
// Reading it as 0 ft would stack a louder, wronger complaint on a box the rep
// has simply not reached, which is how a rep learns to ignore red.
none({ walls: [wall("B", "")] }, "a blank height");
none({ mountHeight: "" }, "a blank mount height");
none(
  { walls: [wall("B", "96", { widthIn: "", unitWidths: ["", ""] })] },
  "a blank width",
);

// ── UNIT WIDTHS: only what SLIDES, and only by how it slides ──────────────
{
  const w = (panelTypes, unitWidths, doorStyles) => ({
    walls: [
      wall("B", "96", {
        units: panelTypes.length,
        panelTypes,
        unitWidths,
        unitDoorStyles: doorStyles ?? panelTypes.map(() => "sliding"),
        widthIn: String(unitWidths.reduce((a, b) => a + (parseFloat(b) || 0), 0)),
      }),
    ],
  });
  /** The same wall with a plain fixed pane in front, so the door is unit 2. */
  const pair = (panelType, width, doorStyle) =>
    w(["fixed_glass", panelType], ["80", width], ["sliding", doorStyle ?? "sliding"]);

  // 8 FT MAX, window and door alike.
  none(w(["oper_tk"], ["96"]), "a sliding window exactly 8 ft");
  only(
    w(["oper_tk"], ["97"]),
    "a sliding window over 8 ft",
    /Wall B is one sliding window 8 ft 1 in wide, over the 8 ft maximum\. Add units, or narrow the wall\./,
  );
  only(
    w(["door"], ["120"]),
    "a sliding door over 8 ft",
    /Wall B is one sliding door 10 ft wide, over the 8 ft maximum\./,
  );

  // 4 FT MIN ON A SLIDING WINDOW -> a fixed pane instead.
  none(w(["oper_kneewall"], ["48"]), "a sliding window exactly 4 ft");
  only(
    w(["oper_kneewall"], ["47"]),
    "a sliding window under 4 ft",
    /under the 4 ft minimum\. Narrower than that, use a fixed pane of glass\./,
  );

  // 5 FT MIN ON A SLIDING DOOR -> a storm or entry door instead. A DIFFERENT
  // number from the window's, so a shared minimum would read as correct and
  // pass a 4 ft 6 in patio door.
  none(w(["door_t"], ["60"]), "a sliding door exactly 5 ft");
  only(
    w(["door_t"], ["54"]),
    "a sliding door under 5 ft",
    /under the 5 ft minimum\. Narrower than that, use a storm or entry door\./,
  );
  none(w(["oper_tk"], ["54"]), "54 in is fine for a WINDOW");

  // ONE UNIT IS THE WHOLE WALL, AND THE RED HAS TO LAND ON THE WALL'S OWN
  // WIDTH BOX (user, 2026-09-21). The per-unit boxes only appear above one
  // unit, so a flag carrying `unitWidth` there points at a control that is
  // not on screen: the rule fired, nothing showed it, and the rep met it at
  // Generate phrased about a "unit 1" he could not see.
  {
    const f = only(
      w(["door"], ["120"]),
      "a single-unit wall",
      /Wall B is one sliding door/,
    );
    assert.strictEqual(f.field, "wallWidth", "one unit -> the wall's width box");
    assert.strictEqual(f.unitIndex, undefined, "there is no unit box to point at");
  }
  // ...and the commonest way to reach it: the rep types a WALL width and
  // never touches a unit width, so `unitWidths` is empty and the unit takes
  // the even share of one, which is the wall.
  {
    const f = only(
      {
        walls: [
          wall("B", "96", {
            units: 1,
            panelTypes: ["oper_tk"],
            unitWidths: [],
            unitDoorStyles: ["sliding"],
            widthIn: "144",
          }),
        ],
      },
      "a single unit with no width of its own",
      /Wall B is one sliding window 12 ft wide, over the 8 ft maximum/,
    );
    assert.strictEqual(f.field, "wallWidth");
  }

  // ABOVE ONE UNIT the flag goes back to that unit's own box, because that
  // is the control the rep can see and the one that is wrong.
  {
    const f = only(
      pair("oper_tk", "97"),
      "a wide unit on a multi-unit wall",
      /Wall B unit 2 is a sliding window 8 ft 1 in wide, over the 8 ft maximum\. Add a unit, or narrow this one\./,
    );
    assert.strictEqual(f.field, "unitWidth", "two units -> the unit's own box");
    assert.strictEqual(f.unitIndex, 1, "and the RIGHT unit");
  }
  only(
    pair("door_t", "54"),
    "a narrow door on a multi-unit wall",
    /Wall B unit 2 is a sliding door 4 ft 6 in wide, under the 5 ft minimum/,
  );

  // WHAT DOES NOT SLIDE IS NOT JUDGED. This goes through `unitSlides`, the
  // same predicate the slide control and the renderer use, rather than a
  // second reading of the panel type -- so a fixed pane of any width is
  // silent, and so is a hinged door, which is where the rep is SENT by the
  // rule above. Flagging the alternative would be a dead end.
  for (const pt of ["fixed_glass", "fixed_tk", "solid_panel"])
    none(w([pt], ["12"]), `${pt} at 1 ft`);
  for (const style of ["storm", "entry"])
    none(w(["door"], ["36"], [style]), `a ${style} door at 3 ft`);
  // A FRENCH door is not a slider either: it is two hinged leaves, and no
  // limit was given for one.
  none(w(["door"], ["40"], ["french"]), "a french door at 40 in");
}

// ── EVERY WALL, EVERY UNIT, AND THE FLAG POINTS AT THE RIGHT ONE ──────────
// The red box is placed by wallId + unitIndex, so a flag that carries the
// wrong one paints a field the rep has no reason to doubt and leaves the real
// one looking fine.
{
  const got = engineeringFlags(
    design({
      roofStyle: "studio",
      walls: [
        wall("A", "60"), // short
        wall("B", "96", {
          units: 2,
          panelTypes: ["fixed_glass", "oper_tk"],
          unitWidths: ["200", "40"],
          widthIn: "240",
        }),
        wall("C", "96"),
      ],
    }),
  );
  assert.strictEqual(got.length, 2, `expected 2 flags, got ${got.map((f) => f.message)}`);
  assert.deepStrictEqual(
    got.map((f) => [f.field, f.wallId, f.unitIndex]),
    [
      ["wallHeight", "A", undefined],
      ["unitWidth", "B", 1],
    ],
  );
  // ...and flagFor finds them by exactly that address.
  assert.ok(flagFor(got, "wallHeight", "A"), "wall A's height flag");
  assert.ok(!flagFor(got, "wallHeight", "C"), "wall C is fine");
  assert.ok(flagFor(got, "unitWidth", "B", 1), "wall B unit 2");
  assert.ok(!flagFor(got, "unitWidth", "B", 0), "wall B unit 1 is a fixed pane");
}

// ── NOTHING FIRES BEFORE THE DESIGN EXISTS ────────────────────────────────
// Step 1 is where the product line and the roof style are chosen, and the
// limits depend on both. A room with neither is a blank form, not a mistake.
for (const over of [
  { selectedProductLine: null },
  { roofStyle: null },
  { selectedProductLine: null, roofStyle: null },
])
  none({ ...over, mountHeight: "240", walls: [wall("B", "24")] }, JSON.stringify(over));

// ── ftInLabel reads back in the units the rep measured in ─────────────────
// "over the 8.5 ft maximum" is a number he has to convert before he can act
// on it, which is the whole reason this is not inToFtLabel.
for (const [inches, want] of [
  [156, "13 ft"],
  [102, "8 ft 6 in"],
  [79, "6 ft 7 in"],
  [82, "6 ft 10 in"],
  [11, "11 in"],
  [96.5, "8 ft 0.5 in"],
  [0, "0"],
])
  assert.strictEqual(ftInLabel(inches), want, `ftInLabel(${inches})`);

// ── THE LIMITS ARE THE NUMBERS THAT WERE GIVEN ────────────────────────────
// Read straight off the user's list. A typo in a constant produces a rule
// that is coherent everywhere above and simply wrong, so the numbers are
// pinned once, in feet and inches, against the sentence they came from.
assert.deepStrictEqual(
  {
    mount: ftInLabel(L.mountHeightMaxIn),
    max3: ftInLabel(L.wallHeightMaxIn["4_inch"]),
    maxAll: ftInLabel(L.wallHeightMaxIn["6_inch"]),
    minNew: ftInLabel(L.wallHeightMinNewIn),
    minUnder3: ftInLabel(L.wallHeightMinUnderIn["4_inch"]),
    minUnderAll: ftInLabel(L.wallHeightMinUnderIn["6_inch"]),
    slideMax: ftInLabel(L.slidingMaxIn),
    windowMin: ftInLabel(L.slidingWindowMinIn),
    doorMin: ftInLabel(L.slidingDoorMinIn),
  },
  {
    mount: "13 ft",
    max3: "8 ft 6 in",
    maxAll: "9 ft",
    minNew: "7 ft",
    minUnder3: "6 ft 7 in",
    minUnderAll: "6 ft 10 in",
    slideMax: "8 ft",
    windowMin: "4 ft",
    doorMin: "5 ft",
  },
);

// ── THE HARD ONES REACH generateBlockers; THE OVERRIDES MUST NOT ──────────
// This is the whole "prevent" half of the request, and it lives in a second
// file, so it is checked STRUCTURALLY: generateBlockers has to consult the
// same function and has to filter on `override`. Drop the filter and a rep
// cannot generate a room engineering would happily sign off; drop the loop
// and nothing stops anything.
{
  const hook = src;
  const at = hook.indexOf("const generateBlockers");
  const body = hook.slice(at, hook.indexOf("const canGenerate", at));
  assert.ok(
    /for \(const f of engineeringFlags\(state\)\)/.test(body),
    "generateBlockers must read the limits from engineeringFlags",
  );
  assert.ok(
    /if \(!f\.override\)/.test(body),
    "generateBlockers must let the OVERRIDE limits through -- they were given a manual override",
  );
}

// ── THE FIELDS GO RED, AND STEP 5 READS THE REAL ROOF STYLE ───────────────
// Structural for the same reason: a rule nothing paints is a rule the rep
// never sees. The roof-style half is the subtle one -- WallBuilder is handed
// `builderRoofStyle`, which maps under_existing onto the EXISTING roof's
// shape, so deriving the flags inside the builder would apply a NEW BUILD's
// 7 ft minimum to a room under an existing roof and flag a legal 6 ft 9 in
// wall on every one of them.
{
  const read = (f) => readFileSync(new URL("./" + f, APP_ROOT), "utf8");
  const step5 = read("components/configure/steps/Step5Walls.tsx");
  assert.ok(
    /engineeringFlags\(configure\.state\)/.test(step5),
    "Step 5 must compute the flags from the real state, not the canvas roof style",
  );
  assert.ok(
    /limitFlags=\{limitFlags\}/.test(step5),
    "Step 5 must hand the flags to WallBuilder",
  );
  const builder = read("components/configure/WallBuilder.tsx");
  assert.ok(
    !/engineeringFlags\(/.test(builder),
    "WallBuilder must not derive the flags: its roofStyle is the CANVAS style",
  );
  for (const [what, re] of [
    ["the wall height", /heightFlag && limitField/],
    // The WALL WIDTH is where a single-unit wall's flag lands, and it is the
    // half that was missing: the rule fired with nowhere to show it.
    ["the wall width", /widthFlag && limitField/],
    // A one-unit wall's flag lands on U1 as well (user, 2026-10-08).
    ["a unit width", /unitFlags\.some\(\(f\) => f\.unitIndex === i\) \|\|\s*\(single && widthFlag\)\) &&\s*limitField/],
    ["the reason under the height", /<LimitNote message=\{heightFlag\?\.message\}/],
    ["the reason under the width", /<LimitNote message=\{widthFlag\?\.message\}/],
  ])
    assert.ok(re.test(builder), `WallBuilder no longer paints ${what}`);
  const step1 = read("components/configure/steps/Step1Setup.tsx");
  assert.ok(
    /mountFlag && limitField/.test(step1) &&
      /<LimitNote message=\{mountFlag\?\.message\}/.test(step1),
    "Step 1 must paint the mount height and say why",
  );
}

console.log(
  "engineering limits: mount height, wall heights and sliding widths flagged; overrides warn, the rest block",
);
