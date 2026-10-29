// The room-wide automatic charges show as Auto-added pills on the wall step
// (user, 2026-10-21 siding, 2026-10-22 underbuild), wall by wall, from the
// SAME rules the price uses.
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(APP_ROOT, f), "utf8");

const step = read("components/configure/steps/Step5Walls.tsx");
assert.match(step, /sidingSqFt\(\{ \.\.\.st, walls: \[w\] \}\) > 0/, "siding: the priced rule, one wall at a time");
assert.match(step, /underbuildApplies\(st\)/, "underbuild: the priced WHEN rule");
assert.match(step, /underbuildSqFt\(\[w\]\) > 0/, "underbuild: the priced quantity, one wall at a time");
assert.match(step, /autoChargesByWall=\{autoChargesByWall\}/, "handed to the builder");

const hook = read("hooks/useConfigureState.ts");
assert.match(hook, /if \(!underbuildApplies\(state\)\) return null;/, "the price uses the same WHEN rule");
assert.match(hook, /const qty = underbuildSqFt\(activeWalls\(\)\);/, "the price uses the same quantity");

const wb = read("components/configure/WallBuilder.tsx");
assert.match(wb, /autoAddedOpts\.length > 0 \|\| autoCharges\.length > 0/, "the block shows for an auto charge alone");
assert.match(wb, /\{autoCharges\.map\(\(name\) => \(\s*<View key=\{name\} style=\{styles\.autoChip\}>/, "drawn as the same pill");

console.log("auto-added: siding and underbuild pills per wall, off the priced rules");

// The solid wing / gable panel (user, 2026-10-22), from the same gableLineFor
// the price uses, with its quantity (a gable is x2).
assert.match(step, /gableLineFor\(w\.id, w\.gableGlass, allOptions, false\)/, "solid panel: the priced rule");
assert.match(hook, /export function gableLineFor\(/, "the price's rule is the one exported");
console.log("auto-added: the solid wing/gable panel pill too");
