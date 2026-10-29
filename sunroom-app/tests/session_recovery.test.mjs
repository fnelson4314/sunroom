// THE DESIGN IN PROGRESS SURVIVES A REFRESH (user, 2026-10-08).
//   node tests/session_recovery.test.mjs
//
// Runs the REAL services/sessionRecovery.ts (through its AsyncStorage branch,
// since node has no IndexedDB) against a fake store, then pins the wiring that
// makes it work: DesignSession restores BEFORE screens mount and saves as it
// changes, discard / sign-out / New design throw it away, the camera keeps the
// photo the moment it is taken, and the configurator saves as the rep edits --
// only while it is the screen in front.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const ts = (await import("typescript")).default;
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");

const store = new Map();
let failing = false;
const AsyncStorage = {
  setItem: async (k, v) => { if (failing) throw new Error("quota"); store.set(k, v); },
  getItem: async (k) => { if (failing) throw new Error("blocked"); return store.get(k) ?? null; },
  removeItem: async (k) => { store.delete(k); },
};
const mod = { exports: {} };
new Function("require", "module", "exports",
  ts.transpileModule(read("./services/sessionRecovery.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText,
)((n) => (n === "@react-native-async-storage/async-storage" ? { default: AsyncStorage } : {}), mod, mod.exports);
const { saveRecovery, loadRecovery, clearRecovery } = mod.exports;

const snap = {
  savedAt: 1, draftId: null, localId: "local-1", photoUri: "data:image/jpeg;base64,AAAA",
  capture: { wallCorners: "{}", wallCount: 2 }, furthestStep: 1, lastRender: null,
  draftState: { walls: [{ id: "B" }], _meta: { step: "5" } }, quoteDraft: null,
};
await saveRecovery(snap);
assert.deepStrictEqual(await loadRecovery(), snap, "round trip");
await clearRecovery();
assert.strictEqual(await loadRecovery(), null, "cleared");
store.set("sunroom.designInProgress.v1", "{not json");
assert.strictEqual(await loadRecovery(), null, "garbage reads as nothing");
failing = true;
await saveRecovery(snap); // must not throw
assert.strictEqual(await loadRecovery(), null, "a blocked store reads as nothing, never throws");
failing = false;

// ── the wiring ───────────────────────────────────────────────────────────────
const ds = read("./contexts/DesignSession.tsx");
assert.ok(/\{restored \? children : null\}/.test(ds), "screens wait for the restore");
assert.ok(/setTimeout\(\(\) => \{\s*done = true;\s*setRestored\(true\);\s*\}, 1500\)/.test(ds),
  "and the wait is capped");
assert.ok(/finally \{[\s\S]{0,80}setRestored\(true\)/.test(ds), "and cleared on every path");
assert.ok(/if \(!restored\) return;/.test(ds), "nothing is saved before the restore has read");
assert.ok(/if \(!photoUri && !draftState && !draftId\) void clearRecovery\(\)/.test(ds),
  "an emptied session (New design, discard) clears the copy");

assert.ok(/await clearRecovery\(\);/.test(read("./contexts/Auth.tsx")), "sign-out clears it");
assert.ok(/if \(!saved && screen !== "generate"\) \{[\s\S]{0,400}?resetSession\(null\);/.test(read("./components/ExitToHome.tsx")),
  "Discard & leave throws the design away for real");
const home = read("./app/(tabs)/index.tsx");
assert.ok(/resetSession\(null\);\s*router\.push\("\/camera"\);/.test(home), "New design starts clean");

const cam = read("./app/camera.tsx");
assert.strictEqual((cam.match(/setSessionPhoto\((photo\.uri|result\.assets\[0\]\.uri)\)/g) || []).length, 2,
  "the photo goes into the session when taken AND when picked");

const cfg = read("./app/configure.tsx");
const eff = cfg.slice(cfg.indexOf("const savedJsonRef = useRef"), cfg.indexOf("const savingDraftRef"));
assert.ok(/if \(!startReady \|\| !navigation\.isFocused\(\)\) return;/.test(eff),
  "nothing saves before the starting state is in, and only the screen in front saves");
// The race the user hit (2026-10-08): the camera presets apply at mount and
// make the config look non-empty while the restore waits for the catalog. The
// gate opens only where the starting state has landed -- never on a FAILED row
// load, where saving the presets would blank a real design.
assert.ok(/applyCapturePresets\(\);\s*setStartReady\(true\);\s*\}, \[params\.draftId, loading, sessionDraftState\]\);/.test(cfg),
  "memory restore opens the gate after hydrating");
assert.ok(/if \(!sessionDraftState\) \{\s*setStartReady\(true\);/.test(cfg), "and so does having nothing to restore");
assert.ok(/applyCapturePresets\(\);\s*setStartReady\(true\);\s*setSessionName/.test(cfg), "and the row load");
const rowLoad = cfg.slice(cfg.indexOf("const fetchDraft = async"), cfg.indexOf("fetchDraft();"));
assert.strictEqual((rowLoad.match(/setStartReady\(true\)/g) || []).length, 1,
  "a failed row load never opens it");
assert.ok(/void autoSaveRef\.current\(\);/.test(eff), "through the one autoSaveDraft (its guards included)");
assert.ok(/draftId \? 800 : 600/.test(eff), "debounced");
assert.ok(/step: String\(currentStep\)/.test(cfg) && /if \(step >= 1\) setCurrentStep\(step\);/.test(cfg),
  "the step comes back too");


// ANOTHER DESIGN'S COPY NEVER LANDS ON THIS ROW (user, 2026-10-20: a session
// kept its points and showed another session's house photo). Three guards:
// one copy per tab, a copy naming another draft is not restored, and the
// configurator re-seeds a context that names a different row.
{
  const rec = read("./services/sessionRecovery.ts");
  assert.ok(/sessionStorage\.getItem\("sunroom\.tabId"\)/.test(rec) && /`\$\{BASE\}:\$\{tab\}`/.test(rec), "one copy per browser tab");
  const ds = read("./contexts/DesignSession.tsx");
  assert.ok(/!\(urlDraft && snap\.draftId && snap\.draftId !== urlDraft\)/.test(ds), "a copy of another design is not restored");
  const c = read("./app/configure.tsx");
  assert.ok(/const otherDesign = !!sessionDraftId && sessionDraftId !== draft\.id;\s*if \(otherDesign\) enterSavedSession\(draft\);/.test(c),
    "the configurator re-seeds a context holding another design before anything saves");
}

console.log("session recovery: round trip, never throws, restored before screens, saved as you go, thrown away on discard");
