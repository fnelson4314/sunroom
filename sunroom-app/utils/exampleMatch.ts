// EXAMPLE PHOTOS: which past jobs to show for the design on screen.
//
// Two halves, both pure:
//   designFeatures(state) -> what this design IS, in the gallery's own tag
//     vocabulary (sunroom-backend/tools/gallery_rubric.json).
//   rankExamples(photos, wanted) -> the best MAX_RESULTS photos.
//
// Only THREE tags ever EXCLUDE a photo: usable, roof_style and room_type.
// Everything else only RANKS. Calibration (2026-10-03) measured the fine tags
// (transom, wing, doors, frame colour) moving between two labeling runs on
// 10-20% of photos, so a hard filter on one of them would hide good examples
// at random. As a rank, a wrong tag can only move a photo up or down the list.
import {
  ConfigureState,
  PANEL_TYPE_FEATURE_MAP,
  isScreenRoomLine,
} from "@/hooks/useConfigureState";

// One page of results. The sheet shows this many, then "Show more" adds
// another page at a time.
export const MAX_RESULTS = 20;

export type Tags = Record<string, string>;
export type ExamplePhoto = { id: string; tags: Tags };

/** One thing the rep can see and remove on the results screen. */
export type Feature = { key: string; value: string; label: string; hard?: boolean; important?: boolean };

const ROOF_LABEL: Record<string, string> = {
  studio: "Studio",
  gable: "Gable",
  under_existing: "Under existing",
  roof_only: "Roof only",
};
const MATERIAL_LABEL: Record<string, string> = {
  panel: "Panel",
  vinyl: "Vinyl",
  hardieboard: "Hardieboard",
};

/**
 * What the design on screen is, as gallery tags. Says NOTHING it does not
 * know: a blank roof style produces no roof feature, rather than a guess that
 * would empty the results.
 */
export function designFeatures(state: ConfigureState): Feature[] {
  const out: Feature[] = [];
  const add = (key: string, value: string, label: string, hard = false) =>
    out.push({ key, value, label, hard });

  const roof = state.roofStyle;
  if (roof) add("roof_style", roof, ROOF_LABEL[roof] ?? roof, true);

  const screen = isScreenRoomLine(state);
  if (roof === "roof_only") add("room_type", "none", "Open cover", true);
  else if (state.selectedProductLine)
    add("room_type", screen ? "screen" : "glass", screen ? "Screen room" : "Glass room", true);

  // No existing-roof-shape filter (user, 2026-10-05: "that's just confusing").
  // The tag is still on every photo; nothing in the sheet reads it.

  if (state.wallColor && roof !== "roof_only")
    add("frame_color", state.wallColor, `${cap(state.wallColor)} frames`);

  if (roof === "roof_only") {
    const solid = state.roofOnlySubStyle === "gable"
      ? state.roofOnlyGableSolid
      : state.roofOnlyWingLeft || state.roofOnlyWingRight;
    if (solid)
      add(state.roofOnlySubStyle === "gable" ? "gable_end" : "wing", "solid",
        state.roofOnlySubStyle === "gable" ? "Solid gable" : "Solid wing");
    return out;
  }

  // Kneewall and transom, read off every unit the way the configurator draws
  // them: the TYPE says the section exists, the MATERIAL says what it is.
  let kneeSolid = false, kneeGlass = false, kneeNone = false;
  let tranSolid = false, tranGlass = false;
  let units = 0, doors = 0;
  if (screen) {
    const k = state.screenRoom?.kneewall;
    if (k?.enabled) kneeSolid = true;
    else kneeNone = true;
  } else {
    for (const w of state.walls) {
      w.panelTypes.forEach((t, i) => {
        if (t === "existing") return;
        units++;
        const f = PANEL_TYPE_FEATURE_MAP[t] ?? [];
        const m = w.unitMaterials[i];
        if (f.includes("door_single")) doors++;
        if (f.includes("kneewall")) {
          if (m?.kneewall === "solid") kneeSolid = true;
          else kneeGlass = true;
        } else if (t !== "solid_panel") kneeNone = true;
        if (f.includes("transom")) {
          if (m?.transom === "solid") tranSolid = true;
          else tranGlass = true;
        }
      });
    }
  }
  if (kneeSolid && !kneeGlass) {
    add("kneewall", kneeNone ? "mixed" : "solid", kneeNone ? "Mixed kneewall" : "Solid kneewall");
    const mat = screen ? state.screenRoom?.kneewall?.solidStyle : state.solidStyles?.kneewall;
    if (mat) add("kneewall_material", mat, `${MATERIAL_LABEL[mat]} kneewall`);
  } else if (kneeGlass && !kneeSolid) {
    add("kneewall", "glass", "Glass kneewall");
  } else if (kneeSolid && kneeGlass) {
    add("kneewall", "mixed", "Mixed kneewall");
  } else if (kneeNone && units + (screen ? 1 : 0) > 0) {
    add("kneewall", "none", screen ? "Screen to the floor" : "Glass to the floor");
  }
  if (tranSolid) add("transom", "solid", "Solid transom");
  else if (tranGlass) add("transom", "glass", "Glass transom");

  if (units > 0 && doors === units) add("all_doors", "yes", "All doors");

  // Gable end (wall B on a gable) and wings (A/C on a studio).
  const gWalls = screen ? state.screenRoom?.walls ?? [] : state.walls;
  const shape = roof === "under_existing" ? state.underExistingShape : roof;
  for (const w of gWalls) {
    const g = w.gableGlass;
    if (!g) continue;
    const isGableEnd = shape === "gable" && w.id === "B";
    const isWing = shape === "studio" && w.id !== "B";
    if (!isGableEnd && !isWing) continue;
    const v = g.glassType === "solid" ? "solid" : screen ? "screen" : "glass";
    const key = isGableEnd ? "gable_end" : "wing";
    if (!out.some((f) => f.key === key))
      add(key, v, `${cap(v)} ${isGableEnd ? "gable" : "wing"}`);
  }
  return out;
}

/**
 * EVERY CATEGORY THE SHEET OFFERS, AND EVERY VALUE IN IT (user, 2026-10-05:
 * "for each category ... see all the options ... with the right options being
 * the default, but a salesman should be able to choose another"). On/off chips
 * could only confirm the design's answer; a customer configuring bronze who
 * wants to see white had no way to ask.
 *
 * Values are the gallery's own tag values. tests/example_match.test.mjs checks each
 * against tools/gallery_rubric.json, so a dropdown can never offer a value no
 * photo was labeled with -- that option would always return nothing.
 *
 * `hard` filters EXCLUDE (roof, room type); every other choice only RANKS, for
 * the reason at the top of this file. `showIf` hides a category where it
 * cannot apply (a wing on a gable), and a hidden category never filters.
 */
export const ANY = "any";
export type Choice = Record<string, string>;
export type FilterDef = {
  key: string;
  label: string;
  hard?: boolean;
  options: { value: string; label: string }[];
  showIf?: (c: Choice) => boolean;
};
const opt = (value: string, label: string) => ({ value, label });
const yesNo = [opt("yes", "Yes"), opt("no", "No")];
export const FILTERS: FilterDef[] = [
  { key: "roof_style", label: "Roof style", hard: true, options: [
    opt("studio", "Studio"), opt("gable", "Gable"),
    opt("under_existing", "Under existing"), opt("roof_only", "Roof only")] },
  { key: "room_type", label: "Room type", hard: true, options: [
    opt("glass", "Glass room"), opt("screen", "Screen room"), opt("none", "Open cover")] },
  { key: "frame_color", label: "Frame colour", options: [
    opt("white", "White"), opt("tan", "Tan"), opt("bronze", "Bronze")],
    showIf: (c) => c.room_type !== "none" },
  { key: "kneewall", label: "Kneewall", options: [
    opt("solid", "Solid"), opt("glass", "Glass"), opt("none", "To the floor"), opt("mixed", "Mixed")],
    showIf: (c) => c.room_type !== "none" },
  { key: "kneewall_material", label: "Kneewall material", options: [
    opt("panel", "Panel"), opt("vinyl", "Vinyl"), opt("hardieboard", "Hardieboard")],
    showIf: (c) => c.kneewall === "solid" || c.kneewall === "mixed" },
  { key: "transom", label: "Transom", options: [
    opt("glass", "Glass"), opt("solid", "Solid"), opt("none", "None")],
    showIf: (c) => c.room_type !== "none" },
  { key: "wing", label: "Wing", options: [
    opt("glass", "Glass"), opt("solid", "Solid"), opt("screen", "Screen"), opt("none", "None")],
    showIf: (c) => c.roof_style !== "gable" },
  { key: "gable_end", label: "Gable end", options: [
    opt("glass", "Glass"), opt("solid", "Solid"), opt("screen", "Screen"), opt("none", "None")],
    showIf: (c) => c.roof_style !== "studio" },
  { key: "all_doors", label: "All doors", options: yesNo,
    showIf: (c) => c.room_type !== "none" },
  { key: "second_story", label: "Second story", options: yesNo },
  { key: "raised", label: "Raised on a deck", options: yesNo },
  { key: "house_siding", label: "House", options: [
    opt("vinyl", "Vinyl siding"), opt("hardieboard", "Hardieboard"), opt("brick", "Brick"),
    opt("stone", "Stone"), opt("stucco", "Stucco")] },
  { key: "view", label: "View", options: [opt("exterior", "Outside"), opt("interior", "Inside")] },
];

/** The design's own answer in every category it has one; the rest are Any. */
export function defaultChoice(state: ConfigureState | null): Choice {
  const c: Choice = Object.fromEntries(FILTERS.map((f) => [f.key, ANY]));
  if (!state) return c;
  let fs: Feature[] = [];
  // draftState can come off an older saved row. A design the rules cannot read
  // shows every photo, never a crash in the header.
  try { fs = designFeatures(state); } catch { return c; }
  for (const f of fs) if (f.key in c) c[f.key] = f.value;
  return c;
}

export const isShown = (f: FilterDef, c: Choice) => !f.showIf || f.showIf(c);

/** What actually filters: every SHOWN category not set to Any. `important` is
 *  the categories the rep starred (only a soft one can be: a hard one already
 *  shows nothing else). */
export function featuresFromChoice(c: Choice, important: Record<string, boolean> = {}): Feature[] {
  return FILTERS.filter((f) => isShown(f, c) && c[f.key] && c[f.key] !== ANY).map((f) => ({
    key: f.key,
    value: c[f.key],
    label: f.options.find((o) => o.value === c[f.key])?.label ?? c[f.key],
    hard: f.hard,
    important: !f.hard && !!important[f.key],
  }));
}

export type Ranked = { photos: ExamplePhoto[]; exactCount: number; total: number };

/**
 * The best photos for `wanted`. Hard features must match exactly; each soft
 * feature scores +1 on a match, 0 when the photo cannot say ("unknown"), and
 * -1 when it definitely says something else -- so a photo that plainly shows a
 * glass kneewall sorts below one that does not show the kneewall at all.
 * Ties go to the better photo (quality), then to id so the order is stable --
 * which is also what makes "Show more" safe: page 2 continues page 1, it never
 * reshuffles it.
 *
 * An IMPORTANT feature (user, 2026-10-28: mark tan as important and see tan
 * jobs first, "but tan ones that are close") weighs more than every ordinary
 * feature put together. So every tan photo comes before every non-tan one,
 * and WITHIN the tan ones the order is still the ordinary similarity. Same
 * +1 / 0 / -1 shape, so a photo whose colour is unknown sits between.
 */
export function rankExamples(
  photos: ExamplePhoto[],
  wanted: Feature[],
  limit = MAX_RESULTS,
): Ranked {
  const hard = wanted.filter((f) => f.hard);
  const soft = wanted.filter((f) => !f.hard);
  const pool = photos.filter(
    (p) => p.tags.usable === "yes" && hard.every((f) => p.tags[f.key] === f.value),
  );
  // The ordinary features together swing from +n to -n, so one important step
  // (match -> unknown -> mismatch) has to be worth more than 2n.
  const big = 2 * soft.filter((f) => !f.important).length + 1;
  const weight = (f: Feature) => (f.important ? big : 1);
  const best = soft.reduce((s, f) => s + weight(f), 0);
  const score = (p: ExamplePhoto) =>
    soft.reduce((s, f) => {
      const v = p.tags[f.key];
      if (v === f.value) return s + weight(f);
      if (v === undefined || v === "unknown") return s;
      return s - weight(f);
    }, 0);
  const scored = pool
    .map((p) => ({ p, s: score(p), q: Number(p.tags.quality) || 0 }))
    .sort((a, b) => b.s - a.s || b.q - a.q || (a.p.id < b.p.id ? -1 : 1));
  const top = scored.slice(0, limit);
  return {
    photos: top.map((x) => x.p),
    exactCount: scored.filter((x) => x.s === best).length,
    total: pool.length,
  };
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
