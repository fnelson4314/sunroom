// THE RAIL UNDER A SCREEN GABLE/WING CAN BE TURNED OFF (user, 2026-10-28).
//   node tests/screen_gable_rail.test.mjs
//
// One room-wide flag, screenRoom.gableRail: absent = the rail (every older
// draft), false = each bay's screen runs straight up into the gable/wing.
// The 3D half is sunroom-3d/tests/test_screen_open_gable.js. What breaks here
// is wiring, so these read the source: the payload must carry the flag ONLY
// when off (or every screen design's render key changes), and the 2D drawing
// must apply the same three conditions scene.html does.
import assert from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";

const APP_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const read = (p) => readFileSync(path.join(APP_ROOT, p), "utf8");

const hook = read("hooks/useConfigureState.ts");
assert(
  /\.\.\.\(state\.screenRoom\.gableRail === false \? \{ gableRail: false \} : \{\}\)/.test(hook),
  "screenOptions must add gableRail only when it is off",
);
assert(/setScreenGableRail,/.test(hook), "the hook must return setScreenGableRail");

const step5 = read("components/configure/steps/Step5Walls.tsx");
assert(/onGableRailChange=\{configure\.setScreenGableRail\}/.test(step5), "Step 5 must wire the toggle");

const builder = read("components/configure/ScreenRoomBuilder.tsx");
const open = builder.match(/const openTop =([\s\S]*?);/);
assert(open, "ScreenWallCanvas must compute openTop");
for (const cond of ["canHaveGableScreen", "wall.gableGlass.glassType !== \"solid\"", "screenRoom.gableRail === false"])
  assert(open[1].includes(cond), `openTop is missing: ${cond}`);
assert(/openBase=\{openTop\}/.test(builder), "the gable/wing must lose its bottom edge too");
assert(/openTop=\{openTop\}/.test(builder), "the units must lose their top edge too");
// The toggle is hidden under a solid fill, where there is nothing to run into.
assert(/effectiveGable\.glassType !== "solid" && onGableRailChange &&/.test(builder), "toggle must hide on a solid gable/wing");

const scene = readFileSync(path.join(APP_ROOT, "..", "sunroom-backend", "sunroom-3d", "scene.html"), "utf8");
assert(/screenOpts\.gableRail === false &&/.test(scene), "scene.html must read the same flag");

console.log("screen gable rail: flag only when off, 2D and 3D read the same conditions");
