// NO TRANSOM ON A 7 FT ROOM (user, 2026-12-15: "any rooms that are 7 foot
// tall, no units should be allowed to have transoms").
//   node tests/no_transom_7ft.test.mjs
//
// A wall 7 ft or shorter takes no transom unit, glass or screen, so its gable
// or wings are always triangles (AGENTS.md "WING AND GABLE SHAPES"). Drives
// the REAL setters (same fake React as plate_height.test.mjs): typing the
// height, picking a unit, the screen room's transom box, opening a saved
// design, and the price.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const ts = (await import("typescript")).default;
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const src = read("./hooks/useConfigureState.ts");
const mod = { exports: {} };
const cells = [];
let idx = 0;
const useState = (init) => {
  const i = idx++;
  if (!(i in cells)) cells[i] = typeof init === "function" ? init() : init;
  return [cells[i], (u) => { cells[i] = typeof u === "function" ? u(cells[i]) : u; }];
};
new Function("require", "module", "exports",
  ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText,
)((name) => (name === "react" ? { useState } : {}), mod, mod.exports);
const { useConfigureState, transomAllowed, screenTransomAllowed, wallAddOnLines, PANEL_TYPE_FEATURE_MAP } = mod.exports;
const render = () => { idx = 0; return useConfigureState(); };

// ── The line: 7 ft (84 in) and under has none; a blank height is not 7 ft yet.
assert.equal(transomAllowed("84"), false, "7 ft: no transom");
assert.equal(transomAllowed("79"), false, "under 7 ft: no transom");
assert.equal(transomAllowed("84.5"), true, "over 7 ft: transom allowed");
assert.equal(transomAllowed("96"), true);
assert.equal(transomAllowed(""), true, "no height typed yet");
assert.equal(screenTransomAllowed([{ heightIn: "84" }, { heightIn: "84" }]), false);
assert.equal(screenTransomAllowed([{ heightIn: "96" }]), true);
assert.equal(screenTransomAllowed([{ heightIn: "" }]), true);

const OPTIONS = [
  { id: "tg", name: "Transom Glass", category: "wall_type", unit_price: 20 },
  { id: "kg", name: "Kneewall Glass", category: "wall_type", unit_price: 15 },
];
const glassWall = (id, panelTypes, hIn = "96") => ({
  id, widthIn: "144", heightIn: hIn, units: panelTypes.length, panelTypes,
  unitMaterials: panelTypes.map(() => ({ transom: "solid", kneewall: "glass" })),
  unitTransomHeights: panelTypes.map(() => "14"), unitKneewallHeights: panelTypes.map(() => "24"),
  unitDoorStyles: panelTypes.map(() => "sliding"), unitSlideDirs: panelTypes.map(() => "right"),
  unitWidths: panelTypes.map(() => "72"), unitLocked: panelTypes.map(() => false),
  frameWidths: [], splitTransom: false, splitKneewall: false, solidPanelMaterial: "panel", gableGlass: null,
});
const screenWall = (id, hIn = "96") => ({
  id, widthIn: "144", heightIn: hIn, unitWidths: ["72", "72"], unitTypes: ["screen", "screen"], unitLocked: [false, false],
});
function start(roofStyle, hIn = "96") {
  cells.length = 0;
  render();
  cells[0] = {
    ...cells[0], roofStyle,
    walls: [glassWall("A", ["fixed_tk", "oper_tk"], hIn), glassWall("B", ["door_t", "fixed_transom"], hIn), glassWall("C", ["oper_tk", "oper_kneewall"], hIn)],
    wallAddOns: { A: { tg: "", kg: "" }, B: { tg: "" }, C: { tg: "", kg: "" } },
    screenRoom: { ...cells[0].screenRoom, walls: ["A", "B", "C"].map((id) => screenWall(id, hIn)), transom: { enabled: true, heightIn: "12" } },
  };
}
const hasTransom = (w) => w.panelTypes.some((pt) => PANEL_TYPE_FEATURE_MAP[pt]?.includes("transom"));

// ── Typing 7 ft takes every transom off, on every wall of a new roof.
start("studio");
render().setWallDimension("B", "heightIn", "84", OPTIONS);
{
  const s = render().state;
  for (const w of s.walls) {
    assert.equal(w.heightIn, "84");
    assert.ok(!hasTransom(w), `wall ${w.id}: no transom unit left (${w.panelTypes})`);
    assert.ok(w.unitTransomHeights.every((h) => h === ""), `wall ${w.id}: no transom height left`);
    assert.ok(w.unitMaterials.every((m) => m.transom === "glass"), `wall ${w.id}: no solid transom billed as siding`);
  }
  assert.deepEqual(s.walls.map((w) => w.panelTypes), [["fixed_kneewall", "oper_kneewall"], ["door", "fixed_glass"], ["oper_kneewall", "oper_kneewall"]], "each unit keeps the rest of what it was");
  for (const id of ["A", "B", "C"]) assert.ok(!("tg" in s.wallAddOns[id]), `wall ${id}: Transom Glass add-on dropped`);
  assert.ok("kg" in s.wallAddOns.A && "kg" in s.wallAddOns.C, "the kneewall add-on stays");
  assert.equal(s.screenRoom.transom.enabled, false, "the screen room's transom goes off too");
}
// TYPING passes through 7 ft and under: the box sends every keystroke, feet
// and inches, so 7'6" goes 84 -> 90 and 10 ft goes 12 -> 120. The transoms
// are held, not lost, and come back with the Transom Glass add-on.
for (const steps of [["84", "90"], ["12", "120"], ["9", "96"], ["", "8", "84", "84.5"]]) {
  start("studio");
  for (const v of steps) render().setWallDimension("B", "heightIn", v, OPTIONS);
  const s = render().state;
  assert.ok(s.walls.every(hasTransom), `typing ${steps.join(" -> ")}: transoms back`);
  assert.deepEqual(s.walls.map((w) => w.panelTypes), [["fixed_tk", "oper_tk"], ["door_t", "fixed_transom"], ["oper_tk", "oper_kneewall"]], "exactly as they were");
  assert.ok(s.walls.every((w) => w.unitTransomHeights.every((h) => h === "14") && w.unitMaterials.every((m) => m.transom === "solid")), "heights and solid transoms back");
  assert.ok(["A", "B", "C"].every((id) => "tg" in s.wallAddOns[id]), "Transom Glass back");
  assert.ok(s.walls.every((w) => !w.heldTransoms), "nothing left held");
  assert.equal(s.screenRoom.transom.enabled, true, "screen transom back on");
}
// A unit changed while at 7 ft: the held transoms do not come back over it.
start("studio");
render().setWallDimension("B", "heightIn", "84", OPTIONS);
render().setWallPanelType("B", 1, "oper_kneewall", OPTIONS, { transom: "Transom Glass" }, []);
render().setWallDimension("B", "heightIn", "96", OPTIONS);
{
  const s = render().state;
  assert.deepEqual(s.walls.find((w) => w.id === "B").panelTypes, ["door", "oper_kneewall"], "edited wall keeps the rep's units");
  assert.ok(!s.walls.find((w) => w.id === "B").heldTransoms, "and the hold is gone");
  assert.ok(hasTransom(s.walls.find((w) => w.id === "A")), "an untouched wall gets its transoms back");
}
// The rep's own box choice at 7 ft is not undone later.
start("studio");
render().setWallDimension("B", "heightIn", "84", OPTIONS);
render().setScreenTransom(false);
render().setWallDimension("B", "heightIn", "96", OPTIONS);
assert.equal(render().state.screenRoom.transom.enabled, false, "turned off by the rep: stays off");

// Over 7 ft nothing changes.
start("gable");
render().setWallDimension("B", "heightIn", "96", OPTIONS);
assert.ok(render().state.walls.every(hasTransom), "8 ft: transoms stay");
assert.equal(render().state.screenRoom.transom.enabled, true);

// ── Under an existing roof each wall keeps its own height, and its own rule.
start("under_existing");
render().setWallDimension("B", "heightIn", "80", OPTIONS);
{
  const s = render().state;
  assert.ok(!hasTransom(s.walls.find((w) => w.id === "B")), "under existing: the 6'8\" wall has none");
  assert.ok(hasTransom(s.walls.find((w) => w.id === "A")), "under existing: an 8 ft wall keeps its transoms");
  assert.equal(s.screenRoom.transom.enabled, true, "one wall over 7 ft: the room's transom can stay");
}

// ── The picker cannot put one back.
start("studio", "84");
render().setWallPanelType("B", 0, "door_t", OPTIONS, { transom: "Transom Glass" }, []);
render().setWallPanelType("A", 1, "oper_tk", OPTIONS, { transom: "Transom Glass" }, []);
{
  const s = render().state;
  assert.equal(s.walls.find((w) => w.id === "B").panelTypes[0], "door", "door + transom becomes a door");
  assert.equal(s.walls.find((w) => w.id === "A").panelTypes[1], "oper_kneewall");
}
render().setScreenTransom(false);
render().setScreenTransom(true);
assert.equal(render().state.screenRoom.transom.enabled, false, "the screen transom box cannot turn on at 7 ft");
start("studio", "96");
render().setScreenTransom(false);
render().setScreenTransom(true);
assert.equal(render().state.screenRoom.transom.enabled, true, "over 7 ft it can");

// ── A design saved at 7 ft with transoms opens without them; others as saved.
{
  start("studio");
  const saved = JSON.parse(JSON.stringify({ ...cells[0], walls: cells[0].walls.map((w) => ({ ...w, heightIn: "84" })),
    screenRoom: { ...cells[0].screenRoom, walls: cells[0].screenRoom.walls.map((w) => ({ ...w, heightIn: "84" })) } }));
  cells.length = 0;
  render().hydrateFromDraft(saved, OPTIONS);
  const s = render().state;
  assert.ok(s.walls.every((w) => !hasTransom(w)), "opened at 7 ft: no transom units");
  assert.ok(["A", "B", "C"].every((id) => !("tg" in s.wallAddOns[id])), "opened at 7 ft: no Transom Glass");
  assert.equal(s.screenRoom.transom.enabled, false);
}
{
  start("studio");
  const saved = JSON.parse(JSON.stringify(cells[0]));
  cells.length = 0;
  render().hydrateFromDraft(saved, OPTIONS);
  const s = render().state;
  assert.deepEqual(s.walls.map((w) => w.panelTypes), saved.walls.map((w) => w.panelTypes), "8 ft design opens as saved");
  assert.deepEqual(s.walls.map((w) => w.unitMaterials), saved.walls.map((w) => w.unitMaterials));
  assert.equal(s.screenRoom.transom.enabled, true);
}

// ── The price never carries Transom Glass on a 7 ft wall, whatever is stored.
{
  start("studio", "84");
  const lines = wallAddOnLines({ ...cells[0], selectedProductLine: { wall_system: "4_inch" } }, OPTIONS);
  assert.ok(!lines.some((l) => l.option.id === "tg"), "7 ft: no Transom Glass line");
  assert.ok(lines.some((l) => l.option.id === "kg"), "the kneewall line stays");
  start("studio", "96");
  assert.ok(wallAddOnLines({ ...cells[0], selectedProductLine: { wall_system: "4_inch" } }, OPTIONS).some((l) => l.option.id === "tg"), "8 ft: Transom Glass priced");
}

// ── The pickers hide what the setters refuse.
const builder = read("./components/configure/WallBuilder.tsx");
assert.match(builder, /transomOk \|\| !pt\.sections\.includes\("transom"\)/, "glass picker hides transom units on a 7 ft wall");
assert.match(builder, /transomOk=\{transomAllowed\(activeWall\.heightIn\)\}/);
assert.match(read("./components/configure/ScreenRoomBuilder.tsx"), /!screenTransomAllowed\(walls\) \?/, "screen room hides its transom box at 7 ft");

console.log("no transom on a 7 ft room: typing the height, the picker, the screen box, opening a design, the price");
