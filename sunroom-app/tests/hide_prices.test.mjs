// The switch that hides every price from the customer.
//   node tests/hide_prices.test.mjs
//
// A running total that climbs while the rep is still configuring scares people
// before there is anything to explain (user, 2026-09-19). The rep blanks it with
// a LONG-PRESS on any price and brings it back the same way, so there is no
// button for the customer to notice and ask about.
//
// Two things here would fail silently and are the reason this file exists:
//
//  - A NEW PRICE THAT DOES NOT GO THROUGH <Money>. It renders a real number
//    while every other figure on the screen is masked, which is worse than not
//    having the feature at all -- the rep believes the screen is blank and it is
//    not. The sweep at the bottom is the guard, and it reads the SCREENS rather
//    than trusting that whoever adds the next price remembers.
//  - THE PRINTED QUOTE GOING BLANK. The proposal HTML, the PDF and the share
//    page are deliverables the rep hands over knowingly. A masked price on a
//    printed quote is a bug, and the mask must never reach them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import { act, create } from "react-test-renderer";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(APP_ROOT);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");

// ── The store and the component ─────────────────────────────────────────────
const stored = [];
let initial = null;
const code = ts.transpileModule(read("./components/ui/Money.tsx"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", code)((name) => {
  if (name === "react") return React;
  if (name === "react/jsx-runtime") return require("react/jsx-runtime");
  if (name === "react-native")
    return { Text: "Text", StyleSheet: { create: (o) => o } };
  if (name.includes("async-storage"))
    return {
      default: {
        getItem: () => Promise.resolve(initial),
        setItem: (k, v) => {
          stored.push(v);
          return Promise.resolve();
        },
      },
    };
  throw new Error("unstubbed import: " + name);
}, mod, mod.exports);

const Money = mod.exports.default;
const { toggleHidePrices, PRICE_MASK, HOLD_MS } = mod.exports;

const shown = (tree) => tree.root.findByType("Text").children.join("");

let tree;
act(() => {
  tree = create(React.createElement(Money, { text: "$36,352" }));
});
assert.equal(shown(tree), "$36,352", "a price shows by default");

// The mask is not a zero and not an empty string: it has to read to a customer
// as "not worked out yet", and it has to keep the row's shape so nothing
// re-flows on the way back.
assert.match(PRICE_MASK, /^\$/, "the mask must still look like a price field");
assert.ok(!/\d/.test(PRICE_MASK), "the mask must not contain a digit");

act(() => toggleHidePrices());
assert.equal(shown(tree), PRICE_MASK, "hidden: the price is masked");

act(() => toggleHidePrices());
assert.equal(shown(tree), "$36,352", "toggling back restores the real number");

// It is remembered, or the rep re-hides it on every screen for the whole
// appointment. A write that throws (private window, blocked site data) must not
// take the app down with it, which is why both calls are wrapped at the source.
assert.deepEqual(stored, ["1", "0"], "each toggle is persisted");

// Every price shares ONE switch -- two instances must agree, or the total says
// one thing while a line item says another.
let a, b;
act(() => {
  a = create(React.createElement(Money, { text: "$1" }));
  b = create(React.createElement(Money, { text: "$2" }));
});
act(() => toggleHidePrices());
assert.equal(shown(a), PRICE_MASK);
assert.equal(shown(b), PRICE_MASK, "one switch, every price");
act(() => toggleHidePrices());

// ── The total, or the options, on their own ────────────────────────────────
// (user, 2026-10-14). Holding the total hides the total everywhere it shows;
// holding ANY option's price hides EVERY option and leaves the total. What
// fails silently here is a key that leaks between the two groups, or a line
// keyed on its own so only that one line hides (the first build did that and
// the user corrected it the same day).
{
  const { toggleHidePrice } = mod.exports;
  let total1, total2, line, other, plain;
  act(() => {
    total1 = create(React.createElement(Money, { text: "$9", hideKey: "total" }));
    total2 = create(React.createElement(Money, { text: "$9", hideKey: "total" }));
    line = create(React.createElement(Money, { text: "$4", hideKey: "lines" }));
    other = create(React.createElement(Money, { text: "$5", hideKey: "lines" }));
    plain = create(React.createElement(Money, { text: "$6" }));
  });
  act(() => toggleHidePrice("total"));
  assert.equal(shown(total1), PRICE_MASK, "pressing the total hides it");
  assert.equal(shown(total2), PRICE_MASK, "...everywhere the total shows");
  assert.equal(shown(line), "$4", "...and leaves the options");
  assert.equal(shown(plain), "$6", "...and every other price");

  act(() => toggleHidePrice("lines"));
  assert.equal(shown(line), PRICE_MASK, "pressing an option hides it");
  assert.equal(shown(other), PRICE_MASK, "...and every other option with it");

  act(() => toggleHidePrice("total"));
  assert.equal(shown(total1), "$9", "pressing the total again brings it back");
  assert.equal(shown(line), PRICE_MASK, "...without bringing the options back");

  // The whole-screen switch still masks a keyed price: a rep who blanked the
  // configurator must not arrive at a summary with a live total on it.
  act(() => toggleHidePrices());
  assert.equal(shown(total1), PRICE_MASK, "the whole-screen switch masks keyed prices too");
  // ...and a press on that masked total brings the prices back, the way any
  // held price always has. Options the rep hid on purpose stay hidden.
  act(() => toggleHidePrice("total"));
  assert.equal(shown(total1), "$9");
  assert.equal(shown(plain), "$6");
  assert.equal(shown(line), PRICE_MASK);
  act(() => toggleHidePrice("lines"));
  assert.equal(shown(line), "$4");

  // Every option shares ONE key on both screens.
  for (const f of ["./components/configure/steps/Step9Summary.tsx", "./app/quote.tsx"]) {
    const src = read(f);
    assert.ok(src.includes('hideKey="lines"'), `${f}: options keyed "lines"`);
    assert.ok(!src.includes("hideKey={`line:"), `${f}: no option is keyed on its own`);
    assert.ok(src.includes('hideKey="total"'), `${f}: the total keyed "total"`);
  }
  for (const f of ["./app/configure.tsx", "./app/session/[id].tsx", "./app/(tabs)/index.tsx"])
    assert.ok(read(f).includes('hideKey="total"'), `${f}: the total keyed "total"`);

  // EVERYWHERE the total shows (user, 2026-10-14), including the places it
  // shows under another name: the quote's investment lines equal the total
  // whenever no discount is typed, so leaving them live printed the hidden
  // number one row down. And the saved versions in the editor, which printed
  // their totals as raw text with no switch at all.
  const quote = read("./app/quote.tsx");
  for (const v of ["factoryDirectInvestment", "totalInvestment", "amountFinanced"])
    assert.ok(
      new RegExp(`hideKey="total"[^>]*text=\\{money\\(${v}\\)\\}`).test(quote),
      `quote: ${v} hides with the total`,
    );
  // The monthly payments go with it (user, 2026-10-14): payment x term is the
  // total, so a live one gives it away.
  assert.equal((quote.match(/hideKey="total" text=\{monthlyFor\(/g) || []).length, 2,
    "quote: both monthly payments hide with the total");
  const strip = read("./components/CheckpointStrip.tsx");
  assert.ok(!/^\s*\{savedPrice\(/m.test(strip), "a version's price must go through <Money>");
  assert.equal((strip.match(/hideKey="total" text=\{savedPrice/g) || []).length, 2,
    "both version prices hide with the total");
  assert.ok(strip.includes('useHidePrices("total")'), "the version price difference masks too");
}

// ── The gesture ─────────────────────────────────────────────────────────────
// Driven through the props the component actually renders, because the gesture
// IS the feature -- there is no other control, and asserting that a prop is
// spelled a certain way is what let a dead onLongPress get this far.
const { setTimeout: sleep } = await import("node:timers/promises");
const props = () => tree.root.findByType("Text").props;

// The price must CLAIM the responder first. Without this the platform never
// calls onResponderGrant at all and the gesture is dead -- which is the shape
// the onLongPress bug took, so driving grant directly cannot be the only check.
assert.equal(
  props().onStartShouldSetResponder?.(),
  true,
  "a price must claim the responder, or the hold never starts",
);

// A HELD press toggles.
const hold = async () => {
  await act(async () => {
    props().onResponderGrant();
    await sleep(HOLD_MS + 80);
  });
};
await hold();
assert.equal(shown(tree), PRICE_MASK, "holding a price hides it");
await hold();
assert.equal(shown(tree), "$36,352", "holding again brings it back");

// A TAP does not. The rep is handing an iPad around a kitchen table; a price
// that flips on every stray touch is worse than one that never hides.
await act(async () => {
  props().onResponderGrant();
  props().onResponderRelease();
  await sleep(HOLD_MS + 80);
});
assert.equal(shown(tree), "$36,352", "a quick tap must not toggle");

// Neither does a SCROLL that happens to start on a price, which is the common
// way a finger rests on this text at all.
await act(async () => {
  props().onResponderGrant();
  props().onResponderTerminate();
  await sleep(HOLD_MS + 80);
});
assert.equal(shown(tree), "$36,352", "scrolling off a price must not toggle");

// ...and the props it hangs that on must be ones react-native-web's Text
// actually implements. It drops `onLongPress` on the floor -- no error, no
// warning, the gesture simply never fires on the web app, which is the only
// place reps run this. That is exactly how this shipped broken once.
{
  const src = read("./components/ui/Money.tsx");
  assert.ok(
    !/onLongPress\s*[=:]/.test(src),
    "onLongPress is not implemented by RNW Text -- it would be dead on web",
  );
  const rnwText = readFileSync(
    require.resolve("react-native-web/dist/cjs/exports/Text/index.js"),
    "utf8",
  );
  for (const prop of [
    "onStartShouldSetResponder",
    "onResponderGrant",
    "onResponderRelease",
    "onResponderTerminate",
  ]) {
    assert.ok(
      // The comma matters: it separates the bare prop from the …Capture
      // variant beside it, which RNW wires but this gesture does not use.
      rnwText.includes(prop + ","),
      `react-native-web's Text does not wire ${prop}; the gesture would be dead on web`,
    );
  }
}

// An iPad reads a long-press over text as "select this" and pops Safari's own
// callout instead -- the same collision just taken off the camera overlay.
assert.ok(
  /userSelect: "none"/.test(read("./components/ui/Money.tsx")),
  "a price must not be text-selectable, or the hold selects it instead",
);

// ── No price may bypass <Money> ─────────────────────────────────────────────
// A JSX money literal is `$` followed by a formatted number. In the screens the
// customer sees, every one of them must be inside a <Money>. Template-literal
// HTML (the proposal, the PDF, the share page) is exempt and checked separately
// below.
const SCREENS = [
  "./app/configure.tsx",
  "./app/quote.tsx",
  "./app/(tabs)/index.tsx",
  "./app/session/[id].tsx",
  "./components/configure/steps/Step9Summary.tsx",
  "./components/configure/steps/StepLineItems.tsx",
  "./components/configure/steps/Step6Roof.tsx",
  "./components/configure/LineItemRow.tsx",
  "./components/configure/WallBuilder.tsx",
  "./components/configure/ScreenRoomBuilder.tsx",
];
for (const p of SCREENS) {
  const src = read(p);
  assert.ok(
    src.includes('from "@/components/ui/Money"'),
    `${p} shows prices and must import Money`,
  );
  // A JSX price reads `>${n.toLocaleString()}` or `{money(n)}` sitting directly
  // inside a <Text>. Both spellings are gone from these files; anything new has
  // to be written as <Money>.
  for (const [re, what] of [
    [/<Text[^>]*>\s*\$\{?[A-Za-z_][\w.()[\] *+-]*\.toLocaleString\(\)/, "a raw $…toLocaleString() inside a <Text>"],
    [/<Text[^>]*>\s*\{money\(/, "a raw money() inside a <Text>"],
  ]) {
    const m = src.match(re);
    assert.ok(!m, `${p}: ${what} bypasses the hide switch -- ${m && m[0]}`);
  }
}

// ── ...and the printed quote never masks ────────────────────────────────────
// The proposal is built as an HTML STRING, so it cannot reach <Money> even by
// accident -- this pins that the totals are still interpolated raw into it, and
// that the mask is nowhere near the document the customer keeps.
{
  const src = read("./app/quote.tsx");
  assert.ok(
    src.includes("<td>${totalFormatted}</td>"),
    "the printed quote must still print the real total",
  );
  assert.ok(
    !/PRICE_MASK|useHidePrices/.test(src),
    "the quote screen must not reach into the switch itself; <Money> owns it",
  );
}

console.log(
  "hide prices: long-press masks every price, one switch, remembered, and the printed quote is untouched",
);
