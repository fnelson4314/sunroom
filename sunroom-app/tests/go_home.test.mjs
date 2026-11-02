// The Home button and every "New design" button go through goHome().
//
// THIS TEST ASSERTS WHERE THE REP LANDS, not which router method was called.
// The previous version asserted `dismissAll` for the normal case, which is the
// same wrong belief the shipped code held, so it passed all the way through the
// bug: `dismissAll` pops to the BOTTOM of the stack, and the bottom is only
// home while the rep walked there. After a web deploy reloads the PWA on
// /configure or /editor, that route IS the bottom, and Home put the rep back
// into their own design (user, 2026-09-18).
//
// So the stack shapes go through the REAL @react-navigation StackRouter that
// expo-router dispatches into. What goHome calls is its business; what the top
// route ends up being is not.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const require = createRequire(APP_ROOT);
const { StackRouter } = require("@react-navigation/routers");

const source = readFileSync(new URL("./utils/goHome.ts", APP_ROOT), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

const ROUTE_NAMES = [
  "(tabs)", "camera", "configure", "preview", "generate", "editor", "quote",
];
// expo-router resolves an href to a route NAME before dispatching; "/" is the
// (tabs) group's index. Anything else in a goHome would be a different screen.
const nameFor = (href) => {
  assert.equal(href, "/", `goHome must target home, not ${href}`);
  return "(tabs)";
};

const stackOf = (names) => ({
  stale: false,
  type: "stack",
  key: "stack-1",
  index: names.length - 1,
  routeNames: ROUTE_NAMES,
  preloadedRoutes: [],
  routes: names.map((n, i) => ({ key: `${n}-${i}`, name: n })),
});

/** Run goHome against a stack and return the route the rep ends up looking at. */
function land(names) {
  const state = stackOf(names);
  const router = StackRouter({});
  const actions = [];
  // Every imperative call goHome could make, mapped to the action expo-router
  // dispatches for it. An unmapped one throws rather than passing quietly.
  const fake = {
    dismissTo: (href) => actions.push({ type: "POP_TO", payload: { name: nameFor(href) } }),
    dismissAll: () => actions.push({ type: "POP_TO_TOP" }),
    replace: (href) => actions.push({ type: "REPLACE", payload: { name: nameFor(href) } }),
    canDismiss: () => state.routes.length > 1,
    canGoBack: () => state.routes.length > 1,
    push: (href) => actions.push({ type: "PUSH", payload: { name: nameFor(href) } }),
    navigate: (href) => actions.push({ type: "NAVIGATE", payload: { name: nameFor(href) } }),
    back: () => actions.push({ type: "GO_BACK" }),
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", code)(
    (name) => {
      if (name === "expo-router") return { router: fake };
      throw new Error(`unexpected import ${name}`);
    },
    module,
    module.exports,
  );
  module.exports.goHome();

  assert.equal(actions.length, 1, "one press, one navigation");
  const next = router.getStateForAction(state, actions[0], {
    routeNames: ROUTE_NAMES,
    routeParamList: {},
    routeGetIdList: {},
  });
  assert.ok(next, "the action must be handled, not dropped in silence");
  return next.routes[next.routes.length - 1].name;
}

// Walked the flow: home is at the bottom and this is the case that always
// worked. It must keep popping BACK to that mounted home screen rather than
// stacking a second one -- the rep's search and filter live on it.
{
  const state = stackOf(["(tabs)", "camera", "configure"]);
  const router = StackRouter({});
  const next = router.getStateForAction(
    state,
    { type: "POP_TO", payload: { name: "(tabs)" } },
    { routeNames: ROUTE_NAMES, routeParamList: {}, routeGetIdList: {} },
  );
  assert.deepEqual(next.routes.map((r) => r.name), ["(tabs)"], "pop, do not stack");
}
assert.equal(land(["(tabs)", "camera", "configure"]), "(tabs)");
assert.equal(land(["(tabs)", "configure", "preview", "generate"]), "(tabs)");

// Rebuilt from a URL after a deploy reloaded the PWA mid-appointment. `(tabs)`
// is nowhere in the stack. These are the two the user reported, and both of
// them land on the route BELOW under dismissAll.
assert.equal(land(["configure"]), "(tabs)", "reloaded straight onto /configure");
assert.equal(land(["configure", "preview"]), "(tabs)", "...then pressed Preview");
assert.equal(land(["editor", "quote"]), "(tabs)", "...or reloaded onto /editor");
assert.equal(land(["quote"]), "(tabs)");
assert.equal(land(["session/[id]"].map(() => "editor")), "(tabs)");

console.log("go home: PASS — every stack shape lands on home, walked or reloaded");

// Home NEVER shows a back arrow (user, 2026-10-30): its nested stack inherits
// "back" from the root whenever a route sits under it.
import { readFileSync as readHomeLayout } from "node:fs";
if (!/name="index" options=\{\{[^}]*headerLeft: \(\) => null/.test(readHomeLayout(new URL("../app/(tabs)/_layout.tsx", import.meta.url), "utf8"))) {
  throw new Error("home must pin headerLeft to null");
}
console.log("go home: no back arrow on home");
