// THE EXISTING ROOF'S SHAPE IS ASKED ON THE WALLS STEP, NOT THE CAMERA
// (user, 2026-10-28).   node tests/existing_roof_step5.test.mjs
//
// Under an existing roof the walls step offers "Walls only" (the default) and
// "Add gable or wing"; only the second asks wings (studio-shaped roof) or
// gable. Drives the REAL hook with fake React, as roof_style_keep does.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const ts = (await import("typescript")).default;
const src = read("./hooks/useConfigureState.ts");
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

// A new under-existing design is walls only.
render().setRoofStyle("under_existing");
assert.strictEqual(render().state.includeGableWings, false, "walls only is the default");
assert.strictEqual(render().state.underExistingShape, null);

// Adding one with no answer yet gets wings (the camera's old default).
render().setIncludeGableWings(true, []);
assert.strictEqual(render().state.includeGableWings, true);
assert.strictEqual(render().state.underExistingShape, "studio");

// Re-applying the camera preset (every hydration) must not undo the answer.
render().setRoofStyle("under_existing");
assert.strictEqual(render().state.includeGableWings, true, "a re-plot keeps add-gable");

// Switching wings -> gable drops the A/C wing panes, which would still bill.
cells[0] = {
  ...render().state,
  walls: ["A", "B", "C"].map((id) => ({ id, gableGlass: { count: 2 } })),
  screenRoom: { ...render().state.screenRoom, walls: [{ id: "A", gableGlass: { count: 2 } }] },
};
render().setUnderExistingShape("gable");
const s = render().state;
assert.deepStrictEqual(s.walls.map((w) => !!w.gableGlass), [false, true, false],
  "a gable keeps only wall B's panes");
assert.strictEqual(s.screenRoom.walls[0].gableGlass, null, "screen walls too");
console.log("hook: walls only by default, shape defaults to wings, a shape change drops stale panes");

// The camera no longer asks or forwards it.
const camera = read("./app/camera.tsx");
assert.ok(!/existingRoof|preset_existing_roof/.test(camera), "camera has no existing-roof picker");
assert.ok(!/preset_existing_roof/.test(read("./app/configure.tsx").split("const buildMeta")[0]),
  "applyCapturePresets does not read a camera shape over the Step 5 answer");

// Step 5: Walls only LEFT, Add RIGHT, and the shape chips only under Add.
const step5 = read("./components/configure/steps/Step5Walls.tsx");
assert.ok(step5.indexOf('label: "Walls only"') < step5.indexOf('label: "Add gable or wing"'),
  "Walls only comes first");
assert.match(step5, /\{configure\.state\.includeGableWings && \([\s\S]*setUnderExistingShape/,
  "the wings/gable choice shows only once a gable or wing is added");
console.log("UI: the camera does not ask; Step 5 asks walls-only | add, then wings | gable");
