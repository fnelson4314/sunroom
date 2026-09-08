// The Home button and every "New design" button go through goHome().
//
// The bug this pins: `router.dismissAll()` alone dispatches POP_TO_TOP, which
// React Navigation DROPS IN SILENCE when the stack holds one route -- the state
// after a web reload or an auth remount, since nothing backfills (tabs) under a
// directly-loaded /configure. The dialog appeared, resolved true, and nothing
// navigated. Reverting goHome to a bare dismissAll fails the second case here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("./utils/goHome.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

// `canDismiss` false is the ONLY thing that separates the two cases, so the
// mock router is the whole test fixture.
function run(canDismiss) {
  const calls = [];
  const router = {
    canDismiss: () => canDismiss,
    dismissAll: () => calls.push("dismissAll"),
    replace: (href) => calls.push(`replace:${href}`),
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", code)(
    (name) => {
      if (name === "expo-router") return { router };
      throw new Error(`unexpected import ${name}`);
    },
    module,
    module.exports,
  );
  module.exports.goHome();
  return calls;
}

// Normal flow: there is a stack, so pop back to the already-mounted home
// screen rather than remounting it.
assert.deepEqual(run(true), ["dismissAll"], "with history, pop the stack");

// After a reload / navigator remount: one route, nothing to pop. Must still
// land on home. This is the assertion the shipped bug failed.
assert.deepEqual(
  run(false),
  ["replace:/"],
  "with no history, dismissAll is a silent no-op -- goHome must replace instead",
);

// A press must never leave the user where they were.
for (const canDismiss of [true, false]) assert.equal(run(canDismiss).length, 1);

console.log("go home: PASS");
