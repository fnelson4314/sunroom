// WATCH MODE (user, 2026-10-17): a manager watching a rep is on the REAL flow
// screens with a WatchBar on top, read-only until Override.
//   node tests/watch_mode.test.mjs
//
// The store and the read-only guard run for real here (transpiled, with a fake
// document), because the guard is what keeps a watching manager's tap from
// changing a customer's design: a regex cannot tell a guard that blocks from
// one that is installed and then lets everything through.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const ts = (await import("typescript")).default;

// A fake page: capture listeners, and elements that know their guard/allow.
const handlers = {};
globalThis.document = {
  addEventListener: (type, fn, capture) => {
    assert.strictEqual(capture, true, `${type} must be a CAPTURE listener, or React sees it first`);
    (handlers[type] ??= []).push(fn);
  },
};
const el = ({ guard = false, allow = false } = {}) => ({
  closest: (sel) => (sel === "[data-watch-guard]" ? guard : sel === "[data-watch-allow]" ? allow : false) || null,
});
const fire = (type, target) => {
  const e = { type, target, stopped: false, prevented: false };
  e.stopPropagation = () => (e.stopped = true);
  e.preventDefault = () => (e.prevented = true);
  for (const h of handlers[type] ?? []) h(e);
  return e;
};

const mod = { exports: {} };
new Function("require", "module", "exports",
  ts.transpileModule(read("./services/watchMode.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText,
)((n) => (n === "react-native" ? { Platform: { OS: "web" } } : n === "react" ? { useSyncExternalStore: () => null } : {}), mod, mod.exports);
const W = mod.exports;

// Not watching: nothing is blocked, nothing is read-only.
assert.strictEqual(W.watchReadOnly("x"), false);
W.startWatch("row-1");
const body = el({ guard: true });
// Watching, no Override: a press or a keystroke in the screen body is swallowed.
let e = fire("click", body);
assert.ok(e.stopped && e.prevented, "a click in the screen is swallowed");
e = fire("pointerdown", body);
assert.ok(e.stopped && !e.prevented, "a press is stopped but NOT prevented: scrolling still works");
assert.ok(fire("keydown", body).prevented, "typing is blocked");
assert.ok(fire("beforeinput", body).prevented, "input is blocked");
// The step rail and wall tabs stay live; the header, dialogs and chat are
// outside the guard altogether.
assert.ok(!fire("click", el({ guard: true, allow: true })).stopped, "allowed controls work");
assert.ok(!fire("click", el()).stopped, "outside the screen body works");
assert.strictEqual(W.watchReadOnly("row-1"), true);
assert.strictEqual(W.watchReadOnly("other-row"), false, "read-only is about THIS row");

// Override: everything works, writes are the manager's, following stops.
W.setOverride(true);
assert.ok(!fire("click", body).stopped, "Override lets presses through");
assert.strictEqual(W.watchOverriding("row-1"), true);
assert.strictEqual(W.getWatch().follow, false, "overriding stops following");
W.markOverrideChange();
// Done flushes a pending save BEFORE going read-only, and reports a change.
let flushed = false;
const off = W.onOverrideFlush(async () => {
  assert.strictEqual(W.watchOverriding("row-1"), true, "the flush runs while still overriding");
  flushed = true;
});
assert.strictEqual(await W.finishOverride(), true, "Done reports that something changed");
assert.ok(flushed, "Done flushed the pending edit");
off();
assert.ok(fire("click", body).stopped, "after Done the screen is read-only again");
assert.strictEqual(W.getWatch().follow, true, "Done goes back to following the rep");
W.stopWatch();
assert.ok(!fire("click", body).stopped, "stopped watching: nothing blocked");

// ── The wiring ────────────────────────────────────────────────────────────
const layout = read("./app/_layout.tsx");
assert.ok(/screenLayout=\{\(\{ children(?:, route)? \}\) => \(\s*<View\s+style=\{\{ flex: 1 \}\}\s+\{\.\.\.\(\{ dataSet: \{ watchGuard: "1" \} \}/.test(layout),
  "every screen BODY is marked for the guard");
// Native has no document listeners: the same body claims touches while read-only.
assert.ok(/onStartShouldSetResponderCapture=\{Platform\.OS === "web" \? undefined : \(\) => watchReadOnly\(\)\}/.test(layout),
  "native: the screen body swallows presses while watching read-only");
assert.ok(/<WatchBar \/>/.test(layout), "the bar is in the root layout");
// BOTH step-rail variants: the phone strip AND the tablet sidebar. Only the
// strip had it, so a manager on an iPad could not step through without
// Override (user, 2026-10-20).
assert.strictEqual(read("./components/configure/StepRail.tsx").match(/dataSet: \{ watchAllow: "1" \}/g)?.length, 2, "both step rails stay tappable while watching");
// BOTH step-rail variants: the phone strip AND the tablet sidebar. Only the
// strip had it, so a manager on an iPad could not step through without
// Override (user, 2026-10-20).
assert.strictEqual(read("./components/configure/StepRail.tsx").match(/dataSet: \{ watchAllow: "1" \}/g)?.length, 2, "both step rails stay tappable while watching");
for (const f of ["./components/configure/StepRail.tsx", "./components/configure/WallTabs.tsx"])
  assert.ok(/dataSet: \{ watchAllow: "1" \}/.test(read(f)), `${f} stays tappable while watching`);

const entry = read("./app/watch/[id].tsx");
assert.ok(/enterSavedSession\(r\.row\);\s*[\s\S]{0,200}setLiveAuto\(false\);\s*startWatch\(id, r\.row\);\s*router\.replace\(watchTarget\(r\.row\)/.test(entry),
  "Watch opens the rep's REAL screen, with the live flag off (it would offer to delete the row)");
assert.ok(!/<Step1Setup|<PointsPhoto|<Step5Walls/.test(entry), "no custom mirror layout any more");

const cfg = read("./app/configure.tsx");
assert.ok(/if \(watchReadOnly\(activeDraftId\)\) return activeDraftId;/.test(cfg), "configure writes nothing while watching read-only");
assert.ok(/if \(watchReadOnly\(draftId\)\) \{\s*savedJsonRef\.current = json;\s*return;/.test(cfg), "and schedules no save");
assert.ok(/watchOverriding\(draftId\) \? \{ overrideAt: new Date\(\)\.toISOString\(\) \}/.test(cfg), "an override stamps overrideAt");
assert.ok(/if \(pendingSaveRef\.current\) return;[\s\S]{0,200}configure\.hydrateFromDraft\(ds, allOptions\)/.test(cfg),
  "the rep's row is adopted live, never over an edit still on its way");
assert.ok(/if \(!watch\?\.follow \|\| live\?\.screen !== "configure"\) return;\s*if \(live\.step\) setCurrentStep\(live\.step\);/.test(cfg),
  "following moves to the rep's step");
assert.ok(/onOverrideFlush\(async \(\) => \{/.test(cfg), "Done flushes configure's pending save");

const cam = read("./app/camera.tsx");
assert.ok(/const mid = watchRow\.live\?\.screen === "camera" \? watchRow\.live\?\.capture : null;/.test(cam),
  "the manager sees the rep's points mid-plot on the real overlay");
assert.ok(/if \(!watchRow \|\| watch\?\.override\) return;/.test(cam), "not over the manager's own override");
assert.ok(/if \(mode === "camera" && watch\)/.test(cam), "a watching manager never opens their own camera");
assert.ok(/p\.kind === "override" && void reload\(\)/.test(cam) && /getOverrideMark\(params\.draftId!\)/.test(cam),
  "the rep's camera takes a manager's moved points, ping or poll");

const exit = read("./components/ExitToHome.tsx");
assert.ok(/if \(getWatch\(\)\) \{\s*await finishOverride\(\);\s*stopWatch\(\);\s*goHome\(\);\s*return;/.test(exit),
  "Home ends the watch, never the save/discard dialog");
assert.ok(/if \(getWatch\(\)\) return;/.test(read("./app/quote.tsx")), "a watching manager's quote writes no total");

// A manager who navigates away from the rep's screen stops FOLLOWING rather
// than being snapped back (user, 2026-10-20: on a completed design they were
// pinned to Design/Quote). And a LIVE completed card offers Watch.
{
  const bar = read("./components/WatchBar.tsx");
  assert.ok(/prevPath\.current === target\.pathname && pathname !== target\.pathname/.test(bar), "leaving the rep's screen is detected");
  assert.ok(/if \(moved\) \{\s*setFollow\(false\);/.test(bar), "and turns following off instead of snapping back");
  assert.ok(/\(isSavedDraft \|\| watchesIt\) && !item\.archived/.test(read("./app/(tabs)/index.tsx")), "Watch shows on a live completed card");
}

// The Design screen follows the watched row's renders, so a rep's new version
// or touch-up shows there too, not only on Home and the quote (2026-10-29).
{
  const ed = read("./app/editor.tsx");
  assert.ok(/watch\.id === rowId \? watch\.row : null/.test(ed), "the editor reads the watched row");
  assert.ok(/setUrls\(next\);[\s\S]{0,200}setSelectedIndex\(idx\)/.test(ed), "and shows its renders");
  assert.ok(/reloadKey=\{watchKey\}/.test(ed), "and reloads the saved versions with them");
  assert.ok(/\[sessionId, loadAttempt, reloadKey\]/.test(read("./components/CheckpointStrip.tsx")), "the strip reloads on that key");
}

// ...and so does the quote. The flow menu used to hand the quote
// lastRender.renderUrls[0], the OLDEST render, which won over the row's pick
// (2026-10-29: Design showed the newest, Quote snapped back to the first).
{
  const nav = read("./components/FlowNav.tsx");
  const quoteJump = nav.slice(nav.indexOf('step.route === "/quote") {'));
  assert.ok(!/renderUrls\[0\]/.test(quoteJump.slice(0, 600)), "the flow menu's quote jump names no render");
  const q = read("./app/quote.tsx");
  assert.ok(/watch\.id === sessionId \? watch\.row\?\.render_url/.test(q), "the quote reads the watched row's render");
  assert.ok(/afterUrl = watchRender \|\| renderUrl \|\| session\?\.render_url/.test(q), "and shows it first");
}

console.log("watch mode: real screens, read-only guard, override flush, follow, points both ways");

// ── a watcher can open both free looks without Override (user, 2026-10-30) ──
{
  const cfg = read("./app/configure.tsx");
  assert.ok(/freeButtons, compact && styles\.freeButtonsFill\]\} \{\.\.\.WATCH_ALLOW\}/.test(cfg), "last step's free looks stay live");
  assert.ok(/<View style=\{styles\.freeMinor\} \{\.\.\.WATCH_ALLOW\}>/.test(cfg), "every step's free looks stay live");
  const pv = read("./app/preview.tsx");
  assert.ok(/<View \{\.\.\.WATCH_ALLOW\}>\s*<Button\s*label="Rotate in 3D"/.test(pv), "Rotate in 3D stays live");
  assert.ok(!/WATCH_ALLOW\}>\s*<Button[^>]*goGenerate/.test(pv), "Generate stays guarded");
  // Override with no real edit is not a change: no save, no chat on Done.
  assert.ok(/watchOverriding\(activeDraftId\) && !designChanged\(/.test(cfg), "a look-only override saves nothing");
}
console.log("watch mode: free looks open read-only, look-only override is no change");
