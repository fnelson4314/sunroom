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

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(APP_ROOT);
const here = (p) => new URL(p, APP_ROOT);
const { options, product_lines } = JSON.parse(readFileSync(here("./tests/fixtures/catalog.json"), "utf8"));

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
    roofOnlyFrontPosts: pick(["", "2", "3", "5"]),
    roofOnlySidePosts: pick(["", "1", "3"]),
    roofOnlyWingLeft: rnd() < 0.3, roofOnlyWingRight: rnd() < 0.3,
    roofOnlyGableSolid: rnd() < 0.3,
    roofOnlyPierFootings: rnd() < 0.6,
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
  // The step rail's figures (user, 2026-10-26): they must add up to the total,
  // and a priced wall must show under step 5, not nowhere.
  const byStep = api.stepTotals(options);
  assert.equal(round(Object.values(byStep).reduce((a, b) => a + b, 0)), round(total),
    "the step rail's figures must add up to the total");
  if (items.some((i) => /^Wall /.test(i.name)))
    assert.ok(byStep[5] > 0, "walls are priced but step 5 shows nothing");
}
// ── PIER FOOTINGS (user, 2026-09-30) ─────────────────────────────────────
// One Concrete Piers per post the cover STANDS on: a studio's count across the
// front; a gable's front row plus its posts down each side (front + 2 x side).
const piers = named(/^concrete piers$/i);
const cover = (sub, extra = {}) => ({
  roofStyle: "roof_only", roofOnlySubStyle: sub, roofType: null,
  roofOnlyWidthIn: "240", roofOnlyDepthIn: "144", roofOnlyFrontPosts: "", roofOnlySidePosts: "",
  roofOnlyWingLeft: false, roofOnlyWingRight: false, roofOnlyGableSolid: false,
  roofOnlyPierFootings: true, walls: [], lineItems: {}, roofAddOns: {}, wallAddOns: {},
  ...extra,
});
const pierLine = () => api.buildPriceBreakdown(options).find((i) => i.name === piers.name);
await act(() => api.hydrateFromDraft(cover("studio")));
// 20 ft wide: ceil(20/8)+1 = 4 posts across the front.
assert.equal(pierLine()?.amount, piers.unit_price * 4, "studio: one pier per front post");
await act(() => api.hydrateFromDraft(cover("gable")));
// 12 ft projection: ceil(12/8)+1 = 3 per side, x2, + the centre post = 7.
assert.equal(pierLine()?.amount, piers.unit_price * 7, "gable: both side runs plus the centre post");
await act(() => api.hydrateFromDraft(cover("studio", { roofOnlyFrontPosts: "6" })));
assert.equal(pierLine()?.amount, piers.unit_price * 6, "the rep's post count drives the piers");
// A gable with the rep's own counts (user, 2026-10-11): 5 across the front, 3
// down each side = 11, odd.
await act(() => api.hydrateFromDraft(cover("gable", { roofOnlyFrontPosts: "5", roofOnlySidePosts: "3" })));
assert.equal(pierLine()?.amount, piers.unit_price * 11, "gable: front row + both sides");
// An even front cannot take the post out from under the peak: 4 becomes 5.
await act(() => api.hydrateFromDraft(cover("gable", { roofOnlyFrontPosts: "4" })));
assert.equal(pierLine()?.amount, piers.unit_price * 9, "gable: an even front rounds up to odd");
// A draft saved with the OLD single count keeps its posts: on a gable it meant
// positions down each side including both corners, so 4 is 3 a side + 3 = 9.
await act(() => api.hydrateFromDraft(cover("gable", { roofOnlyFrontPosts: undefined, roofOnlySidePosts: undefined, roofOnlyPostCount: "4" })));
assert.equal(pierLine()?.amount, piers.unit_price * 9, "an old gable override keeps its footings");
await act(() => api.hydrateFromDraft(cover("studio", { roofOnlyFrontPosts: undefined, roofOnlySidePosts: undefined, roofOnlyPostCount: "6" })));
assert.equal(pierLine()?.amount, piers.unit_price * 6, "an old studio override keeps its footings");
await act(() => api.hydrateFromDraft(cover("studio", { roofOnlyPierFootings: false })));
assert.equal(pierLine(), undefined, "unticked = no pier line");
// A draft saved BEFORE footings existed must not gain a line (and a new total)
// just by being reopened -- the quote screen persists a recomputed total.
const legacy = cover("studio");
delete legacy.roofOnlyPierFootings;
await act(() => api.hydrateFromDraft(legacy));
assert.equal(pierLine(), undefined, "an old draft hydrates with footings OFF");

// ── ORDER: the summary, the quote and the PDF read in STEP order ─────────
// demo(2) concrete(3) deck(4) walls(5) roof(6) electrical(7) misc(8).
const byCat = (c) => options.find((o) => o.category === c);
const stepOf = { demo: 2, concrete: 3, deck: 4, deck_options: 4, electrical: 7, miscellaneous: 8 };
const li = {};
for (const c of ["miscellaneous", "electrical", "deck", "concrete", "demo"]) li[byCat(c).id] = "1";
await act(() => api.hydrateFromDraft({
  ...cases.find((c) => c.roofStyle === "gable"),
  selectedProductLine: line("4_inch"),
  wallType: named(/^4" White Single Pane$/),
  // The fixture carries no base roof rows; the roof line only needs a price.
  roofType: { id: "roof", name: "Gable Test Roof", unit_price: 10, unit_type: "sq_ft", category: "roof_type" },
  roofStyle: "gable",
  walls: [{ ...wall("A"), widthIn: "120", heightIn: "96" }, { ...wall("B"), widthIn: "144", heightIn: "96" }],
  lineItems: li, wallAddOns: {}, roofAddOns: {},
}));
const names = api.buildPriceBreakdown(options).map((i) => i.name);
const stepFor = (n) => {
  const o = options.find((x) => x.name === n);
  if (o && stepOf[o.category]) return stepOf[o.category];
  if (/^Roof —/.test(n)) return 6;
  if (/^Wall /.test(n)) return 5;
  return null;
};
const steps = names.map(stepFor).filter((x) => x !== null);
assert.deepEqual(steps, [...steps].sort((x, y) => x - y), `breakdown out of step order: ${names.join(" | ")}`);
assert.ok(steps.includes(2) && steps.includes(5) && steps.includes(6) && steps.includes(8), "the order check saw every kind of line");

await act(() => tree.unmount());
console.log(`Pricing: total equals the sum of its line items across ${checked} configurations (${seen.size} distinct line kinds exercised).`);
