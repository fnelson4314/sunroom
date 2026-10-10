// Delete all on the ARCHIVED view (user, 2026-10-01). It is a permanent delete
// of many rows, so what it may touch is the whole test: only the Archived view
// offers it, it takes exactly what that view is SHOWING (search and rep scope
// included), and it re-checks `archived` on every row before deleting it.
// Structural: driving it for real needs the list API and a confirm tap.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const src = readFileSync(new URL("./app/(tabs)/index.tsx", APP_ROOT), "utf8");

assert.match(
  src,
  /ListHeaderComponent=\{\s*filter === "archived" && visible\.length > 0/,
  "Delete all must only appear on the Archived view, and only with rows in it",
);
assert.match(
  src,
  /onPress=\{\(\) => setPendingDeleteAll\(visible\)\}/,
  "it must snapshot what the view SHOWS, not the whole sessions list",
);
assert.match(
  src,
  /\(pendingDeleteAll \?\? \[\]\)\.filter\(\(s\) => s\.archived\)/,
  "every row is re-checked as archived before it is deleted",
);
assert.match(
  src,
  /visible=\{!!pendingDeleteAll\}[\s\S]{0,700}destructive[\s\S]{0,80}onConfirm=\{confirmDeleteAll\}/,
  "nothing is deleted without the destructive confirm",
);
console.log("delete all: archived view only, what is shown only, behind a confirm");
