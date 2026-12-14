// What the iOS Simulator pass on the Mac found (2026-12-14) that the browser
// sweep could not: the real keyboard, and the step rail on a real launch.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// A ticked item's quantity takes the focus when the rep ticks it, not every
// time a step opens with a ticked item whose quantity is still empty (the
// keyboard covered half of Electrical on an iPhone SE).
const row = read("components/configure/LineItemRow.tsx");
assert.match(row, /const wasChecked = useRef\(isChecked\);/, "remembers whether it was ticked when it mounted");
assert.match(row, /const justTicked = isChecked && !wasChecked\.current;/, "ticked on this render");
assert.match(row, /autoFocus=\{justTicked && quantity === ""\}/, "focus only on a fresh tick");
assert.ok(!/autoFocus=\{quantity === ""\}/.test(row), "no focus just for an empty quantity");

console.log("simulator pass: quantity focus only on a fresh tick");

// Storage's refusal reads as something the rep can act on, not raw JSON.
const api = read("services/api.ts");
assert.match(api, /throw new Error\(photoUploadError\(uploadResponse\.status, await uploadResponse\.text\(\)\)\)/, "upload errors go through photoUploadError");
{
  const ts = (await import("node:module")).createRequire(import.meta.url)("typescript");
  const start = api.indexOf("export function photoUploadError");
  const src = api.slice(start, api.indexOf("\n}\n", start) + 3);
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  const { photoUploadError } = await import(`data:text/javascript,${encodeURIComponent(js)}`);
  const rls = '{"statusCode":"403","error":"Unauthorized","message":"new row violates row-level security policy","code":"AccessDenied"}';
  assert.strictEqual(photoUploadError(400, rls), "Photo upload failed: the upload was refused. Sign out and back in, then try again.");
  assert.strictEqual(photoUploadError(401, ""), "Photo upload failed: the upload was refused. Sign out and back in, then try again.");
  assert.strictEqual(photoUploadError(413, '{"statusCode":"413","error":"Payload too large","message":"The object exceeded the maximum allowed size"}'),
    "Photo upload failed: The object exceeded the maximum allowed size");
  assert.strictEqual(photoUploadError(502, "Bad gateway"), "Photo upload failed: Bad gateway");
  assert.strictEqual(photoUploadError(500, ""), "Photo upload failed: error 500");
}
console.log("simulator pass: a refused photo upload says what to do");

// The footer's one-row layout is chosen from the footer's own width in
// default-size text, and a row that still does not fit wraps instead of
// drawing the buttons over the total (iPad mini, largest standard text).
const cfg = read("app/configure.tsx");
assert.match(cfg, /const footerTextW = textW \* \(wide \? 1 - 300 \/ screenW : 1\);\n\s*const roomy = footerTextW >= 640;/, "roomy from the footer's text width");
assert.match(cfg, /compact \? styles\.footerRowCompact : styles\.footerRowWrap/, "off a phone the row wraps");
assert.match(cfg, /footerRowWrap: \{ flexWrap: "wrap", rowGap: Space\.sm \}/);
console.log("simulator pass: the footer row never draws over the total");

// The free links under the buttons wrap inside the footer: "In the yard" ran
// off a 320-wide phone at the largest standard text. The row reaches into the
// gutter on both sides by the links' own padding, and the total beside
// Update & exit keeps to the content edge.
assert.match(cfg, /freeMinor: \{ flexDirection: "row", flexWrap: "wrap", gap: Space\.xs, maxWidth: "100%" \}/, "the free links wrap");
assert.match(cfg, /minorRow: \{[^}]*marginLeft: -Space\.md,\s*marginRight: -Space\.md,/, "the minor row is out by the links' padding on both sides");
assert.match(cfg, /minorLead: \{ width: "100%", paddingRight: Space\.md,/, "the total stays at the content edge");
console.log("simulator pass: the free links wrap instead of running off a small phone");

// The quote footer wraps when one row does not fit: Export PDF ran off an iPad
// mini at the largest standard text while the row was "nowrap".
{
  const quote = read("app/quote.tsx");
  assert.match(quote, /footerRow: \{\s*flexDirection: "row",\s*flexWrap: "wrap",/, "the quote footer wraps");
  assert.match(quote, /footerGroupEnd: \{ justifyContent: "flex-end", flexGrow: 1, flexShrink: 0, maxWidth: "100%" \}/, "the leave-behinds take a line of their own, and wrap inside it");
}
console.log("simulator pass: the quote footer wraps instead of running off an iPad");

// Split-view iPad at the largest text: the Summary's free looks wrap. And a
// long Examples filter wraps inside its chip on a 320-wide phone.
assert.match(cfg, /freeButtons: \{ flexDirection: "row", flexWrap: "wrap", gap: Space\.sm, maxWidth: "100%" \}/, "Summary's free looks wrap");
{
  const ex = read("components/ExamplesSheet.tsx");
  assert.match(ex, /borderWidth: 1\.5,[\s\S]{0,200}maxWidth: "100%",\s*\},/, "a chip is never wider than the sheet");
  assert.match(ex, /chipText: \{ flexShrink: 1,/, "its value wraps inside it");
}
console.log("simulator pass: Summary's free looks and the Examples chips wrap");

// The quote footer is as wide as the sheet, so a 13-inch iPad keeps one row.
{
  const quote = read("app/quote.tsx");
  const layout = read("components/ui/Layout.tsx");
  assert.match(quote, /<StickyFooter innerStyle=\{styles\.footerColumn\}>/);
  assert.match(quote, /footerColumn: \{ maxWidth: 940 - 2 \* Space\.lg \}/);
  assert.match(quote, /scrollContent: \{\s*paddingVertical: Space\.xl,\s*paddingHorizontal: Space\.lg,\s*width: "100%",\s*maxWidth: 940,/, "the sheet the footer lines up with");
  assert.match(layout, /<Column style=\{\[styles\.footerInner, innerStyle\]\}>/);
}
console.log("simulator pass: the quote footer lines up with the sheet");

// Sign in: the safe-area inset adds to the form's right padding instead of
// replacing it (the fields ran to the edge of every upright iPhone).
{
  const login = read("app/login.tsx");
  assert.match(login, /paddingRight: Space\.xl \+ insets\.right \}/);
  assert.doesNotMatch(login, /paddingRight: insets\.right \}/);
}
console.log("simulator pass: the sign-in form keeps its right margin");

// Line items priced by W x L or A + B + C (Demo, Concrete, Deck, Roof, a
// wall's add-ons): every ft and in box holds its digits on every phone at
// every standard text size. They shared the row from a width of 0, and on a
// phone that left the feet box one digit and the inches box none (user,
// 2026-12-14). Widths of Apple's system font, measured on the Mac.
{
  const ts = (await import("node:module")).createRequire(import.meta.url)("typescript");
  const src = row.slice(row.indexOf("export function dimSizes"), row.indexOf("const formatUnitType"));
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  const { dimSizes } = await import(`data:text/javascript,${encodeURIComponent(js)}`);
  const SF = { d888: 33.06, d11: 15.94, d36: 21.53, ft: 11.36, in: 12.79, op: 10.28 };
  const frame = 2 + 2 * 8;
  for (const s of [0.82, 1, 1.12, 1.24, 1.35, 1.6, 2]) {
    const z = dimSizes(s);
    const t = Math.max(s, 1); // the font follows the phone; the boxes never shrink below 1x
    assert.ok(z.ft - frame - (4 + SF.ft) * t >= SF.d888 * t, `three feet digits fit at ${s}`);
    assert.ok(z.inch - frame - (4 + SF.in) * t >= Math.max(SF.d11, SF.d36) * t, `two inch digits fit at ${s}`);
    assert.ok(z.inch < z.ft, `inches stays the narrower box at ${s}`);
    assert.ok(z.op >= SF.op * t, `the sign fits its slot at ${s}`);
    assert.strictEqual(z.term, z.op + 6 + z.ft + 6 + z.inch, "a term is its sign, its two boxes and the gaps");
    // Starts right of the checkbox, so the sign never sits on it.
    assert.ok(16 + 22 + 14 - z.op - 6 >= 16, `the sign's slot is inside the row at ${s}`);
  }
  // The narrowest row: a 320 phone (an SE, or a mini on Display Zoom) at the
  // largest standard text, less the 16px gutters, the group's border, the
  // row's left padding and its 16px right padding.
  {
    const z = dimSizes(1.35);
    assert.ok(320 - 32 - 2 - (52 - z.op - 6) - 16 >= z.term, "a field fits a 320 phone at 1.35");
  }
  // An iPad mini upright at the default: A + B + C and the total on one line.
  {
    const z = dimSizes(1);
    assert.ok(3 * z.term + 3 * 8 + 100 <= 744 - 32 - 2 - (52 - z.op - 6) - 16, "A + B + C on one line on an iPad");
  }
  assert.doesNotMatch(row, /ROW_SHARE|flexBasis: 0/, "no field shares the row from 0 any more");
  assert.match(row, /const size = dimSizes\(useFontScale\(\)\);/);
  assert.match(row, /<View style=\{\[styles\.dimRow, \{ paddingLeft: NAME_LEFT - size\.op - OP_GAP \}\]\}>/, "fields line up with the name");
  assert.match(row, /<View key=\{i\} style=\{\[styles\.term, \{ width: size\.term \}\]\}>/);
  assert.match(row, /inchFlex=\{size\.inch \/ size\.ft\}/);
  assert.match(row, /style=\{\[styles\.quantityInput, styles\.dimBox\]\}/);
  assert.match(row, /dimBox: \{ paddingHorizontal: Space\.sm \}/);
  assert.match(row, /term: \{\s*flexDirection: "row",\s*alignItems: "center",\s*gap: OP_GAP,\s*maxWidth: "100%",\s*\}/, "a term takes the line at most");
  assert.match(row, /dimRow: \{\s*flexDirection: "row",\s*alignItems: "center",\s*flexWrap: "wrap",/, "the row wraps a term at a time");
  assert.match(row, /style=\{\[styles\.quantityInput, \{ minWidth: size\.quantity \}\]\}/, "the plain Quantity box grows with the text too");
  const ftin = read("components/ui/FtInInput.tsx");
  assert.match(ftin, /box,\s*inchFlex != null && \{ flex: inchFlex \},/, "the inches share overrides the default after the caller's style");
  assert.match(read("hooks/useIsPhone.ts"), /export function useFontScale\(\) \{\s*const \{ fontScale \} = useWindowDimensions\(\);\s*return fakeFontScale\(\) \?\? fontScale \?\? 1;/);
}
console.log("simulator pass: line item W x L and A + B + C boxes hold their digits on every phone");

// Configure's footer on a phone: Back, Next or Regenerate and the total in
// one row only when they fit, added up from Apple's font widths. "$13,223"
// left "Regenerate" short on an iPhone SE: the browser's narrower font only
// showed it at 360 wide (sweep, 2026-12-14).
{
  const ts = (await import("node:module")).createRequire(import.meta.url)("typescript");
  const hook = read("hooks/useIsPhone.ts");
  const src = hook.slice(hook.indexOf("export function footerRowNeed"), hook.indexOf("/** Below this width"));
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  const { footerRowNeed } = await import(`data:text/javascript,${encodeURIComponent(js)}`);
  // The parts measured: 16px gutters, total + 12, Back 68 + 8, the button's
  // 24 + 24 padding, 18px icon, 8px gap. Apple: "$13,223" 96.0, "Regenerate" 96.7.
  assert.ok(Math.abs(footerRowNeed("$13,223", "Regenerate", true) - (32 + 96 + 12 + 76 + 74 + 96.7)) < 1.5, "measured parts");
  assert.ok(footerRowNeed("$13,223", "Regenerate", true) > 375, "iPhone SE: a five-digit total goes below Regenerate");
  assert.ok(footerRowNeed("$13,223", "Regenerate", true) <= 393, "iPhone 15: it stays in the row");
  assert.ok(footerRowNeed("$4,440", "Regenerate", true) <= 375, "a four-digit total stays in the row on an SE");
  // Mirror of configure.tsx's choice; for every phone width and total, what
  // is in the row fits it.
  const choose = (w, total, last, render, firstStep, nextLabel) => {
    const compact = w < 480, tight = w < 360;
    const nextNamed = !!nextLabel && (firstStep || w >= 400);
    const nextNameFits = !nextNamed || !compact || w >= footerRowNeed(tight ? null : total, `Next: ${nextLabel}`, !firstStep);
    const label = last ? (render ? "Regenerate" : "Generate") : nextNamed && nextNameFits ? `Next: ${nextLabel}` : "Next";
    const below = tight || (compact && w < footerRowNeed(total, label, !firstStep));
    return footerRowNeed(below ? null : total, label, !firstStep);
  };
  for (let w = 320; w < 480; w++)
    for (const total of ["$0", "$4,440", "$13,223", "$134,223", "$999,999"])
      for (const [last, render, first, next] of [[true, true, false, null], [true, false, false, null], [false, false, false, "Electrical"], [false, false, false, "Concrete"], [false, false, true, "Demo"]])
        assert.ok(choose(w, total, last, render, first, next) <= w, `footer row fits ${w} with ${total}`);
  const cfg = read("app/configure.tsx");
  assert.match(cfg, /const totalText = `\$\$\{total\.toLocaleString\(\)\}`;/);
  assert.match(cfg, /const nextNameFits =\s*!nextNamed \|\| !compact \|\| textW >= footerRowNeed\(tight \? null : totalText, `Next: \$\{nextLabel\}`, !isFirstStep\);/);
  assert.match(cfg, /const mainLabel = isLastStep\s*\? hasRender \? "Regenerate" : "Generate"\s*: nextNamed && nextNameFits \? `Next: \$\{nextLabel\}` : "Next";/);
  assert.match(cfg, /const totalBelow = tight \|\| \(compact && textW < footerRowNeed\(totalText, mainLabel, !isFirstStep\)\);/);
  assert.equal((cfg.match(/label=\{mainLabel\}/g) || []).length, 2, "Next and Generate both wear the chosen label");
  assert.match(cfg, /\{!totalBelow && totalView\}/);
  assert.match(cfg, /\{totalBelow && totalView\}/);
  assert.match(cfg, /<View style=\{totalBelow \? styles\.minorLead : undefined\}>/);
  assert.match(cfg, /<View style=\{\[styles\.footerTotal, totalBelow && styles\.footerTotalInline\]\}>/);
}
console.log("simulator pass: a big total never cuts off Next or Regenerate on a phone");
