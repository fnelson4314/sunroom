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
// default-size text (iPad mini, largest standard text), added up from what is
// in the row (below), and a row that still does not fit wraps instead of
// drawing the buttons over the total.
const cfg = read("app/configure.tsx");
assert.match(cfg, /const footerTextW = textW \* \(wide \? 1 - 300 \/ screenW : 1\);/, "the footer's text width");
assert.match(cfg, /const footerW = footerTextW \* fontScale;/, "in points");
assert.match(cfg, /const roomy = !compact && !totalBelow && footerW >= footerWideNeed\(totalText, mainLabel, !isFirstStep, saveLabel, fontScale\);/, "roomy from the row's parts");
assert.match(cfg, /compact \? styles\.footerRowCompact : styles\.footerRowWrap/, "off a phone the row wraps");
assert.match(cfg, /footerRowWrap: \{ flexWrap: "wrap", rowGap: Space\.sm \}/);
// An iPhone on its side at the largest text: the footer filled the screen and
// pushed the free looks and Update draft & exit below the bottom (sweep,
// 2026-12-14). On a short screen the free-look hint gives up its line.
assert.match(cfg, /const short = screenH \/ fontScale < 520;/, "short in default-size text");
assert.match(cfg, /\{!compact && !short \? \(\s*<Text style=\{styles\.footerHint\}>/, "no hint on a short screen");
// Still too tall there with the save link on a row of its own: on a short
// screen off a phone it joins the free looks, which take their short words.
assert.match(cfg, /const freeShort = tight \|\| \(short && !compact\);/);
assert.match(cfg, /const saveInFree = isLastStep && short && !compact && !roomy && !totalBelow;/);
assert.match(cfg, /label=\{freeShort \? "On photo" : "See on photo"\}/);
assert.match(cfg, /\{saveInFree && \(\s*<View style=\{styles\.freeSave\}>/);
assert.match(cfg, /\{\(\(!roomy && !saveInFree\) \|\|/, "no second save link");
// Three long reasons above Generate took all of a 320 x 568 iPhone at the
// largest text (sweep, 2026-12-14): the list is capped and scrolls inside.
assert.match(cfg, /maxHeight=\{Math\.max\(48, Math\.round\(screenH \* \(short \? 0\.14 : 0\.25\)\)\)\}/);
// And the whole footer: on a short screen the last step's takes at most half
// of it and scrolls inside, so some of the step always shows.
assert.match(cfg, /<StickyFooter maxHeight=\{short && isLastStep \? Math\.round\(screenH \* 0\.5\) : undefined\}>/);
{
  const layout = read("components/ui/Layout.tsx");
  assert.match(layout, /if \(maxHeight == null\) return <View style=\{\[styles\.footer, style\]\}>\{inner\}<\/View>;/, "unchanged without a cap");
  assert.match(layout, /<View style=\{\[styles\.footer, \{ maxHeight \}, style\]\}>\s*<ScrollView ref=\{scroll\} style=\{styles\.footerScroll\}/);
  assert.match(layout, /scroll\.current\?\.flashScrollIndicators\(\)/, "shows that it scrolls");
  assert.match(layout, /footerScroll: \{ flexGrow: 0, flexShrink: 1 \}/);
  assert.match(layout, /flexShrink: 0,\s*backgroundColor: Colors\.surface,/, "the bar itself is still never squeezed");
}
{
  const note = read("components/ui/BlockedNote.tsx");
  assert.match(note, /<ScrollView style=\{\[styles\.list, \{ maxHeight \}\]\}/, "the capped list scrolls");
  assert.ok(!/function List\(/.test(note), "no component made inside render: it would remount and lose its scroll");
}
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
  const src = hook.slice(hook.indexOf("const LABEL_CHARS"), hook.indexOf("/** Below this width"));
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  const { footerRowNeed, footerWideNeed, labelWidth } = await import(`data:text/javascript,${encodeURIComponent(js)}`);
  // The parts measured: 16px gutters, total + 12, Back 68 + 8, the button's
  // 24 + 24 padding, 18px icon, 8px gap. Apple: "$13,223" 96.0, "Regenerate" 96.7.
  const parts = 32 + 96 + 12 + 76 + 74 + 97.7;
  assert.ok(footerRowNeed("$13,223", "Regenerate", true) >= parts && footerRowNeed("$13,223", "Regenerate", true) - parts < 3, "measured parts");
  // Labels from Apple's per-letter widths, never short of what the Mac
  // measured and at most 3 over. A flat 9.7 a letter made "Next: Summary"
  // 126 and cut it on a 402-point iPhone (final sweep, 2026-12-14).
  for (const [label, mac] of [["Next: Summary", 129.8], ["Regenerate", 97.7], ["Update draft & exit", 160.4], ["Back", 41.9], ["Next: Concrete", 127.4], ["Next: Electrical", 128.1], ["Next: Demo", 99.2]])
    assert.ok(labelWidth(label) >= mac && labelWidth(label) - mac < 3, `${label}: ${labelWidth(label).toFixed(1)} for ${mac}`);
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
  // Off a phone (an iPad, a phone on its side, a browser). Apple's font,
  // measured on the Mac (2026-12-14): the 31pt bold tabular total "$19,105,782"
  // 195.4 and "$99,999" 127.8; 18pt semibold "Update draft & exit" 160.4,
  // "Back" 41.9, "Next: Concrete" 127.4, "Next: Electrical" 128.1. A button is
  // 24 + 24 padding, an 18px icon and an 8px gap; the row 16px gutters, 16
  // after the total, 8 between buttons. The estimate may be generous, never
  // short.
  const btn = (label) => 74 + label;
  const truth = (totalW, labelW, back, saveW) =>
    32 + (totalW == null ? 0 : totalW + 16) + (saveW == null ? 0 : btn(saveW) + 8) + (back ? btn(41.9) + 8 : 0) + Math.max(168, btn(labelW));
  const mini = truth(195.4, 127.4, true, 160.4);
  assert.ok(mini > 756, "the iPad mini (A20 Pro) row the simulator drew over the total does not fit 756");
  assert.ok(footerWideNeed("$19,105,782", "Next: Concrete", true, "Update draft & exit") >= mini, "estimate not short (8 digits)");
  assert.ok(footerWideNeed("$99,999", "Next: Electrical", true, "Update draft & exit") >= truth(127.8, 128.1, true, 160.4), "estimate not short (5 digits)");
  assert.ok(footerWideNeed("$19,105,782", "Next: Concrete", true, null) <= 756, "without the save link that row fits the iPad mini");
  assert.ok(footerWideNeed("$99,999", "Next: Electrical", true, "Update draft & exit") <= 810, "a five-digit total keeps the link in the row on a 10.2\" iPad");
  // Mirror of configure.tsx off a phone: for every width and total, what is in
  // the row fits it.
  // At a larger text size only the words grow. The iPad mini (A20 Pro) at the
  // largest standard text (1.35) kept "$19,105,782", Back and "Next: Concrete"
  // on one row, Update draft & exit under it (simulator): 264 + 131 + 246 of
  // words and buttons, 697 of its 756 with the gutters and gaps.
  const big = 32 + 195.4 * 1.35 + 16 + (74 + 41.9 * 1.35) + 8 + (74 + 127.4 * 1.35);
  assert.ok(big <= 756, "the simulator's row fits");
  assert.ok(footerWideNeed("$19,105,782", "Next: Concrete", true, null, 1.35) >= big, "estimate not short at 1.35");
  assert.ok(footerWideNeed("$19,105,782", "Next: Concrete", true, null, 1.35) <= 756, "the total stays in the row there");
  assert.ok(footerWideNeed("$19,105,782", "Next: Concrete", true, "Update draft & exit", 1.35) > 756, "and the save link goes under it");
  const wideRow = (w, total, label, back, save, scale) => {
    const tight = w / scale < 360;
    const below = tight || w < footerWideNeed(total, label, back, null, scale);
    const roomy = !below && w >= footerWideNeed(total, label, back, save, scale);
    return footerWideNeed(below ? null : total, label, back, roomy ? save : null, scale);
  };
  for (const scale of [1, 1.12, 1.24, 1.35])
    for (let w = 480; w <= 1400; w++)
      for (const total of ["$0", "$13,223", "$134,223", "$999,999", "$19,105,782"])
        for (const [label, back] of [["Regenerate", true], ["Next: Electrical", true], ["Next: Demo", false]])
          assert.ok(wideRow(w, total, label, back, "Update draft & exit", scale) <= w, `wide footer row fits ${w} with ${total} at ${scale}`);
  const cfg = read("app/configure.tsx");
  assert.match(cfg, /const totalText = `\$\$\{total\.toLocaleString\(\)\}`;/);
  assert.match(cfg, /const nextNameFits =\s*!nextNamed \|\| !compact \|\| textW >= footerRowNeed\(tight \? null : totalText, `Next: \$\{nextLabel\}`, !isFirstStep\);/);
  assert.match(cfg, /const mainLabel = isLastStep\s*\? hasRender \? "Regenerate" : "Generate"\s*: nextNamed && nextNameFits \? `Next: \$\{nextLabel\}` : "Next";/);
  assert.match(cfg, /const totalBelow = tight \|\| \(compact\s*\? textW < footerRowNeed\(totalText, mainLabel, !isFirstStep\)\s*: footerW < footerWideNeed\(totalText, mainLabel, !isFirstStep, null, fontScale\)\);/);
  assert.equal((cfg.match(/label=\{mainLabel\}/g) || []).length, 2, "Next and Generate both wear the chosen label");
  assert.match(cfg, /\{!totalBelow && totalView\}/);
  assert.match(cfg, /\{totalBelow && totalView\}/);
  assert.match(cfg, /<View style=\{totalBelow \? styles\.minorLead : undefined\}>/);
  assert.match(cfg, /<View style=\{\[styles\.footerTotal, totalBelow && styles\.footerTotalInline\]\}>/);
}
console.log("simulator pass: a big total never cuts off Next or Regenerate on a phone");

// THE SWEEP'S APPLE WIDTHS AND THE ROOF-SHAPE SWITCH (2026-12-14). The device
// sweep now draws the app in a stand-in with Apple's character widths
// (scripts/device-sweep-apple-widths.json); these are AppKit's own figures
// for strings measured on the Mac, so the table cannot drift from them.
{
  const W = JSON.parse(read("scripts/device-sweep-apple-widths.json"));
  const ls = (w, s) => {
    const t = Object.entries(W.weights[w].ls).map(([k, v]) => [Number(k), v[0]]).sort((a, b) => a[0] - b[0]);
    if (s <= t[0][0]) return t[0][1];
    for (let i = 1; i < t.length; i++) if (s <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (s - t[i - 1][0])) / (t[i][0] - t[i - 1][0]);
    return (t[t.length - 1][1] * s) / t[t.length - 1][0];
  };
  const width = (text, size, w) => [...text].reduce((t, ch) => t + W.weights[w].em17[W.chars.indexOf(ch)] * size + ls(w, size), 0);
  // AppKit, NSFont.systemFont: [text, pt, weight, width].
  for (const [text, size, w, apple] of [
    ["Regenerate", 18, "600", 96.7], ["Generate", 18, "600", 77.3], ["Next", 18, "600", 39.2],
    ["888", 17, "600", 33.06], ["120", 17, "600", 29.1], ["ft", 15, "600", 11.36], ["in", 15, "600", 12.79],
    ["Next: Electrical", 17, "600", 119.87], ["Update draft & exit", 13, "400", 114.96], ["$13,223", 23, "700", 89.39],
  ]) {
    const got = width(text, size, w);
    assert.ok(got / apple > 0.98 && got / apple < 1.11, `${text} at ${size} pt ${w}: ${got.toFixed(1)} vs Apple ${apple}`);
  }
  // The existing roof's shape: "Studio: wings on A and C" is 178 pt in the
  // selected segment's 15 pt semibold, and half the switch on an iPhone SE
  // leaves about 146 for it. iOS shrinks a filled segment's label to 80% before
  // cutting it (adjustsFontSizeToFit), which just saves it at the default text
  // size; at the larger sizes (x1.3, its cap) it is 231 and was cut. On two
  // lines it fits at every size: no word is wider than the room, and greedy
  // wrapping needs two lines.
  const room = 146, big = 1.3;
  const studio = width("Studio: wings on A and C", 15, "600");
  assert.ok(studio > room && studio * big * 0.8 > room, "one line: cut at the larger text sizes on an SE");
  for (const label of ["Studio: wings on A and C", "Gable: gable over B"]) {
    const lines = [""];
    for (const word of label.split(" ")) {
      const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
      if (width(next, 15, "600") * big <= room) lines[lines.length - 1] = next;
      else lines.push(word);
    }
    assert.ok(lines.length <= 2 && lines.every((l) => width(l, 15, "600") * big <= room), `${label}: two lines at x1.3 (${lines.join(" / ")})`);
  }
  // On a 320 phone the switch sits indented under its heading: about 117 a
  // side. There iOS shrinks a two-line label (to 80% at most) rather than cut
  // it, and both fit two lines by then.
  for (const label of ["Studio: wings on A and C", "Gable: gable over B"]) {
    const lines = [""];
    for (const word of label.split(" ")) {
      const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
      if (width(next, 15, "600") * big * 0.8 <= 117) lines[lines.length - 1] = next;
      else lines.push(word);
    }
    assert.ok(lines.length <= 2, `${label}: two lines on a 320 phone at x1.3, shrunk (${lines.join(" / ")})`);
  }
  const seg = read("components/ui/Segmented.tsx");
  assert.match(seg, /lines = 1,/);
  assert.match(seg, /numberOfLines=\{lines\}/);
  assert.match(seg, /lines > 1 && styles\.labelWrap/);
  const walls = read("components/configure/steps/Step5Walls.tsx");
  assert.match(walls, /accessibilityLabel="Existing roof shape"\s*fill\s*lines=\{2\}/);
  for (const f of ["app/(tabs)/index.tsx", "app/feedback.tsx"])
    assert.doesNotMatch(read(f), /lines=\{2\}/, `${f}: one-word segments stay on one line`);
  // The deck skirting's siding direction (sweep, 2026-12-14): side by side,
  // padded, "Horizontal siding" and "Vertical siding" need 277 pt; under a
  // line item a 375 phone gives them about 288 and a 320 one about 233, so it
  // ran off the card on a zoomed phone at the default text size and on an SE
  // from x1.12. Filled and on two lines, each word fits half of the 320 row.
  const pair = 6 + 2 + 48 + width("Horizontal siding", 15, "600") + width("Vertical siding", 15, "500");
  assert.ok(pair > 233 && pair * 1.12 - 56 * 0.12 > 288, "side by side: off the card");
  const half = (233 - 6 - 2) / 2 - 8;
  for (const word of ["Horizontal", "siding", "Vertical"])
    assert.ok(width(word, 15, "600") * big <= half, `${word} fits half a 320 row at x1.3`);
  const deck = read("components/configure/steps/StepDeck.tsx");
  assert.match(deck, /accessibilityLabel="Siding direction"\s*fill\s*lines=\{2\}/);
  assert.doesNotMatch(deck.slice(deck.indexOf('"Lattice material"'), deck.indexOf('"Siding direction"')), /lines=/, "Vinyl / Wood stay one word each");
  // The admin feedback list's five filters with counts need 407 pt, more than
  // any phone: there they fill the row, counts only where they fit.
  const fb = read("app/feedback.tsx");
  assert.match(fb, /fill=\{phone\}\s*counts=\{!phone \|\| textW >= 410\}/);
  // Home's phone row (sweep, 2026-12-14): the name and price share what the
  // 92 pt picture, its 12 pt gap and the gutters leave. On a 320 phone at the
  // largest text, "Delgado" and "$64,980" side by side need more than that, and
  // the price ran off the screen; there the price goes under the name. Where it
  // stays beside the name, a six-figure price and the name's longest word fit.
  const home = read("app/(tabs)/index.tsx");
  assert.match(home, /const priceUnder = !grid && textW - 136 \/ fontScale < 160;/);
  assert.match(home, /<View style=\{priceUnder \? styles\.titleStack : styles\.titleLine\}>/);
  const side = (s, price) => width("Delgado", 18 * s, "600") + 12 + width(price, 18 * s, "600");
  for (const [screen, s] of [[320, 1], [320, 1.12], [320, 1.24], [320, 1.35], [360, 1.35], [375, 1.24], [375, 1.35], [390, 1.35]]) {
    const body = screen - 136;
    const under = body / s < 160;
    if (screen === 320 && s === 1.35) assert.ok(side(s, "$64,980") > body && under, "320 at x1.35: off the screen side by side, so under");
    if (!under) assert.ok(side(s, "$148,150") <= body, `${screen} at x${s}: the price fits beside the name`);
  }
  // Summary's "Estimated Total" row: with a five-figure total (127.8 pt at 31 pt
  // bold, measured on the Mac) it needs more than a 375 phone's 343 at the
  // largest text, so the row wraps and the total keeps to the right.
  assert.ok(width("Estimated Total", 18 * 1.35, "700") + 12 + 127.8 * 1.35 > 343, "side by side: off a 375 phone at x1.35");
  const sum = read("components/configure/steps/Step9Summary.tsx");
  assert.match(sum, /grandTotalRow: \{\s*flexDirection: "row",\s*flexWrap: "wrap",/);
  assert.match(sum, /grandTotalValue: \{\s*\.\.\.Numeric,\s*marginLeft: "auto",/);
  // The sign-in wordmark: 800 italic capitals with 2.5 tracking after each of
  // its 8 letters. Sized to its panel as if the tracking were not there, it
  // ran ~20 past the panel and ended in "…" on an iPhone held sideways and on
  // every iPad (final sweep, 2026-12-14). Now it fits at every tablet width,
  // with or without a notch side.
  const login = read("app/login.tsx");
  assert.match(login, /const markSize = wide \? Math\.max\(24, Math\.min\(56, Math\.floor\(\(panelW - 2\.5 \* 8\) \/ 5\.7\)\)\) : undefined;/);
  const mark = (m) => width("CHAMPION", m, "800") + 2.5 * 8;
  {
    const panel = Math.min(560, 852 * 0.44) - 48 * 2 - 59;
    assert.ok(mark(Math.floor(panel / 5.6)) > panel, "the old size overflowed an iPhone 15 held sideways");
  }
  for (let w = 820; w <= 1400; w += 2)
    for (const inset of [0, 47, 59, 62]) {
      const panel = Math.min(560, w * 0.44) - 48 * 2 - inset;
      const m = Math.max(24, Math.min(56, Math.floor((panel - 2.5 * 8) / 5.7)));
      assert.ok(mark(m) <= panel, `CHAMPION at ${m}pt fits its ${panel.toFixed(0)} panel (${w} wide, inset ${inset})`);
    }
  // The step menu's title on a 320 screen: beside Configure's back arrow, the
  // ≡ left "Configure" 79 of what it needs; it goes on every 320 screen.
  assert.ok(width("Configure", 18, "600") > 79, "Configure needs more than the 79 the ≡ left it");
  const flowNav = read("components/FlowNav.tsx");
  assert.match(flowNav, /const bareTrigger = textW < 300 \|\| usableW < 340;/);
  // At the largest text it had 109 for the 108.2 "Configure" needs at the
  // title's 1.3 cap (sweep); a 1.2 cap on a 320 screen leaves room to spare.
  assert.match(flowNav, /maxFontSizeMultiplier=\{usableW < 340 \? 1\.2 : 1\.3\}/);
  assert.ok(width("Configure", 18 * 1.2, "600") <= 109 - 8, "Configure at 1.2 has 8 pt to spare");
  // The session card on a 320 width at the largest text: the four specs wrap
  // and the deal switch shares the card's width (iPad Slide Over).
  const sess = read("app/session/[id].tsx");
  assert.ok(["16 ft", "12 ft", "8 ft", "192 sq ft"].reduce((t, v) => t + width(v, 18 * 1.35, "600"), 0) + 3 * 16 > 320 - 64, "four specs at x1.35 are wider than a 320 card");
  assert.match(sess, /specRow: \{ flexDirection: "row", flexWrap: "wrap", columnGap: Space\.lg, rowGap: Space\.sm \},/);
  assert.match(sess, /options=\{DEAL_STATUSES\}[\s\S]{0,260}fill=\{phone\}/);
}
console.log("simulator pass: the sweep's Apple widths match AppKit; the roof-shape and siding switches wrap on a small iPhone; the wordmark, step title and session card fit");

// A floating panel (photos, chat) stays inside the safe area like the menus:
// the iPhone Duo's cover screen has its status bar down the right side, and
// Take photo ran under it (sweep, 2026-12-14).
{
  const fp = read("components/ui/FloatPanel.tsx");
  assert.match(fp, /const insets = useSafeAreaInsets\(\);/);
  assert.match(fp, /const narrow = winW - insets\.left - insets\.right < width \+ 48;/);
  assert.match(fp, /paddingTop: Math\.max\(64, insets\.top \+ 48\),\s*paddingLeft: 16 \+ insets\.left,\s*paddingRight: 16 \+ insets\.right,\s*paddingBottom: 16 \+ insets\.bottom,/);
  // The AR screen runs edge to edge: its panel pads its words by the side
  // insets (the Duo's cover screen put Start under its status bar).
  const ar = read("app/ar-capture.tsx");
  assert.match(ar, /const insets = useSafeAreaInsets\(\);/);
  assert.match(ar, /paddingBottom: Space\.lg \+ screenBottom, paddingLeft: Space\.lg \+ \(isPhone \? insets\.left : 0\), paddingRight: Space\.lg \+ insets\.right/);
  assert.match(ar, /styles\.centered,\s*\{ paddingLeft: Space\.xl \+ insets\.left, paddingRight: Space\.xl \+ \(isPhone \? insets\.right : 0\) \},/);
}
console.log("simulator pass: floating panels keep inside the safe area");
