// EXAMPLE PHOTOS: the design -> gallery tags, and the ranking.
//   node tests/example_match.test.mjs
//
// Runs the REAL utils/exampleMatch.ts and the REAL hook it imports from
// (transpiled, `react` shimmed), never a mirror: the panel-type map it reads
// is the configurator's own, and a copy here could not fail when that moved.
import assert from "node:assert";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const ts = (await import("typescript")).default;
const load = (path, req) => {
  const mod = { exports: {} };
  new Function("require", "module", "exports",
    ts.transpileModule(readFileSync(new URL(path, APP_ROOT), "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    }).outputText)(req, mod, mod.exports);
  return mod.exports;
};
const hook = load("./hooks/useConfigureState.ts", (n) => (n === "react" ? { useState: () => [] } : {}));
const { designFeatures, rankExamples, MAX_RESULTS, FILTERS, ANY, defaultChoice, featuresFromChoice } = load("./utils/exampleMatch.ts",
  (n) => (n === "@/hooks/useConfigureState" ? hook : {}));

const wall = (id, panelTypes, mats = {}, gableGlass = null) => ({
  id, panelTypes, gableGlass,
  unitMaterials: panelTypes.map(() => ({ transom: mats.transom ?? "glass", kneewall: mats.kneewall ?? "glass" })),
});
const design = (over = {}) => ({
  selectedProductLine: { wall_system: "4_inch" },
  roofStyle: "studio", underExistingShape: null, wallColor: "white",
  solidStyles: { kneewall: "vinyl", transom: "panel", wing: "panel" },
  walls: [wall("B", ["oper_tk", "door"], { kneewall: "solid" })],
  screenRoom: { walls: [], kneewall: { enabled: false } },
  ...over,
});
const map = (fs) => Object.fromEntries(fs.map((f) => [f.key, f.value]));

// ── designFeatures ───────────────────────────────────────────────────────
let f = map(designFeatures(design()));
assert.equal(f.roof_style, "studio");
assert.equal(f.room_type, "glass");
assert.equal(f.kneewall, "mixed", "a door bay has no kneewall, so solid + a door is mixed");
assert.equal(f.transom, "glass");

f = map(designFeatures(design({ walls: [wall("B", ["oper_kneewall", "fixed_kneewall"], { kneewall: "solid" })] })));
assert.equal(f.kneewall, "solid");
assert.equal(f.kneewall_material, "vinyl", "the structure-wide solid style names the material");

f = map(designFeatures(design({ walls: [wall("B", ["oper_kneewall"])] })));
assert.equal(f.kneewall, "glass", "the TYPE has a kneewall, the MATERIAL says glass");
assert.equal(f.kneewall_material, undefined);

f = map(designFeatures(design({ walls: [wall("B", ["door", "door_t", "door"])] })));
assert.equal(f.all_doors, "yes");
assert.equal(f.kneewall, "none");

f = map(designFeatures(design({ roofStyle: "gable", walls: [wall("B", ["fixed_glass"], {}, { glassType: "g1" })] })));
assert.equal(f.gable_end, "glass");
assert.equal(f.wing, undefined, "a gable has no wing");

f = map(designFeatures(design({ walls: [wall("A", ["fixed_glass"], {}, { glassType: "solid" }), wall("B", ["fixed_glass"])] })));
assert.equal(f.wing, "solid", "a studio's wing lives on a SIDE wall");

f = map(designFeatures(design({ roofStyle: "under_existing", underExistingShape: "gable" })));
assert.equal(f.roof_style, "under_existing");
assert.equal(f.existing_roof_shape, undefined, "no existing-roof filter: the user found it confusing");
assert.ok(!FILTERS.some((x) => x.key === "existing_roof_shape"), "and no dropdown for it either");

f = map(designFeatures(design({ selectedProductLine: { wall_system: "2_inch" }, screenRoom: { walls: [], kneewall: { enabled: true, solidStyle: "hardieboard" } } })));
assert.equal(f.room_type, "screen");
assert.equal(f.kneewall, "solid");
assert.equal(f.kneewall_material, "hardieboard");

f = map(designFeatures(design({ roofStyle: "roof_only", roofOnlySubStyle: "gable", roofOnlyGableSolid: true, selectedProductLine: null })));
assert.equal(f.room_type, "none");
assert.equal(f.gable_end, "solid");
assert.equal(f.frame_color, undefined, "a cover has no frames to colour");

assert.deepEqual(designFeatures(design({ roofStyle: null, selectedProductLine: null, wallColor: null, walls: [] })), [],
  "a blank design says nothing, rather than guessing a roof and emptying the results");

// ── rankExamples ─────────────────────────────────────────────────────────
const photo = (id, tags) => ({ id, tags: { usable: "yes", roof_style: "studio", room_type: "glass", quality: "3", ...tags } });
const wanted = [
  { key: "roof_style", value: "studio", hard: true },
  { key: "room_type", value: "glass", hard: true },
  { key: "kneewall", value: "solid" },
];
const pool = [
  photo("gable", { roof_style: "gable", kneewall: "solid" }),
  photo("junk", { usable: "no", kneewall: "solid" }),
  photo("wrong", { kneewall: "glass", quality: "5" }),
  photo("unsure", { kneewall: "unknown" }),
  photo("match-lo", { kneewall: "solid", quality: "2" }),
  photo("match-hi", { kneewall: "solid", quality: "5" }),
];
let r = rankExamples(pool, wanted);
assert.deepEqual(r.photos.map((p) => p.id), ["match-hi", "match-lo", "unsure", "wrong"],
  "hard tags exclude; a match beats unknown beats a contradiction; quality breaks ties");
assert.equal(r.exactCount, 2, "two photos match every choice; the screen says the rest are the closest");

r = rankExamples(pool.slice(4), wanted);
assert.equal(r.exactCount, r.photos.length);

const many = Array.from({ length: 50 }, (_, i) => photo(`p${i}`, { kneewall: "solid" }));
r = rankExamples(many, wanted);
assert.equal(r.photos.length, MAX_RESULTS);
assert.equal(r.total, 50);
assert.deepEqual(rankExamples(many, wanted).photos.map((p) => p.id), r.photos.map((p) => p.id),
  "the order is stable, so the grid does not reshuffle between renders");
const two = rankExamples(many, wanted, MAX_RESULTS * 2);
assert.equal(two.photos.length, 40, "Show more opens a second page");
assert.deepEqual(two.photos.slice(0, MAX_RESULTS).map((p) => p.id), r.photos.map((p) => p.id),
  "page 2 CONTINUES page 1: the photos already on screen keep their places");

// ── The category dropdowns ───────────────────────────────────────────────
// Every value a dropdown offers must be one the photos were LABELED with, or
// picking it returns nothing, silently. Read the rubric itself, not a copy.
const rubric = JSON.parse(readFileSync(new URL("../sunroom-backend/tools/gallery_rubric.json", APP_ROOT), "utf8"));
const allowed = Object.fromEntries(rubric.tags.map((t) => [t.key, new Set(t.values)]));
for (const f of FILTERS) {
  assert.ok(allowed[f.key], `dropdown "${f.label}" filters on ${f.key}, which the rubric does not define`);
  for (const o of f.options)
    assert.ok(allowed[f.key].has(o.value), `"${f.label}" offers ${o.value}, which no photo can be labeled`);
  assert.ok(!f.options.some((o) => o.value === ANY), "Any is added by the menu, never stored as a tag");
}
// Every feature the design can produce has a dropdown to show it in.
for (const fs of [designFeatures(design()), designFeatures(design({ roofStyle: "under_existing", underExistingShape: "gable" }))])
  for (const x of fs) assert.ok(FILTERS.some((f) => f.key === x.key), `design feature ${x.key} has no dropdown`);

let c = defaultChoice(design({ wallColor: "bronze" }));
assert.equal(c.frame_color, "bronze", "the design's answer is the default");
assert.equal(c.second_story, ANY, "what the configurator cannot know starts at Any");
assert.equal(defaultChoice(null).roof_style, ANY, "no design: every category is Any");

c = { ...c, frame_color: "white" };
let fm = map(featuresFromChoice(c));
assert.equal(fm.frame_color, "white", "the rep can pick a colour the design does not have");
assert.equal(fm.second_story, undefined, "Any never filters");
assert.ok(featuresFromChoice(c).find((f) => f.key === "roof_style").hard, "roof style still excludes");
assert.ok(!featuresFromChoice(c).find((f) => f.key === "frame_color").hard, "frame colour only ranks");

// A category hidden for this roof never filters, even with a value left in it.
fm = map(featuresFromChoice({ ...defaultChoice(null), roof_style: "gable", wing: "solid" }));
assert.equal(fm.wing, undefined, "a gable has no wing, so a stale wing choice must not filter");

console.log("example match: all checks passed");

// The viewer: no Hide button for anyone, and stepping through is immediate:
// the thumbnail shows at once and the next photos are downloaded ahead
// (user, 2026-10-25).
{
  const { readFileSync } = await import("node:fs");
  const sheet = readFileSync(new URL("../components/ExamplesSheet.tsx", import.meta.url), "utf8");
  assert.ok(!/label="Hide"|hideGalleryPhoto/.test(sheet), "no Hide in the viewer");
  assert.match(sheet, /Image\.prefetch\(/, "full photos are downloaded ahead");
  assert.match(sheet, /thumbs\[id\] && \(\s*<Image/, "the loaded thumbnail shows while the full photo arrives");
}

// ── IMPORTANT filters (user, 2026-10-28) ─────────────────────────────────────
// Starred tan: every tan photo comes first, and among the tan ones the closer
// design still leads. An unstarred tan is just one point among many.
{
  const want = (imp) => featuresFromChoice(
    { ...Object.fromEntries(FILTERS.map((f) => [f.key, ANY])), roof_style: "studio", room_type: "glass",
      frame_color: "tan", kneewall: "solid", transom: "glass", wing: "glass" },
    imp,
  );
  const ph = [
    photo("whiteClose", { frame_color: "white", kneewall: "solid", transom: "glass", wing: "glass" }),
    photo("tanFar", { frame_color: "tan", kneewall: "none", transom: "none", wing: "none" }),
    photo("tanClose", { frame_color: "tan", kneewall: "solid", transom: "glass", wing: "none" }),
    photo("unknownClose", { frame_color: "unknown", kneewall: "solid", transom: "glass", wing: "glass" }),
  ];
  assert.deepEqual(rankExamples(ph, want({})).photos.map((p) => p.id)[0], "unknownClose",
    "without a star, similarity decides");
  assert.deepEqual(rankExamples(ph, want({ frame_color: true })).photos.map((p) => p.id),
    ["tanClose", "tanFar", "unknownClose", "whiteClose"],
    "starred: tan first, the closer tan first, an unknown colour before a wrong one");
  assert.equal(rankExamples(ph, want({ frame_color: true })).exactCount, 0);
  assert.ok(want({ roof_style: true }).every((f) => !f.important), "a hard category is never 'important'");
  console.log("important: starred categories rank first, similarity orders within them");
}
