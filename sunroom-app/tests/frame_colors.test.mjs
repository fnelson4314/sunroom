// Runnable check for which frame colours a wall type offers.
//   node tests/frame_colors.test.mjs
//
// Mirrors frameColorsFor in hooks/useConfigureState.ts. It replaced THREE
// copies of `/tan|bronze/i` (WallBuilder's picker, ScreenRoomBuilder's picker,
// and the wallColor default), which all matched `6" Tan All-Season Vinyl` on
// "tan" and then offered bronze — a frame colour the all-season room does not
// sell. The last assert in this file is structural: it fails if any of those
// copies comes back.
import assert from "node:assert";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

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
  const src = readFileSync(new URL(f, APP_ROOT), "utf8");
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

// ── Base wall types group by GLASS SYSTEM, colour variants together ──────────
// Six 4" options in one wrapping row split the pairs across the wrap: white
// Single Pane ended row 1 and Tan/Bronze Single Pane began row 2 (user,
// 2026-09-16). Mirrors groupWallTypes / wallTypeFamily / wallTypeColorLabel.
const WALL_TYPE_COLOUR = /\b(tan\/bronze|white|tan|bronze)\b/i;
const wallTypeFamily = (name) =>
  name.replace(/^\d+"\s*/, "").replace(WALL_TYPE_COLOUR, "").replace(/\s+/g, " ").trim();
const wallTypeColorLabel = (name) => (name.match(WALL_TYPE_COLOUR) || [name])[0];
const groupWallTypes = (options) => {
  const out = [];
  for (const o of options) {
    const label = wallTypeFamily(o.name) || o.name;
    const g = out.find((x) => x.label === label);
    if (g) g.options.push(o);
    else out.push({ label, options: [o] });
  }
  return out;
};

// tan/bronze must be tried BEFORE tan — alternation is leftmost-first, so the
// short one matches inside the pair and leaves a stray "/Bronze" behind. Same
// trap as frameColorsFor testing bronze before tan, two functions above.
assert.strictEqual(wallTypeFamily('4" Tan/Bronze Single Pane'), "Single Pane");
assert.strictEqual(wallTypeColorLabel('4" Tan/Bronze Single Pane'), "Tan/Bronze");

// The 4" line: three families of two, in CATALOG order. Re-sorting would
// silently re-rank what the rep is shown first.
const four = [
  '4" White Convertible Screen Room', '4" Tan/Bronze Convertible Screen Room',
  '4" White Single Pane', '4" Tan/Bronze Single Pane',
  '4" White G1 Insulated', '4" Tan/Bronze G1 Insulated',
].map((name) => ({ name }));
assert.deepStrictEqual(
  groupWallTypes(four).map((g) => [g.label, g.options.map((o) => wallTypeColorLabel(o.name))]),
  [
    ["Convertible Screen Room", ["White", "Tan/Bronze"]],
    ["Single Pane", ["White", "Tan/Bronze"]],
    ["G1 Insulated", ["White", "Tan/Bronze"]],
  ],
);

// The colour sits at the END on a 2" screen wall and at the FRONT everywhere
// else, so it is stripped wherever it appears, not by position.
assert.strictEqual(wallTypeFamily('2" Screen Wall Tan/Bronze'), "Screen Wall");
// The 6" pair is White and TAN — not Tan/Bronze — and still groups as one.
assert.deepStrictEqual(
  groupWallTypes([{ name: '6" White All-Season Vinyl' }, { name: '6" Tan All-Season Vinyl' }]),
  [{ label: "All-Season Vinyl", options: [{ name: '6" White All-Season Vinyl' }, { name: '6" Tan All-Season Vinyl' }] }],
);

// An option with no colour word still SHOWS — its own group, its full name. A
// catalog rename must not make a purchasable wall type disappear from the list.
assert.deepStrictEqual(
  groupWallTypes([{ name: "Mystery Wall" }]).map((g) => g.label), ["Mystery Wall"],
);
assert.strictEqual(wallTypeColorLabel("Mystery Wall"), "Mystery Wall");
// Nothing is ever dropped, whatever the names.
assert.strictEqual(
  groupWallTypes(four).reduce((n, g) => n + g.options.length, 0), four.length,
);
console.log("wall types: grouped by glass system, colour variants paired, nothing dropped");
