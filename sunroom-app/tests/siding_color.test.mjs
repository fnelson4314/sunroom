// Siding colour match (being tested, behind EXPO_PUBLIC_SIDING_MATCH): one tap
// on the house's siding -> the colour the kneewall is drawn in. Runs the REAL
// utils/sidingColor.ts against synthetic photos whose answer is known, and pins
// that nothing reaches the renderer with the flag off.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const load = (src) => {
  const mod = { exports: {} };
  new Function("module", "exports", "process",
    ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
  )(mod, mod.exports, { env: {} });
  return mod.exports;
};
const S = load(read("utils/sidingColor.ts"));

// A 900x600 house wall: lap siding of `siding` with a dark shadow line every
// 20px, and a 6px white trim board down x=300. `light` multiplies every
// channel (shade is darker AND bluer).
function photo(siding, light) {
  const w = 900, h = 600, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const trim = x >= 300 && x < 306;
      const base = trim ? [238, 238, 234] : y % 20 < 2 ? siding.map((c) => c * 0.6) : siding;
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, base[c] * light[c]);
      data[i + 3] = 255;
    }
  return { data, width: w, height: h };
}
const dE = (a, b) => {
  const [p, q] = [S.toLab(a), S.toLab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const GREY = [150, 152, 150];

// Sunlit: the tap, corrected against the trim, is the siding.
const sunImg = photo(GREY, [1, 1, 1]);
const found = S.findTrim(sunImg, 360, 300, S.toLab(GREY)[0] + 8);
assert.ok(found && Math.abs(found.at[0] - 303) < 4, "white trim beside the tap is found, on the board");
const sun = S.matchFromPixels(sunImg, [0.4, 0.5]);
assert.ok(dE(rgb(sun), GREY) < 4, `sunlit: ${sun} vs the siding`);

// Shade: half the light and a little bluer, about what a phone's white
// balance leaves of it. The raw tap is far off, the corrected one is not --
// the case that sent taps 'a completely different colour'.
const shadeImg = photo(GREY, [0.5, 0.52, 0.55]);
const shade = S.matchFromPixels(shadeImg, [0.4, 0.5]);
const raw = S.patchColor(shadeImg, 360, 300);
assert.ok(dE(raw, GREY) > 25, "the shaded tap really is a different colour");
assert.ok(dE(rgb(shade), GREY) < 6, `shaded, corrected: ${shade}`);

// The patch ignores the lap shadow lines, so a tap ON a line is still siding.
assert.ok(dE(S.patchColor(photo(GREY, [1, 1, 1]), 400, 300), GREY) < 3);

// No trim in reach: the colour as photographed, and no mark.
const noTrim = { ...photo(GREY, [1, 1, 1]) };
assert.equal(S.findTrim(noTrim, 855, 300, S.toLab(GREY)[0] + 8), null, "nothing neutral within reach of x=0.95");
assert.ok(dE(rgb(S.matchFromPixels(noTrim, [0.95, 0.5])), GREY) < 3);

// OFF unless the build sets the flag.
assert.equal(S.SIDING_MATCH, false);

// Wiring, read as text: the colour rides on every wall only behind the flag.
const hook = read("hooks/useConfigureState.ts");
assert.match(hook, /process\.env\.EXPO_PUBLIC_SIDING_MATCH === "1" && sm \? sm\.hex : null/);
assert.match(hook, /wallDataForBackend = state\.walls\.map\(\(wall\) => keepGapsToUnits\(\{\s*\.\.\.\(sidingHex \? \{ sidingHex \} : \{\}\)/);
assert.match(hook, /^import type \{ SidingMatch \}/m, "type-only: the hook imports nothing but react at runtime");
const step5 = read("components/configure/steps/Step5Walls.tsx");
assert.match(step5, /const showSidingMatch =\s*SIDING_MATCH &&/, "the button is behind the flag");
// Screen rooms and patio covers too (user, 2026-10-27): a screen room's
// kneewall skirt and solid wings, a cover's solid wings and gable.
assert.match(step5, /sr\.kneewall\.enabled && clad\(sr\.kneewall\.solidStyle\)/);
assert.match(step5, /<SidingColor\.Provider value=\{sidingHex\}>\s*<ScreenRoomBuilder/, "the screen drawing takes the colour");
assert.match(read("components/configure/ScreenRoomBuilder.tsx"), /\{sidingSlot && \(/, "the screen builder has the section");
const step6 = read("components/configure/steps/Step6Roof.tsx");
assert.match(step6, /SIDING_MATCH &&\s*\(configure\.state\.roofOnlySolidStyle === "vinyl"/, "the cover's button sits under its material");
assert.match(hook, /return \{\s*\.\.\.\(sidingHex \? \{ sidingHex \} : \{\}\),\s*id: wall\.id,/, "screen walls carry it");
assert.match(hook, /solidStyle: state\.roofOnlySolidStyle,[\s\S]{0,120}\.\.\.\(sidingHex \? \{ sidingHex \} : \{\}\),/, "a cover carries it in roofOnlyOpts");
assert.match(step5, /const sidingSlot = showSidingMatch \?/, "one button, shared by both builders");
assert.match(step5, /sidingSlot=\{sidingSlot\}\s*\/>\s*<\/SidingColor\.Provider>/, "the screen builder gets it");
const wb = read("components/configure/WallBuilder.tsx");
assert.match(wb, /\{hasDims && sidingSlot && \(/, "its own section under the drawing");
// The picked colour reaches the 2D drawing: WallCanvas provides it, and the
// ONE solid fill both builders use takes it for vinyl/hardieboard only.
assert.match(wb, /<SidingColor\.Provider value=\{sidingHex\}>/);
assert.match(wb, /<WallCanvas\s+sidingHex=\{sidingHex\}/, "the configurator's drawing gets it");
assert.match(step5, /const sidingHex = showSidingMatch \? configure\.state\.sidingMatch\?\.hex/);
assert.match(step5, /sidingHex=\{sidingHex\}\s*sidingSlot=\{sidingSlot\}/, "and the glass builder");
assert.match(read("components/configure/solids.tsx"), /if \(siding && material !== "panel"\) baseColor = siding;/, "panel stays white");
assert.match(read("app/quote.tsx"), /sidingHex=\{SIDING_MATCH \? st\.sidingMatch\?\.hex/, "the contract worksheet matches the screen");
// Voluntary and plain (user, 2026-10-27): no brick button, no trim mark.
const ui = read("components/configure/SidingMatch.tsx");
assert.ok(!/Brick \/ stone|Move trim/.test(ui), "no brick or trim controls");
assert.match(ui, /presentationStyle="fullScreen"/, "the photo opens full screen");

// Blue shade (2026-11-03, d1ad538b's gable): white trim in shade is BLUE, and
// a blue-tinted white still counts as trim. A pink-tinted one does not.
const blueImg = photo(GREY, [0.55, 0.62, 0.78]);
assert.ok(dE(rgb(S.matchFromPixels(blueImg, [0.4, 0.5])), GREY) < 6, "blue shade is corrected");
const pinkImg = photo(GREY, [0.78, 0.6, 0.62]);
assert.equal(S.findTrim(pinkImg, 360, 300, S.toLab(S.patchColor(pinkImg, 360, 300))[0] + 8), null, "a pink white is not trim");

// The palette IS prompt_builder.SIDING_NAMES: a chip's hex goes to the AI and
// comes back as that chip's name.
const py = readFileSync(new URL("../sunroom-backend/app/prompt_builder.py", APP_ROOT), "utf8");
const block = py.match(/SIDING_NAMES = \{([\s\S]*?)\r?\n\}/)[1];
const names = [...block.matchAll(/"([^"]+)": "(#[0-9A-F]{6})"/g)].map((m) => m[1] + m[2]);
assert.deepEqual(S.SIDING_PALETTE.map((c) => c.name + c.hex), names, "palette matches SIDING_NAMES");
assert.equal(S.nearestColors("#A9A599", 1)[0].name, "greige (a warm grey-beige)");
assert.equal(S.nearestColors("#A9A599", 4).length, 4);
assert.equal(S.shortName("greige (a warm grey-beige)"), "greige");
const lighter = S.nudge("#A8A396", 1.2), darker = S.nudge("#A8A396", 1 / 1.2);
assert.ok(S.toLab(rgb(lighter))[0] > S.toLab(rgb("#A8A396"))[0] + 2, "lighter is lighter");
assert.ok(S.toLab(rgb(darker))[0] < S.toLab(rgb("#A8A396"))[0] - 2, "darker is darker");
assert.ok(dE(rgb(S.nudge(lighter, 1 / 1.2)), rgb("#A8A396")) < 1, "and they undo each other");
assert.match(ui, /onResponderMove=\{move\}/, "the circle drags");
assert.match(ui, /onChange\(\{ tap: p, hex, auto: hex \}\)/, "the suggestions rank off the tap, not the pick");

console.log("siding_color: ok");
