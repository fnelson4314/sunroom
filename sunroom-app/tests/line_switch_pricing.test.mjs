// Switching the product line must not carry the OLD line's money with it.
//
// The reported bug (user, 2026-09-19): configure a three-season sunroom, render
// it, then switch the line to a screen room to show the same customer the other
// product. The dimensions carry over on purpose (applyGlassDim/applyScreenDim
// write both builders), but the SUMMARY kept charging for glass transom and
// glass kneewall — options that belong to the glass builder, that a screen room
// has no screen to show, and that the rep therefore cannot uncheck. Both
// builders key their walls A/B/C, so `activeWalls()` (screen walls) met
// `state.wallAddOns[wall.id]` (glass add-ons) and the stale entries priced at
// wall AREA apiece. Price "completely wrong", in the rep's words.
//
// Pinned here: the add-on lines and the siding sq ft are both scoped to the
// ACTIVE room type, and nothing is DELETED on the switch — flipping back must
// find the sunroom still configured and still priced the same.
//
//   node tests/line_switch_pricing.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
const grab = (decl) => src.match(new RegExp(`${decl}[\\s\\S]*?\\r?\\n}`))[0];

const exports = {};
new Function(
  "exports",
  ts.transpileModule(
    [
      grab("const GABLE_OPTION_NAMES"),
      grab("function gableOptionIds"),
      grab("export function inToCeilFt"),
      src.slice(src.indexOf("type FramedWall ="), src.indexOf("/**", src.indexOf("export function builtUnitWidthsIn"))),
      grab("export function billedWallWidthIn"),
      grab("export function isScreenRoomLine"),
      // NO_TRANSOM_MAX_IN and transomAllowed: no transom on a 7 ft wall.
      src.slice(src.indexOf("export const NO_TRANSOM_MAX_IN"), src.indexOf("/** The same unit with its transom taken off. */")),
      grab("export function wallAddOnLines"),
      grab("export function sidingSqFt"),
      "exports.wallAddOnLines = wallAddOnLines;",
      "exports.sidingSqFt = sidingSqFt;",
      "exports.isScreenRoomLine = isScreenRoomLine;",
    ]
      .join("\n")
      .replace(/export function/g, "function"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText,
)(exports);
const { wallAddOnLines, sidingSqFt, isScreenRoomLine } = exports;

// Real catalog rows, names and prices off the price list.
const CATALOG = [
  { id: "o-transom", category: "wall_type", name: "Transom Glass", unit_price: 44, unit_type: "sq_ft" },
  { id: "o-kneewall", category: "wall_type", name: "Kneewall Glass", unit_price: 38, unit_type: "sq_ft" },
  { id: "o-storm", category: "wall_type", name: "Storm Door", unit_price: 2655, unit_type: "each" },
  { id: "o-bead", category: "wall_type", name: "Bead Board / Soffit / Vinyl Siding", unit_price: 17, unit_type: "sq_ft" },
  { id: "o-wing", category: "wall_type", name: "Solid Wing Panel", unit_price: 2538, unit_type: "each" },
];

const LINE = { screen: "2_inch", threeSeason: "4_inch", allSeason: "6_inch" };
const glassWall = (id, widthIn, heightIn) => ({
  id,
  widthIn,
  heightIn,
  units: 1,
  unitWidths: [widthIn],
  unitMaterials: [{ transom: "solid", kneewall: "solid" }],
  unitTransomHeights: ["18"],
  unitKneewallHeights: ["24"],
  gableGlass: null,
});
const screenWall = (id, widthIn, heightIn) => ({ id, widthIn, heightIn, unitTypes: [], unitWidths: [], gableGlass: null });

// One configured 12ft x 8ft three-season room: glass transom + glass kneewall on
// wall B, a storm door, and vinyl (clad) solid sections behind them.
const configured = (wall_system) => ({
  selectedProductLine: { id: `pl-${wall_system}`, wall_system },
  walls: [glassWall("B", "144", "96")],
  screenRoom: {
    walls: [screenWall("B", "144", "96")],
    kneewall: { enabled: false, heightIn: "", solidStyle: "panel", walls: [] },
    chairrail: { enabled: false, heightIn: "", walls: [] },
    handrail: { enabled: false, walls: [] },
    transom: { enabled: false, heightIn: "" },
  },
  wallAddOns: { B: { "o-transom": "96", "o-kneewall": "96", "o-storm": "1" } },
  solidStyles: { transom: "vinyl", kneewall: "vinyl", wing: "vinyl" },
  defaultTransomHeightIn: "18",
  defaultKneewallHeightIn: "24",
  mountHeight: "120",
  roofStyle: "studio",
});

// ── The sunroom prices exactly as before ────────────────────────────────────
const sunroom = configured(LINE.threeSeason);
const lines = wallAddOnLines(sunroom, CATALOG);
assert.deepEqual(
  lines.map((l) => [l.wallId, l.option.id, l.quantity, l.amount]),
  [
    // Transom and kneewall glass are quoted per wall AREA (12 x 8 = 96 sq ft),
    // not off the stored string; a door is priced each.
    ["B", "o-transom", 96, 44 * 96],
    ["B", "o-kneewall", 96, 38 * 96],
    ["B", "o-storm", 1, 2655],
  ],
);
// 12ft x 18in of vinyl transom + 12ft x 24in of vinyl kneewall, each dimension
// ceiled to feet: 12x2 + 12x2.
assert.equal(sidingSqFt(sunroom), 48);

// ── Switch the line to a screen room: none of it comes along ────────────────
const screenroom = configured(LINE.screen);
assert.ok(isScreenRoomLine(screenroom));
assert.deepEqual(
  wallAddOnLines(screenroom, CATALOG),
  [],
  "a screen room must not be charged for the glass builder's transom, kneewall or doors",
);
assert.equal(
  sidingSqFt(screenroom),
  0,
  "a screen room must not be charged Bead Board for the glass builder's solid sections",
);

// ── And switching BACK finds the sunroom intact ─────────────────────────────
// The add-ons are gated, never deleted, which is the promise wallTypeByLine
// already makes for the base wall type: a rep flipping lines to show the
// customer both products must not lose the room they configured.
assert.deepEqual(wallAddOnLines(configured(LINE.threeSeason), CATALOG), lines);
assert.equal(sidingSqFt(configured(LINE.allSeason)), 48, "6\" is a glass line too");

// ── The two derived lines that stay derived ─────────────────────────────────
// Gable/wing and Bead Board are priced from the config at pricing time, so a
// stored copy in wallAddOns (every pre-2026-08-24 draft has one) is skipped
// rather than double-counted.
const stale = configured(LINE.threeSeason);
stale.wallAddOns = { B: { "o-wing": "2", "o-bead": "300", "o-storm": "1" } };
assert.deepEqual(
  wallAddOnLines(stale, CATALOG).map((l) => l.option.id),
  ["o-storm"],
);

// ── The pricing functions go through this ONE derivation ────────────────────
// calculateTotal and buildPriceBreakdown had a copy each — the total and the
// list the customer reads disagreeing about a wall add-on is exactly the class
// of bug this replaces.
const callers = src.match(/wallAddOnLines\(state, allOptions\)/g) ?? [];
assert.equal(callers.length, 2, "calculateTotal and buildPriceBreakdown must both use wallAddOnLines");
assert.ok(
  !/activeWalls\(\)\.forEach[\s\S]{0,400}state\.wallAddOns/.test(src),
  "no pricing loop may read state.wallAddOns against the ACTIVE walls again",
);

console.log(
  "Product-line switch: glass add-ons and glass siding stay with the glass builder, the screen room prices only what it has, and switching back restores the sunroom.",
);
