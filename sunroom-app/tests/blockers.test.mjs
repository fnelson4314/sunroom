// Runnable check for generate/preview gating. Mirrors generateBlockers() in
// hooks/useConfigureState.ts — if you change a rule there, change it here.
//   node tests/blockers.test.mjs
//
// canGenerate() is DERIVED from generateBlockers() now. Turning a boolean into
// a reason list is exactly where behaviour changes by accident: the first
// attempt hoisted the roof-only branch above the screen-room branch and started
// demanding a roof type for screen rooms, which the old code never did. Part (a)
// pins the original truth table; part (b) covers the transom/kneewall height
// requirement layered on top of it.
import assert from "node:assert";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const FEATURES = {
  fixed_glass: [],
  fixed_transom: ["transom"],
  fixed_kneewall: ["kneewall"],
  fixed_tk: ["transom", "kneewall"],
  oper_kneewall: ["kneewall"],
  oper_tk: ["transom", "kneewall"],
  door: [],
  door_t: ["transom"],
  solid_panel: [],
};

const oldCanGenerate = (s) => {
  // Roof-only no longer needs a product line (2026-09-01, user request). The
  // product line IS the wall system, and a patio cover has no walls: nothing
  // downstream reads it for this style, so Step 1 hides the picker. This is a
  // deliberate change to the table below, not a refactor artefact.
  if (!s.productLine && s.roofStyle !== "roof_only") return false;
  if (!s.roofStyle) return false;
  const dimd = (ws) =>
    ws.length > 0 && ws.every((w) => !!w.widthIn && !!w.heightIn);
  if (s.productLine === "2_inch") {
    if (!s.wallType) return false;
    return dimd(s.screenWalls);
  }
  if (s.roofStyle === "roof_only") return !!s.roofType;
  if (s.roofStyle === "under_existing") {
    if (!s.wallType) return false;
    return dimd(s.walls);
  }
  if (!s.roofType) return false;
  if (!s.wallType) return false;
  return dimd(s.walls);
};

const blockers = (s) => {
  const out = [];
  const needsProductLine = s.roofStyle !== "roof_only" && !s.productLine;
  if (needsProductLine) out.push("Step 1: choose a product line");
  if (!s.roofStyle) out.push("Step 1: choose a roof style");
  if (needsProductLine || !s.roofStyle) return out;

  const dimBlockers = (ws) => {
    if (ws.length === 0) return ["Step 5: add at least one wall"];
    const missing = ws
      .filter((w) => !w.widthIn || !w.heightIn)
      .map((w) => {
        const what =
          !w.widthIn && !w.heightIn
            ? "width and height"
            : !w.widthIn
              ? "a width"
              : "a height";
        return `wall ${w.id} needs ${what}`;
      });
    return missing.length ? [`Step 5: ${missing.join(", ")}`] : [];
  };

  const heightBlockers = (walls) => {
    const missing = { transom: [], kneewall: [] };
    walls.forEach((w) => {
      (w.panelTypes || []).forEach((pt, i) => {
        const feats = FEATURES[pt] || [];
        const check = (feature, perUnit, fallback) => {
          if (!feats.includes(feature)) return;
          if ((perUnit || [])[i] || fallback) return;
          missing[feature].push(`wall ${w.id} unit ${i + 1}`);
        };
        check("transom", w.unitTransomHeights, s.defTransom);
        check("kneewall", w.unitKneewallHeights, s.defKneewall);
      });
    });
    return ["transom", "kneewall"]
      .filter((f) => missing[f].length > 0)
      .map(
        (f) =>
          `Step 5: set a ${f} height - ${missing[f].join(", ")} (or one default for all)`,
      );
  };

  if (s.productLine === "2_inch") {
    if (!s.wallType) out.push("Step 5: choose a screen system");
    const sr = s.screen || { transom: {}, kneewall: {}, chairrail: {} };
    if (sr.transom?.enabled && !sr.transom.heightIn)
      out.push("Step 5: transom is on but has no height");
    if (sr.kneewall?.enabled && !sr.kneewall.heightIn)
      out.push("Step 5: kneewall is on but has no height");
    if (sr.chairrail?.enabled && !sr.chairrail.heightIn)
      out.push("Step 5: chairrail is on but has no height");
    return [...out, ...dimBlockers(s.screenWalls)];
  }
  if (s.roofStyle === "roof_only") {
    if (!s.roofType) out.push("Step 6: choose a roof type");
    return out;
  }
  if (s.roofStyle === "under_existing") {
    if (!s.wallType) out.push("Step 5: choose a wall type");
    return [...out, ...dimBlockers(s.walls), ...heightBlockers(s.walls)];
  }
  if (!s.roofType) out.push("Step 6: choose a roof type");
  if (!s.wallType) out.push("Step 5: choose a wall type");
  return [...out, ...dimBlockers(s.walls), ...heightBlockers(s.walls)];
};

// ── (a) The old truth table, unchanged ───────────────────────────────────────
// Walls here use panel types that carry NO transom or kneewall, so the new
// height rule cannot fire and any disagreement is a real regression.
const W = (id, w, h) => ({
  id,
  widthIn: w,
  heightIn: h,
  panelTypes: ["fixed_glass"],
  unitTransomHeights: [""],
  unitKneewallHeights: [""],
});
const full = [W("B", "120", "96")];
const halfDone = [W("A", "120", "96"), W("B", "", "96"), W("C", "120", "")];

// Every message the rules can put on screen, collected as they are produced,
// for the jump check at the bottom of this file.
const EMITTED = new Set();

let cases = 0;
for (const productLine of [null, "2_inch", "4_inch", "6_inch"])
  for (const roofStyle of [
    null,
    "gable",
    "studio",
    "under_existing",
    "roof_only",
  ])
    for (const roofType of [null, "r1"])
      for (const wallType of [null, "w1"])
        for (const walls of [[], full, halfDone])
          for (const screenWalls of [[], full, halfDone]) {
            const s = {
              productLine,
              roofStyle,
              roofType,
              wallType,
              walls,
              screenWalls,
            };
            blockers(s).forEach((b) => EMITTED.add(b));
            assert.strictEqual(
              blockers(s).length === 0,
              oldCanGenerate(s),
              `canGenerate changed for ${JSON.stringify({ productLine, roofStyle, roofType, wallType, walls: walls.length, screenWalls: screenWalls.length })}`,
            );
            cases++;
          }

// A screen room never needs a roof type — the case the first rewrite broke.
assert.strictEqual(
  blockers({
    productLine: "2_inch",
    roofStyle: "gable",
    roofType: null,
    wallType: "w1",
    walls: [],
    screenWalls: full,
  }).length,
  0,
  "screen room must generate without a roof type",
);
// The reason names the wall AND the field, not just "walls incomplete".
assert.deepStrictEqual(
  blockers({
    productLine: "4_inch",
    roofStyle: "gable",
    roofType: "r1",
    wallType: "w1",
    walls: halfDone,
    screenWalls: [],
  }),
  ["Step 5: wall B needs a width, wall C needs a height"],
);

// ── (b) Transom / kneewall heights ───────────────────────────────────────────
// Blank does not fail loudly: scene.html substitutes 18% / 22% of the wall and
// draws a band nobody chose, then the quote is built on it.
const base = {
  productLine: "4_inch",
  roofStyle: "gable",
  roofType: "r1",
  wallType: "w1",
  screenWalls: [],
};
const tkWall = (t, k) => [
  {
    id: "B",
    widthIn: "120",
    heightIn: "96",
    panelTypes: ["fixed_tk", "fixed_glass"],
    unitTransomHeights: [t, ""],
    unitKneewallHeights: [k, ""],
  },
];

assert.deepStrictEqual(blockers({ ...base, walls: tkWall("", "") }), [
  "Step 5: set a transom height - wall B unit 1 (or one default for all)",
  "Step 5: set a kneewall height - wall B unit 1 (or one default for all)",
]);
assert.strictEqual(blockers({ ...base, walls: tkWall("18", "24") }).length, 0);
// The structure-wide default satisfies every unit.
assert.strictEqual(
  blockers({
    ...base,
    walls: tkWall("", ""),
    defTransom: "18",
    defKneewall: "24",
  }).length,
  0,
  "a global default must count as the height",
);
// Unit 2 is plain glass: no transom, no kneewall, so it is never asked for one.
assert.ok(
  !blockers({ ...base, walls: tkWall("18", "24") }).some((b) =>
    b.includes("unit 2"),
  ),
  "units without the feature must not be required to have its height",
);

// Screen rooms carry ONE structure-wide rail set, checked only when switched on.
const sBase = {
  productLine: "2_inch",
  roofStyle: "gable",
  wallType: "w1",
  walls: [],
  screenWalls: full,
};
assert.deepStrictEqual(
  blockers({
    ...sBase,
    screen: {
      transom: { enabled: true, heightIn: "" },
      kneewall: {},
      chairrail: {},
    },
  }),
  ["Step 5: transom is on but has no height"],
);
assert.strictEqual(
  blockers({
    ...sBase,
    screen: {
      transom: { enabled: true, heightIn: "12" },
      kneewall: {},
      chairrail: {},
    },
  }).length,
  0,
);
assert.strictEqual(
  blockers({
    ...sBase,
    screen: {
      transom: { enabled: false, heightIn: "" },
      kneewall: {},
      chairrail: {},
    },
  }).length,
  0,
  "a rail that is switched off needs no height",
);

console.log(
  `blockers: old table held across ${cases} states; transom/kneewall heights now required`,
);

// ── (c) A 3-wall room's two sides may be DIFFERENT lengths ──────────────────
// This used to BLOCK (A=132in vs C=144in on the first real 3-wall capture),
// because the drawn footprint is one rectangle and wall C at its own length
// runs past the front wall. A house is never square and a rep should be able to
// type what they measured (user, 2026-09-15), so the refusal moved into the
// renderer: server.js normalizes both sides to the DEEPER run on every 3-wall
// payload, and node tests/test_uneven_sides.js guards that.
const threeWall = (aW, cW) => ({
  productLine: "4_inch", roofStyle: "gable", roofType: "r1", wallType: "w1",
  numberOfWalls: 3, screenWalls: [],
  walls: [
    { id: "A", widthIn: aW, heightIn: "96", panelTypes: ["fixed_glass"], unitTransomHeights: [""], unitKneewallHeights: [""] },
    { id: "B", widthIn: "168", heightIn: "96", panelTypes: ["fixed_glass"], unitTransomHeights: [""], unitKneewallHeights: [""] },
    { id: "C", widthIn: cW, heightIn: "96", panelTypes: ["fixed_glass"], unitTransomHeights: [""], unitKneewallHeights: [""] },
  ],
});
for (const [aW, cW] of [["132", "144"], ["144", "144"], ["144", "132"]])
  assert.strictEqual(
    blockers(threeWall(aW, cW)).length, 0,
    `unequal side walls must generate (${aW}in vs ${cW}in)`,
  );
// A blank side wall is still missing geometry, unequal or not.
assert.ok(
  blockers(threeWall("", "144")).some((b) => b.includes("wall A needs")),
  "a blank side wall is still blocked",
);
// STRUCTURAL: blockers() above is a hand-mirror, so it cannot notice the rule
// coming back in the real one. The renderer's normalization is what makes
// unequal sides safe; a refusal re-added here would just be friction again.
{
  const src = await import("node:fs").then((f) =>
    f.readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8"),
  );
  assert.ok(
    !/must be the same width/.test(src),
    "generateBlockers must not refuse side walls of different lengths",
  );
}
console.log("3-wall: side walls of different lengths generate; blank ones still block");

// A roof-only design generates with NO product line chosen; every other style
// still demands one. The screen-room branch keeps winning when a 2_inch line is
// somehow set alongside roof_only — the branch ORDER is untouched, which is what
// stops the regression the header describes.
assert.strictEqual(
  blockers({ roofStyle: "roof_only", productLine: null, roofType: "r" }).length,
  0,
  "roof-only must not require a product line",
);
assert.ok(
  blockers({ roofStyle: "studio", productLine: null }).includes(
    "Step 1: choose a product line",
  ),
  "every other style still requires one",
);
assert.strictEqual(
  blockers({ roofStyle: "roof_only", productLine: null, roofType: null })[0],
  "Step 6: choose a roof type",
  "the roof type is still required",
);

// ── Roof only ────────────────────────────────────────────────────────────────
// An attached patio cover: ledger on the house, posts at the two outer corners,
// no walls. It reuses the 3-wall CAPTURE and solver verbatim (same rectangle
// projecting from a flat house wall), so the only new logic is (a) its footprint
// has to travel on its own, since there are no walls to read it off, and (b) the
// blockers have to demand it. Mirrors generateBlockers in useConfigureState.ts.
const roofOnlyBlockers = (st) => {
  const out = [];
  if (!st.roofType) out.push("Step 6: choose a roof type");
  if (!st.roofOnlySubStyle) out.push("Step 6: choose a roof shape (gable or studio)");
  const missing = [
    [st.roofOnlyWidthIn, "a post width"],
    [st.roofOnlyDepthIn, "a post projection"],
    [st.roofOnlyWallHeightIn, "a wall height"],
    [st.mountHeight, "a mount height"],
  ].filter(([v]) => !v).map(([, l]) => l);
  if (missing.length) out.push(`Step 6: the roof needs ${missing.join(", ")}`);
  return out;
};

const fullRoofOnly = {
  roofType: { id: "r1" }, roofOnlySubStyle: "studio",
  roofOnlyWidthIn: "240", roofOnlyDepthIn: "144",
  roofOnlyWallHeightIn: "96", mountHeight: "132",
};
assert.deepStrictEqual(roofOnlyBlockers(fullRoofOnly), [], "a complete roof-only generates");

// Every dimension IS the geometry here — nothing else in the payload can stand
// in for it. Blank ones used to render a hardcoded 18x10ft roof at a guessed
// height, which looks like a real answer and is not one.
for (const k of ["roofOnlyWidthIn", "roofOnlyDepthIn", "roofOnlyWallHeightIn", "mountHeight"]) {
  const blockers = roofOnlyBlockers({ ...fullRoofOnly, [k]: "" });
  assert.strictEqual(blockers.length, 1, `${k} must block`);
  assert.ok(blockers[0].startsWith("Step 6: the roof needs"), blockers[0]);
}
// All four missing names all four, in one line rather than four.
assert.deepStrictEqual(
  roofOnlyBlockers({ roofType: { id: "r1" }, roofOnlySubStyle: "gable" }),
  ["Step 6: the roof needs a post width, a post projection, a wall height, a mount height"],
);
// The shape is required too: "roof_only" is a product, not a shape, and
// buildRoof only understands gable/studio.
assert.deepStrictEqual(
  roofOnlyBlockers({ ...fullRoofOnly, roofOnlySubStyle: null }),
  ["Step 6: choose a roof shape (gable or studio)"],
);

// A roof-only capture is ALWAYS the 6-point set — the same key a 3-wall room
// writes, which is what routes the backend to the three-wall solver.
const captureKeyFor = (wallCount) => (wallCount === 1 ? "B" : wallCount === 3 ? "_6pt" : "_5pt");
assert.strictEqual(captureKeyFor(3), "_6pt", "roof-only pins wallCount to 3");

console.log("roof only: footprint is required, and it captures as the 6-point set");

// ─── the capture and the wall count must agree ───────────────────────────────
// Two records of ONE fact. A _5pt (2-wall) capture under a 3-wall config makes
// _parse_capture report three_wall=False, so the renderer draws the B/C pair
// while the quote charges for all three: session fce21e3d billed wall A at
// $18,576 plus its transom and kneewall for a wall the customer never sees.
import { readFileSync } from "node:fs";
import ts from "typescript";

const hookSrc = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
const captureFn = hookSrc.match(/export function captureWallCount[\s\S]*?\n}/)[0];
const capExports = {};
new Function("exports", ts.transpileModule(
  captureFn.replace("export function", "function") + "\nexports.captureWallCount = captureWallCount;",
  { compilerOptions: { module: ts.ModuleKind.CommonJS } },
).outputText)(capExports);
const { captureWallCount } = capExports;

// The key IS the shape — the same mapping the camera and _parse_capture use.
assert.strictEqual(captureWallCount(JSON.stringify({ B: [[0, 0]] })), 1);
assert.strictEqual(captureWallCount(JSON.stringify({ _5pt: [[0, 0]] })), 2);
assert.strictEqual(captureWallCount(JSON.stringify({ _6pt: [[0, 0]] })), 3);
// _6pt wins when a row carries more than one, matching _parse_capture's order.
assert.strictEqual(captureWallCount(JSON.stringify({ _6pt: [[0, 0]], _5pt: [[0, 0]] })), 3);
// A roofline alongside the points must not be mistaken for a shape.
assert.strictEqual(captureWallCount(JSON.stringify({ _5pt: [[0, 0]], _roofline: [[0, 0]] })), 2);
// No capture, empty, or unreadable never blocks: the photo step supplies one.
for (const raw of [undefined, null, "", "{}", "not json", JSON.stringify({ _roofline: [] })])
  assert.strictEqual(captureWallCount(raw), null, `expected null for ${raw}`);

const capState = (walls, corners, extra = {}) => ({
  productLine: "4_inch", roofStyle: "gable", roofType: "r1", wallType: "w1",
  walls, screenWalls: [], corners, ...extra,
});
// Mirrors the rule in generateBlockers.
const captureMismatch = (s) => {
  if (s.roofStyle === "roof_only") return false;
  const captured = captureWallCount(s.corners);
  const configured = s.productLine === "2_inch" ? s.screenWalls.length : s.walls.length;
  return captured !== null && configured > 0 && captured !== configured;
};

const two = JSON.stringify({ _5pt: [[0, 0]] });
const three = JSON.stringify({ _6pt: [[0, 0]] });
const w3 = [W("A", "120", "96"), W("B", "120", "96"), W("C", "120", "96")];
const w2 = [W("B", "120", "96"), W("C", "120", "96")];

// The real fce21e3d: a 2-wall capture under three configured walls.
assert.ok(captureMismatch(capState(w3, two)), "a _5pt capture with 3 walls must block");
// The reverse aliases two wall slots onto one spec and draws a wall twice.
assert.ok(captureMismatch(capState(w2, three)), "a _6pt capture with 2 walls must block");
// Agreement passes, in both directions.
assert.ok(!captureMismatch(capState(w2, two)));
assert.ok(!captureMismatch(capState(w3, three)));
// A patio cover is ALWAYS captured with the 6-point set and has no walls.
assert.ok(!captureMismatch(capState([], three, { roofStyle: "roof_only" })));
assert.ok(!captureMismatch(capState(w3, three, { roofStyle: "roof_only" })));
// A screen room is counted off its OWN wall list, not the sunroom one.
assert.ok(captureMismatch({ ...capState([], two), productLine: "2_inch", screenWalls: w3 }));
assert.ok(!captureMismatch({ ...capState([], two), productLine: "2_inch", screenWalls: w2 }));
// An empty config is not blocked by this rule — dimBlockers already covers it.
assert.ok(!captureMismatch(capState([], three)));

console.log("capture vs wall count: a 2-wall capture cannot generate a 3-wall room, roof only is exempt");


// == EVERY BLOCKER IS A JUMP, AND A BLOCKER WITH NOWHERE TO GO IS THE BUG ====
// The summary screen renders each of these as a BUTTON to the field that is
// holding up Generate (user, 2026-09-27), which it works out by reading the
// `Step N:` / `Photo:` prefix back off the message. So the prefix stopped
// being a writing convention and became an interface: a new blocker without
// one still renders, as a dead row that says where to go and will not take
// you. That is a silent failure of exactly the kind this file exists to stop,
// so `blockerTarget` is LIFTED from the hook and every message swept through
// it.
// readFileSync, ts and hookSrc are already in scope from the capture block.
const mod = { exports: {} };
new Function(
  "require",
  "module",
  "exports",
  ts.transpileModule(hookSrc, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText,
)((name) => (name === "react" ? { useState: () => [] } : {}), mod, mod.exports);
const { blockerTarget, engineeringFlags } = mod.exports;

// Everything the mirror produced across the 720-state sweep, plus the branches
// it does not reach (roof-only, and the capture mismatch, which is the one
// message that is not a step at all).
for (const extra of [
  ...roofOnlyBlockers({ roofType: null, roofOnlySubStyle: null }),
  "Step 5: transom is on but has no height",
  "Step 5: choose a screen system",
  "Photo: the photo was plotted for 2 walls but this design has 3 - re-plot the photo, or change the wall count to match",
])
  EMITTED.add(extra);

assert.ok(EMITTED.size > 10, `expected the sweep to collect messages, got ${EMITTED.size}`);
for (const msg of EMITTED) {
  const t = blockerTarget(msg);
  assert.ok(t, `no way to fix "${msg}" - every blocker must name its step`);
  assert.ok(
    t.photo || (t.step >= 1 && t.step <= 9),
    `"${msg}" resolved to step ${t.step}`,
  );
}

// The step it resolves to is the step it NAMES, and the wall it opens is the
// FIRST wall named - a row listing two walls is fixed in order.
assert.deepStrictEqual(blockerTarget("Step 1: choose a product line"), { step: 1 });
assert.deepStrictEqual(blockerTarget("Step 6: choose a roof type"), { step: 6 });
assert.deepStrictEqual(
  blockerTarget("Step 5: wall B needs a width, wall C needs a height"),
  { step: 5, wallId: "B", anchor: "blocker-wall-dims" },
);
// THE FIELD, not just the step (2026-09-30): the transom box is a screen and a
// half below the top of step 5 on an iPad, so a jump that stopped at the top
// read as going nowhere. Each anchor must be a nativeID something renders.
assert.deepStrictEqual(
  blockerTarget("Step 5: set a transom height - wall C unit 1 (or one default for all)"),
  { step: 5, wallId: "C", anchor: "blocker-panel-heights" },
);
assert.deepStrictEqual(
  blockerTarget("Step 5: transom is on but has no height"),
  { step: 5, anchor: "blocker-panel-heights" },
);
assert.deepStrictEqual(
  blockerTarget("Step 6: the roof needs a post width"),
  { step: 6, anchor: "blocker-roof-only-dims" },
);
{
  const src = (f) => readFileSync(new URL(f, APP_ROOT), "utf8");
  const sites = [
    ["panelHeights", "./components/configure/WallBuilder.tsx"],
    ["panelHeights", "./components/configure/ScreenRoomBuilder.tsx"],
    ["wallDims", "./components/configure/WallBuilder.tsx"],
    ["wallDims", "./components/configure/ScreenRoomBuilder.tsx"],
    ["roofOnlyDims", "./components/configure/steps/Step6Roof.tsx"],
  ];
  for (const [k, f] of sites)
    assert.ok(
      src(f).includes(`nativeID={BLOCKER_ANCHORS.${k}}`),
      `${f} must carry the ${k} anchor or its blocker jump stops at the top of the step`,
    );
  assert.ok(
    /scrollToAnchor\(t\.anchor\)/.test(src("./app/configure.tsx")),
    "fixBlocker must scroll to the anchor, not just change step",
  );
}
// Not a step, and it must not be mistaken for one: this is the camera screen.
assert.deepStrictEqual(blockerTarget("Photo: the photo was plotted for 2 walls"), {
  photo: true,
});
// Anything that does not name a place renders as plain text rather than as a
// button that goes nowhere.
assert.strictEqual(blockerTarget("walls must be dimensioned"), null);
assert.strictEqual(blockerTarget("Step: choose a product line"), null);

// The ENGINEERING flags arrive as `Step ${f.step}: ${f.message}`, and their
// messages open with a capital "Wall B is ...", so the wall match has to be
// case-insensitive or the biggest list of blockers in the app lands on
// whichever tab was already open.
const engWall = (over = {}) => ({
  id: "B",
  widthIn: "240",
  heightIn: "96",
  units: 2,
  panelTypes: ["fixed_glass", "fixed_glass"],
  unitDoorStyles: ["sliding", "sliding"],
  unitWidths: ["120", "120"],
  ...over,
});
const engFlags = (over) =>
  engineeringFlags({
    selectedProductLine: { wall_system: "4_inch" },
    roofStyle: "studio",
    mountHeight: "132",
    walls: [engWall()],
    ...over,
  });
const tripped = [
  ...engFlags({ walls: [engWall({ id: "C", heightIn: "60" })] }), // too short
  ...engFlags({ mountHeight: "200" }), // over the mount limit
  ...engFlags({
    walls: [engWall({ id: "A", units: 1, panelTypes: ["oper_tk"], unitDoorStyles: ["sliding"], unitWidths: [""] })],
  }), // one slider the width of the whole wall
];
assert.ok(tripped.length >= 3, `expected engineering flags, got ${tripped.length}`);
for (const f of tripped) {
  const t = blockerTarget(`Step ${f.step}: ${f.message}`);
  assert.ok(t, `no way to fix the engineering flag "${f.message}"`);
  assert.strictEqual(t.step, f.step, `"${f.message}" lost its step`);
  if (f.wallId)
    assert.strictEqual(
      t.wallId,
      f.wallId,
      `"${f.message}" opens wall ${t.wallId}, not ${f.wallId}`,
    );
}

// STRUCTURAL, because the mirror above cannot see a blocker somebody adds
// tomorrow: every literal pushed into the real generateBlockers' list has to
// open with a place to go.
const body = hookSrc.slice(
  hookSrc.indexOf("const generateBlockers ="),
  hookSrc.indexOf("const canGenerate ="),
);
assert.ok(body.length > 2000, "could not isolate generateBlockers");
const pushes = [...body.matchAll(/out\.push\(\s*[`"']([^`"'\n]*)/g)];
assert.ok(pushes.length >= 10, `expected the pushes, found ${pushes.length}`);
for (const [, text] of pushes)
  assert.ok(
    // `Step ${f.step}:` is the engineering row, which interpolates its own.
    /^(Step (\d+|\$\{[^}]*\}):|Photo:)/.test(text),
    `blocker "${text}" names no step, so its row is a button that goes nowhere`,
  );

console.log(
  `every blocker is a jump: ${EMITTED.size} messages + ${pushes.length} literals all resolve to a step`,
);

// STRUCTURAL, second half: a perfect rule with no call site is this codebase's
// most repeated failure, and here it would be invisible - the note renders
// exactly as it always did, just without the jumps.
const configureSrc = readFileSync(
  new URL("./app/configure.tsx", APP_ROOT),
  "utf8",
);
assert.ok(
  /<BlockedNote[\s\S]{0,200}fix=\{fixBlocker\}/.test(configureSrc),
  "the summary screen's BlockedNote must be given fix={fixBlocker}",
);
assert.ok(
  /blockerTarget\(reason\)/.test(configureSrc),
  "fixBlocker must resolve the target with the hook's own parser",
);
assert.ok(
  /setActiveWallId\(t\.wallId\)/.test(configureSrc),
  "a blocker naming a wall must OPEN that wall - step 5 keeps the last tab",
);
assert.ok(
  /getVisibleSteps\(\)\.includes\(t\.step\)/.test(configureSrc),
  "a step this design does not show must not become a button",
);
// The preview screen renders the same component for reasons that are about
// the renderer, not about a field, so it passes no fix and keeps plain text.
assert.ok(
  !/fix=/.test(readFileSync(new URL("./app/preview.tsx", APP_ROOT), "utf8")),
  "the preview screen's blockers are not jumps",
);

console.log("...and the summary screen is wired to it, wall tab and all");

// ── Engineering refuses Generate, never a free LOOK (user, 2026-10-14) ──────
// Structural, because the way this breaks is one gate left on the wrong
// predicate: a preview locked again, or worse, a Generate let through from the
// preview screen, which used to trust that the configurator had checked.
{
  const hook = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
  const cfg = readFileSync(new URL("./app/configure.tsx", APP_ROOT), "utf8");
  const prev = readFileSync(new URL("./app/preview.tsx", APP_ROOT), "utf8");
  assert.ok(
    /if \(!forPreview\)\s*for \(const f of engineeringFlags\(state\)\)/.test(hook),
    "only the engineering refusals are skipped for a preview",
  );
  assert.ok(
    /generateBlockers\(wallCorners, true, allOptions\)\.length === 0/.test(hook),
    "canPreview is the same list with the refusals skipped",
  );
  assert.ok(
    cfg.includes('(dest === "generate" ? configure.canGenerate : configure.canPreview)'),
    "runGenerate gates a generate on canGenerate and a preview on canPreview",
  );
  assert.equal(
    (cfg.match(/handleGenerate\("(preview|scene)"\)\}\s*disabled=\{!configure\.canPreview/g) || []).length,
    2,
    "both free-look buttons use canPreview",
  );
  assert.ok(cfg.includes("engBlocked: JSON.stringify("), "the refusals ride to the preview");
  assert.ok(
    prev.includes("disabled={engBlocked.length > 0 ||"),
    "the preview's own Generate stays shut while engineering refuses",
  );
}
console.log("engineering refusals block Generate everywhere and no preview");
