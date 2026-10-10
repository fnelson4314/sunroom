// The walled roof had THREE copies of one calculation (getRoofCost,
// calculateTotal, buildPriceBreakdown) and their guards drifted: calculateTotal
// required width AND depth, the other two only that the cost was positive. A
// 1-wall nook has no projection, so depth is 0, and session 2c2233c7's quote
// printed a "(22+2) x (0+1) ft" roof line of $4,608 that the Estimated Total
// below it did not include — four lines summing to $51,072 over $46,464.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
// NB: walledRoofBilled's return TYPE annotation contains a "}" of its own, so
// match a brace that ENDS A LINE — the body's closing brace, not the type's.
// \r? on BOTH sides: this repo's working tree is mixed (FlowNav.tsx and
// quote.tsx are CRLF, editor.tsx and api.ts are LF), so a bare \n after the
// brace made this check pass or fail on the line endings of the file it reads
// rather than on the code in it. Every other source-extracting check here
// uses `\n}` with no trailing newline, which already matches either way.
const grab = (name) =>
  src.match(new RegExp(`export function ${name}[\\s\\S]*?\\r?\\n}\\r?\\n`))[0];

const exports = {};
new Function(
  "exports",
  ts.transpileModule(
    `${grab("inToCeilFt")}\n${grab("walledRoofBilled")}\nexports.walledRoofBilled = walledRoofBilled;`
      .replace(/export function/g, "function"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText,
)(exports);
const { walledRoofBilled } = exports;

const st = (walls, numberOfWalls, projectionDistance = "") => ({
  walls,
  numberOfWalls,
  projectionDistance,
});
const W = (id, widthIn) => ({ id, widthIn, heightIn: "96" });

// A 2-wall room reads its depth off the side wall: 22ft x 11ft -> 24 x 12.
const two = walledRoofBilled(st([W("B", "264"), W("A", "128")], 2));
assert.deepEqual([two.w, two.d, two.sqft], [24, 12, 288]);

// Inches ceil to feet BEFORE the overhang: 121in is 11ft, not 10.08.
assert.equal(walledRoofBilled(st([W("B", "264"), W("A", "121")], 2)).depth, 11);

// A 1-wall nook takes its depth from the projection, not a side wall.
const nook = walledRoofBilled(st([W("B", "264")], 1, "120"));
assert.deepEqual([nook.w, nook.d, nook.sqft], [24, 11, 264]);

// The real 2c2233c7: a nook with NO projection entered has no roof to bill. It
// must be 0 sq ft, not a 24 x 1 ft sliver — that sliver is the $4,608 line the
// customer's quote printed above a total that excluded it.
const bare = walledRoofBilled(st([W("B", "264")], 1, ""));
assert.equal(bare.sqft, 0, "a nook with no projection bills no roof");
assert.equal(bare.w, 0);
assert.equal(bare.d, 0);

// No width is equally no roof, whichever wall count.
assert.equal(walledRoofBilled(st([], 2)).sqft, 0);
assert.equal(walledRoofBilled(st([W("B", "0"), W("A", "120")], 2)).sqft, 0);
assert.equal(walledRoofBilled(st([W("B", "264")], 2)).sqft, 0);

// width/depth are still reported when nothing is billable, so a detail string
// can say WHICH dimension is missing instead of printing "0+2".
assert.equal(bare.width, 22);
assert.equal(bare.depth, 0);

console.log("walled roof: one definition for all three callers; no width or no depth bills no roof");
