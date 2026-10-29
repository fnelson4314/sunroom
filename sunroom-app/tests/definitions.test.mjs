// The definitions worksheet (typed from Champion's PDF) and the wall step's
// Auto-added / Manually added split (user, 2026-10-26).
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(APP_ROOT, f), "utf8").replace(/\r\n/g, "\n");
const ts = createRequire(import.meta.url)("typescript");

// The data and its search, run for real (the file has no imports).
const js = ts.transpileModule(read("constants/definitions.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function("module", "exports", js)(mod, mod.exports);
const { DEFINITIONS, searchDefinitions } = mod.exports;

// All seven pages of the sheet.
assert.deepEqual(
  DEFINITIONS.map((s) => s.title.split(" ")[0]),
  ["Demo", "Concrete", "Deck", "Deck", "Wall", "Roof", "Electrical", "Miscellaneous"],
);
assert.ok(DEFINITIONS.reduce((n, s) => n + s.rows.length, 0) > 120, "every row was typed out");
const names = (q) => searchDefinitions(q).flatMap((s) => s.rows.map((r) => r.name));
assert.ok(names("skylight").length === 2, "search finds both skylights");
assert.ok(names("saw cuts piers").includes("Concrete Piers"), "finds a row matching every word");
assert.ok(!names("saw cuts piers").some((n) => /skylight/i.test(n)), "...and drops rows missing one");
assert.ok(names("velux").some((n) => /vented skylight/i.test(n)), "comments are searched too");
assert.equal(searchDefinitions("").length, DEFINITIONS.length, "empty search shows everything");
assert.equal(searchDefinitions("zzqx").length, 0);

// Reachable from every flow screen, and never in demo mode (it is Champion's).
const nav = read("components/FlowNav.tsx");
assert.match(nav, /inline && !IS_DEMO && <DefinitionsButton \/>/, "header button, wide screens");
assert.match(nav, /!IS_DEMO && \(\s*<Pressable[\s\S]{0,200}setSheet\("definitions"\)/, "phone menu row");

// What the rep TICKS is "Manually added", never "Auto-added": one test picks
// both the Additional options list and the split.
const wb = read("components/configure/WallBuilder.tsx");
assert.match(wb, /const addOnOptions = allOptions\.filter\(isManualWallAddOn\);/);
assert.match(wb, /autoAddedOpts = wallAddOnOpts\.filter\(\(o\) => !isManualWallAddOn\(o\)\)/);
assert.match(wb, /manualOpts = wallAddOnOpts\.filter\(isManualWallAddOn\)/);
assert.match(wb, />Manually added</);
const auto = wb.slice(wb.indexOf(">Auto-added<"), wb.indexOf("{hasDims && manualOpts"));
assert.ok(!/manualOpts/.test(auto), "manual options never render under Auto-added");

// The French door's own line is priced by picking a French door, so it is never
// a box under Additional options (user, 2026-10-26). Lift the real list and
// test the real names, Champion's and the demo's.
{
  const listSrc = wb.slice(wb.indexOf("const VISUALLY_HANDLED_KEYWORDS"), wb.indexOf("];", wb.indexOf("const VISUALLY_HANDLED_KEYWORDS")) + 2);
  const fnSrc = wb.slice(wb.indexOf("export function isManualWallAddOn"), wb.indexOf("\n}\n", wb.indexOf("export function isManualWallAddOn")) + 3).replace("export ", "");
  const mk = (IS_DEMO) => new Function("IS_DEMO", ts.transpileModule(listSrc + fnSrc, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText + "return isManualWallAddOn;")(IS_DEMO);
  assert.equal(mk(false)({ category: "wall_type", name: "Full View 21-LE Cambridge Double Door" }), false, "not an Additional option");
  assert.equal(mk(true)({ category: "wall_type", name: "Full View Premium Double Door" }), false, "nor in demo mode");
  assert.equal(mk(false)({ category: "wall_type", name: "Dog Door" }), true, "a real add-on still is");
  // Screen-room extras the screen room derives itself (user, 2026-10-26).
  for (const n of ["Screen Room Aluminum Handrails", "Additional Screen Door (screen rooms only)"])
    assert.equal(mk(false)({ category: "wall_type", name: n }), false, `${n} is not an Additional option`);
}

console.log("definitions: 8 sections searchable, header + phone menu, manual add-ons split from auto");
