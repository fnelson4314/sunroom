// The config grid for tools/prompt_sweep.py. Each entry is a footprint, a
// camera EYE and wall data in the exact shape useConfigureState's
// wallDataForBackend emits -- including unitMaterials, which a real payload
// always carries and whose absence is how the a0729f07 fixtures managed to
// miss a whole class of bug.
//
// The camera matters as much as the config here. Half of what this builder
// does is scoped to the walls in view, so the same room shot from the left
// corner, the right corner and square-on produces three different
// instructions, and two of the three bugs this grid found needed a
// particular viewpoint to appear at all.
//
// Add a config rather than editing one: an entry that is named in a test
// comment is worth keeping reproducible.
const HGT = 8;

const wall = (id, ft, types, o = {}) => {
  const n = types.length;
  const at = (v, i) => (Array.isArray(v) ? v[i] : v);
  return {
    id,
    widthIn: String(ft * 12),
    heightIn: String(HGT * 12),
    widthFt: String(ft),
    heightFt: String(HGT),
    units: n,
    panelTypes: types,
    unitWidths: Array.from({ length: n }, () => String((ft * 12) / n)),
    unitTransomHeights: types.map((t) =>
      t.includes("_t") || t.includes("transom") ? "16" : "",
    ),
    unitKneewallHeights: types.map((t) =>
      t.includes("kneewall") || t.endsWith("_tk") ? "22" : "",
    ),
    unitMaterials: types.map((t, i) => ({
      transom: at(o.tm, i) || "glass",
      kneewall: at(o.km, i) || "glass",
      transomSolidStyle: o.tss || "panel",
      kneewallSolidStyle: o.kss || "panel",
    })),
    unitDoorStyles: types.map((t, i) => at(o.ds, i) || "sliding"),
    splitTransom: false,
    splitKneewall: false,
    gableGlass: o.gable || null,
  };
};

const W = 20, D = 12;
const LEFT = [W / 2 - 20, 5.5, D + 20];
const RIGHT = [W / 2 + 22, 5.5, D + 20];
const SQUARE = [W / 2, 5.5, D + 28];
const CLOSE_SIDE = [-10, 5.5, D + 6];

const SOL = { km: "solid", kss: "panel" };
const GLASSK = { km: "glass" };

const cfgs = [];
const add = (o) => cfgs.push({ WIDE: W, DEPTH: D, HGT, eye: LEFT, ...o });

add({ name: "abc-studio-solid-kneewall-door-B0", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door_t","oper_tk","oper_tk","oper_tk"], SOL),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-studio-door-on-HIDDEN-C", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["oper_tk","oper_tk","oper_tk","oper_tk"], SOL),
           wall("C", D, ["door","fixed_glass"], SOL) ] });

add({ name: "abc-studio-ALL-GLASS-kneewalls", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], GLASSK),
           wall("B", W, ["oper_tk","oper_tk","oper_tk","oper_tk"], GLASSK),
           wall("C", D, ["oper_tk","oper_tk"], GLASSK) ] });

add({ name: "abc-studio-MIXED-kneewalls", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], { km: ["solid","glass"] }),
           wall("B", W, ["oper_tk","oper_tk","oper_tk","oper_tk"], { km: ["solid","glass","solid","glass"] }),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-studio-NO-kneewall-fixed-glass-only", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["fixed_glass","fixed_glass"]),
           wall("B", W, ["fixed_glass","door","fixed_glass","fixed_glass"]),
           wall("C", D, ["fixed_glass","fixed_glass"]) ] });

add({ name: "abc-studio-fixed_transom-no-kneewall", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["fixed_transom","fixed_transom"]),
           wall("B", W, ["fixed_transom","door_t","fixed_transom"]),
           wall("C", D, ["fixed_transom","fixed_transom"]) ] });

add({ name: "abc-ALL-DOORS-front-wall", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door","door","door","door","door","door"]),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-THREE-doors-visible", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["door","oper_tk"], SOL),
           wall("B", W, ["door","oper_tk","door","oper_tk"], SOL),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-door_t-SOLID-transom", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door_t","oper_tk","oper_tk"], { km: "solid", tm: ["solid","glass","glass"], tss: "vinyl" }),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-FRENCH-door", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door","oper_tk","oper_tk"], { km: "solid", ds: "french" }),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-ENTRY-door", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door","oper_tk","oper_tk"], { km: "solid", ds: "entry" }),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-STORM-door_t", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door_t","oper_tk","oper_tk"], { km: "solid", ds: "storm" }),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-GABLE-glass-gable", combo: "ABC", roofStyle: "gable",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door_t","oper_tk","oper_tk"], { km: "solid", gable: { glassType: "uninsulated" } }),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-GABLE-SOLID-gable-hardieboard", combo: "ABC", roofStyle: "gable",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door_t","oper_tk","oper_tk"], { km: "solid", gable: { glassType: "solid", solidStyle: "hardieboard" } }),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-GABLE-close-side-camera", combo: "ABC", roofStyle: "gable", eye: CLOSE_SIDE,
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["oper_tk","oper_tk","oper_tk"], { km: "solid", gable: { glassType: "uninsulated" } }),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-STUDIO-wings-glass", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], { km: "solid", gable: { glassType: "uninsulated" } }),
           wall("B", W, ["door_t","oper_tk","oper_tk"], SOL),
           wall("C", D, ["oper_tk","oper_tk"], { km: "solid", gable: { glassType: "uninsulated" } }) ] });

add({ name: "abc-STUDIO-wings-MIXED-one-solid", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], { km: "solid", gable: { glassType: "solid", solidStyle: "vinyl" } }),
           wall("B", W, ["door_t","oper_tk","oper_tk"], SOL),
           wall("C", D, ["oper_tk","oper_tk"], { km: "solid", gable: { glassType: "uninsulated" } }) ] });

add({ name: "abc-studio-RIGHT-camera", combo: "ABC", roofStyle: "studio", eye: RIGHT,
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["oper_tk","oper_tk","oper_tk","door_t"], SOL),
           wall("C", D, ["door","oper_tk"], SOL) ] });

add({ name: "abc-studio-SQUARE-on", combo: "ABC", roofStyle: "studio", eye: SQUARE,
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door_t","oper_tk","oper_tk","oper_tk"], SOL),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

add({ name: "AB-studio-door-on-B", combo: "AB", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door_t","oper_tk","oper_tk"], SOL) ] });

add({ name: "BC-gable-door-on-C", combo: "BC", roofStyle: "gable",
  walls: [ wall("B", D, ["oper_tk","oper_tk"], SOL),
           wall("C", W, ["door_t","oper_tk","oper_tk"], { km: "solid", gable: { glassType: "uninsulated" } }) ] });

add({ name: "B-nook-single-wall", combo: "B", roofStyle: "gable",
  walls: [ wall("B", W, ["door_t","oper_tk","oper_tk"], SOL) ] });

add({ name: "abc-UNDER-EXISTING", combo: "ABC", roofStyle: "under_existing",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
           wall("B", W, ["door_t","oper_tk","oper_tk"], SOL),
           wall("C", D, ["oper_tk","oper_tk"], SOL) ] });

const screenWall = (id, ft, types) =>
  wall(id, ft, types, { tm: "screen", km: "screen", ds: "screen" });

add({ name: "screen-abc-studio", combo: "ABC", roofStyle: "studio", wallSystem: "2_inch",
  walls: [ screenWall("A", D, ["screen_t","screen_t"]),
           screenWall("B", W, ["screen_door_t","screen_t","screen_t","screen_t"]),
           screenWall("C", D, ["screen_t","screen_t"]) ] });

add({ name: "screen-abc-studio-WINGS-screen", combo: "ABC", roofStyle: "studio", wallSystem: "2_inch",
  walls: [ { ...screenWall("A", D, ["screen_t","screen_t"]), gableGlass: { glassType: "uninsulated" } },
           screenWall("B", W, ["screen_door_t","screen_t","screen_t"]),
           { ...screenWall("C", D, ["screen_t","screen_t"]), gableGlass: { glassType: "uninsulated" } } ] });

add({ name: "screen-abc-gable-SOLID-gable", combo: "ABC", roofStyle: "gable", wallSystem: "2_inch",
  walls: [ screenWall("A", D, ["screen_t","screen_t"]),
           { ...screenWall("B", W, ["screen_door","screen","screen"]), gableGlass: { glassType: "solid", solidStyle: "vinyl" } },
           screenWall("C", D, ["screen_t","screen_t"]) ] });

const cover = (name, sub, opts, eye) => add({
  name, combo: "ABC", roofStyle: "roof_only", roofOnly: true, roofOnlySub: sub,
  eye: eye || LEFT, walls: [], roofOnlyOpts: { postCount: 4, solidStyle: "panel",
    wingLeft: false, wingRight: false, gableSolid: false, ceiling: "white", gutter: false, ...opts },
});
cover("cover-studio-open", "studio", {});
cover("cover-studio-BOTH-wings", "studio", { wingLeft: true, wingRight: true, solidStyle: "vinyl" });
cover("cover-studio-ONE-wing", "studio", { wingLeft: true });
cover("cover-gable-open", "gable", {});
cover("cover-gable-SOLID", "gable", { gableSolid: true, solidStyle: "hardieboard" });
cover("cover-studio-LOW-camera", "studio", {}, [W / 2 - 20, 3.0, D + 14]);

for (const c of ["tan", "bronze"]) {
  add({ name: "abc-studio-" + c, combo: "ABC", roofStyle: "studio", wallColor: c,
    walls: [ wall("A", D, ["oper_tk","oper_tk"], SOL),
             wall("B", W, ["door_t","oper_tk","oper_tk"], SOL),
             wall("C", D, ["oper_tk","oper_tk"], SOL) ] });
}

add({ name: "abc-studio-VINYL-kneewall", combo: "ABC", roofStyle: "studio",
  walls: [ wall("A", D, ["oper_tk","oper_tk"], { km: "solid", kss: "vinyl" }),
           wall("B", W, ["door_t","oper_tk","oper_tk"], { km: "solid", kss: "vinyl" }),
           wall("C", D, ["oper_tk","oper_tk"], { km: "solid", kss: "vinyl" }) ] });

add({ name: "screen-NO-kneewall-option", combo: "ABC", roofStyle: "studio", wallSystem: "2_inch",
  screenOptions: { kneewall: { enabled: false }, chairrail: { enabled: false }, handrail: { enabled: false } },
  walls: [ screenWall("A", D, ["screen_t","screen_t"]),
           screenWall("B", W, ["screen_door_t","screen_t","screen_t"]),
           screenWall("C", D, ["screen_t","screen_t"]) ] });

add({ name: "screen-WITH-kneewall-option", combo: "ABC", roofStyle: "studio", wallSystem: "2_inch",
  screenOptions: { kneewall: { enabled: true, heightIn: "24", solidStyle: "vinyl" }, chairrail: { enabled: false }, handrail: { enabled: false } },
  walls: [ screenWall("A", D, ["screen_t","screen_t"]),
           screenWall("B", W, ["screen_door_t","screen_t","screen_t"]),
           screenWall("C", D, ["screen_t","screen_t"]) ] });

add({ name: "screen-kneewall-on-HIDDEN-wall-only", combo: "ABC", roofStyle: "studio", wallSystem: "2_inch",
  screenOptions: { kneewall: { enabled: true, heightIn: "24", walls: ["C"] }, chairrail: { enabled: false }, handrail: { enabled: false } },
  walls: [ screenWall("A", D, ["screen_t","screen_t"]),
           screenWall("B", W, ["screen_door_t","screen_t","screen_t"]),
           screenWall("C", D, ["screen_t","screen_t"]) ] });

module.exports = cfgs;
