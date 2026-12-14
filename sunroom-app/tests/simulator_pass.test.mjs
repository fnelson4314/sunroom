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
