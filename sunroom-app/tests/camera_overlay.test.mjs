// The camera overlay's gesture rules.
//   node tests/camera_overlay.test.mjs
//
// Two things about plotting a point that are easy to break and silent when
// broken: a pinch-zoom must not leave a point behind, and nothing in the
// overlay may be text-selectable mid-drag.
//
// This file used to also cover the MAGNIFIER that followed the point being
// plotted. The rep asked for that removed (user, 2026-09-19), so those cases
// went with it.
import assert from "node:assert";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const SRC = readFileSync(new URL("./app/camera.tsx", APP_ROOT), "utf8");

// ── A PINCH MUST NOT PLOT A POINT (user, 2026-09-19) ────────────────────────
// The overlay places a point on the FIRST touch on purpose, so that tapping and
// then sliding onto the exact corner is one gesture. That makes the opening
// finger of a pinch indistinguishable from a tap, so on an iPad or a Surface
// the rep zooms in to aim and lands a point they never asked for.
{
  // Lifted from camera.tsx rather than mirrored -- a copy here cannot fail when
  // the real one changes, which is how a mirror test grades itself.
  const at = SRC.indexOf("export const isPinchGesture");
  assert.ok(at > 0, "camera.tsx must export isPinchGesture");
  const body = SRC.slice(at, SRC.indexOf(";", SRC.indexOf("> 1", at)) + 1);
  // It carries a TypeScript parameter type, so it is transpiled rather than
  // evaluated raw -- the same lift-and-transpile the pricing tests use.
  const js = ts.transpileModule(body.replace("export const", "const"), {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const isPinchGesture = new Function(
    js + String.fromCharCode(10) + "return isPinchGesture;",
  )();

  const evt = (n) => ({ nativeEvent: { touches: new Array(n).fill({}) } });
  assert.strictEqual(isPinchGesture(evt(1)), false, "one finger is a plot");
  assert.strictEqual(isPinchGesture(evt(2)), true, "two fingers is a pinch");
  assert.strictEqual(isPinchGesture(evt(3)), true, "three fingers is not a plot either");
  // A platform that reports no touch list at all must read as a normal tap,
  // or plotting breaks everywhere rather than pinching working.
  assert.strictEqual(isPinchGesture(evt(0)), false, "no touches is not a pinch");
  assert.strictEqual(isPinchGesture({ nativeEvent: {} }), false, "missing list");
  assert.strictEqual(isPinchGesture({}), false, "missing nativeEvent");
}

// The second finger arrives as onResponderStart on the element that is ALREADY
// the responder. Without that handler the extra touch is never seen at all.
{
  assert.match(
    SRC,
    /onResponderStart=\{\(evt\) => \{[\s\S]{0,400}?isPinchGesture\(evt\)/,
    "the overlay must check onResponderStart for a second finger",
  );
  assert.match(
    SRC,
    /onResponderMove=\{\(evt\) => \{[\s\S]{0,400}?isPinchGesture\(evt\)/,
    "onResponderMove must refuse to drag during a pinch",
  );
}

// ORDERING, which is the way this fails silently: the snapshot has to be taken
// BEFORE the handler mutates anything. Taken after, the rollback restores the
// state that already has the unwanted point in it and the bug is untouched
// while every other check still passes.
{
  const grant = SRC.slice(
    SRC.indexOf("onResponderGrant={(evt) => {"),
    SRC.indexOf("onResponderStart={(evt) => {"),
  );
  const snapshot = grant.indexOf("beforeGesture.current = {");
  assert.ok(snapshot > 0, "onResponderGrant must snapshot the plot");
  for (const mutation of ["setPoints(", "setRoofTrace(", "setDragIndex("]) {
    const at = grant.indexOf(mutation);
    if (at === -1) continue;
    assert.ok(
      snapshot < at,
      `the snapshot must come before ${mutation} or it captures the mutation`,
    );
  }
  // A whole-plot snapshot, not "drop the last point": a tap in the trace phase
  // TRUNCATES the trace at an existing point, and a pop cannot put that back.
  assert.match(
    SRC,
    /setPoints\(before\.points\);[\s\S]{0,80}setRoofTrace\(before\.trace\)/,
    "a pinch must restore BOTH arrays, not just pop a point",
  );
}

// The latch: once a gesture is a pinch it stays one until every finger lifts.
// Otherwise lifting one finger and moving the other resumes plotting mid-zoom.
{
  assert.match(SRC, /pinchedRef\.current = true;/, "a pinch must latch");
  const releases = SRC.match(/pinchedRef\.current = false;/g) ?? [];
  assert.ok(
    releases.length >= 3,
    `the latch must clear on grant, release AND terminate (found ${releases.length})`,
  );
}

// ── NOTHING IN THE OVERLAY IS SELECTABLE ────────────────────────────────────
// Plotting a point is a long-press drag over text, which is the same gesture
// iOS Safari reads as "select this": the number under the finger went blue and
// the OS took the touch (user, 2026-09-18, on the iPad). `pointerEvents="none"`
// does not help — selection runs below React's event system and still finds the
// text under the finger.
{
  const src = SRC;
  // On the CONTAINER, so it covers the markers, their numbers and the
  // crosshair, and cannot be forgotten on whatever is added here next.
  // `user-select` inherits, and RNW 0.21 only emits a rule of its own when the
  // DEPRECATED `selectable` prop is passed, so a bare <Text> inherits this.
  const overlay = src.slice(src.indexOf("  overlay: {", src.indexOf("StyleSheet.create")));
  assert.ok(
    /^  overlay: \{[^}]*userSelect: "none"/s.test(overlay),
    "styles.overlay must carry userSelect: none",
  );

  // ...and that it is a style key react-native-web actually KEEPS. A key it
  // dropped as unknown would leave no trace anywhere: no error, no warning, and
  // the numbers highlight again on the next iPad. iOS needs the -webkit- prefix
  // specifically, which is the part worth pinning.
  const { createRequire } = await import("node:module");
  const mod = createRequire(APP_ROOT)(
    "react-native-web/dist/cjs/exports/StyleSheet/index.js",
  );
  const SS = mod.default || mod;
  SS.create({ probe: { userSelect: "none" } });
  const css = SS.getSheet().textContent;
  assert.ok(
    css.includes("-webkit-user-select:none"),
    "react-native-web must compile userSelect to -webkit-user-select; iOS Safari needs that prefix",
  );
}

// ── ONE FINGER MOVES A POINT, EVEN ZOOMED IN (user, 2026-11-05) ──────────────
// Pinch-zoomed, a one-finger drag panned the page and the point stopped. Two
// fingers must still pan and zoom, so it is pinch-zoom, never none.
{
  const overlay = SRC.slice(SRC.indexOf("  overlay: {", SRC.indexOf("StyleSheet.create")));
  assert.ok(
    /^  overlay: \{[^}]*touchAction: "pinch-zoom"/s.test(overlay),
    "styles.overlay must carry touchAction: pinch-zoom",
  );
  const { createRequire } = await import("node:module");
  const mod = createRequire(APP_ROOT)("react-native-web/dist/cjs/exports/StyleSheet/index.js");
  const SS = mod.default || mod;
  SS.create({ probe2: { touchAction: "pinch-zoom" } });
  assert.ok(
    SS.getSheet().textContent.includes("touch-action:pinch-zoom"),
    "react-native-web must keep touchAction, or the page pans again with no error",
  );
}

// Roof-trace points DRAG (user, 2026-10-20): a touch on one picks it up
// instead of cutting the trace back to it, and the move handler moves it.
assert.ok(/if \(nearT !== -1\) \{\s*setDragTrace\(nearT\);/.test(SRC), "a touch on a trace point picks it up");
assert.ok(!/prev\.slice\(0, nearT\)/.test(SRC), "touching a trace point must not truncate the trace");
assert.ok(/i === dragTrace \? at : p/.test(SRC), "the move handler drags the trace point");

console.log(
  "camera: a pinch never plots a point, and nothing can be selected mid-drag",
);
