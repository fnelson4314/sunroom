// The SAME switch, driven through the real hook end to end — hydrate a saved
// design, tap the screen room in step 1, read the summary the rep reads.
//
// tests/line_switch_pricing.test.mjs pins the derivation. This pins the SCREEN,
// because "the helper is right" and "the summary is right" are different
// claims: the first version of this fix could have gated a function nothing on
// the path actually called, and the rep would have reported the same bug again
// (they did, for a different reason — see the restart table in AGENTS.md).
//
// Run against a checkout WITHOUT the fix and the switched-to screen room prints
// $20,992 of glass transom and glass kneewall it does not have.
//
//   node tests/line_switch_e2e.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const require_ = createRequire(APP_ROOT);
const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
const mod = { exports: {} };
new Function(
  "require",
  "module",
  "exports",
  ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText,
)(require_, mod, mod.exports);
const { useConfigureState } = mod.exports;

const CATALOG = [
  { id: "o-4wall", category: "wall_type", name: '4" Tan/Bronze Single Pane', unit_price: 60, unit_type: "sq_ft", sort_order: 3 },
  { id: "o-2wall", category: "wall_type", name: '2" Screen Wall Tan', unit_price: 18, unit_type: "sq_ft", sort_order: 1 },
  { id: "o-transom", category: "wall_type", name: "Transom Glass", unit_price: 44, unit_type: "sq_ft", sort_order: 20 },
  { id: "o-kneewall", category: "wall_type", name: "Kneewall Glass", unit_price: 38, unit_type: "sq_ft", sort_order: 21 },
];

const glassWall = (id) => ({
  id, widthIn: id === "B" ? "144" : "120", heightIn: "96", units: 1,
  panelTypes: ["fixed_glass"], unitMaterials: [{ transom: "glass", kneewall: "glass" }],
  unitTransomHeights: [""], unitKneewallHeights: [""], unitDoorStyles: ["sliding"],
  splitTransom: false, splitKneewall: false, solidPanelMaterial: "panel",
  unitWidths: [], unitLocked: [], gableGlass: null,
});
const screenWall = (id) => ({
  id, widthIn: id === "B" ? "144" : "120", heightIn: "96",
  unitWidths: ["48", "48", "48"], unitTypes: ["screen", "screen", "screen"],
  unitLocked: [false, false, false], gableGlass: null,
});

// A saved three-season design: 12ft + 10ft + 10ft of wall, transom and kneewall
// glass on all three — the shape autoSaveDraft writes into draft_state.
const SAVED_DRAFT = {
  selectedProductLine: { id: "pl-4", product_name: '4" Three Season', description: null, wall_system: "4_inch" },
  roofStyle: "studio",
  numberOfWalls: 3,
  mountHeight: "120",
  wallType: CATALOG[0],
  wallTypeByLine: { "pl-4": CATALOG[0] },
  walls: ["A", "B", "C"].map(glassWall),
  screenRoom: {
    walls: ["A", "B", "C"].map(screenWall),
    kneewall: { enabled: false, heightIn: "", solidStyle: "panel", walls: [] },
    chairrail: { enabled: false, heightIn: "", walls: [] },
    handrail: { enabled: false, walls: [] },
    transom: { enabled: false, heightIn: "" },
  },
  wallAddOns: {
    A: { "o-transom": "120", "o-kneewall": "120" },
    B: { "o-transom": "144", "o-kneewall": "144" },
    C: { "o-transom": "120", "o-kneewall": "120" },
  },
  lineItems: {}, lineItemDims: {}, roofAddOns: {},
  solidStyles: { transom: "panel", kneewall: "panel", wing: "panel" },
};

let api;
function Probe() {
  api = useConfigureState();
  return null;
}
act(() => {
  TestRenderer.create(React.createElement(Probe));
});

const glassIn = (lines) =>
  lines.filter((l) => /transom glass|kneewall glass/i.test(l.name));

// ── Reopen the saved session ────────────────────────────────────────────────
act(() => {
  api.hydrateFromDraft(SAVED_DRAFT, CATALOG);
});
const asSunroom = api.buildPriceBreakdown(CATALOG);
assert.equal(api.calculateTotal(CATALOG), 36352);
assert.equal(glassIn(asSunroom).length, 6, "the sunroom keeps its six glass lines");

// ── Back to step 1, tap the screen room (exactly what Step1Setup calls) ─────
act(() => {
  api.setProductLine({ id: "pl-2", product_name: '2" Screen Room', description: null, wall_system: "2_inch" });
});
assert.deepEqual(
  glassIn(api.buildPriceBreakdown(CATALOG)),
  [],
  "the screen room's summary must show no glass transom or glass kneewall",
);
assert.equal(api.calculateTotal(CATALOG), 0, "and must not charge for them either");

// ── Then pick the screen wall system, which is what the rep does next ───────
act(() => {
  api.setWallType(CATALOG[1], CATALOG);
});
const asScreen = api.buildPriceBreakdown(CATALOG);
assert.deepEqual(glassIn(asScreen), []);
// 12x8 + 10x8 + 10x8 ft of screen wall at $18.
assert.equal(api.calculateTotal(CATALOG), 4608);
assert.equal(asScreen.length, 3);

// ── Switch back: the sunroom is exactly as it was ───────────────────────────
act(() => {
  api.setProductLine(SAVED_DRAFT.selectedProductLine);
});
assert.deepEqual(api.buildPriceBreakdown(CATALOG), asSunroom);
assert.equal(api.calculateTotal(CATALOG), 36352);

console.log(
  "Line switch, end to end: a reopened sunroom switched to a screen room shows and charges no glass transom or kneewall, and switching back restores all $36,352 of it.",
);
