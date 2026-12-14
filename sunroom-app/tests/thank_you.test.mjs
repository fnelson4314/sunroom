// The thank-you letter replaced the customer share link (user, 2026-10-22).
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(APP_ROOT, f), "utf8").replace(/\r\n/g, "\n");
const ts = createRequire(import.meta.url)("typescript");

// The message is the user's, verbatim; lift the real functions.
const src = read("services/thankYou.ts") + read("services/thankYouIO.web.ts");
const lift = (name) => {
  const a = src.indexOf(`export function ${name}(`);
  return src.slice(a, src.indexOf("\n}\n", a) + 3).replace("export ", "");
};
const js = ts.transpileModule(lift("thankYouMessage") + lift("thankYouFilename"), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
const fns = (IS_DEMO) => new Function("IS_DEMO", js + "return { thankYouMessage, thankYouFilename };")(IS_DEMO);
assert.equal(fns(false).thankYouMessage(),
  "Thank you for trusting Champion to build your sunroom, we know it will be your favorite room in the house! " +
  "Communication is important to our relationship, so please feel free to call me anytime throughout your project if you have any questions.");
assert.ok(!fns(true).thankYouMessage().includes("Champion"), "demo mode never names Champion");
assert.equal(fns(false).thankYouFilename('Maria "M" Lopez/'), "Thank you - Maria M Lopez.pdf");

// The letter is built BEFORE the dialog, so the share sheet opens inside the tap.
const q = read("app/quote.tsx");
const h = q.match(/const handleThankYou = async \(\) => \{[\s\S]*?\n  \};/)[0];
assert.ok(h.indexOf("await buildThankYouPdf") < h.indexOf("emailThankYou("), "built first, shared from the tap");
const ed = read("app/editor.tsx");
assert.ok(!ed.includes("handleShare") && !ed.includes("Share.share"), "editor: the Share button is gone (user, 2026-10-26)");
for (const gone of ["createShareLink", "revokeShareLink", "handleShare", "shareToken"]) assert.ok(!q.includes(gone), `quote: ${gone} is gone`);
assert.ok(!read("services/api.ts").includes("/share"), "no share endpoints in the client");
assert.ok(!fs.existsSync(path.join(APP_ROOT, "../sunroom-backend/app/routers/share.py")), "no public share route");
assert.match(read("contexts/Auth.tsx"), /user_metadata\?\.phone/, "the rep's phone comes off the account");

// Email: the share sheet on every device (not gated on canShare, which a
// desktop Chrome can answer false), else a DOWNLOAD. Never a mailto: tab
// (user, 2026-10-22: on a laptop it opened Gmail with nothing attached).
{
  const a = src.indexOf("export async function emailThankYou(");
  const body = src.slice(a, src.indexOf("\n}\n", a) + 3).replace("export ", "");
  assert.ok(!/mailto:|location\.href/.test(body), "no mailto: fallback");
  const fn = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const run = async (share) => {
    let clicked = 0;
    const navigator = { clipboard: { writeText: async () => {} }, share, canShare: () => false };
    const document = { body: { appendChild() {} }, createElement: () => ({ click: () => clicked++, remove() {} }) };
    const URL = { createObjectURL: () => "blob:x", revokeObjectURL() {} };
    const File = class { constructor(b, n) { this.name = n; } };
    const emailThankYou = new Function("navigator", "document", "URL", "File", "setTimeout", fn + "return emailThankYou;")(navigator, document, URL, File, () => {});
    return [await emailThankYou(new Uint8Array(1), "t.pdf", "a@b.c"), clicked];
  };
  const err = (name) => async () => { const e = new Error(name); e.name = name; throw e; };
  assert.deepEqual(await run(async () => {}), ["shared", 0], "share sheet used even when canShare says no");
  assert.deepEqual(await run(undefined), ["downloaded", 1], "no share sheet: download");
  assert.deepEqual(await run(err("NotAllowedError")), ["downloaded", 1], "share fails: download");
  assert.deepEqual(await run(err("AbortError")), ["cancelled", 0], "rep cancelled: nothing more");
  assert.match(h, /how === "downloaded"[\s\S]*?notice\(/, "a download says where the letter went");
}

// See in 3D sits beside "See it on the photo now" on every step, not only the last.
const c = read("app/configure.tsx");
const minor = c.slice(c.indexOf("styles.minorRow"));
assert.match(minor.slice(0, 2200), /"See in 3D"[\s\S]*?handleGenerate\("scene"\)/, "3D on every step");
// Tight (small phone or larger text): short words so the footer is three rows
// on an iPhone SE at the largest text, and the full names stay for VoiceOver.
assert.match(minor.slice(0, 2200), /totalBelow \? "Update & exit" : "Update draft & exit"/, "short save label when the total sits beside it");
for (const [short, full] of [["On photo", "See it on the photo now"], ["In 3D", "See in 3D"], ["In the yard", "See it in the yard"]])
  assert.ok(minor.includes(`label={tight ? "${short}" : "${full}"}`) && minor.includes(`accessibilityLabel="${full}"`), `${full}: short when tight, named in full`);

// The step rail shows the current step even when Configure OPENS on it: the
// tab's own layout scrolls it into view once it is measured (it sat on
// Setup / Demo / Concrete at "7/9" in the iPhone SE simulator).
const rail = read("components/configure/StepRail.tsx");
assert.match(rail, /onLayout=\{\(e\) => measured\(s\.step, e\.nativeEvent\.layout\.x\)\}/, "tabs report their position");
assert.match(rail, /if \(step === current && shown\.current !== current\) reveal\(current, false\)/, "the current tab is revealed once measured");

console.log("thank-you letter: verbatim message, built before the tap, share link gone; 3D on every step");
