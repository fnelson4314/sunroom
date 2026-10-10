// RE-PICKING THE SAME ROOF STYLE KEEPS ITS SHAPE (user, 2026-10-07).
//   node tests/roof_style_keep.test.mjs
//
// A rep finished a roof-only design, went back to the photo to nudge the
// points, came forward again and Generate was red: "choose a roof shape". The
// configurator re-applies the camera's build type after every hydration
// (applyCapturePresets in configure.tsx), and setRoofStyle reset the roof
// shape even when the style was not changing. A no-op is the fix, inside the
// setter, so every caller gets it.
//
// Drives the REAL hook with six lines of fake React, the same way
// unit_lock.test.mjs does. Also pins that a cover skips the Setup step and
// asks its shape on the Roof step.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const ts = (await import("typescript")).default;
const src = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
const mod = { exports: {} };

const cells = [];
let idx = 0;
const useState = (init) => {
  const i = idx++;
  if (!(i in cells)) cells[i] = typeof init === "function" ? init() : init;
  return [cells[i], (u) => { cells[i] = typeof u === "function" ? u(cells[i]) : u; }];
};
new Function(
  "require", "module", "exports",
  ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText,
)((name) => (name === "react" ? { useState } : {}), mod, mod.exports);
const render = () => { idx = 0; return mod.exports.useConfigureState(); };

// The rep's path: roof only, gable, then the camera's preset applied again.
render().setRoofStyle("roof_only");
render().setRoofOnlySubStyle("gable");
render().setRoofStyle("roof_only"); // what applyCapturePresets does on return
assert.strictEqual(render().state.roofOnlySubStyle, "gable",
  "re-applying roof_only must keep the roof shape the rep picked");
assert.ok(
  !render().generateBlockers().some((r) => /roof shape/.test(r)),
  "the shape blocker must not come back after a return from the camera",
);
// A REAL change still resets it -- a studio sub-style means nothing on a gable.
render().setRoofStyle("studio");
assert.strictEqual(render().state.roofOnlySubStyle, null);
console.log("roof style: re-picking the same style keeps the roof shape");

// A cover keeps Setup (the roof-style chips, nothing under them) and skips Walls.
const configure = readFileSync(new URL("./app/configure.tsx", APP_ROOT), "utf8");
assert.match(configure, /if \(s === 5 && roofStyle === "roof_only"\) return false;/,
  "configure.tsx hides only Walls (5) for a roof-only design, never Setup");
const step1 = readFileSync(new URL("./components/configure/steps/Step1Setup.tsx", APP_ROOT), "utf8");
const roofChips = step1.indexOf('label="Roof Style"');
const before = step1.slice(0, roofChips), after = step1.slice(roofChips);
assert.ok(roofChips > 0 && !/\{!isRoofOnly && \(/.test(after.slice(0, after.indexOf("{/* Mount height"))),
  "the roof-style chips (with Roof Only) always show");
assert.ok(/\{!isRoofOnly && \([\s\S]*label="Product Line"/.test(before), "the product line hides on a cover");
assert.ok(/showMountHeight = roofStyle === "gable" \|\| roofStyle === "studio"/.test(step1)
  && /\{!isRoofOnly && \(\s*<View[^>]*>\s*<FieldLabel label="Number of Walls"/.test(step1),
  "and nothing pops up under Roof Only");
const step6 = readFileSync(new URL("./components/configure/steps/Step6Roof.tsx", APP_ROOT), "utf8");
assert.match(step6, /label="Roof Shape"/, "the Roof step asks the cover's shape");
assert.match(step6, /setRoofOnlySubStyle/, "and its chips set it");
assert.ok(/"Step 6: choose a roof shape/.test(src),
  "the shape blocker must send the rep to the step that asks it");
console.log("roof only: Setup shows Roof Only with nothing under it, the shape is asked on the Roof step");
