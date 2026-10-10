import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const hook = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");
const helper = hook.match(/export function railOnWall[\s\S]*?\n}/)[0];
const js = ts.transpile(helper.replace("export ", ""));
const onWall = new Function(js + "; return railOnWall;")();
const scene = readFileSync(new URL("../sunroom-backend/sunroom-3d/scene.html", APP_ROOT), "utf8");
const rendererHelper = scene.match(/const railOnThisWall = \(rail\) =>[\s\S]*?;/)[0];
const rendererOnWall = (rail, id) => new Function("wall", rendererHelper + "; return railOnThisWall;")({wall_id:id})(rail);
for (const test of [
  [{enabled:true, walls:["B"]}, "A", false],
  [{enabled:true, walls:["B"]}, "B", true],
  [{enabled:true, walls:[]}, "B", false],
  [{enabled:true}, "A", true],
  [{enabled:false, walls:["A"]}, "A", false],
]) {
  assert.equal(onWall(test[0],test[1]),test[2]);
  assert.equal(rendererOnWall(test[0],test[1]),test[2]);
}
assert.ok(scene.indexOf("const railOnThisWall") < scene.indexOf("if (railOnThisWall(kn))"));
console.log("Kneewall wall selection: frontend and renderer agree, including empty and legacy selections.");
