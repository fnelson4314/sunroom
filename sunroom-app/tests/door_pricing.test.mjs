// Every HINGED door is a separate catalog item, and ENTRY was billing nothing.
//
// syncDoorStyleAddOns turned storm and french door styles into priced wallAddOns
// entries; entry was simply missing, so a rep could put a $6,487 Full View 21-LE
// Cambridge entry door on a wall and the quote would not move (user, 2026-09-13).
//
// Two things this pins, and the second is the one that actually bit:
//   1. entry maps to the Cambridge SINGLE, and the two Cambridge needles cannot
//      collide with each other.
//   2. The counts are RE-DERIVED when a draft is hydrated. They used to be
//      synced only from setUnitDoorStyle / setWallPanelType, so a saved design
//      kept whatever was stored and never gained the line — the rep had to
//      re-pick the style on every door. Same rule the gable pane count follows:
//      a stored copy of a derived value is always redundant or stale.
//
//   node tests/door_pricing.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
const fn = src.match(/function syncDoorStyleAddOns\([\s\S]*?\n\}/)[0];
const exports = {};
new Function(
  "exports",
  ts.transpileModule(`${fn}\nexports.sync = syncDoorStyleAddOns;`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText,
)(exports);
const sync = exports.sync;

// The real catalog rows, names and prices straight off the price list.
const CATALOG = [
  { id: "o-single", category: "wall_type", name: "Full View 21-LE Cambridge Door Single", unit_price: 6487 },
  { id: "o-double", category: "wall_type", name: "Full View 21-LE Cambridge Double Door", unit_price: 11645 },
  { id: "o-storm", category: "wall_type", name: "Storm Door", unit_price: 2655 },
  { id: "o-screen", category: "wall_type", name: "Additional Screen Door (screen rooms only)", unit_price: 1402 },
];
const wall = (panelTypes, unitDoorStyles) => ({ id: "B", panelTypes, unitDoorStyles });

// An entry door syncs the Cambridge SINGLE. The reported bug.
{
  const r = sync(wall(["fixed_glass", "door", "fixed_glass"], ["", "entry", ""]), {}, CATALOG);
  assert.equal(r["o-single"], "1");
  assert.ok(!("o-double" in r), "an entry door must never bill the DOUBLE");
}

// The two Cambridge needles must not collide — "cambridge door single" is not a
// substring of the double's name, and vice versa. Get this wrong and every
// entry door quietly bills $11,645.
// Tested in BOTH catalog orders. `find` returns the first match, so a needle
// loosened to just "cambridge" passes whenever the single happens to be listed
// first — and bills $11,645 for a $6,487 door the day the catalog comes back in
// the other order. The order is the server's, not ours.
for (const order of [CATALOG, [...CATALOG].reverse()]) {
  const e = sync(wall(["door"], ["entry"]), {}, order);
  const f = sync(wall(["door"], ["french"]), {}, order);
  assert.deepEqual(Object.keys(e), ["o-single"], "entry must bill the SINGLE in any catalog order");
  assert.deepEqual(Object.keys(f), ["o-double"], "french must bill the DOUBLE in any catalog order");
}

// Storm and french still work — this function already handled them, and a
// PARALLEL pricing path double-billed storm for one deploy on 2026-09-13.
{
  const r = sync(wall(["door", "door", "door"], ["storm", "french", "entry"]), {}, CATALOG);
  assert.equal(r["o-storm"], "1");
  assert.equal(r["o-double"], "1");
  assert.equal(r["o-single"], "1");
}

// Counted per unit.
assert.equal(sync(wall(["door", "door_t"], ["entry", "entry"]), {}, CATALOG)["o-single"], "2");

// A SLIDING door bills nothing: it is glass in the same frame and the wall's
// per-sq-ft price already carries it.
assert.deepEqual(sync(wall(["door"], ["sliding"]), {}, CATALOG), {});
// ...and so does the default when no style is recorded.
assert.deepEqual(sync(wall(["door"], []), {}, CATALOG), {});

// A non-door panel never bills, whatever stale style sits beside it —
// unitDoorStyles keeps its entry when a unit is switched back to a window.
assert.deepEqual(sync(wall(["fixed_glass", "oper_tk"], ["entry", "storm"]), {}, CATALOG), {});

// Switching the last entry door away REMOVES the line rather than stranding it.
{
  const r = sync(wall(["door"], ["sliding"]), { "o-single": "1" }, CATALOG);
  assert.ok(!("o-single" in r), "a stale entry-door charge must be cleared");
}

// Unrelated add-ons on the wall are preserved.
{
  const r = sync(wall(["door"], ["entry"]), { "o-other": "3" }, CATALOG);
  assert.equal(r["o-other"], "3");
}

// ── Re-derived on hydrate, not trusted from the row ─────────────────────────
// This is what made the fix invisible: the sync ran only on a style CHANGE, so
// reopening a saved design restored the stored counts and never looked again.
assert.ok(
  src
    .slice(src.indexOf("const hydrateFromDraft = ("))
    .slice(0, 4000)
    .includes("addOns[wall.id] = syncDoorStyleAddOns("),
  "hydrateFromDraft must re-derive the door add-ons — otherwise a saved design " +
    "never gains the line and the rep has to re-pick every door style",
);
// Idempotent: an already-correct draft must come back unchanged, or reopening a
// design would churn the row on every load.
{
  const w = wall(["door"], ["entry"]);
  const once = sync(w, {}, CATALOG);
  assert.deepEqual(sync(w, once, CATALOG), once);
}

// ── ONE pricing path ───────────────────────────────────────────────────────
// A parallel helper (doorLinesFor) double-billed storm doors for one deploy,
// because this function was missed on a case-sensitive grep for "Cambridge".
assert.ok(!/doorLinesFor/.test(src), "a second door-pricing path is back — it will double-bill");

console.log("door pricing: entry bills the Cambridge single, re-derived on load");
