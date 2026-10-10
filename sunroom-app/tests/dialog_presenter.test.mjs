// Runnable check for the dialog presenter registry.
//   node tests/dialog_presenter.test.mjs
//
// The Home button navigates only from inside confirmLeave's promise, so a
// presenter that is missing OR stale makes it silently do nothing. Both
// happened. Mirrors _setDialogPresenter / _clearDialogPresenter / ask in
// utils/confirm.ts and the two effects in components/DialogHost.tsx.
import assert from "node:assert";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const PRESENTER_KEY = "__sunroomDialogPresenter";
const slot = () => globalThis;
const setPresenter = (fn) => { slot()[PRESENTER_KEY] = fn; };
const clearPresenter = (fn) => {
  if (slot()[PRESENTER_KEY] === fn) slot()[PRESENTER_KEY] = null;
};
// ask(), reduced to the part that matters: does the promise settle?
const ask = () =>
  new Promise((resolve) => {
    const present = slot()[PRESENTER_KEY];
    if (present) return present({ resolve });
    resolve("FELL_BACK_TO_BROWSER");
  });

// A mounted host: resolves what it is handed.
const mounted = (answer) => (d) => d.resolve(answer);
// An UNMOUNTED host: React 18 drops setState silently, so the request vanishes
// and the promise never settles. This is the bug, modelled exactly.
const unmounted = () => {};

// ── Normal operation ─────────────────────────────────────────────────────────
const hostA = mounted(true);
setPresenter(hostA);
assert.strictEqual(await ask(), true);

// ── A stale registration must not survive a re-render ────────────────────────
// The host unmounts without cleanup running (the Fast Refresh case), leaving a
// dead setter registered. With the old `[]` effect nothing ever replaced it and
// every later press hung. Re-registering on each render repairs it.
const deadHost = unmounted;
setPresenter(deadHost);
let settled = false;
ask().then(() => { settled = true; });
await new Promise((r) => setTimeout(r, 10));
assert.strictEqual(settled, false, "a dead host should hang — that was the bug");

const hostB = mounted(true);
setPresenter(hostB); // the next render re-registers
assert.strictEqual(await ask(), true, "a later render must repair a stale presenter");

// ── Clearing is conditional ──────────────────────────────────────────────────
// Fast Refresh can run the OLD host's cleanup after the NEW host has mounted.
// An unconditional clear wipes the live registration and every dialog after it
// falls back to a browser dialog — which is the control this module exists to
// stop depending on.
const oldHost = mounted("old");
const newHost = mounted("new");
setPresenter(oldHost);
setPresenter(newHost);      // replacement mounts and registers
clearPresenter(oldHost);    // the replaced host's cleanup arrives late
assert.strictEqual(await ask(), "new", "a replaced host must not clear its replacement");

// A host that IS current clears itself, so a genuinely unmounted app does not
// keep a dead registration.
clearPresenter(newHost);
assert.strictEqual(await ask(), "FELL_BACK_TO_BROWSER");

// ── STRUCTURAL ───────────────────────────────────────────────────────────────
const confirmSrc = readFileSync(new URL("utils/confirm.ts", APP_ROOT), "utf8");
const hostSrc = readFileSync(new URL("components/DialogHost.tsx", APP_ROOT), "utf8");

// The presenter may not live in a module binding: Fast Refresh resets those,
// and the mounted host keeps the old module's copy.
assert.ok(
  !/^let present\b/m.test(confirmSrc),
  "confirm.ts is back to a module-level `let present` — Fast Refresh resets it",
);
assert.ok(
  confirmSrc.includes(PRESENTER_KEY),
  "confirm.ts no longer keeps the presenter on globalThis",
);

// The registering effect must have NO dependency array, or a stale presenter is
// never repaired. Matches `_setDialogPresenter(presentDialog);\n  });`
assert.ok(
  /_setDialogPresenter\(presentDialog\);\s*\}\);/.test(hostSrc),
  "DialogHost's register effect has a dependency array again — it must run every render",
);
// And the cleanup must go through the conditional clear, never a bare null.
assert.ok(
  hostSrc.includes("_clearDialogPresenter(presentDialog)"),
  "DialogHost must clear only its OWN registration",
);
assert.ok(
  !/_setDialogPresenter\(null\)/.test(hostSrc),
  "DialogHost clears the presenter unconditionally again",
);

console.log("OK  dialog presenter: survives re-eval, repairs staleness, clears only its own");
