// Runnable check for which frame colours a wall type offers.
//   node __test_frame_colors.mjs
//
// Mirrors frameColorsFor in hooks/useConfigureState.ts. It replaced THREE
// copies of `/tan|bronze/i` (WallBuilder's picker, ScreenRoomBuilder's picker,
// and the wallColor default), which all matched `6" Tan All-Season Vinyl` on
// "tan" and then offered bronze — a frame colour the all-season room does not
// sell. The last assert in this file is structural: it fails if any of those
// copies comes back.
import assert from "node:assert";
import { readFileSync } from "node:fs";

function frameColorsFor(wallTypeName) {
  const n = wallTypeName ?? "";
  if (/bronze/i.test(n)) return ["tan", "bronze"];
  if (/tan/i.test(n)) return ["tan"];
  return [];
}

// The real catalog names, read off the options table 2026-09-07.
const WHITE = [
  '2" Screen Wall White',
  '4" White Convertible Screen Room',
  '4" White Single Pane',
  '4" White G1 Insulated',
  '6" White All-Season Vinyl',
];
const PAIRED = [
  '2" Screen Wall Tan/Bronze',
  '4" Tan/Bronze Convertible Screen Room',
  '4" Tan/Bronze Single Pane',
  '4" Tan/Bronze G1 Insulated',
];
const TAN_ONLY = ['6" Tan All-Season Vinyl'];

// A white type has no frame colour to choose, so no picker at all.
for (const n of WHITE) assert.deepStrictEqual(frameColorsFor(n), [], n);

// Every other system sells the pair.
for (const n of PAIRED) assert.deepStrictEqual(frameColorsFor(n), ["tan", "bronze"], n);

// THE BUG: all-season is tan only. One colour is not a choice, so the picker
// is hidden (`frameColors.length > 1` in both builders) rather than shown with
// a single button.
for (const n of TAN_ONLY) assert.deepStrictEqual(frameColorsFor(n), ["tan"], n);
for (const n of TAN_ONLY) assert.ok(!frameColorsFor(n).includes("bronze"), n);

// Bronze is tested before tan, because every paired name carries BOTH words.
// Reverse the order and the paired types collapse to tan-only.
assert.deepStrictEqual(frameColorsFor("4\" Tan/Bronze Single Pane"), ["tan", "bronze"]);

// Missing / empty names must not throw: a wall type is null until one is picked.
assert.deepStrictEqual(frameColorsFor(undefined), []);
assert.deepStrictEqual(frameColorsFor(null), []);
assert.deepStrictEqual(frameColorsFor(""), []);

// Switching wall types may not keep a colour the new type does not sell. This
// mirrors the wallColor branch in selectWallType.
function nextWallColor(prevColor, optionName) {
  const offered = frameColorsFor(optionName);
  if (!offered.length) return null;
  return prevColor && offered.includes(prevColor) ? prevColor : offered[0];
}
// A bronze 4" room switched to the tan-only all-season must NOT stay bronze.
assert.strictEqual(nextWallColor("bronze", '6" Tan All-Season Vinyl'), "tan");
// A tan room keeps tan.
assert.strictEqual(nextWallColor("tan", '6" Tan All-Season Vinyl'), "tan");
// Bronze survives a switch between two types that both sell it.
assert.strictEqual(nextWallColor("bronze", '4" Tan/Bronze Single Pane'), "bronze");
// A white type clears the colour rather than leaving a stale one on the canvas.
assert.strictEqual(nextWallColor("bronze", '6" White All-Season Vinyl'), null);
// Nothing chosen yet lands on the first colour offered, not on white.
assert.strictEqual(nextWallColor(null, '4" Tan/Bronze G1 Insulated'), "tan");

// STRUCTURAL: the three copies this function replaced must not come back. Each
// one independently decided whether bronze was on offer, and they were only
// ever right by coincidence.
for (const f of [
  "components/configure/WallBuilder.tsx",
  "components/configure/ScreenRoomBuilder.tsx",
  "hooks/useConfigureState.ts",
]) {
  const src = readFileSync(new URL(f, import.meta.url), "utf8");
  const copies = src.split("\n").filter(
    (l) => /\/tan\|bronze\/i/.test(l) && !l.trimStart().startsWith("*"),
  );
  assert.strictEqual(
    copies.length,
    0,
    `${f} tests /tan|bronze/i directly again — use frameColorsFor:\n  ${copies.join("\n  ")}`,
  );
}

console.log("OK  frame colours: white none, tan/bronze paired, all-season tan only");
