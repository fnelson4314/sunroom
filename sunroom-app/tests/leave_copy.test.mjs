// THE HOME BUTTON SAYS WHAT LEAVING ACTUALLY COSTS (user, 2026-10-08), AND ON
// A SAVED DESIGN THAT CHANGED IT OFFERS SAVE / DISCARD / STAY (2026-10-11).
//   node tests/leave_copy.test.mjs
//
// The old line -- "Anything you've changed since your last render will be
// lost" -- was false (edits ARE saved) and scared reps. Every message is now a
// fact about the code, and the one that says "saved" is made true by saving
// first. Lifts leaveCopy, designChanges and discardToBaseline out of
// ExitToHome.tsx and sweeps them, plus structural guards on the wiring that
// makes the words true.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const ts = (await import("typescript")).default;
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const lift = (src, from, to) =>
  ts.transpile(src.slice(src.indexOf(from), src.indexOf(to)).replace(/export /g, ""), {
    target: ts.ScriptTarget.ES2020,
  });

const exit = read("./components/ExitToHome.tsx");
const calls = [];
const { leaveCopy, designChanges, nowFromDraftState, discardToBaseline } = new Function(
  "activateCheckpoint",
  "updateDraft",
  "updateSession",
  `${lift(exit, "export function designChanges(", "export default function ExitToHome")}
   return { leaveCopy, designChanges, nowFromDraftState, discardToBaseline };`,
)(
  async (id, cp) => calls.push(["activate", id, cp]),
  async (id, data) => calls.push(["updateDraft", id, data]),
  async (id, data) => calls.push(["updateSession", id, data]),
);

const SCREENS = ["camera", "configure", "preview", "generate", "editor", "quote"];

// No row: the one case where leaving really loses everything, and it says so.
for (const s of SCREENS.filter((s) => s !== "generate")) {
  const c = leaveCopy(s, false, false);
  assert.ok(c.destructive && /hasn't been saved/.test(c.message), `${s}, unsaved: must warn`);
}
// A row and nothing to compare against: nothing anywhere claims a loss.
for (const s of SCREENS) for (const r of [false, true]) {
  const c = leaveCopy(s, true, r);
  assert.ok(!c.destructive, `${s}, saved: not a destructive action`);
  assert.ok(!c.discardsChanges, `${s}, saved: nothing to discard`);
  assert.ok(!/will be lost|discard/i.test(c.message), `${s}, saved: "${c.message}" claims a loss`);
}
// SAVE IS OFFERED IN THE DIALOG on an unsaved configurator, instead of a
// sentence sending the rep to find a button (user, 2026-10-08) -- and only
// there: no other screen has a configuration to save from.
for (const s of SCREENS) for (const saved of [false, true])
  assert.strictEqual(
    leaveCopy(s, saved, false).saveText,
    s === "configure" && !saved ? "Save & exit" : null,
    `${s}, saved=${saved}: saveText`,
  );
assert.ok(!/Save draft first/.test(exit), "no more 'tap Save draft first'");
assert.ok(
  /onPress: saved \? saveAndGo : \(\) => openSaveDraft\(\)/.test(exit),
  "an unsaved design's Save opens the configurator's own save box; a saved one saves and goes home",
);
assert.ok(/setSaveDraftOpener\(\(\) => setShowSaveModal\(true\)\)/.test(read("./app/configure.tsx")));
{
  const cfg = read("./app/configure.tsx");
  assert.ok(/const saveLabel = draftId && !liveAuto \? "Update draft & exit" : "Save & exit";/.test(cfg)
    && /label=\{saveLabel\}/.test(cfg),
    "same words as the footer button it stands in for");
}
// The third button reaches the caller: DialogHost resolves "alt" for it and
// confirmLeave runs alt.onPress for exactly that result.
assert.ok(/onAlt=\{\(\) => finish\("alt"\)\}/.test(read("./components/DialogHost.tsx")));
assert.ok(/if \(result === "alt"\) alt\?\.onPress\(\);\s*else if \(result === true\) onConfirm\(\);/.test(read("./utils/confirm.ts")));
// ...and with three buttons they stack full width, so "Discard changes & go
// home" is read whole instead of cut to ~13 characters beside "Stay".
assert.ok(/buttonsUnderAlt: \{ marginTop: 0, flexDirection: "column" \}/.test(read("./components/ui/ConfirmModal.tsx")));

// The generate screen created its row first: never the unsaved warning there.
assert.ok(!leaveCopy("generate", false, false).destructive);
// Configure: saves, and is honest that the render is not redrawn.
assert.match(leaveCopy("configure", true, true).message, /render stays as it is/);
assert.ok(!/render/.test(leaveCopy("configure", true, false).message), "no render, no render talk");
assert.strictEqual(leaveCopy("configure", true, true).confirmText, "Save & go home");
// The old wording is gone for good.
assert.ok(!/since your last render/.test(exit));

// ── what changed since the design was opened ─────────────────────────────────
const base = {
  id: "row1",
  draftState: { a: 1, _meta: { wall_corners: "pts" } },
  sessionName: "Dixon",
  housePhotoUrl: "https://x/photo.jpg",
  activeCheckpoint: "cp3",
  renders: ["r1", "r2"],
  totalPrice: 50000,
  stateJson: '{"a":1}',
  corners: "pts",
};
const same = { stateJson: '{"a":1}', corners: "pts" };
assert.strictEqual(designChanges(null, "row1", same, ["r1"]), null, "no baseline, nothing to compare");
assert.strictEqual(designChanges(base, "other", same, ["r1"]), null, "a baseline for another design");
assert.deepStrictEqual(designChanges(base, "row1", same, ["r1", "r2"]),
  { changed: false, newRender: false, discardable: false });
assert.deepStrictEqual(designChanges(base, "row1", { ...same, stateJson: '{"a":2}' }, ["r1", "r2"]),
  { changed: true, newRender: false, discardable: true }, "a config edit");
assert.ok(designChanges(base, "row1", { ...same, corners: "moved" }, null).changed, "re-plotted points");
assert.ok(!designChanges(base, "row1", same, ["r1", "r2", "r3"]).changed, "a touch-up appends: not new");
assert.ok(!designChanges(base, "row1", same, ["r2"]).changed, "a picked variation: not new");
assert.deepStrictEqual(designChanges(base, "row1", same, ["n1"]),
  { changed: true, newRender: true, discardable: true }, "a new generation");
assert.strictEqual(designChanges({ ...base, activeCheckpoint: null }, "row1", same, ["n1"]).discardable,
  false, "a new render with no version to switch back to cannot be discarded");
assert.ok(!designChanges(base, "row1", null, null).changed, "nothing known now: no claim");
// The published copy compares in the configurator's own key order.
const state = { b: 2, a: 1 };
assert.deepStrictEqual(nowFromDraftState({ ...state, _meta: { wall_corners: "c", step: "4" } }),
  { stateJson: JSON.stringify(state), corners: "c" });
assert.strictEqual(nowFromDraftState(null), null);

// The changed dialog, on every screen that may offer it.
for (const s of SCREENS) {
  const c = leaveCopy(s, true, true, { changed: true, newRender: false, discardable: true });
  if (s === "generate") {
    assert.ok(!c.discardsChanges, "generate never discards: the render landing later would undo it");
    continue;
  }
  assert.strictEqual(c.saveText, "Save changes & go home", s);
  assert.strictEqual(c.confirmText, "Discard changes & go home", s);
  assert.strictEqual(c.cancelText, "Stay on this page", s);
  assert.ok(c.destructive && c.discardsChanges, s);
  assert.match(c.message, /back the way it was when you opened it/, s);
}
assert.match(leaveCopy("editor", true, true, { changed: true, newRender: true, discardable: true }).message,
  /render you made stays in the design's saved versions/);
assert.match(leaveCopy("camera", true, true, { changed: true, newRender: false, discardable: true }).message,
  /Points moved on this screen/);
assert.ok(!leaveCopy("quote", true, true, { changed: true, newRender: true, discardable: false }).discardsChanges,
  "not discardable means the plain dialog");
const unchanged = leaveCopy("configure", true, true, { changed: false, newRender: false, discardable: false });
assert.match(unchanged.message, /Nothing has changed/);
assert.ok(!/render stays/.test(unchanged.message) && unchanged.confirmText === "Go home");

// ── discard writes the opened design back, in the order that is correct ──────
await discardToBaseline(base, true);
assert.deepStrictEqual(calls.map((c) => c[0]), ["activate", "updateDraft", "updateSession"],
  "switch versions first (it copies its own config), then the opened config over it, then the total");
assert.deepStrictEqual(calls[0], ["activate", "row1", "cp3"]);
assert.deepStrictEqual(calls[1][2], {
  draft_state: base.draftState, session_name: "Dixon", house_photo_url: "https://x/photo.jpg",
}, "the RAW row, not the hydrated copy");
assert.deepStrictEqual(calls[2][2], { total_price: 50000 });
calls.length = 0;
await discardToBaseline({ ...base, sessionName: "", housePhotoUrl: null, totalPrice: undefined }, false);
assert.deepStrictEqual(calls.map((c) => c[0]), ["updateDraft"], "no new render, no version switch; no total, none sent");
assert.deepStrictEqual(calls[0][2], { draft_state: base.draftState }, "never blanks a name or photo");

// ── the wiring that makes "saved" true, and "discard" honest ─────────────────
assert.ok(
  /if \(screen === "configure"\) await saveBeforeLeaving\(\);\s*goHome\(\);/.test(exit),
  "Home saves first, and ONLY on the configurator (it stays mounted under the editor)",
);
assert.ok(
  /holdAutoSave\(true\);\s*try \{\s*await discardToBaseline/.test(exit),
  "auto-save is held BEFORE the copy goes back",
);
assert.ok(
  /await dropParkedDraft\(\{ draftId: b\.id, localId \}\);\s*goHome\(\);\s*\/\/[^\n]*\n[^\n]*\n\s*resetSession\(null\);/.test(exit),
  "a parked save is dropped, then home, then the session is reseeded from the row",
);
assert.ok(/designNow\(\) : nowFromDraftState\(draftState\)/.test(exit),
  "the live state only on the configurator, the published copy elsewhere");
const cfg = read("./app/configure.tsx");
assert.ok(/setLeaveSaver\(\(\) => autoSaveRef\.current\(\)\)/.test(cfg), "configure registers its save");
assert.ok(/setDesignNow\(\(\) => designNowRef\.current\(\)\)/.test(cfg), "configure registers what is on screen");
assert.ok(/if \(!navigation\.isFocused\(\) \|\| autoSaveHeld\(\)\) return;/.test(cfg), "a held save does not fire");
assert.ok(/useEffect\(\(\) => holdAutoSave\(false\), \[\]\);/.test(cfg), "the next configurator releases it");
assert.ok(
  /if \(draftId && savedJsonRef\.current === null && !liveAuto\) \{[\s\S]{0,1500}?rememberBaseline\(\{[\s\S]{0,700}?stateJson: JSON\.stringify\(state\)/.test(cfg),
  "the opened copy is taken on the FIRST state after the row loads, hydrated",
);
assert.ok(/loadedRowRef\.current = draft;/.test(cfg));
const session = read("./contexts/DesignSession.tsx");
assert.ok(/setBaseline\(\(prev\) => \(prev && prev\.id === b\.id \? prev : b\)\)/.test(session),
  "re-entering the configurator mid-visit never moves the opened copy");
assert.ok(/clearBaseline\(\);[\s\S]{0,300}?fetchSessions\(\);/.test(read("./app/(tabs)/index.tsx")),
  "back on Home, the visit is over");
assert.ok(/!sameDesign\(i, design\)/.test(read("./services/offlineQueue.ts")) &&
  /isGeneration\(i\) \|\| !sameDesign/.test(read("./services/offlineQueue.ts")),
  "dropping a parked draft never drops a parked render");
assert.ok(!/lose all unsaved configuration/.test(cfg), "first-step Back no longer claims a loss");
assert.ok(/await autoSaveRef\.current\(\);\s*router\.back\(\);/.test(cfg), "first-step Back keeps the work");
const layout = read("./app/_layout.tsx");
for (const s of SCREENS)
  assert.ok(new RegExp(`headerRight: flowTools\\("${s}"\\)`).test(layout), `${s} names itself to the Home button`);
assert.ok(/<ExitToHome screen=\{screen\} \/>/.test(layout), "flowTools hands the name on");

// NOTHING CHANGED MUST READ AS NOTHING CHANGED (user, 2026-10-28: quote ->
// Edit configuration -> back -> Home offered "Save your changes?" on every
// saved design). Two causes, both measured in a browser on real drafts:
// the configurator's snapshot carried the row's _meta (hydrate spreads it into
// state) while the other screens' copy has it stripped, and the other screens
// compared the RAW row against the HYDRATED baseline (54 of 60 drafts differ).
assert.ok(/const \{ _meta, \.\.\.rest \} = JSON\.parse\(JSON\.stringify\(state\)\);\s*return rest;/
  .test(read("./hooks/useConfigureState.ts")), "serializeForDraft leaves _meta out");
assert.ok(/corners: meta\.wall_corners \?\? "",\s*\}\);[\s\S]{0,500}?setDraftState\(\{ \.\.\.state, _meta: buildMeta\(\) \}\);/.test(cfg),
  "the baseline's hydrated copy is published, so other screens compare like with like");

console.log(
  "leave copy: unsaved warns, saved never claims a loss, a changed saved design offers " +
    "save / discard / stay, and discard writes the opened design back in order",
);
