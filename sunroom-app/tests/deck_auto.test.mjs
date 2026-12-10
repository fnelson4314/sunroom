// NEW DECKS (user, 2026-11-24): what they add by themselves, and what is drawn.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const APP_ROOT = new URL("../", import.meta.url);
const require = createRequire(APP_ROOT);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const { options } = JSON.parse(read("tests/fixtures/catalog.json"));

// The REAL hook on one fake state cell.
const code = ts.transpileModule(read("hooks/useConfigureState.ts"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
let cell;
const React = {
  useState: (init) => {
    if (cell === undefined) cell = typeof init === "function" ? init() : init;
    return [cell, (f) => { cell = typeof f === "function" ? f(cell) : f; }];
  },
};
const mod = { exports: {} };
new Function("require", "module", "exports", code)(
  (n) =>
    n === "react" ? { ...React, default: React }
    : n === "react-native" ? { Platform: { OS: "web" } }
    : n.startsWith("@/") || n.startsWith(".") ? new Proxy({}, { get: () => () => {} })
    : require(n),
  mod, mod.exports,
);
const H = mod.exports;
const api = () => H.useConfigureState();
const id = (re) => options.find((o) => re.test(o.name)).id;
const set = (patch) => { api(); cell = { ...cell, ...patch }; };
const BASIC = id(/^Basic Deck/), POLY = id(/^Polydeck/), OPEN = id(/^Open Decking 5/), CEDAR = id(/^Cedar Open/);
const COMP = id(/^Open Decking Composite/), BEEF = id(/^Basic Beef/), OVER = id(/^Decks over 4ft/);
const LOW = id(/^Decks Within 18/), POST = id(/^6x6 Extra/), LAT = id(/Lattice/);
const VINYL = id(/^Vinyl Skirting Height/), BOARD = id(/^Composite Skirt/);
const walls = (...ids) => ids.map((i) => ({
  id: i, widthIn: "144", heightIn: "84", units: 2, panelTypes: ["fixed_glass", "fixed_glass"],
  unitMaterials: [], unitTransomHeights: [], unitKneewallHeights: [], unitDoorStyles: [],
  unitWidths: [], unitLocked: [], gableGlass: null,
}));
const auto = (patch) => {
  set({ roofStyle: "studio", walls: walls("A", "B", "C"), deckElevationIn: "", lineItems: {}, ...patch });
  return Object.fromEntries(H.deckAutoLines(cell, options).map((l) => [l.option.id, l.qty]));
};

// Which rows count as a new deck: the five, and nothing else.
assert.deepEqual(
  options.filter((o) => H.isNewDeck(o.name)).map((o) => o.id).sort(),
  [BASIC, POLY, OPEN, CEDAR, COMP].sort(),
);

// Elevation bands, boundaries included.
const at = (inches, items = { [BASIC]: "168" }) => auto({ lineItems: items, deckElevationIn: String(inches) });
assert.deepEqual(at(18), { [LOW]: 168 }, "18in is within 18in");
assert.deepEqual(at(18.5), {}, "just over is not");
assert.deepEqual(at(48), {}, "4 ft exactly is not over 4 ft");
assert.deepEqual(at(49), { [OVER]: 1 }, "rounded up to the foot");
assert.deepEqual(at(63), { [OVER]: 2 }, "5 ft 3 in is 6, so 2 (the definitions sheet)");
assert.deepEqual(at(60, { [OPEN]: "100" }), { [OVER]: 1 }, "open decking too");
assert.deepEqual(at(12, { [BASIC]: "168", [CEDAR]: "32" }), { [LOW]: 200 }, "every new deck's area");
assert.deepEqual(at(60, { [BEEF]: "168" }), {}, "a beef-up has no elevation");
assert.deepEqual(at(60, {}), {}, "a leftover elevation bills nothing with no deck");

// Gable posts: A and C only, and only the walls there are.
const gable = (ws, items = { [BASIC]: "168" }) => auto({ roofStyle: "gable", walls: walls(...ws), lineItems: items });
assert.deepEqual(gable(["A", "B", "C"]), { [POST]: 2 });
assert.deepEqual(gable(["A", "B"]), { [POST]: 1 });
assert.deepEqual(gable(["B"]), {});
assert.deepEqual(gable(["A", "B", "C"], { [OPEN]: "1" }), {}, "an open deck carries no gable");

// Never billed twice, and the quote's lines still add up.
const price = (oid) => options.find((o) => o.id === oid).unit_price;
set({ roofStyle: "studio", walls: walls("A", "B", "C"), deckElevationIn: "60", lineItems: { [BASIC]: "10", [OVER]: "7" } });
const lines = api().buildPriceBreakdown(options);
assert.equal(lines.filter((l) => /^Decks over/.test(l.name)).length, 1);
assert.ok(lines.find((l) => /^Decks over/.test(l.name)).auto, "marked auto for the summary");
assert.equal(api().calculateTotal(options), 10 * price(BASIC) + price(OVER));
assert.equal(lines.reduce((t, l) => t + l.amount, 0), api().calculateTotal(options));
// Not applicable: the typed amount is an ordinary row again.
set({ lineItems: { [BEEF]: "10", [OVER]: "7" } });
assert.equal(api().calculateTotal(options), 10 * price(BEEF) + 7 * price(OVER));

// What is drawn.
const deck = (items, elev = "60", extra = {}) => {
  set({ roofStyle: "studio", deckElevationIn: elev, lineItems: { [BASIC]: "1", ...items }, ...extra });
  return H.deckForBackend(cell, options);
};
assert.equal(deck({}).brace, true);
assert.equal(deck({}, "48").brace, false);
assert.equal(deck({ [LAT]: "1" }).brace, false, "lattice hides the bracing");
assert.equal(deck({ [LAT]: "1" }, "60", { latticeMaterial: "wood" }).lattice, "wood");
assert.equal(deck({ [VINYL]: "1" }, "20", { skirtingDir: "vertical" }).skirting, "vertical");
assert.equal(deck({ [BOARD]: "1" }).skirtBoard, true);
assert.equal(deck({}, ""), null, "no elevation, nothing to draw");
set({ deckElevationIn: "60", lineItems: { [OPEN]: "1" } });
assert.equal(H.deckForBackend(cell, options), null, "open decking is priced only");

// It reaches the renderer on every wall, and costs other designs nothing.
const sent = () => JSON.parse(api().buildGenerateParams("p", "", "", "", "", options).wallData);
deck({ [LAT]: "1" });
assert.ok(sent().every((w) => w.deck.elevIn === 60));
set({ lineItems: {} });
assert.ok(sent().every((w) => !("deck" in w) && !("foundation" in w)));

// Elevation is required, and the row jumps to the field.
set({ selectedProductLine: { wall_system: "4_inch" }, deckElevationIn: "", lineItems: { [BASIC]: "1" } });
const asks = (b) => b.includes("Step 4: enter the deck elevation");
assert.ok(asks(api().generateBlockers(null, false, options)) && asks(api().generateBlockers(null, true, options)));
assert.equal(H.blockerTarget("Step 4: enter the deck elevation").anchor, H.BLOCKER_ANCHORS.deckElevation);
set({ lineItems: { [OPEN]: "1" } });
assert.ok(asks(api().generateBlockers(null, false, options)) && !asks(api().generateBlockers(null, true, options)));

// The screen hides exactly what was auto-added.
const step = read("components/configure/steps/StepDeck.tsx");
assert.match(step, /!autoIds\.has\(o\.id\)/);
assert.match(step, /nativeID=\{BLOCKER_ANCHORS\.deckElevation\}/);
assert.equal(
  (read("app/configure.tsx").match(/can(Preview|Generate)\(wallCorners\)/g) ?? []).length, 0,
  "every gate gets the catalog",
);
console.log("decks: elevation bands, gable posts, no double billing, and what is drawn");
