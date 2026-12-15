// Live sessions, manager chat, extra photos and Print all (user, 2026-10-15).
// Run: node tests/live_sessions.test.mjs (from sunroom-app/)
//
// Behavioural where the logic is pure (the Live window, the save-to-device
// fallback chain); structural where the bug would be one wire not connected,
// which is this codebase's most repeated failure.
import assert from "node:assert";
import { readFileSync } from "node:fs";
import ts from "typescript";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const load = async (path) => {
  const js = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  return import(`data:text/javascript,${encodeURIComponent(js)}`);
};

// ── "Live" = a heartbeat inside the last minute ──────────────────────────────
{
  const src = read("./services/livePresence.ts");
  const fn = src.match(/export function isLiveNow[\s\S]*?\n}/)[0];
  const left = src.match(/export const LEFT_SCREEN = "[^"]+";/)[0].replace("export ", "");
  const isLiveNow = new Function(
    left +
    ts.transpileModule(fn, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText.replace("export ", "") +
      ";return isLiveNow;",
  )();
  const now = Date.parse("2026-10-15T12:00:00Z");
  assert.equal(isLiveNow({ at: "2026-10-15T11:59:30Z" }, now), true);
  assert.equal(isLiveNow({ at: "2026-10-15T11:58:59Z" }, now), false, "over a minute is not live");
  assert.equal(isLiveNow(null, now), false);
  assert.equal(isLiveNow({ at: "garbage" }, now), false);
}

// ── save to device: one share sheet, else downloads ──────────────────────────
{
  const { saveFilesToDevice } = await load("./utils/savePhotos.ts");
  const setNav = (v) => Object.defineProperty(globalThis, "navigator", { value: v, configurable: true, writable: true });
  const files = [{ name: "photo-1.jpg" }, { name: "photo-2.jpg" }];
  const shared = [];
  setNav({ canShare: () => true, share: async (d) => shared.push(d) });
  assert.equal(await saveFilesToDevice(files), "shared");
  assert.equal(shared[0].files, files, "ALL photos in ONE share sheet");

  setNav({
    canShare: () => true,
    share: async () => {
      throw Object.assign(new Error("x"), { name: "AbortError" });
    },
  });
  assert.equal(await saveFilesToDevice(files), "cancelled", "a cancelled sheet downloads nothing");

  const clicked = [];
  setNav({});
  globalThis.URL.createObjectURL = () => "blob:x";
  globalThis.URL.revokeObjectURL = () => {};
  globalThis.document = {
    body: { appendChild() {} },
    createElement: () => ({ click() { clicked.push(this.download); }, remove() {} }),
  };
  assert.equal(await saveFilesToDevice(files), "downloaded");
  assert.deepEqual(clicked, ["photo-1.jpg", "photo-2.jpg"]);
  assert.equal(await saveFilesToDevice([]), "none");
}

// ── the wiring ───────────────────────────────────────────────────────────────
const camera = read("./app/camera.tsx");
assert.ok(/ensureLiveRow\(photo\.uri\)/.test(camera) && /ensureLiveRow\(result\.assets\[0\]\.uri\)/.test(camera),
  "both photo paths start the live row");
assert.ok(/if \(draftId \|\| liveStarting\.current\) return;/.test(camera),
  "a design that already has a row never gets a second one");
assert.ok(/publishLive\(\{\s*capture:/.test(camera), "points mid-plot reach the manager");

const cfg = read("./app/configure.tsx");
assert.ok(/confirm: true,/.test(cfg), "an explicit Save makes the live row permanent");
assert.ok(/Object\.keys\(draft\.draft_state\)\.some\(\(k\) => k !== "_meta"\)/.test(cfg),
  "a _meta-only live row is not hydrated over the new design's defaults");
assert.ok(/if \(!draftId && sessionDraftId\) setDraftId\(sessionDraftId\);/.test(cfg),
  "a live row that lands late is adopted by the auto-save");

const exit = read("./components/ExitToHome.tsx");
assert.ok(/const saved = \(!!draftId && !liveAuto\) \|\| !!lastRender;/.test(exit),
  "a live auto row still counts as unsaved");
assert.ok(/if \(draftId && liveAuto\) \{[\s\S]{0,200}deleteSession\(draftId\)/.test(exit),
  "Discard & leave deletes the live row (user: it should just go away)");

// The watch screen itself is tests/watch_mode.test.mjs (2026-10-17).
const cfgOverride = read("./app/configure.tsx");
assert.ok(/adoptUntilRef\.current = Date\.now\(\) \+ 500;\s*configure\.hydrateFromDraft/.test(cfgOverride),
  "the rep's configurator reloads a manager's override");
assert.ok(/p\.id === draftId && p\.kind === "override" && void adopt\(\)/.test(cfgOverride),
  "the override ping reloads it at once");
// 2026-10-17: the ping alone never reached a rep, who saw the change only on
// a refresh. The poll is what makes it live with the socket down.
assert.ok(/const mark = await getOverrideMark\(draftId\);\s*if \(mark && mark !== seenOverrideRef\.current\) void adopt\(\);[\s\S]{0,120}\}, 3000\);/.test(cfgOverride),
  "the rep's configurator polls for an override, not only waits for the ping");
assert.ok(/loadedRowRef\.current = draft;\s*seenOverrideRef\.current =/.test(cfgOverride),
  "an override already in the opened row is not re-adopted");
assert.ok(/if \(Date\.now\(\) < adoptUntilRef\.current\) \{\s*savedJsonRef\.current = json;\s*return;\s*\}\s*if \(json === savedJsonRef\.current\) return;/.test(cfgOverride),
  "the adopted override is not saved back as the rep's own edit");

const bell = read("./components/NotificationBell.tsx");
assert.ok(!/expo-av|new Audio|\.play\(/.test(bell), "the bell is silent (user)");

const quote = read("./app/quote.tsx");
assert.ok(/buildQuoteHTML\("", afterB64 \|\| afterUrl\)/.test(quote),
  "Print all leaves the plain before photo out; the pointed copy stands in");
const detail = read("./app/session/[id].tsx");
assert.ok(/setPendingPrint\(openProposalWindow\(\)\)/.test(detail),
  "the print window opens INSIDE the tap, or the browser blocks it");

const layout = read("./app/_layout.tsx");
assert.ok(/<LivePresence \/>/.test(layout) && /<NotificationBell \/>/.test(layout) && /<PhotosButton \/>/.test(layout));

// ── Print all uses a SCREENSHOT of the camera screen (user, 2026-10-15) ────
assert.ok(/ref=\{photoAreaRef\} style=\{\[?styles\.photoArea\b/.test(camera),
  "the screenshot is of the photo AND its overlay together");
assert.ok(/shotOfCapture\(photoAreaRef\.current/.test(camera) && /queueCaptureShot\(shot/.test(camera));
// Confirm must not WAIT for the screenshot (user, 2026-10-30: it read as a
// frozen screen); the node is cloned synchronously and rasterized behind.
assert.ok(!/await[\s\S]{0,40}shotOfCapture/.test(camera), "Confirm awaits the screenshot again");
assert.ok(/cloneNode\(true\)/.test(read("./services/contract/rasterize.web.ts")),
  "the overlay is cloned before navigating, so the camera can unmount");
assert.ok(/session\?\.capture_image_url\s*\?\s*toBase64DataUri\(session\.capture_image_url\)/.test(quote),
  "Print all prints the screenshot, and only falls back to drawn points without one");
assert.ok(/flushCaptureShot\(draftId\)/.test(read("./components/LivePresence.tsx")),
  "a screenshot taken before the row existed goes up once it does");

// ── a patio cover auto-saves (it has no product line and no walls) ──────────
{
  const fn = cfg.match(/const looksEmptyConfig = \(state: any\) =>[\s\S]*?\.length === 0;/)[0];
  const looksEmpty = new Function(
    ts.transpileModule(fn, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText + "return looksEmptyConfig;",
  )();
  const blank = { selectedProductLine: null, walls: [], screenRoom: { walls: [] }, roofStyle: null };
  assert.equal(looksEmpty(blank), true, "a blank configurator is still never saved over a row");
  assert.equal(looksEmpty({ ...blank, roofStyle: "roof_only" }), false, "a roof-only cover IS a design");
  assert.equal(looksEmpty({ ...blank, roofStyle: "studio" }), true);
}

// ── instant updates: every write pings, every watcher listens ───────────────
// A write with no ping is a screen that only updates on the slow timer; a
// listener that is missing is a screen that never hears it.
assert.ok(/await postLive\(sessionId, live\);\s*pingLive\(sessionId, "live"\)/.test(read("./services/livePresence.ts")),
  "presence pings AFTER the write lands, so the refetch sees it");
assert.ok(/markDiscarded\(draftId\);\s*goHome\(\);/.test(read("./components/ExitToHome.tsx")), "a discarded row is hidden before Home renders");
assert.ok(/!isDiscarded\(s\.id\)/.test(read("./app/(tabs)/index.tsx")), "Home hides discarded rows");
// The socket never echoes to the sender, so the sender's own screens are told
// directly (a rep's Home kept a discarded live row until a refresh).
assert.ok(/if \(!id\) return;[\s\S]{0,300}?listeners\.forEach\(\(l\) => l\(\{ id, kind \}\)\)/.test(read("./services/livePing.ts")),
  "pingLive tells this device's own listeners");
assert.ok(/pingLive\(r\.id, "new"\)/.test(read("./services/livePresence.ts")), "a new live row appears on Home at once");
// Windows widened 2026-10-29: the save now sends a draft_patch and drops the
// design's parked copy on success, which sits between the write and the ping.
assert.ok(/await updateDraft\(activeDraftId, \{[\s\S]{0,300}?\}\);[\s\S]{0,1100}?pingLive\(activeDraftId, "override"\);[\s\S]{0,60}?else pingLive\(activeDraftId, "design"\)/.test(cfg),
  "each design auto-save pings");
assert.ok(/sendToConversation\(repId, body, aboutId\);\s*pingLive\(repId, "message"\)/.test(read("./components/chat/ConversationThread.tsx")));
assert.ok(/extra_photos: next \}\);\s*pingLive\(sessionId, "photos"\)/.test(read("./components/PhotosSheet.tsx")));
for (const f of ["./components/WatchBar.tsx", "./components/NotificationBell.tsx", "./components/ChatPanel.tsx", "./components/chat/ConversationThread.tsx", "./app/messages.tsx", "./app/(tabs)/index.tsx"])
  assert.ok(/onLivePing\(/.test(read(f)), `${f} refetches on a ping`);

console.log("live sessions: Live window, save-to-device chain, live row, discard, mirror, bell, print all");

// "Add photos" is a floating pill with a plus, not a footer button (user, 2026-10-15).
{
  const cam = read("./app/camera.tsx");
  assert.ok(/<Icon name="plus"[^>]*\/>\s*<Text style=\{styles\.uploadButtonText\}>Add photos<\/Text>/.test(cam), "Add photos pill with a plus");
  assert.ok(!/More photos/.test(cam), "the old label is gone");
}
