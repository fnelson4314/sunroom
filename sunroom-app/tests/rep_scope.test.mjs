// The admin's session-scope choice survives a reload (user, 2026-09-18).
//
// Lifts the real helpers out of RepFilterSheet.tsx rather than mirroring them.
// A hand copy cannot fail when the source changes, which CLAUDE.md records
// twice as a mutation coming back MISSED against a test that looked fine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const src = readFileSync(new URL("./components/RepFilterSheet.tsx", APP_ROOT), "utf8");
// Everything above the component: the type, repLabel, and the three storage
// helpers. The JSX below it needs Colors, Icon and React, none of which this
// test has any business loading.
const start = src.indexOf("export type RepScope");
const end = src.indexOf("export default function");
assert.ok(start > 0 && end > start, "RepFilterSheet no longer has the shape this lifts from");
// The AsyncStorage import sits above the slice, so carry it in; `load` below is
// what answers it. Taken off the source rather than written out here, so the
// two cannot drift.
const STORAGE_IMPORT = src.slice(0, src.indexOf(";") + 1);
assert.match(
  STORAGE_IMPORT,
  /^import AsyncStorage from ".*async-storage";$/,
  "RepFilterSheet must import AsyncStorage first",
);
const code = ts
  .transpileModule(STORAGE_IMPORT + String.fromCharCode(10) + src.slice(start, end), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  })
  .outputText.replace(/^\s*export\s*\{\s*\};?\s*$/m, "");

function load(storage) {
  const module = { exports: {} };
  new Function("require", "module", "exports", code)(
    (name) => {
      if (name === "@react-native-async-storage/async-storage")
        return { default: storage };
      throw new Error(`unexpected import ${name}`);
    },
    module,
    module.exports,
  );
  return module.exports;
}

const memory = () => {
  const map = new Map();
  return {
    map,
    getItem: async (k) => (map.has(k) ? map.get(k) : null),
    setItem: async (k, v) => void map.set(k, v),
  };
};

// ── It round-trips, including "mine" ────────────────────────────────────────
// Going back to your own list is a choice as much as leaving it, so it has to
// stick the same way. A helper that only stored the "interesting" values would
// silently reopen on the last rep you looked at.
{
  const store = memory();
  const { loadRepScope, saveRepScope } = load(store);
  assert.equal(await loadRepScope("a@x.com"), null, "nothing chosen yet is not a choice");
  for (const scope of ["all", "d4f1e2a3-0000-4000-8000-000000000001", "mine"]) {
    saveRepScope("a@x.com", scope);
    assert.equal(await loadRepScope("a@x.com"), scope);
  }
}

// ── The key is PER ACCOUNT ──────────────────────────────────────────────────
// "whose sessions am I looking at" belongs to whoever chose it. A sign-out is
// not guaranteed to run -- a token can just expire -- so one admin's view of
// someone else's work must not be what the next account opens on.
{
  const store = memory();
  const { loadRepScope, saveRepScope } = load(store);
  saveRepScope("boss@x.com", "all");
  assert.equal(await loadRepScope("rep@x.com"), null, "a different account starts clean");
  assert.equal(await loadRepScope("boss@x.com"), "all");
  // Case is not identity in an email, and a stored scope that depends on how
  // the address was typed is one that comes back null at random.
  assert.equal(await loadRepScope("BOSS@X.com"), "all");
  // Signed out / no email is its own bucket, never a shared one with an account.
  saveRepScope(null, "mine");
  assert.equal(await loadRepScope("boss@x.com"), "all");
  assert.equal([...store.map.keys()].length, 2);
}

// ── Storage that THROWS must not break anything ─────────────────────────────
// AsyncStorage is localStorage on web, and that throws outright in a private
// window with site data blocked. A scope that cannot be remembered is a scope
// that stays "mine"; it is never a home screen that will not load.
{
  const dead = {
    getItem: async () => {
      throw new Error("SecurityError");
    },
    setItem: async () => {
      throw new Error("SecurityError");
    },
  };
  const { loadRepScope, saveRepScope } = load(dead);
  assert.equal(await loadRepScope("a@x.com"), null);
  assert.doesNotThrow(() => saveRepScope("a@x.com", "all"));
  await new Promise((r) => setTimeout(r, 0)); // let the rejected setItem settle
}

// ── STRUCTURAL: the two rules the screen has to hold ────────────────────────
// Both are silent when broken -- the list still renders, it just opens on the
// wrong scope or sends a non-admin at /sessions/all.
{
  const home = readFileSync(new URL("./app/(tabs)/index.tsx", APP_ROOT), "utf8");
  const restore = home.indexOf("loadRepScope(email)");
  assert.ok(restore > 0, "home must restore the saved scope");
  // ADMINS ONLY. A non-admin has no scope but their own, and restoring one
  // would point them at an endpoint their account cannot read.
  const guard = home.lastIndexOf("if (!isAdmin) return;", restore);
  assert.ok(
    guard > 0 && restore - guard < 400,
    "the restore must be guarded on isAdmin",
  );
  // The picker must go through the setter that WRITES. Wiring it back to the
  // bare setState leaves the choice working for exactly as long as the tab
  // stays open, which is the bug this fixes.
  assert.ok(
    /onSelect=\{chooseRepScope\}/.test(home),
    "the picker must use the persisting setter, not setRepScope",
  );
  assert.ok(
    /saveRepScope\(email, next\)/.test(home),
    "...and that setter must store the new value",
  );
}

console.log("rep scope: PASS — remembered per account, admins only, never fatal");
