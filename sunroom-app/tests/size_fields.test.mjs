// The size columns (width_ft/depth_ft/height_ft) that Home, session detail, the
// quote and the CUSTOMER'S share page all read. A patio cover has no walls, so
// wall_data cannot answer it — the footprint travels separately in inches.
// Before this, every roof-only session stored NULL while draft_state held the
// real numbers, and the customer's own share page showed no size at all.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const source = readFileSync(new URL("./app/generate.tsx", APP_ROOT), "utf8");
const fn = source.match(/const sizeFields = \(wallData: any\[\]\) => \{[\s\S]*?\n  \};/)[0];

const build = (params) => {
  const exports = {};
  new Function("exports", "params", ts.transpileModule(
    `${fn}\nexports.sizeFields = sizeFields;`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText)(exports, params);
  return exports.sizeFields;
};

// A walled room reads wall_data and ignores the roof-only fields entirely.
const walls = [
  { id: "B", widthFt: "20", heightFt: "8" },
  { id: "A", widthFt: "12" },
];
const walled = build({ roofOnlyWidthIn: "120", roofOnlyDepthIn: "144", roofOnlyWallHeightIn: "84" })(walls);
assert.deepEqual(walled, { width_ft: 20, depth_ft: 12, height_ft: 8 });

// A patio cover has NO walls: the inches are the only record, converted to feet.
const cover = build({ roofOnlyWidthIn: "120", roofOnlyDepthIn: "144", roofOnlyWallHeightIn: "84" })([]);
assert.deepEqual(cover, { width_ft: 10, depth_ft: 12, height_ft: 7 });

// The real session 322b6521 that shipped with null columns.
assert.equal(build({ roofOnlyWidthIn: "120", roofOnlyDepthIn: "144" })([]).width_ft, 10);

// Feet are CEILED, the same inToCeilFt rule the wall payload uses — a cover
// measured 12ft 6in bills and displays as 13, never 12.5.
const part = build({ roofOnlyWidthIn: "150", roofOnlyDepthIn: "150" })([]);
assert.deepEqual([part.width_ft, part.depth_ft], [13, 13]);

// projectionDistance still wins over the roof-only depth for a walled room
// captured without a side wall — that path predates roof only and must not move.
const noSide = build({ projectionDistance: "14", roofOnlyDepthIn: "144" })([{ id: "B", widthFt: "20", heightFt: "8" }]);
assert.equal(noSide.depth_ft, 14);

// Nothing entered anywhere stays undefined, never 0 — Home hides the row on
// falsy, and "0 x 0 ft" under a real price reads as a broken session.
const empty = build({})([]);
assert.deepEqual(empty, { width_ft: undefined, depth_ft: undefined, height_ft: undefined });

console.log("size columns: a walled room reads wall_data, a patio cover falls back to its own footprint, nothing stores 0");
