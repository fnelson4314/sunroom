// THE HOME BUTTON SAYS WHAT LEAVING ACTUALLY COSTS (user, 2026-10-08).
//   node tests/leave_copy.test.mjs
//
// The old line -- "Anything you've changed since your last render will be
// lost" -- was false (edits ARE saved) and scared reps. Every message is now a
// fact about the code, and the one that says "saved" is made true by saving
// first. Lifts leaveCopy out of ExitToHome.tsx and sweeps every case, plus
// structural guards on the wiring that makes the words true.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const ts = (await import("typescript")).default;
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");

const exit = read("./components/ExitToHome.tsx");
const i = exit.indexOf("export function leaveCopy(");
const j = exit.indexOf("export default function ExitToHome");
const { leaveCopy } = new Function(
  `${ts.transpile(exit.slice(i, j).replace("export ", ""), { target: ts.ScriptTarget.ES2020 })}\nreturn { leaveCopy };`,
)();

const SCREENS = ["camera", "configure", "preview", "generate", "editor", "quote"];

// No row: the one case where leaving really loses everything, and it says so.
for (const s of SCREENS.filter((s) => s !== "generate")) {
  const c = leaveCopy(s, false, false);
  assert.ok(c.destructive && /hasn't been saved/.test(c.message), `${s}, unsaved: must warn`);
}
// A row: nothing anywhere claims a loss.
for (const s of SCREENS) for (const r of [false, true]) {
  const c = leaveCopy(s, true, r);
  assert.ok(!c.destructive, `${s}, saved: not a destructive action`);
  assert.ok(!/will be lost|discard/i.test(c.message), `${s}, saved: "${c.message}" claims a loss`);
}
// SAVE IS OFFERED IN THE DIALOG on an unsaved configurator, instead of a
// sentence sending the rep to find a button (user, 2026-10-08) -- and only
// there: no other screen has a configuration to save from.
for (const s of SCREENS) for (const saved of [false, true])
  assert.strictEqual(
    leaveCopy(s, saved, false).offerSave,
    s === "configure" && !saved,
    `${s}, saved=${saved}: offerSave`,
  );
assert.ok(!/Save draft first/.test(exit), "no more 'tap Save draft first'");
assert.ok(
  /alt: copy\.offerSave \? \{ text: "Save & exit", onPress: \(\) => openSaveDraft\(\) \}/.test(exit),
  "the dialog's Save button opens the configurator's own save box",
);
assert.ok(/setSaveDraftOpener\(\(\) => setShowSaveModal\(true\)\)/.test(read("./app/configure.tsx")));
assert.ok(/label=\{draftId \? "Update draft & exit" : "Save & exit"\}/.test(read("./app/configure.tsx")),
  "same words as the footer button it stands in for");
// The third button reaches the caller: DialogHost resolves "alt" for it and
// confirmLeave runs alt.onPress for exactly that result.
assert.ok(/onAlt=\{\(\) => finish\("alt"\)\}/.test(read("./components/DialogHost.tsx")));
assert.ok(/if \(result === "alt"\) alt\?\.onPress\(\);\s*else if \(result === true\) onConfirm\(\);/.test(read("./utils/confirm.ts")));

// The generate screen created its row first: never the unsaved warning there.
assert.ok(!leaveCopy("generate", false, false).destructive);
// Configure: saves, and is honest that the render is not redrawn.
assert.match(leaveCopy("configure", true, true).message, /render stays as it is/);
assert.ok(!/render/.test(leaveCopy("configure", true, false).message), "no render, no render talk");
assert.strictEqual(leaveCopy("configure", true, true).confirmText, "Save & go home");
// The old wording is gone for good.
assert.ok(!/since your last render/.test(exit));

// ── the wiring that makes "saved" true ───────────────────────────────────────
assert.ok(
  /if \(screen === "configure"\) await saveBeforeLeaving\(\);\s*goHome\(\);/.test(exit),
  "Home saves first, and ONLY on the configurator (it stays mounted under the editor)",
);
const cfg = read("./app/configure.tsx");
assert.ok(/setLeaveSaver\(\(\) => autoSaveRef\.current\(\)\)/.test(cfg), "configure registers its save");
assert.ok(!/lose all unsaved configuration/.test(cfg), "first-step Back no longer claims a loss");
assert.ok(/await autoSaveRef\.current\(\);\s*router\.back\(\);/.test(cfg), "first-step Back keeps the work");
const layout = read("./app/_layout.tsx");
for (const s of SCREENS)
  assert.ok(new RegExp(`<ExitToHome screen="${s}" />`).test(layout), `${s} names itself to the Home button`);

console.log("leave copy: unsaved warns, saved never claims a loss, configure saves before it leaves");
