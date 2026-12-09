// KEEP regions and the EXISTING unit (user, 2026-09-29).
//
// Under an existing roof the rep can trace objects on the camera screen that
// the room is built AROUND (a stone column, a chimney). Once one is traced the
// wall builder offers an "Existing (keep)" unit: nothing is built in its bay,
// and it is $0 and comes off the wall's sq ft.
//
//   node tests/keep_existing.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const hook = read("./hooks/useConfigureState.ts");
const grab = (decl) => hook.match(new RegExp(`${decl}[\\s\\S]*?\\r?\\n}`))[0];
const exports = {};
new Function(
  "exports",
  ts.transpileModule(
    [
      grab("export function hasKeepRegions"),
      grab("export function inToCeilFt"),
      hook.slice(hook.indexOf("type FramedWall ="), hook.indexOf("/**", hook.indexOf("export function builtUnitWidthsIn"))),
      grab("export function billedWallWidthIn"),
      "Object.assign(exports, { hasKeepRegions, inToCeilFt, billedWallWidthIn });",
    ]
      .join("\n")
      .replace(/export function/g, "function"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText,
)(exports);
const { hasKeepRegions, billedWallWidthIn } = exports;

// ── which captures offer the Existing unit ──────────────────────────────────
assert.equal(hasKeepRegions(""), false);
assert.equal(hasKeepRegions("garbage"), false);
assert.equal(hasKeepRegions(JSON.stringify({ _6pt: [[0, 0]] })), false);
assert.equal(hasKeepRegions(JSON.stringify({ _keep: [] })), false);
assert.equal(hasKeepRegions(JSON.stringify({ _keep: [[[0, 0], [1, 0], [1, 1]]] })), true);

// ── billing: the existing bay comes off, nothing else moves ─────────────────
const wall = (panelTypes, unitWidths, widthIn = "72") => ({
  widthIn,
  units: panelTypes.length,
  unitWidths,
  panelTypes,
});
// No existing bay -> the wall's own string back, byte for byte.
assert.equal(billedWallWidthIn(wall(["fixed_tk", "door"], ["36", "36"])), "72");
// Pinned widths: a 24in column off a 72in wall bills 48in.
assert.equal(billedWallWidthIn(wall(["fixed_tk", "existing"], ["48", "24"])), "48");
// Auto widths: an even split.
assert.equal(billedWallWidthIn(wall(["fixed_tk", "existing", "fixed_tk"], [])), "48");
// Overrides that do not sum to the wall are normalised the way the wall is DRAWN.
assert.equal(billedWallWidthIn(wall(["fixed_tk", "existing"], ["30", "10"], "80")), "60");
// Session 50ed8f3e's real wall A: 36 + 36 around a 60in column bills 72in.
assert.equal(billedWallWidthIn(wall(["fixed_tk", "existing", "fixed_tk"], ["36", "60", "36"], "132")), "72");
// Still rounded UP to feet by every caller: 50in of units bills 5 ft.
assert.equal(exports.inToCeilFt(billedWallWidthIn(wall(["fixed_tk", "existing"], ["50", "22"]))), 5);
// Typed frames are built and still bill: wall less the column.
assert.equal(billedWallWidthIn({ ...wall(["fixed_tk", "existing"], ["44", "24"], "72"), frameWidths: ["2", "0", "2"] }), "48");
// A screen wall has no panelTypes and bills its full width.
assert.equal(billedWallWidthIn({ widthIn: "96", unitWidths: ["48", "48"] }), "96");
// Every sq-ft path goes through it. A path that reads widthIn raw bills the
// stone column at glass prices while the total beside it does not.
for (const needle of [
  "inToCeilFt(billedWallWidthIn(wall)) * inToCeilFt(wall.heightIn)", // add-on area
  "inToCeilFt(billedWallWidthIn(w)) * inToCeilFt(w.heightIn)", // underbuild
]) assert.ok(hook.includes(needle), `not billed through billedWallWidthIn: ${needle}`);
assert.equal(
  (hook.match(/const wFt = inToCeilFt\(billedWallWidthIn\(wall\)\);/g) || []).length,
  1,
  "calculateTotal's sunroom walls must bill the billed width",
);
assert.ok(
  /const billedIn = billedWallWidthIn\(wall\);\s*const wFt = inToCeilFt\(billedIn\);/.test(hook),
  "the price breakdown must bill the same width the total does",
);
assert.ok(hook.includes("existing not billed)"), "the quote line shows the units it adds up");
assert.match(hook, /existing: \[\],/, "PANEL_TYPE_FEATURE_MAP must know the existing type");

// ── the picker only offers it when allowed ──────────────────────────────────
const builder = read("./components/configure/WallBuilder.tsx");
assert.match(builder, /pt\.id !== "existing" \|\|\s*allowExisting \|\|/);
const step5 = read("./components/configure/steps/Step5Walls.tsx");
assert.match(step5, /allowExisting=\{hasKeep && configure\.state\.roofStyle === "under_existing"\}/);
assert.match(read("./app/configure.tsx"), /hasKeep=\{hasKeepRegions\(wallCorners\)\}/);

// ── the camera writes _keep only under an existing roof, outside the bbox ───
const camera = read("./app/camera.tsx");
assert.match(camera, /const keepNorm = isUnderExisting\s*\?/);
assert.ok(
  camera.indexOf("const keepNorm") > camera.indexOf("const allNormPts"),
  "keep points must not widen the structure's bounding box",
);
// The two writes (the shared session and Configure's params), both from the
// one cornersJson that carries _keep. Fit the Room passes its own through the
// same finishCapture, so it is counted by the WRITES, not by every mention.
assert.equal(
  (camera.match(/wallCorners: cornersJson,|wall_corners: cornersJson,/g) || []).length,
  2,
  "both confirm writes carry _keep",
);
assert.match(camera, /finishCapture\(cornersJson, \{ box_x1, box_y1, box_x2, box_y2 \}, ""\)/);
assert.match(camera, /const canKeep = isUnderExisting && readyToConfirm;/);

console.log("keep + existing: offered only when traced under an existing roof; the bay bills $0");
