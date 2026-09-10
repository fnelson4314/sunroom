// calculateTotal and buildPriceBreakdown are two ~250-line parallel
// implementations of the SAME money, and they have drifted twice: the gable
// undercharge ($42,920 across 14 saved drafts) and the phantom roof line
// (session 2c2233c7 printed four lines summing to $51,072 above an Estimated
// Total of $46,464). Nothing structural stops them drifting again -- the only
// thing that can is this: the total must always equal the sum of the lines
// printed above it, on every configuration the app can reach.
//
// Catalog fixture: REAL option names, categories and unit types, because the
// pricing code matches options by NAME. Prices are round placeholders -- the
// real ones are business-sensitive, the same rule demoPrices() follows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import { act, create } from "react-test-renderer";
import ts from "typescript";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(import.meta.url);
const here = (p) => new URL(p, import.meta.url);
const { options, product_lines } = JSON.parse(readFileSync(here("./__fixtures_catalog.json"), "utf8"));

const code = ts.transpileModule(readFileSync(here("./hooks/useConfigureState.ts"), "utf8"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", code)((n) => {
  if (n === "react-native") return { Platform: { OS: "web" } };
  if (n.startsWith("@/") || n.startsWith(".")) return new Proxy({}, { get: () => () => {} });
  return require(n);
}, mod, mod.exports);

let api;
function Probe() { api = mod.exports.useConfigureState(); return null; }
let tree;
await act(() => { tree = create(React.createElement(Probe)); });

const line = (sys) => product_lines.find((p) => p.wall_system === sys);
const named = (re) => options.find((o) => re.test(o.name));
const wallTypeFor = (sys) => named(new RegExp(sys === "2_inch" ? "screen" : sys === "6_inch" ? '6"' : '4"', "i")) ?? options[0];

// Object SHAPES are copied from what real saved drafts actually contain, not
// invented: quantities are STRINGS ("144"), gable glass is {glassType,
// solidStyle, count}, and chairrail/handrail come in a legacy form with no
// `walls` key. A generator that guesses these exercises nothing -- it just
// wanders into states the app cannot reach and reports them as bugs.
let rng = 987654321;
const rnd = () => (rng = (rng * 1664525 + 1013904223) >>> 0) / 4294967296;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const qty = () => pick(["1", "2", "12", "144", "0", ""]);
const gable = () => (rnd() < 0.45 ? null : {
  glassType: pick(["uninsulated", "g1", "solid"]),
  solidStyle: pick(["panel", "vinyl", "hardieboard"]),
  count: pick([0, 1, 2, 4]),
});
const dim = () => pick(["", "0", "48", "96", "144", "250", "400"]);
const wall = (id) => ({
  id, widthIn: dim(), heightIn: pick(["", "0", "84", "96", "120"]),
  units: 1 + Math.floor(rnd() * 4), unitWidths: [], unitLocked: [],
  panelTypes: Array.from({ length: 4 }, () => pick(["fixed", "oper", "oper_tk", "door", "door_t", "fixed_transom", "fixed_glass"])),
  unitMaterials: [], unitTransomHeights: [], unitKneewallHeights: [], unitDoorStyles: [],
  splitTransom: rnd() < 0.5, splitKneewall: rnd() < 0.5,
  solidPanelMaterial: pick(["panel", "vinyl", "hardieboard"]),
  gableGlass: gable(),
});
const screenWall = (id) => ({
  id, widthIn: dim(), heightIn: pick(["", "0", "84", "96"]),
  unitTypes: Array.from({ length: 3 }, () => pick(["screen", "door"])),
  unitWidths: [], unitLocked: [], gableGlass: gable(),
});
const maybeWalls = (ids) => (rnd() < 0.5 ? {} : { walls: rnd() < 0.4 ? [] : ids });

const cases = [];
for (let i = 0; i < 900; i++) {
  const sys = pick(["4_inch", "6_inch", "2_inch"]);
  const roofOnly = rnd() < 0.25;
  const ids = pick([["B"], ["A", "B"], ["B", "C"], ["A", "B", "C"]]);
  const lineItems = {};
  for (const o of options) if (rnd() < 0.10) lineItems[o.id] = qty();
  const wallAddOns = {};
  for (const id of ids) { wallAddOns[id] = {}; for (const o of options) if (rnd() < 0.06) wallAddOns[id][o.id] = qty(); }
  const roofAddOns = {};
  for (const o of options) if (rnd() < 0.08) roofAddOns[o.id] = qty();
  cases.push({
    selectedProductLine: line(sys), wallType: rnd() < 0.9 ? wallTypeFor(sys) : null,
    roofType: rnd() < 0.8 ? named(/roof/i) : null,
    roofStyle: roofOnly ? "roof_only" : pick(["gable", "studio", "under_existing"]),
    roofOnlySubStyle: pick([null, "studio", "gable"]),
    roofOnlyWidthIn: pick(["", "0", "120", "240", "480"]),
    roofOnlyDepthIn: pick(["", "0", "96", "144"]),
    roofOnlyWallHeightIn: pick(["", "96", "108"]),
    roofOnlyPostCount: pick(["", "2", "3", "5"]),
    roofOnlyWingLeft: rnd() < 0.3, roofOnlyWingRight: rnd() < 0.3,
    roofOnlyGableSolid: rnd() < 0.3,
    roofOnlySolidStyle: pick(["panel", "vinyl", "hardieboard"]),
    underExistingShape: pick([null, "flat", "sloped"]),
    walls: ids.map(wall), wallCombo: pick(["AB", "BC", "ABC"]),
    numberOfWalls: ids.length, includeGableWings: rnd() < 0.5,
    mountHeight: pick(["", "96", "120"]), projectionDistance: pick(["", "10", "14"]),
    wallColor: pick(["white", "tan", "bronze"]),
    defaultTransomHeightIn: pick(["", "12", "18"]), defaultKneewallHeightIn: pick(["", "24", "30"]),
    solidStyles: { kneewall: pick(["panel", "vinyl", "hardieboard"]), transom: pick(["panel", "vinyl"]), wing: pick(["panel", "hardieboard"]) },
    lineItems, lineItemDims: {}, wallAddOns, roofAddOns,
    screenRoom: {
      walls: ids.map(screenWall),
      kneewall: { enabled: rnd() < 0.5, heightIn: pick(["", "24"]), solidStyle: pick(["panel", "vinyl"]), ...maybeWalls(ids) },
      chairrail: { enabled: rnd() < 0.5, heightIn: pick(["", "36"]), ...maybeWalls(ids) },
      handrail: { enabled: rnd() < 0.5, ...maybeWalls(ids) },
      transom: { enabled: rnd() < 0.5, heightIn: pick(["", "12"]) },
      gableGlass: gable(),
    },
  });
}

const round = (n) => Math.round(n * 100) / 100;
let checked = 0;
const seen = new Set();
for (const state of cases) {
  await act(() => api.hydrateFromDraft(state));
  const total = api.calculateTotal(options);
  const items = api.buildPriceBreakdown(options);
  const sum = items.reduce((s, i) => s + i.amount, 0);
  checked++;
  for (const i of items) seen.add(i.name.replace(/\s—.*/, "").slice(0, 40));

  assert.ok(Number.isFinite(total), `total is not a number: ${total}`);
  assert.ok(items.every((i) => Number.isFinite(i.amount)), "a line item amount is not a number");
  assert.equal(round(total), round(sum),
    `the Estimated Total must equal the lines printed above it (delta ${round(sum - total)})`);
  assert.ok(total >= 0, `negative total ${total}`);
  assert.ok(items.every((i) => i.amount >= 0), "a negative line item");
}
await act(() => tree.unmount());
console.log(`Pricing: total equals the sum of its line items across ${checked} configurations (${seen.size} distinct line kinds exercised).`);
