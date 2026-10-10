// Runnable check for the feet+inches inputs. Mirrors splitFtIn / joinFtIn in
// components/ui/FtInInput.tsx — if you change the rule there, change it here.
//   node tests/ftin.test.mjs
import assert from "node:assert";

function splitFtIn(inches) {
  const n = parseFloat(inches);
  if (!isFinite(n) || n <= 0) return ["", ""];
  let ft = Math.floor(n / 12);
  let rem = Math.round((n - ft * 12) * 100) / 100;
  if (rem >= 12) { ft += 1; rem = 0; }
  return [ft ? String(ft) : "", rem ? String(rem) : ""];
}

function joinFtIn(ft, inch) {
  if (!ft.trim() && !inch.trim()) return "";
  const total = (parseFloat(ft) || 0) * 12 + (parseFloat(inch) || 0);
  return total > 0 ? String(Math.round(total * 100) / 100) : "";
}

// The inches box shows a 0 once the feet box has something. It is a
// PLACEHOLDER, never a value — as a real value you could not delete it, since
// emptying the box recomputed the same 0 straight back. It also clears on
// FOCUS, so the box is blank the moment it is tapped.
const zeroInch = (ft, inch, focused) => !inch && !!ft.trim() && !focused;

// Typing feet alone means whole feet: a flat 8ft wall is one keystroke.
assert.strictEqual(joinFtIn("8", ""), "96");
assert.deepStrictEqual(splitFtIn("96"), ["8", ""]);
assert.strictEqual(joinFtIn("8", "6"), "102");
assert.deepStrictEqual(splitFtIn("102"), ["8", "6"]);

// Under a foot: feet box blank, not "0".
assert.deepStrictEqual(splitFtIn("6"), ["", "6"]);
assert.strictEqual(joinFtIn("", "6"), "6");

// It appears as soon as feet has a value; an untouched field shows nothing in
// either box, and a typed inches value is a real value and not a placeholder.
assert.strictEqual(zeroInch("8", "", false), true);
assert.strictEqual(zeroInch("", "", false), false);
assert.strictEqual(zeroInch("8", "6", false), false);
assert.strictEqual(zeroInch("8", "", true), false, "focused = empty box");

// Empty in, empty out — an emptied field must clear the stored inches, not
// store "0", or a blank required field would read as answered and a blank wall
// would price as a real zero-size wall.
assert.strictEqual(joinFtIn("", ""), "");
assert.strictEqual(joinFtIn("0", "0"), "");
assert.strictEqual(joinFtIn("", "0"), "");
assert.deepStrictEqual(splitFtIn(""), ["", ""]);
assert.deepStrictEqual(splitFtIn("0"), ["", ""]);

// Every stored value the app already has must survive a round trip untouched,
// including the decimals distributeUnitWidths produces.
for (const v of ["96", "102", "144", "240", "36", "42", "18", "22", "132", "102.5", "48.5", "11.75"]) {
  const [f, i] = splitFtIn(v);
  assert.strictEqual(joinFtIn(f, i), v, `round trip: ${v} -> ${f}ft ${i}in`);
}

// Rounding must never produce "7 ft 12 in".
assert.deepStrictEqual(splitFtIn("95.999"), ["8", ""]);

// Junk in the box is 0, not NaN.
assert.strictEqual(joinFtIn("abc", "6"), "6");

console.log("ft+in: inches default to 0, empty stays empty, round trips exact");
