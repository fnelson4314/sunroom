// AR PROGRESS IS KEPT, AND ONLY GIVEN BACK IN THE WORLD IT WAS SET IN
// (user, 2026-12-11: "Definitely do the AR progress").
//   node tests/ar_progress.test.mjs
//
// Runs the real services/arProgress.ts against a fake AsyncStorage, the
// resume rules in utils/arCapture.ts, then pins the screen's wiring
// (app/ar-capture.tsx) and the native side it needs (a new build), which the
// JS asks for first because over-the-air updates reach older builds.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const load = (src, req = () => ({})) => {
  const mod = { exports: {} };
  new Function("require", "module", "exports",
    ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
  )(req, mod, mod.exports);
  return mod.exports;
};

const store = new Map();
const AsyncStorage = {
  setItem: async (k, v) => { store.set(k, v); },
  getItem: async (k) => store.get(k) ?? null,
  removeItem: async (k) => { store.delete(k); },
};
const P = load(read("services/arProgress.ts"), (n) => (n === "@react-native-async-storage/async-storage" ? { default: AsyncStorage } : {}));
const A = load(read("utils/arCapture.ts"));
const FT = 0.3048;

// ── The store ────────────────────────────────────────────────────────────────
{
  const ids = { localId: "local-1", draftId: null };
  assert.equal(await P.loadArProgress(ids), null);
  const room = A.arRoomFromEnds("flat", [0, 0, 0], [16 * FT, 0, 0], [2, 1.5, 6], { W: 16, D: 12, H: 8 });
  const cap = { frame: "f1", at: 1000, shape: "flat", existingRoof: false, combo: "BC", phase: "adjust", firstEnd: [0, 0, 0], room, taps: [], topWall: 0 };
  const a = await P.saveArProgress(ids, () => ({ capture: cap }));
  assert.equal(a.map, "ar-local-1", "the map is named for the design");
  assert.equal(P.savedCapture(a), null, "no map saved yet: nothing to give back");
  const b = await P.saveArProgress(ids, () => ({ mapFrame: "f1", mapAt: 2000 }));
  assert.deepEqual(P.savedCapture(b).room, room, "in the saved map's world: given back");
  assert.deepEqual(P.savedYardRoom(b), room, "the yard starts from the measured room");
  // The design gets a draft id: kept under both, the map's name unchanged.
  const ids2 = { localId: "local-1", draftId: "d-9" };
  await P.saveArProgress(ids2, () => ({}));
  const reopened = await P.loadArProgress({ localId: "local-2", draftId: "d-9" });
  assert.equal(reopened.map, "ar-local-1", "reopened later from the list: found by its draft id");
  // The yard puts the design somewhere else in the same world: the later wins.
  const moved = { ...room, slide: 2 };
  const c = await P.saveArProgress(ids2, () => ({ yard: { frame: "f1", at: 5000, room: moved } }));
  assert.equal(P.savedYardRoom(c).slide, 2);
  // A fresh world (the ends set again, no saved place found) saves its map:
  // what was set in the old one is no longer offered.
  const d = await P.saveArProgress(ids2, () => ({ mapFrame: "f2", mapAt: 6000 }));
  assert.equal(P.savedCapture(d), null);
  assert.equal(P.savedYardRoom(d), null);
  // Three weeks on, it is gone.
  store.set("sightline.ar.v1.l.old", JSON.stringify({ ...d, at: Date.now() - 22 * 24 * 3600 * 1000 }));
  assert.equal(await P.loadArProgress({ localId: "old" }), null);
  store.set("sightline.ar.v1.l.bad", "{nope");
  assert.equal(await P.loadArProgress({ localId: "bad" }), null, "garbage reads as nothing");
  await P.clearArProgress(ids2);
  assert.equal(await P.loadArProgress(ids2), null);
  assert.equal(await P.saveArProgress({}, () => ({})), null, "no ids: nothing saved");
  // Quick saves land in order.
  const ids3 = { localId: "q" };
  await Promise.all([1, 2, 3].map((n) => P.saveArProgress(ids3, (prev) => ({ mapAt: (prev.mapAt || 0) * 10 + n }))));
  assert.equal((await P.loadArProgress(ids3)).mapAt, 123);
}

// ── Putting the design back ──────────────────────────────────────────────────
{
  const src = {
    roofStyle: "studio", roofOnlySubStyle: null, numberOfWalls: 3, wallCombo: "BC", wallColor: "white",
    defaultKneewallHeightIn: "", roofOnlyWidthIn: "", roofOnlyDepthIn: "", roofOnlyWallHeightIn: "",
    walls: [
      { id: "A", widthIn: "144", heightIn: "96", units: 2, panelTypes: ["fixed_glass", "fixed_glass"] },
      { id: "B", widthIn: "168", heightIn: "96", units: 2, panelTypes: ["fixed_glass", "fixed_glass"] },
      { id: "C", widthIn: "144", heightIn: "96", units: 2, panelTypes: ["fixed_glass", "fixed_glass"] },
    ],
  };
  const d = A.arDesignFrom(src);
  // Measured 16 ft, slid 3 ft right, between ends 22 ft apart.
  const m = { ...A.arRoomFromEnds("flat", [0, 0, 0], [22 * FT, 0, 0], [2, 1.5, 6], { W: 16, D: 12, H: 8 }), W: 16, slide: 3 };
  const r = A.resumeYardRoom(m, d);
  assert.equal(r.W, 14);
  assert.ok(Math.abs(r.slide + r.W / 2 - (m.slide + m.W / 2)) < 1e-9, "centred where the measured room stood");
  assert.equal(A.resumeYardRoom(m, A.arDesignFrom({ ...src, numberOfWalls: 2 })), null, "now a two-wall room: set the ends again");
  assert.equal(A.resumeYardRoom(null, d), null);
  // Put back from where it was put: it stays put.
  assert.ok(Math.abs(A.resumeYardRoom(r, d).slide - r.slide) < 1e-9);
  // A corner room: the design between the corner's ends.
  const corner = A.arDesignFrom({ ...src, numberOfWalls: 2 });
  const cr = A.arRoomFromEnds("corner", [0, 0, 0], [6, 0, 0], [3, 1.5, 6], { W: 14, D: 12, H: 8 });
  assert.equal(A.resumeYardRoom(cr, corner).kind, "corner");

  assert.equal(A.resumePhase("end", true, true), "adjust", "a point being set again: back to adjusting");
  assert.equal(A.resumePhase("corner", true, true), "corner");
  assert.equal(A.resumePhase("shoot", true, true), "shoot");
  assert.equal(A.resumePhase("ends", false, true), "ends", "one end set: the other next");
  assert.equal(A.resumePhase("ends", false, false), "ground");
}

// ── The screen ───────────────────────────────────────────────────────────────
{
  const screen = read("app/ar-capture.tsx");
  assert.ok(/arHas\("worldMap"\)/.test(screen), "asks the build before saving a place");
  assert.ok(/arHas\("tap"\)/.test(screen), "asks the build before taps");
  assert.ok(/phaseRef\.current === "relocate"/.test(screen), "never saves the map while looking for the saved one");
  assert.ok(/status\?\.map !== "found"/.test(screen), "points come back only once the place is found");
  assert.ok(/frame\.current = saved\.mapFrame/.test(screen), "a found place carries on in its world");
  assert.ok(/const startFresh = \(\) => \{\s*frame\.current = newArFrame\(\);/.test(screen), "starting fresh is a new world");
  assert.ok(/await saveMapBriefly\(\);\s*const configureParams/.test(screen), "the photo saves the place before leaving");
  assert.ok(/AppState\.addEventListener\("change"/.test(screen), "saved when the app goes to the background");
  assert.ok(/void saveMapNow\.current\(true\)/.test(screen), "the background save uses the steps as they are now, not as they were when it was set up");
  // 2026-12-11: a 3-wall room's "set the ends" fell through to the two-wall
  // corner's words ("where the two new walls will meet") from 2026-12-10.
  const ends = screen.match(/case "ends":([\s\S]*?)case "corner":/)?.[1] ?? "";
  assert.ok(/Aim the circle at one end of the room/.test(ends) && /return firstEnd\s*\?\s*"Now aim at the other end/.test(ends), "3 walls: its own words for the ends");
  assert.ok(/Pick up where I left off/.test(screen) && /Start new/.test(screen));
  assert.ok(/pickMotion\(yardParts\.motions, ray\.origin, ray\.direction\)/.test(screen), "a tap opens what it lands on");

  const wrapper = read("modules/sightline-ar/index.tsx");
  assert.ok(/if \(arHas\("parts"\)\) extra\.motions/.test(wrapper), "an older build is not sent props it lacks");
  const mod = read("modules/sightline-ar/ios/SightlineArModule.swift");
  for (const f of ["parts", "tap", "worldMap"]) assert.ok(mod.includes(`"${f}"`), `the build says it can do ${f}`);
  for (const name of ["toggle", "saveWorldMap", "loadWorldMap", "motions", "tappable", "onTap", "hasWorldMap", "deleteWorldMap"]) {
    assert.ok(mod.includes(`"${name}"`), `native ${name}`);
  }
  const view = read("modules/sightline-ar/ios/SightlineArView.swift");
  assert.ok(/config\.initialWorldMap = map/.test(view) && /\.resetTracking, \.removeExistingAnchors/.test(view));
  assert.ok(/animationDuration = 0\.52/.test(view), "the 3D view's 520 ms");
  assert.ok(/isExcludedFromBackup = true/.test(view), "maps stay out of iCloud backups");
}

console.log("AR progress: saved per design, given back only in its own world; the design put back where it was measured; doors open on a tap");
