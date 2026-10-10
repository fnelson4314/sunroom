import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const source = readFileSync(new URL("./contexts/DesignSession.tsx", APP_ROOT), "utf8");
const fields = source.match(/const RENDER_KEY_FIELDS = \[[\s\S]*?\] as const;/)[0];
const keyFunction = source.match(/export function renderKey[\s\S]*?\n}/)[0];
const statusSource = readFileSync(new URL("./utils/renderStatus.ts", APP_ROOT), "utf8");
const exports = {};
new Function("exports", ts.transpileModule(`${fields}\n${keyFunction}\n${statusSource}`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText)(exports);
const { renderKey, renderStatus } = exports;
const original = { wallColor: "white", wallData: "wall A", photoUri: "house", totalPrice: "1000" };
const saved = renderKey(original);
assert.ok(renderStatus(saved, renderKey(original)).includes("inputs match"));
assert.ok(renderStatus(saved, renderKey({ ...original, totalPrice: "2000" })).includes("inputs match"));
for (const changes of [{ wallColor: "bronze" }, { wallData: "wall B" }, { photoUri: "other house" }, { wall_corners: "new points" }]) {
  assert.ok(renderStatus(saved, renderKey({ ...original, ...changes })).includes("has changed"));
}
assert.ok(renderStatus("", saved).includes("could not be verified"));
assert.ok(renderStatus(saved, saved).includes("Pricing-only changes"));
console.log("Render status: same inputs, pricing-only changes, geometry/color/photo changes, and unknown legacy inputs pass.");
