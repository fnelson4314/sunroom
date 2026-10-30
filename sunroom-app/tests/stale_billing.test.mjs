// QA 2026-10-29: charges that outlive the choice that created them.
//   node tests/stale_billing.test.mjs     (from sunroom-app/)
//
// Each case failed against the code before the fix (QA report
// docs/QA_ADVERSARIAL_2026-10-29.md, findings 1, 2, 8 and 16).
//
// Drives the REAL hook with the same one-cell fake React as unit_lock.test.mjs.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const ts = (await import("typescript")).default;
const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
const catalog = JSON.parse(readFileSync(new URL("./tests/fixtures/catalog.json", APP_ROOT), "utf8"));
const opts = catalog.options;
const line = (ws) => catalog.product_lines.find((p) => p.wall_system === ws);

function freshHook() {
  const mod = { exports: {} };
  const cells = [];
  let idx = 0;
  const useState = (init) => {
    const i = idx++;
    if (!(i in cells)) cells[i] = typeof init === "function" ? init() : init;
    return [cells[i], (u) => { cells[i] = typeof u === "function" ? u(cells[i]) : u; }];
  };
  new Function("require", "module", "exports",
    ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText,
  )((n) => (n === "react" ? { useState } : {}), mod, mod.exports);
  return () => { idx = 0; return mod.exports.useConfigureState(); };
}

const sizeWalls = (r, ids, w, h) => ids.forEach((id) => {
  r().setWallDimension(id, "widthIn", w);
  r().setWallDimension(id, "heightIn", h);
});

let failed = 0;
const check = (name, fn) => {
  try { fn(); console.log("ok  ", name); }
  catch (e) { failed++; console.log("FAIL", name, "\n     ", e.message); }
};

// ── 1. A wall removed and added back comes back FRESH, but keeps its old
//       wall add-ons (transom glass billed at the new wall's full area).
check("a re-added wall does not inherit the removed wall's add-ons", () => {
  const r = freshHook();
  const wt = opts.find((o) => o.category === "wall_type" && /4" .*Single/i.test(o.name));
  r().setProductLine(line("4_inch"));
  r().setWallType(wt, opts);
  r().setRoofStyle("studio");
  r().setNumberOfWalls(3);
  sizeWalls(r, ["A", "B", "C"], "120", "96");
  const plain = r().calculateTotal(opts);

  r().setWallPanelType("C", 0, "fixed_transom", opts,
    { transom: "Transom Glass", kneewall: "Kneewall Glass" },
    [{ id: "fixed_transom", addOnFeatures: ["transom"] }]);
  r().setNumberOfWalls(2);
  r().setNumberOfWalls(3);
  sizeWalls(r, ["A", "B", "C"], "120", "96");

  const c = r().state.walls.find((w) => w.id === "C");
  assert.deepStrictEqual(c.panelTypes, ["fixed_glass"], "premise: wall C is rebuilt plain");
  const lines = r().buildPriceBreakdown(opts).map((l) => l.name);
  assert.ok(!lines.some((n) => /transom glass/i.test(n)),
    `a plain wall C still bills: ${lines.filter((n) => /transom/i.test(n)).join(", ")}`);
  assert.strictEqual(r().calculateTotal(opts), plain);
});

// ── 2. A screen room switched to Roof Only keeps billing the screen walls and
//       the handrail, on a patio cover that has no walls.
check("a patio cover bills no screen walls left over from a screen room", () => {
  const r = freshHook();
  const swt = opts.find((o) => /2" Screen Wall White/.test(o.name));
  r().setProductLine(line("2_inch"));
  r().setWallType(swt, opts);
  r().setRoofStyle("studio");
  r().setNumberOfWalls(3);
  sizeWalls(r, ["A", "B", "C"], "144", "96");
  r().setScreenHandrail(true);

  r().setRoofStyle("roof_only");
  r().setRoofOnlySubStyle("studio");
  r().setRoofOnlyWidthIn("240");
  r().setRoofOnlyDepthIn("144");
  r().setRoofOnlyWallHeightIn("96");

  const lines = r().buildPriceBreakdown(opts).map((l) => l.name);
  const wallish = lines.filter((n) => /^Wall [ABC]|handrail/i.test(n));
  assert.deepStrictEqual(wallish, [], `cover quote prints: ${wallish.join(", ")}`);
});

// ── 3. An "each" quantity is stored raw, so a typed "-10" (a Surface keyboard
//       does not stop it) prices a NEGATIVE line and lowers the total.
check("a negative quantity cannot lower the total", () => {
  const r = freshHook();
  const each = opts.find((o) => o.unit_type === "each" && o.unit_price > 0);
  r().toggleLineItem(each.id);
  r().setLineItemQuantity(each.id, "-10");
  assert.ok(r().calculateTotal(opts) >= 0, `total is ${r().calculateTotal(opts)}`);
});

// ── 4. A KEEP gap (a traced stone column, only offered under an existing
//       roof) survives switching the design to a new studio roof: the wall
//       still bills its width minus the column, and the renderer is still
//       sent an empty bay there.
check("a keep gap stops discounting the wall once the roof is new", () => {
  const r = freshHook();
  const wt = opts.find((o) => o.category === "wall_type" && /4" .*Single/i.test(o.name));
  r().setProductLine(line("4_inch"));
  r().setWallType(wt, opts);
  r().setRoofStyle("studio");
  r().setNumberOfWalls(3);
  sizeWalls(r, ["A", "B", "C"], "120", "96");
  const studio = r().calculateTotal(opts);
  r().setRoofStyle("under_existing");
  r().setWallFrameWidth("B", 0, "36");
  r().toggleWallFrameKeep("B", 0);
  r().setRoofStyle("studio");
  assert.strictEqual(r().calculateTotal(opts), studio, "wall B is billed short by the keep gap");
});

if (failed) { console.log(`\n${failed} QA regression(s) still reproduce`); process.exitCode = 1; }
