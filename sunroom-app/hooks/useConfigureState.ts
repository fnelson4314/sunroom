import { useState } from "react";
// Type only: erased on compile, so the hook still imports nothing but react
// at runtime (the lifted-rule tests depend on that).
import type { SidingMatch } from "@/utils/sidingColor";

// ─── Types ───────────────────────────────────────────────────────────────────

export type ProductLine = {
  id: string;
  product_name: string;
  description: string | null;
  wall_system: "2_inch" | "4_inch" | "6_inch";
};

export type Option = {
  id: string;
  category: string;
  name: string;
  unit_price: number;
  unit_type: string;
  affects_visual: boolean;
  sort_order: number;
  product_line_id: string | null;
};

export type UnitMaterials = {
  transom: "glass" | "solid";
  kneewall: "glass" | "solid";
};

export type SolidMaterial = "panel" | "vinyl" | "hardieboard";

export type GableGlassConfig = {
  glassType: "uninsulated" | "g1" | "solid";
  solidStyle: SolidMaterial; // only relevant when glassType === "solid"
  count: number;
};

export type DoorStyle = "sliding" | "entry" | "storm" | "french";

/**
 * WHICH WAY AN OPERABLE PANEL TRAVELS WHEN IT IS OPENED, as the customer sees
 * it standing outside and facing that wall (user, 2026-09-19).
 *
 * TRAVEL, not "which half is the moving one". The two are equivalent and
 * OPPOSITE on a two-panel slider -- a sash sitting on the left can only open by
 * running right -- and picking the wrong one of those to store is exactly the
 * sort of thing that reads correctly in every review and comes out mirrored on
 * the glass. Travel is what the rep says out loud ("this one slides left"), it
 * is what the 3D animation shows, and `operableSideFor` below is the ONE place
 * it turns into a side.
 */
export type SlideDir = "left" | "right";

/**
 * Every render before 2026-09-19 drew the operable sash on the viewer's LEFT,
 * with no way to choose. A sash on the left opens by travelling RIGHT, so that
 * is the default -- an untouched design, and every draft saved before this
 * existed, draws exactly the composite it always did.
 */
export const DEFAULT_SLIDE_DIR: SlideDir = "right";

/**
 * The side the operable panel SITS on, given the way it travels. The fixed pane
 * takes the other half, and the panel slides toward it.
 *
 * Exported because the renderer needs the same answer and must not re-derive
 * it: scene.html is a separate file in a separate language, and a second copy
 * of an inversion is the drift this codebase keeps paying for.
 */
export const operableSideFor = (dir: SlideDir): "left" | "right" =>
  dir === "right" ? "left" : "right";

/**
 * HINGED doors (entry, storm) choose which side the HARDWARE is on, as the
 * customer sees it from outside (user, 2026-10-20). The hinges are the other
 * side; an entry door swings IN, a storm door OUT (scene.html). Absent = the
 * right, which is where the 2D drawing always put it.
 */
export type HandleSide = "left" | "right";
export const DEFAULT_HANDLE_SIDE: HandleSide = "right";
export const unitHinged = (panelType: string, doorStyle: DoorStyle): boolean =>
  (panelType === "door" || panelType === "door_t") &&
  (doorStyle === "entry" || doorStyle === "storm");

/**
 * The colour door hardware wears on a given frame colour: matte black on a
 * light frame (white, tan), satin nickel on a dark one (bronze), which is how
 * doors are normally fitted and keeps it visible either way. The 2D drawing
 * and scene.html both use this rule.
 */
export function hardwareColorFor(frameHex: string): string {
  const h = frameHex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  const luma = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return luma > 128 ? "#26292d" : "#c9cdd2";
}

/** Only these units slide, so only these get the control. */
export const unitSlides = (panelType: string, doorStyle: DoorStyle): boolean =>
  panelType.startsWith("oper") ||
  ((panelType === "door" || panelType === "door_t") && doorStyle === "sliding");

/**
 * Gable/wing glass follows the BASE wall type: a G1-insulated wall gets Comfort
 * G1 gable glass, a single-pane wall gets uninsulated single pane. It is NOT an
 * independent choice — the UI only picks glass vs solid — so it is derived here
 * rather than stored, which also keeps the priced option in step with the price
 * note WallBuilder shows (getGlassOptionName mirrors this test).
 */
/**
 * HOW MANY PANES A GABLE OR WING CARRIES, given the wall's unit count.
 *
 * A WING (walls A and C, studio roof) is a trapezoid with nothing at its
 * centre, so any count divides it sensibly and the unit count is taken as-is.
 *
 * A GABLE (wall B) is different, and the rule the rep gave — "never less than
 * two, and always even" (user, 2026-09-20) — is geometry, not taste. The
 * KING POST stands under the RIDGE, at the wall's centre line, and
 * `gablePaneDividers` puts a mullion at `wallW / paneCount * i`. An EVEN
 * count puts one of those exactly at the centre for the king post to continue
 * into; an ODD count puts a PANE there instead, and the beefy post ends up
 * beside a sheet of glass with the rake boards meeting above nothing. That is
 * the bug CLAUDE.md already records under "the king post stands under the
 * RIDGE" — this closes the other half of it, where the COUNT rather than the
 * chosen divider was what put it off centre.
 *
 * One pane is a single sheet with no mullion at all, so the post has nothing
 * to continue into either; two is the minimum that reads as a gable.
 *
 * Rounds UP, never down: rounding down makes every pane wider than the units
 * below it, and a gable's glass lining up with the wall's is most of why it
 * reads as one structure.
 */
export function gablePaneCount(raw: number, wallId: string): number {
  const n = Math.max(1, Math.floor(raw) || 1);
  if (wallId !== "B") return n; // a wing: no centre member to line up with
  return Math.max(2, n % 2 === 0 ? n : n + 1);
}

/** The most panes the form and the drawing handle. */
export const GABLE_PANE_MAX = 6;

/**
 * THE +/- BUTTONS, as one rule rather than an arithmetic the caller invents.
 *
 * Stepping by 1 and normalising afterwards DOES NOT WORK on a gable, and the
 * way it fails is worth keeping: `gablePaneCount` rounds UP, so 4 - 1 = 3
 * rounds straight back to 4 and the minus button can never move. The rep
 * could climb 2 -> 4 -> 6 and never come back down (user, 2026-09-20).
 *
 * So the STEP is part of the rule, not part of the button: 2 on a gable,
 * where only even counts put a mullion under the king post, and 1 on a wing,
 * which has no centre member and steps one at a time as it always did.
 *
 * The UI also asks this function whether a button should be greyed, by
 * checking whether it would move at all -- so the limits cannot drift from
 * the stepping. A button that visibly does nothing reads as a bug, which is
 * exactly what the rep hit here.
 */
export function stepGablePaneCount(
  count: number,
  dir: 1 | -1,
  wallId: string,
): number {
  const gable = wallId === "B";
  const step = gable ? 2 : 1;
  const min = gable ? 2 : 1;
  const next = gablePaneCount(count, wallId) + dir * step;
  return Math.max(min, Math.min(GABLE_PANE_MAX, next));
}

export function gableGlassTypeForWallType(
  wallTypeName?: string | null,
): "uninsulated" | "g1" {
  const l = (wallTypeName || "").toLowerCase();
  return l.includes("6") ||
    l.includes("all-season") ||
    l.includes("g1") ||
    l.includes("insulated")
    ? "g1"
    : "uninsulated";
}

export type FrameColor = "tan" | "bronze";

/**
 * The frame colours a wall type actually SELLS, read off its catalog name.
 *
 * Every system pairs its colours as one "Tan/Bronze" option except the
 * all-season 6", which is sold as `6" Tan All-Season Vinyl` — tan only, no
 * bronze. Three separate `/tan|bronze/i` tests (both builders' pickers and the
 * wallColor default here) each matched that name on "tan" and then offered
 * bronze anyway, so an all-season room could be configured and drawn in a frame
 * colour that does not exist. Order matters: bronze is tested FIRST, because
 * every name carrying bronze also carries tan.
 *
 * Returns [] for the white types, which have no frame colour to choose.
 */
export function frameColorsFor(wallTypeName?: string | null): FrameColor[] {
  const n = wallTypeName ?? "";
  if (/bronze/i.test(n)) return ["tan", "bronze"];
  if (/tan/i.test(n)) return ["tan"];
  return [];
}

/**
 * Base wall types, grouped by GLASS SYSTEM with the colour variants together.
 *
 * The six 4" options were one wrapping row, so at three-across the pairs split
 * across the wrap: `4" White Single Pane` ended row one and
 * `4" Tan/Bronze Single Pane` began row two, which is the hardest possible
 * place to compare two things that differ only in colour (user, 2026-09-16).
 *
 * The family is the catalog name with the size prefix and the colour token
 * removed, and the chip then only has to carry the colour. The colour sits at
 * the END on a 2" screen wall and at the FRONT everywhere else, so it is
 * stripped wherever it appears rather than by position. A name with no colour
 * word is its own family and keeps its full name — an unrecognized option still
 * shows up, it just does not get grouped.
 *
 * Order is the CATALOG's order, for families and within them. The catalog is
 * sorted good/better/best and re-sorting here would quietly re-rank what the rep
 * sees first.
 */
// tan/bronze BEFORE tan: alternation is leftmost-first, so the short one would
// match inside the pair and leave a stray "/Bronze" behind.
const WALL_TYPE_COLOUR = /\b(tan\/bronze|white|tan|bronze)\b/i;

export function wallTypeFamily(name: string): string {
  return name
    .replace(/^\d+"\s*/, "")
    .replace(WALL_TYPE_COLOUR, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function wallTypeColorLabel(name: string): string {
  const m = name.match(WALL_TYPE_COLOUR);
  return m ? m[0] : name;
}

export function groupWallTypes<T extends { name: string }>(
  options: T[],
): { label: string; options: T[] }[] {
  const out: { label: string; options: T[] }[] = [];
  for (const o of options) {
    const label = wallTypeFamily(o.name) || o.name;
    const group = out.find((g) => g.label === label);
    if (group) group.options.push(o);
    else out.push({ label, options: [o] });
  }
  return out;
}

const GABLE_OPTION_NAMES = [
  "Gable or Wing Glass Uninsulated",
  "Gable or Wing Glass Comfort",
  "Solid Wing Panel",
];

/** The three gable/wing catalog option ids, whatever the room is configured as. */
function gableOptionIds(allOptions: Option[]): Set<string> {
  const ids = new Set<string>();
  GABLE_OPTION_NAMES.forEach((n) => {
    const o = allOptions.find((opt) => opt.name.includes(n));
    if (o) ids.add(o.id);
  });
  return ids;
}

/**
 * The priced gable/wing line for ONE wall, DERIVED from that wall's gableGlass.
 *
 * The quantity used to be WRITTEN into `wallAddOns` by every setter that touched
 * a gable, so the pane count lived in two places and stayed correct only as long
 * as all four writers remembered to re-price. `setWallUnits` did not: it keeps
 * `gableGlass.count` in step with the unit count (see `newGable` there) and
 * never touched `wallAddOns`, so the wall step showed "$2,538 x 2" read off the
 * config while the summary and the TOTAL charged the stale "1" (user
 * 2026-08-24). A scan of 55 saved drafts found 11 undercharged exactly this way,
 * some by 4 and 6 panes. Deriving at pricing time deletes the second copy, so no
 * future setter can desync it either.
 *
 * `priceGlass=false` for SCREEN rooms: their non-solid gable is screen mesh, not
 * glass - there is no catalog line for it, and charging the $2.5k glass option
 * would be flatly wrong. Solid wing panels are priced for both room types.
 */
export function gableLineFor(
  wallId: string,
  config: GableGlassConfig | null,
  allOptions: Option[],
  priceGlass: boolean,
): { option: Option; qty: number } | null {
  if (!config) return null;
  const find = (s: string) => allOptions.find((o) => o.name.includes(s));
  if (config.glassType === "solid") {
    const solidOpt = find("Solid Wing Panel");
    // Fixed price regardless of pane count - B (gable) is 2 pieces, wings are 1.
    return solidOpt ? { option: solidOpt, qty: wallId === "B" ? 2 : 1 } : null;
  }
  if (!priceGlass) return null;
  const glassOpt =
    config.glassType === "g1"
      ? find("Gable or Wing Glass Comfort")
      : find("Gable or Wing Glass Uninsulated");
  return glassOpt ? { option: glassOpt, qty: config.count } : null;
}

/**
 * Is the ACTIVE product line the 2" SCREEN system?
 *
 * This comparison was spelled out inline at nine call sites, three of them in
 * the two pricing functions that MUST agree with each other. One name instead,
 * so a third room type cannot be taught to half of them.
 */
/** A typed quantity with any minus sign dropped: a desktop keyboard can type
 *  "-10" into a decimal pad, and pricing reads it with parseFloat, so it
 *  billed a NEGATIVE line (QA 2026-10-29, finding 8). */
export function nonNegative(q: string): string {
  return String(q ?? "").replace(/-/g, "");
}

export function isScreenRoomLine(state: ConfigureState): boolean {
  // A patio cover has no walls, whatever product line was picked before Roof
  // Only. Without this a screen room switched to a cover kept billing its
  // screen walls and handrail (QA 2026-10-29, finding 1).
  return state.selectedProductLine?.wall_system === "2_inch" && state.roofStyle !== "roof_only";
}

/**
 * The per-wall add-on lines the ACTIVE room type actually has — the ONE
 * derivation behind calculateTotal, buildPriceBreakdown and the render payload.
 *
 * `wallAddOns` belongs to the GLASS builder: transom glass, kneewall glass,
 * storm/Cambridge doors, underbuilds. A screen room is configured in
 * `state.screenRoom` and has no screen on which to see, edit or uncheck any of
 * it — its extras (handrail, additional screen doors) are derived from
 * `screenRoom` elsewhere and never live here.
 *
 * But both builders key their walls A/B/C, and pricing walked `activeWalls()`
 * (screen walls, for a screen room) against `state.wallAddOns[wall.id]` (glass
 * add-ons, always). So configuring a three-season room and then switching the
 * line to a screen room for the same customer — which deliberately KEEPS the
 * dimensions, see applyGlassDim/applyScreenDim — carried that room's glass
 * transom and glass kneewall onto the screen walls, at wall AREA apiece, and
 * the rep had no way to see them let alone remove them (user, 2026-09-19).
 *
 * Gated rather than DELETED on the switch, deliberately: a rep flipping a line
 * to show the customer the other product and flipping back must find the room
 * they configured still configured, which is the same promise `wallTypeByLine`
 * makes for the base wall type. Whichever builder is inactive keeps its work
 * and is simply not priced or described.
 *
 * Quantities follow the wall, not the stored string, for the two options quoted
 * by area (transom/kneewall glass) — unchanged, just no longer duplicated.
 */
/** Wall add-ons the app writes itself: transom/kneewall glass and doors. */
const AUTO_WALL_ADD_ON =
  /transom glass|kneewall glass|storm door|(cambridge|premium) (double )?door/i;

export function wallAddOnLines(
  state: ConfigureState,
  allOptions: Option[],
): Array<{ wallId: string; option: Option; quantity: number; amount: number }> {
  if (isScreenRoomLine(state)) return [];

  // Both of these are DERIVED at pricing time now — a stored copy is either
  // redundant or stale (see gableLineFor / sidingSqFt).
  const gableIds = gableOptionIds(allOptions);
  const sidingId = allOptions.find((o) => o.name.includes("Bead Board"))?.id;

  const lines: Array<{
    wallId: string;
    option: Option;
    quantity: number;
    amount: number;
  }> = [];

  state.walls.forEach((wall) => {
    const wallSqft =
      inToCeilFt(billedWallWidthIn(wall)) * inToCeilFt(wall.heightIn);
    Object.entries(state.wallAddOns[wall.id] || {}).forEach(([optionId, qty]) => {
      if (gableIds.has(optionId) || sidingId === optionId) return;
      const option = allOptions.find((o) => o.id === optionId);
      if (!option) return;
      // No transom on a 7 ft wall (NO_TRANSOM_MAX_IN), whatever is stored.
      if (/transom glass/i.test(option.name) && !transomAllowed(wall.heightIn)) return;
      const isArea =
        option.name.toLowerCase().includes("transom glass") ||
        option.name.toLowerCase().includes("kneewall glass");
      const quantity = isArea ? wallSqft : parseFloat(qty) || 0;
      lines.push({
        wallId: wall.id,
        option,
        quantity,
        amount: option.unit_price * quantity,
      });
    });
  });

  return lines;
}

/**
 * What a patio cover's roof is BILLED on.
 *
 * Post width + 2ft and post projection + 1ft (user, 2026-09-04) — the same
 * overhang allowance a walled room's roof already carries, because it is the
 * same roof: the panels run past the posts and that material is real. The
 * footprint between the posts is what the customer measures; this is what gets
 * built.
 *
 * ONE definition, because there are four callers — getRoofCost (step 6's live
 * subtotal), calculateTotal, buildPriceBreakdown (the quote and the PDF) and
 * step 1's own breakdown box. Three of those already drifted once on the walled
 * path, which is why getRoofCost exists at all.
 *
 * Entered inches ceil to feet FIRST, then the overhang is added, so a 143in
 * projection bills as 12 + 1 and not 12.9 + 1.
 */
/**
 * A WALLED room's roof, billed: the same +2ft width / +1ft span overhang
 * allowance, and the same reason for existing as roofOnlyBilled below.
 *
 * This calculation had THREE copies — getRoofCost, calculateTotal and
 * buildPriceBreakdown — and their guards had already drifted apart:
 * calculateTotal required a positive width AND depth, while the other two only
 * checked that the cost came out positive. A 1-wall nook has no projection, so
 * its depth is 0, and the customer's quote printed a "(22+2) x (0+1) ft" roof
 * line of $4,608 that the Estimated Total below it did not include (session
 * 2c2233c7: four lines summing to $51,072 over a printed $46,464).
 *
 * A room with no width, or no depth, has no roof to bill.
 */
export function walledRoofBilled(state: ConfigureState): {
  width: number;
  depth: number;
  w: number;
  d: number;
  sqft: number;
} {
  const bWall = state.walls.find((wall) => wall.id === "B");
  const width = inToCeilFt(bWall?.widthIn || "");
  const depth =
    state.numberOfWalls === 1
      ? inToCeilFt(state.projectionDistance)
      : inToCeilFt(
          state.walls.find((wall) => wall.id === "A" || wall.id === "C")
            ?.widthIn || "",
        );
  if (width <= 0 || depth <= 0) return { width, depth, w: 0, d: 0, sqft: 0 };
  return {
    width,
    depth,
    w: width + 2,
    d: depth + 1,
    sqft: (width + 2) * (depth + 1),
  };
}

export function roofOnlyBilled(state: ConfigureState): {
  w: number;
  d: number;
  sqft: number;
} {
  const w = inToCeilFt(state.roofOnlyWidthIn);
  const d = inToCeilFt(state.roofOnlyDepthIn);
  if (w <= 0 || d <= 0) return { w: 0, d: 0, sqft: 0 };
  return { w: w + 2, d: d + 1, sqft: (w + 2) * (d + 1) };
}

/**
 * Where a patio cover's posts stand, and how many (user, 2026-10-11).
 *
 *   STUDIO  one run across the FRONT (the B wall): ceil(widthFt / 8) + 1,
 *           floored at 2. A beam spans up to 8ft between posts and N posts make
 *           N-1 bays (user, 2026-09-04), so 8ft is 2 posts, 8.1ft is 3, 24ft 4.
 *
 *   GABLE   two counts, because a gable stands on three runs.
 *           FRONT, across the gable end, corners included: ODD and at least 3.
 *           The middle post carries the peak and the rest pair up either side
 *           of it. Defaults to 3: the gable-end beam carries no rafters, so the
 *           span rule does not apply to it, and that is what has always been
 *           drawn (2026-09-06). The rep adds pairs for a wide one.
 *           SIDE, down each eave back to the house (A and C), NOT counting the
 *           front corner: ceil(projectionFt / 8), at least 1. The eaves are what
 *           the rafters land on, so the span rule is theirs. The last one sits
 *           at the house, as it always has.
 *           total = front + 2 x side, which is odd whatever the rep enters.
 *
 * The rep's numbers override the derived ones, clamped to those floors, and a
 * gable's front is rounded UP to odd, so no input can take the post out from
 * under the peak. `total` is every post the cover stands on, which is the pier
 * footing count. The defaults reproduce the old single count exactly (a gable's
 * 2n + 1), so no saved quote changes price by being reopened.
 */
export type RoofOnlyPosts = {
  /** Across the front, corners included. */
  front: number;
  /** Down EACH side, the front corner not counted. 0 on a studio. */
  side: number;
  /** Every post the cover stands on = pier footings. */
  total: number;
  frontAuto: number;
  sideAuto: number;
};

const postOverride = (v: unknown) => {
  const n = Math.floor(Number(v));
  return isFinite(n) && n > 0 ? n : 0;
};
const runFt = (inches: unknown) => {
  const ft = Number(inches) / 12;
  return isFinite(ft) && ft > 0 ? ft : 0;
};

export function roofOnlyPostLayout(
  widthIn: string | number,
  depthIn: string | number,
  subStyle: "gable" | "studio" | null,
  frontOverride?: string | number,
  sideOverride?: string | number,
): RoofOnlyPosts {
  if (subStyle === "gable") {
    const frontAuto = 3;
    const d = runFt(depthIn);
    const sideAuto = d > 0 ? Math.max(1, Math.ceil(d / 8)) : 1;
    const fo = postOverride(frontOverride);
    const front = fo ? Math.max(3, fo % 2 ? fo : fo + 1) : frontAuto;
    const so = postOverride(sideOverride);
    const side = so ? so : sideAuto;
    return { front, side, total: front + 2 * side, frontAuto, sideAuto };
  }
  const w = runFt(widthIn);
  const frontAuto = w > 0 ? Math.max(2, Math.ceil(w / 8) + 1) : 2;
  const fo = postOverride(frontOverride);
  const front = fo ? Math.max(2, fo) : frontAuto;
  return { front, side: 0, total: front, frontAuto, sideAuto: 0 };
}

/** The layout for a design's own state. */
export function roofOnlyPosts(state: ConfigureState): RoofOnlyPosts {
  return roofOnlyPostLayout(
    state.roofOnlyWidthIn,
    state.roofOnlyDepthIn,
    state.roofOnlySubStyle,
    state.roofOnlyFrontPosts,
    state.roofOnlySidePosts,
  );
}

/**
 * A draft saved before the two counts existed had ONE override,
 * `roofOnlyPostCount`: the front on a studio, and on a gable the positions down
 * each side INCLUDING the front corner. Map it onto the new fields once, at
 * hydrate, so an old quote keeps the posts (and the footings) it was priced on.
 */
function legacyPostOverrides(saved: Record<string, unknown>): {
  roofOnlyFrontPosts?: string;
  roofOnlySidePosts?: string;
} {
  if (saved.roofOnlyFrontPosts !== undefined || saved.roofOnlySidePosts !== undefined)
    return {};
  const n = postOverride(saved.roofOnlyPostCount);
  if (!n) return {};
  return saved.roofOnlySubStyle === "gable"
    ? { roofOnlySidePosts: String(Math.max(1, n - 1)) }
    : { roofOnlyFrontPosts: String(n) };
}

/**
 * Sq ft of Bead Board / Soffit / Vinyl Siding the CONFIG implies, derived the
 * same way the gable pane count is (see gableLineFor): read off the solid
 * sections at pricing time, never stored, so no setter can desync it.
 *
 * Only vinyl and hardieboard are clad — a "panel" solid is the system's own
 * white panel and carries no siding. Per user, 2026-09-01:
 *   kneewall / transom  unit width x that section's height, per UNIT
 *   gable / wing        wall width x (mount height - wall height) x 2/3
 * The 2/3 is the triangle-ish area of a gable or wing inside its bounding box.
 *
 * Dimensions ceil to feet each, the way every other sq ft quantity here does.
 */
/** The underbuild up-charge applies to an under-existing 4"/6" room (user,
 * 2026-09-17: never a 2" screen room). One rule for the price and the pill. */
export function underbuildApplies(state: ConfigureState): boolean {
  const ws = state.selectedProductLine?.wall_system;
  return state.roofStyle === "under_existing" && (ws === "4_inch" || ws === "6_inch");
}

/** Sq ft the underbuild up-charge bills for these walls. */
/** A new studio or gable roof sits on ONE plate height: every wall shares it. */
export const sharesPlateHeight = (roofStyle: string | null | undefined) =>
  roofStyle === "studio" || roofStyle === "gable";

export function underbuildSqFt(walls: (Parameters<typeof billedWallWidthIn>[0] & { heightIn: string })[]): number {
  return walls.reduce(
    (s, w) => s + inToCeilFt(billedWallWidthIn(w)) * inToCeilFt(w.heightIn),
    0,
  );
}

export function sidingSqFt(state: ConfigureState): number {
  const clad = (m?: SolidMaterial) => m === "vinyl" || m === "hardieboard";
  const area = (wIn: number, hIn: number) =>
    inToCeilFt(String(wIn)) * inToCeilFt(String(hIn));
  const mountIn = parseFloat(state.mountHeight) || 0;
  let sqft = 0;

  // GLASS-builder solids only. `state.walls` keeps its per-unit materials while
  // a screen room is the active line (the same parked config wallAddOnLines
  // describes), so a three-season room with vinyl kneewalls went on billing
  // Bead Board by the sq ft after the line was switched to screen — for
  // kneewalls the screen room does not have.
  const glassWalls = isScreenRoomLine(state) ? [] : state.walls;

  glassWalls.forEach((wall) => {
    const wallWIn = parseFloat(wall.widthIn) || 0;
    const wallHIn = parseFloat(wall.heightIn) || 0;
    // Per-unit overrides normalized onto the real wall width, else an even
    // split — the same widths the wall is DRAWN with (wallDataForBackend).
    const raw =
      wall.unitWidths.length === wall.units
        ? wall.unitWidths.map((w) => parseFloat(w) || 0)
        : [];
    const rawSum = raw.reduce((a, b) => a + b, 0);
    const widths =
      rawSum > 0
        ? raw.map((w) => (w * wallWIn) / rawSum)
        : Array.from({ length: wall.units }, () =>
            wall.units ? wallWIn / wall.units : 0,
          );

    wall.unitMaterials.forEach((mat, i) => {
      const w = widths[i] || 0;
      if (clad(state.solidStyles?.kneewall) && mat.kneewall === "solid")
        sqft += area(
          w,
          parseFloat(
            wall.unitKneewallHeights[i] || state.defaultKneewallHeightIn,
          ) || 0,
        );
      if (
        clad(state.solidStyles?.transom) &&
        mat.transom === "solid" &&
        transomAllowed(wall.heightIn)
      )
        sqft += area(
          w,
          parseFloat(
            wall.unitTransomHeights[i] || state.defaultTransomHeightIn,
          ) || 0,
        );
    });

    if (
      wall.gableGlass?.glassType === "solid" &&
      clad(state.solidStyles?.wing) &&
      mountIn > wallHIn
    ) {
      sqft += area(wallWIn, mountIn - wallHIn) * (2 / 3);
    }
  });

  // SCREEN ROOM. Same two rules as a glass room above, against the screen
  // room's own arrays — it was billing NOTHING, for the same reason the patio
  // cover was: this function walked `state.walls`, and a screen room keeps its
  // config in `state.screenRoom.walls` (activeWalls() is the usual guard, and
  // this is the one priced path that never went through it). Confirmed rather
  // than assumed: `setScreenGableGlass` writes only to the screen array, and
  // the screen builder never touches `state.walls[].unitMaterials`, so both
  // tests above are false for every screen room no matter what the rep picks.
  //
  // The Solid Wing Panel line was NOT part of this — gableLineFor already
  // handles both room types (see its priceGlass note). Only the clad material
  // under it was missing.
  if (isScreenRoomLine(state)) {
    const kn = state.screenRoom.kneewall;
    // The solid style lives on the FEATURE for a screen room's kneewall
    // (`screenRoom.kneewall.solidStyle`), not in `state.solidStyles` — the
    // screen UI never writes that one.
    if (clad(kn.solidStyle)) {
      const knIn = parseFloat(kn.heightIn) || 0;
      state.screenRoom.walls.forEach((wall) => {
        if (!railOnWall(kn, wall.id)) return;
        // A DOOR takes its 36in leaf out of the run (user, 2026-09-17), the
        // same rule handrailLinFt already follows and the same thing the
        // drawing does — scene.html breaks every horizontal at a door bay, so
        // there is no skirt across a doorway to bill for.
        const doors = wall.unitTypes.filter(isScreenDoorUnit).length;
        const netIn = Math.max(
          0,
          (parseFloat(wall.widthIn) || 0) - doors * DOOR_UNIT_IN,
        );
        sqft += area(netIn, knIn);
      });
    }
    // Wing / gable: the same wall width x rise x 2/3 a glass room uses. The
    // clad test reads gableGlass.solidStyle, NOT state.solidStyles.wing —
    // wallDataForBackend says the same thing for the same reason.
    state.screenRoom.walls.forEach((wall) => {
      const g = wall.gableGlass;
      const wallHIn = parseFloat(wall.heightIn) || 0;
      if (
        g?.glassType === "solid" &&
        clad(g.solidStyle) &&
        mountIn > wallHIn
      ) {
        sqft +=
          area(parseFloat(wall.widthIn) || 0, mountIn - wallHIn) * (2 / 3);
      }
    });
  }

  // Patio cover. Same 2/3-of-the-bounding-box rule as a walled room's gable or
  // wing, against the cover's own rise (mount - post height). It reads from
  // roofOnly* rather than state.walls because a cover has none, which is the
  // only reason it was priced at nothing before.
  if (state.roofStyle === "roof_only" && clad(state.roofOnlySolidStyle)) {
    const postIn = parseFloat(state.roofOnlyWallHeightIn) || 0;
    const riseIn = mountIn - postIn;
    if (riseIn > 0) {
      const gable = state.roofOnlySubStyle === "gable";
      if (gable && state.roofOnlyGableSolid)
        sqft += area(parseFloat(state.roofOnlyWidthIn) || 0, riseIn) * (2 / 3);
      if (!gable) {
        // A wing spans the DEPTH — it is the triangle on a side of the cover,
        // not across its front.
        const wings =
          (state.roofOnlyWingLeft ? 1 : 0) + (state.roofOnlyWingRight ? 1 : 0);
        sqft +=
          wings * area(parseFloat(state.roofOnlyDepthIn) || 0, riseIn) * (2 / 3);
      }
    }
  }

  return Math.round(sqft * 100) / 100;
}

// ─── New decks (user, 2026-11-24) ────────────────────────────────────────────

const ROOM_DECK = /^(basic deck package|polydeck)/i;
const OPEN_DECK = /^(open decking|cedar open decking)/i;
/** The five rows that ask for an elevation and bring the auto add-ons. */
export const isNewDeck = (name: string) => ROOM_DECK.test(name) || OPEN_DECK.test(name);

const tickedOptions = (state: ConfigureState, allOptions: Option[]) =>
  allOptions.filter((o) => state.lineItems[o.id] !== undefined);

export const newDeckOn = (state: ConfigureState, allOptions: Option[]) =>
  tickedOptions(state, allOptions).some((o) => isNewDeck(o.name));

/** A deck WITH A ROOM ON IT. Open decking is priced only, never drawn. */
export const roomDeckOn = (state: ConfigureState, allOptions: Option[]) =>
  tickedOptions(state, allOptions).some((o) => ROOM_DECK.test(o.name));

/** Deck posts stand under wall B's unit frames and may span at most this. */
export const DECK_SPAN_MAX_IN = 96;

/**
 * What a new deck adds BY ITSELF. Derived, never stored, so an elevation or
 * roof change cannot strand a quantity. While a line is here its row leaves
 * the deck list and any amount typed there earlier is not billed as well;
 * when it is not, the row is an ordinary row (a beef-up can need both).
 */
export function deckAutoLines(
  state: ConfigureState,
  allOptions: Option[],
): { option: Option; qty: number; amount: number; detail: string }[] {
  const decks = tickedOptions(state, allOptions).filter((o) => isNewDeck(o.name));
  if (!decks.length) return [];
  const out: { option: Option; qty: number; amount: number; detail: string }[] = [];
  const add = (re: RegExp, qty: number, detail: string) => {
    const option = allOptions.find((o) => re.test(o.name));
    if (option && qty > 0) out.push({ option, qty, amount: option.unit_price * qty, detail });
  };
  // A gable's extra posts: one under A and one under C, never B.
  if (state.roofStyle === "gable" && decks.some((o) => ROOM_DECK.test(o.name))) {
    const sides = (isScreenRoomLine(state) ? state.screenRoom.walls : state.walls)
      .map((w) => w.id)
      .filter((id) => id !== "B");
    add(
      /^6x6 extra support posts/i,
      sides.length,
      `${sides.length} each (gable: one under wall ${sides.join(" and wall ")})`,
    );
  }
  const elev = parseFloat(state.deckElevationIn) || 0;
  if (elev > 48) {
    // Rounded UP to the foot first: 5 ft 3 in is 6 ft, so 2 (Champion's sheet).
    const over = inToCeilFt(state.deckElevationIn) - 4;
    add(/^decks over 4ft/i, over, `${over} ft over 4 ft`);
  }
  if (elev > 0 && elev <= 18) {
    const sqft = decks.reduce((t, o) => t + (parseFloat(state.lineItems[o.id]) || 0), 0);
    add(/^decks within 18/i, sqft, `${sqft} sq ft (deck area)`);
  }
  return out;
}

/** The deck the renderer draws under the room, or null. */
export function deckForBackend(state: ConfigureState, allOptions: Option[]) {
  const elevIn = parseFloat(state.deckElevationIn) || 0;
  if (elevIn <= 0 || !roomDeckOn(state, allOptions)) return null;
  const has = (re: RegExp) => tickedOptions(state, allOptions).some((o) => re.test(o.name));
  const lattice = has(/lattice skirting/i) ? state.latticeMaterial : null;
  const skirting = has(/^vinyl skirting/i) ? state.skirtingDir : null;
  return {
    elevIn,
    lattice,
    skirting,
    skirtBoard: has(/^composite skirt board/i),
    // Y bracing over 4 ft, on B only, and only where it can be seen.
    brace: elevIn > 48 && !lattice && !skirting,
    sidePosts: state.roofStyle === "gable",
  };
}

/** What a room with no new deck stands on, when the rep has said. */
function foundationOf(state: ConfigureState, allOptions: Option[]) {
  const has = (re: RegExp) => tickedOptions(state, allOptions).some((o) => re.test(o.name));
  if (has(/beef[ -]up|osb overlay|^replace existing deck boards/i)) return "existing_deck";
  if (has(/^4" slab|^slabs out of ground|with new slab/i)) return "slab";
  return null;
}

/**
 * Solid Wing Panel units a patio cover implies. Same counts as a walled room
 * (see gableLineFor): a gable is 2 pieces, each wing is 1. DERIVED, never
 * stored, so no setter can desync it — the lesson from the 14 drafts that were
 * undercharged $42,920 by a stored gable count.
 *
 * A wing is STUDIO-only and a solid gable is GABLE-only, so a leftover toggle
 * from the other sub-style cannot bill for a panel that is not drawn.
 */
/**
 * Every post a patio cover STANDS ON the ground, which is the number of pier
 * footings under it: roofOnlyPostLayout's total. scene.html's postSpots draws
 * the same posts, so the picture and the footings agree. Change one, change the
 * other.
 */
export function roofOnlyTotalPosts(state: ConfigureState): number {
  if (state.roofStyle !== "roof_only" || !state.roofOnlySubStyle) return 0;
  return roofOnlyPosts(state).total;
}

/**
 * The pier footings under a patio cover's posts (user, 2026-09-30). Priced off
 * the deck step's own "Concrete Piers" row, one per post, and DERIVED here at
 * pricing time rather than written into lineItems, so changing the post count
 * can never leave a stale quantity behind. That deck row stays where it is and
 * bills independently when ticked there.
 */
export function roofOnlyPierLine(
  state: ConfigureState,
  allOptions: Option[],
): { option: Option; qty: number; amount: number } | null {
  if (!state.roofOnlyPierFootings) return null;
  const qty = roofOnlyTotalPosts(state);
  if (qty <= 0) return null;
  const option = allOptions.find((o) => /^concrete piers$/i.test(o.name.trim()));
  if (!option) return null;
  return { option, qty, amount: option.unit_price * qty };
}

export function roofOnlySolidPanels(state: ConfigureState): number {
  if (state.roofStyle !== "roof_only") return 0;
  if (state.roofOnlySubStyle === "gable")
    return state.roofOnlyGableSolid ? 2 : 0;
  return (state.roofOnlyWingLeft ? 1 : 0) + (state.roofOnlyWingRight ? 1 : 0);
}

/**
 * Strip any stored gable/wing entry from a wall's add-ons. The quantity is
 * DERIVED now (see gableLineFor), so a stored copy is always either redundant or
 * wrong - and every draft saved before this change carries a stale one. Kept as
 * a function, and still called from the setters that used to write here, so that
 * hydrating an old draft and touching a gable cleans the stale entry up.
 */
function applyGableAddOn(
  wallId: string,
  config: GableGlassConfig | null,
  wallOptions: Record<string, string>,
  allOptions: Option[],
  priceGlass = true,
): Record<string, string> {
  const next = { ...wallOptions };
  gableOptionIds(allOptions).forEach((id) => delete next[id]);
  return next;
}

// ─── Screen room types ────────────────────────────────────────────────────────

export type ScreenUnitType = "screen" | "door" | "storm";

/**
 * A screen DOOR or a glass STORM door in a screen wall (user, 2026-11-09).
 * Both are a fixed 36in hinged leaf with no kneewall, chairrail or handrail
 * across them, so every LAYOUT rule asks this, never `=== "door"`. Only the
 * drawing and the price tell them apart: a storm door bills the catalog's
 * "Storm Door" in place of an "Additional Screen Door" (screenDoorCharges).
 */
export const isScreenDoorUnit = (t?: string | null): boolean =>
  t === "door" || t === "storm";

/**
 * What a screen room's doors bill. The first DOOR is in the room's price and
 * each one after it is an Additional Screen Door; a door made a storm door
 * takes its additional-door charge away and bills the Storm Door instead
 * (user, 2026-11-09). So: additional = every door after the first, less the
 * storm doors. A room whose ONLY door is a storm door gets no credit for the
 * included screen door.
 */
export function screenDoorCharges(walls: { unitTypes: ScreenUnitType[] }[]) {
  const all = walls.flatMap((w) => w.unitTypes ?? []);
  const doors = all.filter(isScreenDoorUnit).length;
  const storms = all.filter((t) => t === "storm").length;
  return { additional: Math.max(0, doors - 1 - storms), storms };
}

// Screen doors are a fixed 7ft — matches DOOR_MAX_IN in ScreenRoomBuilder.tsx
export const DOOR_MAX_IN = 84;

/**
 * NO TRANSOM ON A 7 FT ROOM (user, 2026-12-15: "any rooms that are 7 foot
 * tall, no units should be allowed to have transoms"). A wall 7 ft or shorter
 * takes no transom unit, glass or screen, so its gable or wings are always
 * triangles (AGENTS.md "WING AND GABLE SHAPES"). A height not typed yet
 * allows them; typing 7 ft takes them off and holds them (`settleTransoms`),
 * the picker stops offering them, and the quote stops charging Transom Glass.
 */
export const NO_TRANSOM_MAX_IN = 84;
export const transomAllowed = (heightIn: string | undefined): boolean => {
  const h = parseFloat(heightIn ?? "") || 0;
  return !(h > 0 && h <= NO_TRANSOM_MAX_IN);
};
/** The same unit with its transom taken off. */
export const WITHOUT_TRANSOM: Record<string, string> = {
  fixed_transom: "fixed_glass",
  fixed_tk: "fixed_kneewall",
  oper_tk: "oper_kneewall",
  door_t: "door",
};
/**
 * What a wall had before 7 ft took its transoms off. The height box sends
 * every keystroke (feet AND inches), so 7'6" passes through 7'0" and 10 ft
 * through 1 ft: dropping them for good there would lose them to typing.
 * Held, they come back when the height goes over 7 ft again, as long as the
 * units are still the ones they were taken off (any unit edit in between
 * and they stay off).
 */
export type HeldTransoms = {
  panelTypes: string[];
  unitTransomHeights: string[];
  transoms: ("glass" | "solid")[];
  /** The wall's Transom Glass add-on entries, put back with them. */
  addOns: Record<string, string>;
};
/** A glass wall with no transom left, if it is 7 ft or less; else the same wall. */
export function withoutTransoms<W extends WallSelection>(w: W): W {
  if (transomAllowed(w.heightIn)) return w;
  // `?? []`: an old draft's wall can lack any of these, and a throw here
  // would fail the whole draft load.
  const types = w.panelTypes ?? [];
  const heights = w.unitTransomHeights ?? [];
  const mats = w.unitMaterials ?? [];
  const hasAny =
    types.some((pt) => pt in WITHOUT_TRANSOM) ||
    heights.some((h) => !!h) ||
    mats.some((m) => m?.transom === "solid");
  if (!hasAny) return w;
  return {
    ...w,
    panelTypes: types.map((pt) => WITHOUT_TRANSOM[pt] ?? pt),
    unitTransomHeights: heights.map(() => ""),
    // A solid transom is billed as siding by the unit's material alone.
    unitMaterials: mats.map((m) => (m ? { ...m, transom: "glass" as const } : m)),
    heldTransoms: {
      panelTypes: types,
      unitTransomHeights: heights,
      transoms: mats.map((m) => m?.transom ?? "glass"),
      addOns: {},
    },
  };
}
const transomGlassIds = (allOptions: Option[]) =>
  allOptions.filter((o) => /transom glass/i.test(o.name)).map((o) => o.id);
/**
 * A wall brought to its height's transom rule, with its add-ons: at 7 ft or
 * less its transoms (and Transom Glass) are taken off and held; over 7 ft
 * the held ones come back if the units are unchanged. Every height change
 * and every draft load goes through here.
 */
export function settleTransoms<W extends WallSelection>(
  w: W,
  addOns: Record<string, Record<string, string>>,
  allOptions: Option[],
): { wall: W; addOns: Record<string, Record<string, string>> } {
  const mine = addOns[w.id] ?? {};
  if (!transomAllowed(w.heightIn)) {
    const wall = withoutTransoms(w);
    const ids = transomGlassIds(allOptions).filter((id) => id in mine);
    if (!ids.length) return { wall, addOns };
    const kept = { ...mine };
    const dropped: Record<string, string> = {};
    ids.forEach((id) => {
      dropped[id] = mine[id];
      delete kept[id];
    });
    const held = wall.heldTransoms
      ? { ...wall.heldTransoms, addOns: { ...wall.heldTransoms.addOns, ...dropped } }
      : wall.heldTransoms;
    return { wall: { ...wall, heldTransoms: held }, addOns: { ...addOns, [w.id]: kept } };
  }
  const held = w.heldTransoms;
  if (!held) return { wall: w, addOns };
  const types = w.panelTypes ?? [];
  const same =
    held.panelTypes.length === types.length &&
    held.panelTypes.every((pt, i) => (WITHOUT_TRANSOM[pt] ?? pt) === types[i]);
  if (!same) return { wall: { ...w, heldTransoms: null }, addOns };
  return {
    wall: {
      ...w,
      panelTypes: held.panelTypes,
      unitTransomHeights: (w.unitTransomHeights ?? []).map(
        (h, i) => h || held.unitTransomHeights[i] || "",
      ),
      unitMaterials: (w.unitMaterials ?? []).map((m, i) =>
        m ? { ...m, transom: held.transoms[i] ?? m.transom } : m,
      ),
      heldTransoms: null,
    },
    addOns: Object.keys(held.addOns).length
      ? { ...addOns, [w.id]: { ...mine, ...held.addOns } }
      : addOns,
  };
}
/**
 * A screen room has ONE room-wide transom, so it goes when the room is 7 ft:
 * every wall with a height is 7 ft or less. Under a new roof the walls share
 * one height, so that is exactly the room's height.
 */
export function screenTransomAllowed(walls: { heightIn: string }[]): boolean {
  const hs = walls.map((w) => parseFloat(w.heightIn) || 0).filter((h) => h > 0);
  return !hs.length || hs.some((h) => h > NO_TRANSOM_MAX_IN);
}
/** The screen room's transom for its walls' heights: off (and held) at 7 ft. */
export function settleScreenTransom(
  transom: ScreenRoomConfig["transom"] | undefined,
  walls: { heightIn: string }[],
): ScreenRoomConfig["transom"] | undefined {
  if (!transom) return transom;
  const ok = screenTransomAllowed(walls);
  if (!ok && transom.enabled) return { ...transom, enabled: false, held: true };
  if (ok && transom.held) return { ...transom, enabled: true, held: false };
  return transom;
}

export type ScreenWallSelection = {
  id: "A" | "B" | "C";
  widthIn: string;
  heightIn: string;
  unitWidths: string[]; // auto-calculated from widthIn, individually adjustable
  unitTypes: ScreenUnitType[];
  unitLocked: boolean[]; // true = user manually set, preserved during redistribution
  // How many panels this wall is divided into, when the rep wants to say. EMPTY
  // is auto (the <=48in rule). Same shape as roofOnlyFrontPosts: a string, so
  // "not answered" and "answered 0" stay different and the field can be cleared
  // back to auto. Read only through unitCountFor.
  unitCount?: string;
  /** Typed frame per gap, length units + 1 -- the same as a glass wall's. */
  frameWidths?: string[];
  gableGlass: GableGlassConfig | null;
};

export type ScreenRoomConfig = {
  walls: ScreenWallSelection[];
  kneewall: { enabled: boolean; heightIn: string; solidStyle: SolidMaterial; walls?: string[] };
  // `walls` lists the wall ids the rail is actually on. Enabling the feature no
  // longer implies every wall — a rail is chosen per WALL (never per unit).
  // Defaults to all designed walls on enable so existing drafts price the same.
  chairrail: { enabled: boolean; heightIn: string; walls: string[] };
  handrail: { enabled: boolean; walls: string[] };
  // ONE transom for the whole screen room (was per wall). On walls with no
  // gable/wing it's the usual band inside the unit cells; on the gable/wing wall
  // that height is eaten out of the TOP of the wall and becomes the flat base of
  // the gable/wing shape instead — see screenGableFlatIn.
  // `held`: turned off by a 7 ft room, not by the rep (settleScreenTransom),
  // so it comes back on if the room goes over 7 ft again.
  transom: { enabled: boolean; heightIn: string; held?: boolean };
  // The rail between the units and a SCREEN gable/wing above them, room-wide
  // (user, 2026-10-28). false = no rail: each bay's screen runs straight up
  // into the gable/wing as one opening. Absent (every older draft) = the rail.
  gableRail?: boolean;
};

/**
 * Inches of the structure-wide transom that belong to this wall's gable/wing
 * shape rather than its unit cells. 0 on every wall without a gable/wing, so
 * those keep the in-cell band. Shared by the configurator canvas and the
 * renderer payload so the 2D preview and the 3D composite can't disagree.
 */
export function screenGableFlatIn(
  wall: ScreenWallSelection,
  roofStyle: string | null,
  transom: ScreenRoomConfig["transom"] | undefined,
): number {
  if (!transom?.enabled || !wall.gableGlass) return 0;
  const carries =
    (wall.id === "B" && roofStyle === "gable") ||
    (wall.id !== "B" && roofStyle === "studio");
  if (!carries) return 0;
  const h = parseFloat(wall.heightIn) || 0;
  const t = parseFloat(transom.heightIn) || 0;
  // Clamp to half the wall only when we actually KNOW this wall's height. A wing
  // wall whose own height was never entered (its tab was never opened —
  // canGenerate only validated wall B until 2026-07-27) hit Math.min(t, 0) and
  // silently lost its flat base: the 2D drew the trapezoid on the wall you had
  // filled in while the 3D drew a plain triangle on the blank one. The renderer
  // re-clamps against the height it actually draws (scene.html flatH), so the
  // "never eat more than half" guarantee still holds where the height is real.
  return h > 0 ? Math.max(0, Math.min(t, h / 2)) : Math.max(0, t);
}

export type WallSelection = {
  id: "A" | "B" | "C";
  widthIn: string; // wall width in inches
  heightIn: string; // wall height in inches
  units: number;
  panelTypes: string[];
  unitMaterials: UnitMaterials[];
  unitTransomHeights: string[]; // per-unit override; "" = use global default
  unitKneewallHeights: string[]; // per-unit override; "" = use global default
  unitDoorStyles: DoorStyle[]; // per-unit door style
  unitSlideDirs: SlideDir[]; // per-unit: which way an operable panel travels
  /** Per-unit: which side a hinged door's hardware is on (unitHinged). */
  unitHandleSides?: HandleSide[];
  splitTransom: boolean;
  /** Transoms a 7 ft height took off, held until it goes back over (settleTransoms). */
  heldTransoms?: HeldTransoms | null;
  splitKneewall: boolean;
  solidPanelMaterial: SolidMaterial;
  unitWidths: string[];
  unitLocked: boolean[];
  /**
   * Inches of FRAME at each gap, length units + 1: [left end, between U1/U2,
   * ..., right end]. Absent or "" or "0" is zero, which changes nothing
   * anywhere. A typed frame takes its inches out of what the units share
   * (unitSpaceIn), draws as frame in the 2D wall and the 3D composite, and
   * never moves the price -- pricing reads the wall width.
   */
  frameWidths?: string[];
  /**
   * KEEP gaps, same indexing as frameWidths (user, 2026-10-20). A gap marked
   * keep is not a frame: its inches are a stone column or corner post the room
   * is built around (the Existing unit's job, which added units the rep never
   * counted). Not billed, not frame-flagged, and sent to the renderer AS an
   * existing bay (keepGapsToUnits) so the 3D side needed no second model.
   */
  frameKeep?: boolean[];
  gableGlass: GableGlassConfig | null;
};

export type LineItem = {
  optionId: string;
  quantity: string;
};

export type ConfigureState = {
  selectedProductLine: ProductLine | null;
  roofStyle: "studio" | "gable" | "under_existing" | "roof_only" | null;
  roofOnlySubStyle: "gable" | "studio" | null;
  // Under-existing: the shape of the EXISTING roof the walls go beneath.
  underExistingShape: "gable" | "studio" | null;
  // Under-existing: whether to ADD a new gable/wing infill (glass or solid) above
  // the header (true), or run the walls up to the EXISTING gable that's kept in
  // place ("walls only", false — e.g. screen-room conversions). Default true.
  includeGableWings: boolean;
  roofOnlyWidthIn: string; // width in inches — ceil to ft for pricing, no overhang
  roofOnlyDepthIn: string; // depth in inches — ceil to ft for pricing, no overhang
  roofOnlyWallHeightIn: string; // wall height in inches for roof_only
  // Posts. Blank = derived by roofOnlyPostLayout(); a number OVERRIDES it.
  // The rep gets the override because the derived count is a rule of thumb and
  // the cover in front of them is not (user, 2026-09-02). FRONT is the B wall,
  // corners included; SIDE is a gable's posts down each side back to the house,
  // the front corner not counted (user, 2026-10-11).
  roofOnlyFrontPosts: string;
  roofOnlySidePosts: string;
  // Pier footings under every post, priced off "Concrete Piers" (see
  // roofOnlyPierLine). ON for a new design; a draft saved before this existed
  // hydrates OFF, so reopening an old quote cannot move its price.
  roofOnlyPierFootings: boolean;
  // Solid infill on a patio cover, and what it is made of. Structure-wide
  // style, the same shape as kneewallSolidStyle — one material for whichever
  // panels are on, because a cover with a vinyl gable and a hardieboard wing is
  // not a thing anyone sells.
  //   wing  = the triangle between the level side beam and the sloping roof.
  //           STUDIO only, and each side is its own toggle: photo-1 covers butt
  //           into an existing room on one end and are open on the other.
  //   gable = the triangle at the gable end. GABLE only, and it is ONE sheet
  //           across the whole end: the panel sits on the structure's outer
  //           face and the king post behind it (user, 2026-09-06 — reversing
  //           09-02, where the post in front split the solid material in two).
  //           The rake boards are further out still, so they frame it.
  roofOnlySolidStyle: SolidMaterial;
  roofOnlyWingLeft: boolean;
  roofOnlyWingRight: boolean;
  roofOnlyGableSolid: boolean;
  numberOfWalls: 1 | 2 | 3 | null;
  wallCombo: "AB" | "BC" | null;
  projectionDistance: string;
  mountHeight: string; // total height ground→peak/wing-top, in INCHES (converted to ft at the API boundary)
  wallColor: "white" | "tan" | "bronze" | null;
  // NEW DECK (step 4). The HIGHEST elevation, inches, deck floor to ground. Asked
  // once a new-deck row is ticked (isNewDeck); drives deckAutoLines and, under a
  // room deck, the drawing (deckForBackend).
  deckElevationIn: string;
  latticeMaterial: "vinyl" | "wood";
  skirtingDir: "horizontal" | "vertical";
  lineItems: Record<string, string>;
  // RAW sub-inputs behind a line item's computed quantity, keyed by SCOPE:
  //   "<optionId>"                  line-item steps (demo/concrete/deck/...)
  //   "roof:<optionId>"             roof add-ons
  //   "wall:<wallId>:<optionId>"    per-wall additional options
  // One map rather than three, because the row component is one component and
  // all three scopes had the identical bug. See lineItemDimsKey().
  // sq_ft → [widthIn, lengthIn], lin_ft → [aIn, bIn, cIn]. `lineItems` only ever
  // held the DERIVED total (e.g. "12" sq ft), and the boxes the rep typed into
  // were local component state — so leaving the step unmounted the row and the
  // numbers vanished, while the checkmark and the price (both read from
  // `lineItems`) survived. That is the "amounts randomly disappear" report
  // (user 2026-08-24): not random, just every sq_ft / lin_ft item, every time
  // you navigate away. The derived total cannot be inverted back into W and L,
  // so the raw entries have to be stored.
  lineItemDims: Record<string, string[]>;
  wallType: Option | null;
  // Remembered base wall type per product line id, so switching lines and back
  // restores the previously selected wall type for that line.
  wallTypeByLine: Record<string, Option>;
  walls: WallSelection[];
  wallAddOns: Record<string, Record<string, string>>;
  defaultTransomHeightIn: string; // global default transom height (inches)
  defaultKneewallHeightIn: string; // global default kneewall height (inches)
  // Structure-wide solid material (panel/vinyl/hardieboard) per feature. Picking
  // solid on a transom/kneewall/wing shares ONE style across ALL solid sections of
  // that feature — kneewall, transom, and wing are independent of each other
  // (e.g. vinyl kneewalls + hardieboard transoms). Mirrors screenRoom.kneewall.solidStyle.
  solidStyles: { transom: SolidMaterial; kneewall: SolidMaterial; wing: SolidMaterial };
  // The house's siding colour from the rep's tap, or null (today's colours).
  // BEING TESTED, NOT LIVE: only reaches the renderer when
  // EXPO_PUBLIC_SIDING_MATCH=1. See utils/sidingColor.ts.
  sidingMatch: SidingMatch | null;
  roofType: Option | null;
  roofColorNote: string;
  roofAddOns: Record<string, string>;
  customerName: string;
  customerEmail: string;
  // Lives in draft_state with the other two customer fields and NOT in its own
  // column. It has exactly their lifecycle -- typed on the same step, by the
  // same form the auto-save serializes whole -- and every surface that shows
  // it (the quote, its PDF, session detail) already loads draft_state to
  // rebuild the price. A column would be a mirror with nothing to mirror for.
  // Add one when a surface that does NOT load draft_state needs it: the home
  // list or the share page.
  customerPhone: string;
  notes: string;
  screenRoom: ScreenRoomConfig;
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function defaultUnitMaterials(): UnitMaterials {
  return { transom: "glass", kneewall: "glass" };
}

/**
 * Wall with units `a` and `b` swapped: everything that belongs to a UNIT (its
 * type, materials, heights, door style, slide direction, width and pin) moves
 * with it. The frames stay put -- they belong to the GAPS, not the units.
 * Arrays shorter than the unit count are filled with their defaults first, or a
 * swap past the end would leave holes that serialize as null. Used by the
 * setter AND the canvas's drag preview, so the preview is the result.
 */
export function swapWallUnits(w: WallSelection, a: number, b: number): WallSelection {
  if (a === b || a < 0 || b < 0 || a >= w.units || b >= w.units) return w;
  const sw = <T,>(arr: T[] | undefined, fill: () => T): T[] => {
    const out = Array.from({ length: w.units }, (_, i) => arr?.[i] ?? fill());
    [out[a], out[b]] = [out[b], out[a]];
    return out;
  };
  return {
    ...w,
    panelTypes: sw(w.panelTypes, () => "fixed_glass"),
    unitMaterials: sw(w.unitMaterials, defaultUnitMaterials),
    unitTransomHeights: sw(w.unitTransomHeights, () => ""),
    unitKneewallHeights: sw(w.unitKneewallHeights, () => ""),
    unitDoorStyles: sw<DoorStyle>(w.unitDoorStyles, () => "sliding"),
    unitSlideDirs: sw<SlideDir>(w.unitSlideDirs, () => DEFAULT_SLIDE_DIR),
    unitHandleSides: sw<HandleSide>(w.unitHandleSides, () => DEFAULT_HANDLE_SIDE),
    // All-auto walls keep [] so nothing that read "no widths typed" changes.
    unitWidths: w.unitWidths.length ? sw(w.unitWidths, () => "") : w.unitWidths,
    unitLocked: w.unitLocked.length ? sw(w.unitLocked, () => false) : w.unitLocked,
  };
}

function makeWall(id: "A" | "B" | "C"): WallSelection {
  return {
    id,
    widthIn: "",
    heightIn: "",
    units: 1,
    panelTypes: ["fixed_glass"],
    unitMaterials: [defaultUnitMaterials()],
    unitTransomHeights: [""],
    unitKneewallHeights: [""],
    unitDoorStyles: ["sliding"],
    unitSlideDirs: [DEFAULT_SLIDE_DIR],
    splitTransom: false,
    splitKneewall: false,
    solidPanelMaterial: "panel",
    unitWidths: [],
    unitLocked: [],
    gableGlass: null,
  };
}

function makeScreenWall(id: "A" | "B" | "C"): ScreenWallSelection {
  return {
    id,
    widthIn: "",
    heightIn: "",
    unitWidths: [],
    unitTypes: [],
    unitLocked: [],
    unitCount: "",
    gableGlass: null,
  };
}

// Door leaves are a fixed 36in; every other unit divides what's left, up to 48in
// each. Applies to screen-room doors and to storm/entry doors on glass rooms —
// a sliding patio door keeps its configured width (it is a two-leaf assembly, not
// a single 36in leaf). User rule, 2026-08-20.
export const DOOR_UNIT_IN = 36;
export const MAX_UNIT_IN = 48;

/**
 * How many units a wall needs once its doors are taken out of the arithmetic.
 *
 * A door is a fixed 36in leaf, so it neither obeys nor consumes the ≤48in panel
 * rule — only what is LEFT of the wall has to be divided into panels. Counting
 * units as ceil(width / 48) up front, before knowing about doors, is what let a
 * 96in wall with one door end up as [36, 60]: two units, one of them a foot over
 * the maximum. It has to be [36, 30, 30] (user 2026-08-31).
 */
export function unitCountFor(
  totalIn: number,
  doors: number,
  override?: string | number | null,
  even = false,
): number {
  const n = baseUnitCount(totalIn, doors, override);
  // THE GABLE WALL HAS AN EVEN NUMBER OF UNITS (user, 2026-10-17): its gable
  // panes are always even (gablePaneCount), and 3 units under 4 panes put the
  // mullions between the dividers below. One more, narrower, unit lines them up.
  return even && n % 2 ? n + 1 : n;
}

/**
 * On the gable wall (B carrying the gable infill) units come in even counts,
 * the same as the panes above them.
 */
export const evenUnitsWall = (w: { id: string; gableGlass?: unknown }) =>
  w.id === "B" && !!w.gableGlass;

function baseUnitCount(
  totalIn: number,
  doors: number,
  override?: string | number | null,
): number {
  // The rep's own number wins. The <=48in rule is what the wall needs at
  // minimum; how a porch is actually divided is a look, and the one in front of
  // them is not a rule of thumb (user, 2026-09-17). Same override shape as
  // roofOnlyPostLayout, and the same floor: never fewer units than there are
  // doors, because a door IS a unit, and never zero.
  const asked = Math.floor(Number(override));
  if (Number.isFinite(asked) && asked > 0) return Math.max(asked, doors, 1);

  const remaining = totalIn - doors * DOOR_UNIT_IN;
  // Doors alone fill (or overfill) the wall: no panels to add, and
  // distributeUnitWidths shares the wall between them rather than leaving a gap.
  if (remaining <= 0) return Math.max(1, doors);
  return doors + Math.max(1, Math.ceil(remaining / MAX_UNIT_IN));
}

/**
 * Re-lay a screen wall so every PANEL is ≤48in with every door at its fixed
 * 36in, adding or removing panels as the arithmetic requires.
 *
 * THE one implementation, used both when the wall width changes and when a unit
 * is toggled into or out of a door, because those two producing different
 * layouts for the same wall is exactly the drift this replaces.
 *
 * A door keeps its position along the WALL, not its index. The first version
 * appended new panels at the end, so a door placed on the right of a two-unit
 * wall became the middle of three — the rep put a door where the doorway is and
 * the app moved it. Each door's index is rescaled to the new unit count, so an
 * edge door stays on that edge and a middle door stays near the middle.
 */
export function relayoutScreenUnits(
  totalIn: number,
  types: ScreenUnitType[],
  unitCount?: string | number | null,
  even = false,
): { unitTypes: ScreenUnitType[]; unitWidths: string[] } {
  const doors = types.filter(isScreenDoorUnit).length;
  const count = unitCountFor(totalIn, doors, unitCount, even);

  const slots: (ScreenUnitType | null)[] = Array.from(
    { length: count },
    () => null,
  );
  const n = types.length;

  types.forEach((t, oldIndex) => {
    if (!isScreenDoorUnit(t)) return;
    // Same fraction of the way across the wall, in the new unit count. With a
    // single old unit there is no span to scale along, so it stays at the left.
    const target =
      n > 1
        ? Math.min(
            count - 1,
            Math.max(0, Math.round((oldIndex * (count - 1)) / (n - 1))),
          )
        : 0;
    // Two doors can land on the same slot; take the nearest free one so both
    // survive rather than one overwriting the other.
    for (let step = 0; step < count; step++) {
      const candidates =
        step === 0 ? [target] : [target + step, target - step];
      const free = candidates.find(
        (i) => i >= 0 && i < count && slots[i] === null,
      );
      if (free !== undefined) {
        slots[free] = t; // a storm door stays a storm door
        return;
      }
    }
  });

  const unitTypes: ScreenUnitType[] = slots.map((t) => t ?? "screen");

  return {
    unitTypes,
    unitWidths: distributeUnitWidths(
      totalIn,
      unitTypes.map(isScreenDoorUnit),
    ),
  };
}

/** Auto-divide wall width: doors are a fixed 36", other units share the rest (≤48" each). */
export function recalcScreenUnits(
  widthIn: string,
  existingTypes?: ScreenUnitType[],
  unitCount?: string | number | null,
  even = false,
): {
  unitWidths: string[];
  unitTypes: ScreenUnitType[];
  unitLocked: boolean[];
} {
  const w = parseFloat(widthIn) || 0;
  if (w <= 0) return { unitWidths: [], unitTypes: [], unitLocked: [] };
  const { unitTypes, unitWidths } = relayoutScreenUnits(
    w,
    existingTypes ?? [],
    unitCount,
    even,
  );
  const unitLocked: boolean[] = Array.from(
    { length: unitTypes.length },
    () => false,
  );
  return { unitWidths, unitTypes, unitLocked };
}

/**
 * Split a wall into unit widths where every DOOR takes a fixed DOOR_UNIT_IN and
 * the remaining width is shared evenly by the rest. Shared by the screen-room
 * auto-divide and the glass-room door handling so the two can't drift.
 * Falls back to an even split when doors would consume the whole wall.
 */
export function distributeUnitWidths(
  totalIn: number,
  isDoor: boolean[],
): string[] {
  const n = isDoor.length;
  if (n === 0 || totalIn <= 0) return [];
  const doors = isDoor.filter(Boolean).length;
  const others = n - doors;
  const remaining = totalIn - doors * DOOR_UNIT_IN;
  // Not enough wall left for the non-door units — fall back to an even split so
  // a narrow wall still produces something usable rather than negative widths.
  if (others > 0 && remaining <= 0) {
    const even = String(Math.round((totalIn / n) * 10) / 10);
    return Array.from({ length: n }, () => even);
  }
  // Every unit is a door (e.g. a narrow wall that IS the doorway): they share the
  // wall evenly rather than each taking 36in and leaving the rest of the wall
  // unaccounted for, which would open a gap in the drawn layout.
  if (others === 0) {
    const even = String(Math.round((totalIn / n) * 10) / 10);
    return Array.from({ length: n }, () => even);
  }
  const each = remaining / others;
  return isDoor.map((d) =>
    d ? String(DOOR_UNIT_IN) : String(Math.round(each * 10) / 10),
  );
}

/**
 * A screen wall's widths with its PINS kept: a pinned unit keeps its number,
 * every door (screen or storm) not pinned takes DOOR_UNIT_IN, and the other
 * panels share what is left evenly. Nothing left to share keeps their old
 * numbers rather than laying a panel out at zero.
 */
export function shareScreenWidths(
  spaceIn: number,
  types: ScreenUnitType[],
  locked: boolean[],
  widths: string[],
): string[] {
  const fixedW = (i: number) =>
    locked[i] ? parseFloat(widths[i]) || 0 : isScreenDoorUnit(types[i]) ? DOOR_UNIT_IN : null;
  const taken = types.reduce((s, _, i) => s + (fixedW(i) ?? 0), 0);
  const free = types.filter((_, i) => fixedW(i) === null).length;
  const share = free > 0 && spaceIn - taken > 0 ? String(Math.round(((spaceIn - taken) / free) * 10) / 10) : null;
  return types.map((_, i) => {
    const f = fixedW(i);
    return f !== null ? String(f) : share ?? widths[i] ?? "";
  });
}

/**
 * Convert an inch string to ceiling feet for pricing.
 * e.g. "125" → ceil(125/12) = 11 ft
 *      "120" → ceil(120/12) = 10 ft
 */
/**
 * How many walls the CAPTURE describes, read off the key it was stored under —
 * the same mapping the camera and `_parse_capture` (app/tasks.py) use. Null
 * when there is no capture yet, or it is unreadable.
 */
export function captureWallCount(raw?: string | null): 1 | 2 | 3 | null {
  if (!raw) return null;
  try {
    const wc = JSON.parse(raw) as Record<string, unknown>;
    if (wc._6pt) return 3;
    if (wc._5pt) return 2;
    if (wc.B) return 1;
  } catch {
    return null;
  }
  return null;
}

/** Whether the capture carries any KEEP region (`_keep` in wall_corners): an
 *  object the rep traced on the camera screen to build around. */
export function hasKeepRegions(raw?: string | null): boolean {
  try {
    const k = JSON.parse(raw || "{}")?._keep;
    return Array.isArray(k) && k.length > 0;
  } catch {
    return false;
  }
}

export function inToCeilFt(inches: string): number {
  const n = parseFloat(inches);
  if (!n || n <= 0) return 0;
  return Math.ceil(n / 12);
}

/**
 * The width a glass wall BILLS at, in inches: every unit that is NOT an
 * existing bay, added up (user, 2026-10-17: "add up all units that aren't the
 * existing object, still round up, and price based off that"). The existing
 * bay is the customer's stone column or chimney the room is built around;
 * nothing is built there, so it is $0 (2026-09-29). Callers round UP to feet.
 *
 * Unit widths come from builtUnitWidthsIn, the ONE answer the drawing, the
 * renderer and the engineering check already read. The first version
 * normalised `unitWidths` itself and read an EMPTY box (the even share) as 0,
 * so a wall with only its existing bay typed in billed as if the stone
 * column were the whole wall. Typed FRAMES are built and still bill: this is
 * the wall less the existing bays, which is the non-existing units plus frames.
 *
 * Takes any wall shape so every sq-ft caller can go through it; a screen wall
 * has no panelTypes and bills its full width, exactly as before.
 */
// One-line parameter type on purpose: the pricing tests lift this function
// out of the file by matching up to the first closing brace at column 0.
export function billedWallWidthIn(
  wall: { widthIn: string; units?: number; unitWidths?: string[]; frameWidths?: string[]; frameKeep?: boolean[]; panelTypes?: string[] },
): string {
  const totalIn = parseFloat(wall.widthIn) || 0;
  const types = wall.panelTypes ?? [];
  const keepIn = keepInOf({ ...wall, units: wall.units || types.length });
  if ((!types.includes("existing") && keepIn <= 0) || totalIn <= 0) return wall.widthIn;
  const built = builtUnitWidthsIn({ ...wall, units: wall.units || types.length });
  const existing = built.reduce((s, w, i) => (types[i] === "existing" ? s + w : s), 0);
  return String(Math.max(0, totalIn - existing - keepIn));
}

/**
 * EXACT inches → feet, for DISPLAY hints under dimension inputs.
 * Never use inToCeilFt for these: it made a 102" wall read "= 9 ft" when it is
 * 8.5 ft, which reads as the app silently changing the entered dimension.
 * Ceiling belongs to PRICING quantities (sq ft / lin ft) only.
 * e.g. "102" → "8.5", "96" → "8", "125" → "10.42"
 */
export function inToFtLabel(inches: string): string {
  const n = parseFloat(inches);
  if (!n || n <= 0) return "0";
  return String(Math.round((n / 12) * 100) / 100);
}

/**
 * Inches → "8 ft 6 in", for the ENGINEERING LIMIT messages below.
 *
 * Separate from inToFtLabel, which prints a decimal ("8.5") under a dimension
 * box. A limit is quoted back to the rep in the units he measured in, and
 * "over the 8.5 ft maximum" is a number he has to convert before he can act
 * on it. Whole feet drop the inches: "8 ft", never "8 ft 0 in".
 */
export function ftInLabel(inches: number): string {
  const n = Math.round(inches * 100) / 100;
  if (!(n > 0)) return "0";
  const ft = Math.floor(n / 12);
  const rem = Math.round((n - ft * 12) * 100) / 100;
  if (!ft) return `${rem} in`;
  return rem ? `${ft} ft ${rem} in` : `${ft} ft`;
}

/**
 * Recount storm and french door units on a wall and sync their wallAddOns entries.
 * Called from setUnitDoorStyle and setWallPanelType so counts stay accurate when
 * either the panel type or the door style changes.
 *
 * Storm door  → catalog option matching "storm door"      — priced per unit count
 * French door → catalog option matching "cambridge double door" — priced per unit count
 * Entry door  → catalog option matching "cambridge door single" — priced per unit count
 *
 * ENTRY was missing (user, 2026-09-13). Storm and french had always synced an
 * addOn, so a rep could put a $6,487 Full View 21-LE Cambridge entry door on a
 * wall and the quote would not move. Every hinged door is a separate catalog
 * item; only a SLIDING door is carried by the wall's per-sq-ft price, because it
 * is glass in the same frame.
 *
 * The two Cambridge needles cannot collide: "full view 21-le cambridge door
 * single" contains "cambridge door single" and not "cambridge double door", and
 * the double contains the reverse.
 *
 * This is the ONE place door styles turn into money. Do not add a second path
 * that also prices them — a parallel helper double-billed storm doors for one
 * deploy on 2026-09-13, because this function was missed on a case-sensitive
 * grep for "Cambridge".
 */
function syncDoorStyleAddOns(
  wall: WallSelection,
  wallOptions: Record<string, string>,
  allOptions: Option[],
): Record<string, string> {
  const result = { ...wallOptions };

  let stormCount = 0;
  let frenchCount = 0;
  let entryCount = 0;
  wall.panelTypes.forEach((ptId, i) => {
    if (ptId !== "door" && ptId !== "door_t") return;
    const ds = wall.unitDoorStyles[i] ?? "sliding";
    if (ds === "storm") stormCount++;
    if (ds === "french") frenchCount++;
    if (ds === "entry") entryCount++;
  });

  const stormOpt = allOptions.find(
    (o) =>
      o.category === "wall_type" && o.name.toLowerCase().includes("storm door"),
  );
  if (stormOpt) {
    if (stormCount > 0) result[stormOpt.id] = String(stormCount);
    else delete result[stormOpt.id];
  }

  const frenchOpt = allOptions.find(
    (o) =>
      o.category === "wall_type" &&
      /(cambridge|premium) double door/i.test(o.name), // premium = demo name
  );
  if (frenchOpt) {
    if (frenchCount > 0) result[frenchOpt.id] = String(frenchCount);
    else delete result[frenchOpt.id];
  }

  const entryOpt = allOptions.find(
    (o) =>
      o.category === "wall_type" &&
      /(cambridge|premium) door single/i.test(o.name), // premium = demo name
  );
  if (entryOpt) {
    if (entryCount > 0) result[entryOpt.id] = String(entryCount);
    else delete result[entryOpt.id];
  }

  return result;
}

const initialState: ConfigureState = {
  selectedProductLine: null,
  roofStyle: null,
  roofOnlySubStyle: null,
  underExistingShape: null,
  includeGableWings: true,
  roofOnlyWidthIn: "",
  roofOnlyDepthIn: "",
  roofOnlyWallHeightIn: "",
  roofOnlyFrontPosts: "",
  roofOnlySidePosts: "",
  roofOnlyPierFootings: true,
  roofOnlySolidStyle: "panel",
  roofOnlyWingLeft: false,
  roofOnlyWingRight: false,
  roofOnlyGableSolid: false,
  numberOfWalls: null,
  wallCombo: null,
  projectionDistance: "",
  mountHeight: "",
  wallColor: null,
  deckElevationIn: "",
  latticeMaterial: "vinyl",
  skirtingDir: "horizontal",
  lineItems: {},
  lineItemDims: {},
  wallType: null,
  wallTypeByLine: {},
  walls: [],
  wallAddOns: {},
  defaultTransomHeightIn: "",
  defaultKneewallHeightIn: "",
  solidStyles: { transom: "panel", kneewall: "panel", wing: "panel" },
  sidingMatch: null,
  roofType: null,
  roofColorNote: "",
  roofAddOns: {},
  customerName: "",
  customerEmail: "",
  customerPhone: "",
  notes: "",
  screenRoom: {
    walls: [],
    kneewall: { enabled: false, heightIn: "", solidStyle: "panel", walls: [] },
    chairrail: { enabled: false, heightIn: "", walls: [] },
    handrail: { enabled: false, walls: [] },
    transom: { enabled: false, heightIn: "" },
  },
};

// ─── Hook ────────────────────────────────────────────────────────────────────

// ─── Wall dimensions are shared by both builders ─────────────────────────────
// Width/height describe the PHYSICAL wall, not the product line, so an edit in
// either builder writes both state.walls (glass) and screenRoom.walls (screen).
// They used to be independent, and the renderer solves the PnP camera purely
// from the wall widths (getPnPDims in sunroom-3d/server.js) — so two builders
// holding two footprints meant the SAME plotted points produced two different
// camera poses, and the composite came out rotated when the line was switched.
// Only the unit layout differs per builder, so each side re-divides its own.
//
// Deliberately EDIT-TIME ONLY. Syncing on load or on a product-line switch was
// tried and reverted: it silently overwrites dimensions the user entered in the
// other builder, which spreads whichever footprint is wrong instead of fixing
// it. A dimension that disagrees with the plotted points has to be retyped —
// nothing here can know which of the two sets matches the photo.

/**
 * A glass-room unit that takes the FIXED 36in door leaf. Storm and entry doors
 * are a single hinged leaf, so they get DOOR_UNIT_IN; a SLIDING or french patio
 * door is a multi-leaf assembly whose width is the opening the user configured,
 * so it keeps its share. User rule, 2026-08-20.
 */
export function isFixedWidthDoor(panelType: string, doorStyle?: string): boolean {
  return (
    String(panelType).includes("door") &&
    (doorStyle === "entry" || doorStyle === "storm")
  );
}

/**
 * Is a per-wall rail (chairrail / handrail) on this wall? THE one rule, so the
 * price, the 2D wall drawing and the 3D composite cannot disagree — unselecting
 * a wall used to drop its cost while the rail stayed drawn on it. A MISSING
 * `walls` key is an older draft and still means "every wall"; an EMPTY list is
 * the rep unselecting them all and means none. Same rule as scene.html's
 * railOnThisWall.
 */
export function railOnWall(
  rail: { enabled: boolean; walls?: string[] },
  wallId: string,
): boolean {
  return (
    !!rail?.enabled &&
    (!Array.isArray(rail.walls) || rail.walls.includes(wallId))
  );
}

/**
 * Handrail quantity (lin ft) for a screen room: only the walls the rail is
 * actually ON, and each DOOR on those walls removes a 36in door leaf's worth —
 * you cannot run a handrail across a doorway (user rule, 2026-08-20). Ceiled
 * per wall, matching how every other lin-ft quantity here is priced.
 */
export function handrailLinFt(screenRoom: ScreenRoomConfig): number {
  return screenRoom.walls
    .filter((w) => railOnWall(screenRoom.handrail, w.id))
    .reduce((sum, w) => {
      const doors = w.unitTypes.filter(isScreenDoorUnit).length;
      const netIn = Math.max(0, (parseFloat(w.widthIn) || 0) - doors * DOOR_UNIT_IN);
      return sum + inToCeilFt(String(netIn));
    }, 0);
}

/** Re-lay a glass wall's unit widths with fixed-width doors honoured. */
const fixedDoorFlags = (w: WallSelection): boolean[] =>
  w.panelTypes.map((pt, i) => isFixedWidthDoor(pt, w.unitDoorStyles[i]));

/**
 * `prev` is the wall BEFORE a panel-type / door-style change. Without it, taking
 * the last entry or storm door off a wall hit the "no fixed doors" early return
 * and the freed unit kept the 36in leaf width for ever — switching entry back to
 * sliding left a 36in sliding door instead of re-sharing the wall. Callers that
 * only resize (applyGlassDim) pass nothing and keep the early return, which is
 * what preserves locked and hand-tuned widths.
 */
/**
 * The width each UNLOCKED unit gets: what the wall has left after the ones
 * the rep pinned, shared evenly. `null` when there is nothing to share --
 * every unit is locked, or the locks already account for the whole wall.
 *
 * ONE definition, three callers: a wall-width edit, a unit-width edit, and
 * the unlock. The arithmetic was written out three times and the copies had
 * ALREADY drifted -- two of them leave the unlocked widths alone when the
 * locks overrun the wall while the third resets them to an even split of the
 * whole thing. That difference is each caller's to keep, so this owns the
 * share and nothing else.
 */
export function evenUnlockedWidth(
  totalIn: number,
  widths: string[],
  locked: boolean[],
): string | null {
  const lockedTotal = widths.reduce(
    (sum, w, i) => (locked[i] ? sum + (parseFloat(w) || 0) : sum),
    0,
  );
  const free = locked.filter((l) => !l).length;
  const remaining = totalIn - lockedTotal;
  if (free <= 0 || remaining <= 0) return null;
  return String(Math.round((remaining / free) * 10) / 10);
}

/**
 * FRAME WIDTHS (user, 2026-10-08): the rep can type the frame at each wall end
 * and between each pair of units. They default to ZERO and zero means
 * "exactly as before" everywhere, so an untouched wall draws, shares and
 * prices identically. A typed frame is pinned the way a typed unit width is,
 * and the unlocked units re-share what the frames leave -- which is what lets
 * an 8 ft 11 in single-unit wall with 11 in of frame come out as an 8 ft
 * slider with no flag.
 */
export const FRAME_WIDTH_MAX_IN = 36; // 3 ft; over it flags in engineeringFlags

/** A glass wall carries `units`; a screen wall's count is its widths list. */
type FramedWall = { widthIn: string; units?: number; unitWidths?: string[]; frameWidths?: string[] };
const unitCountOf = (w: FramedWall): number =>
  typeof w.units === "number" ? w.units : (w.unitWidths?.length ?? 0);

/** Every gap's frame in inches, length units + 1, zeros where nothing typed. */
export function frameWidthsOf(w: Omit<FramedWall, "widthIn">): number[] {
  return Array.from({ length: unitCountOf(w as FramedWall) + 1 }, (_, i) =>
    Math.max(0, parseFloat(w.frameWidths?.[i] ?? "") || 0),
  );
}

/** Which gaps are KEEP gaps (WallSelection.frameKeep), length units + 1. */
export function keepGapsOf(w: Omit<FramedWall, "widthIn"> & { frameKeep?: boolean[] }): boolean[] {
  return Array.from({ length: unitCountOf(w as FramedWall) + 1 }, (_, i) => !!w.frameKeep?.[i]);
}

/** Inches of the wall that are KEEP gaps: built around, never billed. */
export function keepInOf(w: Omit<FramedWall, "widthIn"> & { frameKeep?: boolean[] }): number {
  const keep = keepGapsOf(w);
  return frameWidthsOf(w).reduce((s, f, i) => (keep[i] ? s + f : s), 0);
}

/** What the units share: the wall less every typed frame. */
export function unitSpaceIn(w: FramedWall): number {
  const frames = frameWidthsOf(w).reduce((a, b) => a + b, 0);
  return Math.max(0, (parseFloat(w.widthIn) || 0) - frames);
}

/**
 * EVERY UNIT'S WIDTH AS IT WILL BE BUILT, in inches -- the ONE answer the
 * engineering check, the 2D drawing and the renderer payload all read.
 *
 * Why it exists (user, 2026-10-08): a pinned width the APP moved was judged
 * on its stale stored value. Dropping a wall from two units to one showed the
 * operable at 107in, but the stored, pinned 96 was what the check read, so no
 * flag; clearing a 7in frame did the same at 103in. The box, the drawing and
 * the render all showed the real number; only the check was reading the
 * leftover. So nothing reads `unitWidths` raw to judge a unit any more:
 *
 *   - ONE unit is whatever the frames leave of the wall, always.
 *   - Otherwise each stored width (an empty one is the even share) is scaled
 *     so the units fill the space the frames leave -- exactly what the
 *     renderer is sent, so what is checked is what is drawn.
 */
export function builtUnitWidthsIn(w: FramedWall): number[] {
  const n = unitCountOf(w);
  const space = unitSpaceIn(w);
  if (n <= 0) return [];
  if (n === 1) return [space];
  const raw = Array.from({ length: n }, (_, i) => parseFloat(w.unitWidths?.[i] ?? "") || space / n);
  const sum = raw.reduce((a, b) => a + b, 0);
  return sum > 0 ? raw.map((x) => (x * space) / sum) : raw;
}

/** resizeFrameWidths for the keep flags: the ends stay the ends. */
function resizeFrameKeep(old: boolean[] | undefined, units: number): boolean[] | undefined {
  if (!old || !old.some(Boolean)) return old;
  const oldUnits = old.length - 1;
  return Array.from({ length: units + 1 }, (_, i) =>
    i === 0 ? !!old[0] : i === units ? !!old[oldUnits] : i < oldUnits ? !!old[i] : false,
  );
}

/**
 * The renderer payload for a wall with KEEP gaps: each one becomes an EXISTING
 * unit of that width, with plain posts either side. Everything downstream
 * (scene.html's existing bays and corner pillars, snapExistingToKeep, the
 * prompt's bay count) already knows that unit, so a keep gap draws exactly
 * what the old Existing unit drew. No keep gaps = the payload untouched.
 */
export function keepGapsToUnits<
  P extends {
    units: number;
    panelTypes: string[];
    unitMaterials: any[];
    unitDoorStyles: any[];
    unitSlideSides: any[];
    unitHandleSides?: any[];
    unitWidths: string[];
    unitTransomHeights: string[];
    unitKneewallHeights: string[];
    frameWidths?: number[];
  },
>(p: P, keep: boolean[], frames: number[], built: number[]): P {
  if (!keep.some(Boolean)) return p;
  const per = ["panelTypes", "unitMaterials", "unitDoorStyles", "unitSlideSides", "unitHandleSides", "unitWidths", "unitTransomHeights", "unitKneewallHeights"] as const;
  const out: Record<string, any[]> = Object.fromEntries(per.map((k) => [k, []]));
  const outFrames: number[] = [];
  const push = (vals: Record<string, any>) => per.forEach((k) => out[k].push(vals[k]));
  for (let g = 0; g <= p.units; g++) {
    if (keep[g]) {
      outFrames.push(0);
      push({
        panelTypes: "existing",
        unitMaterials: { ...(p.unitMaterials[0] ?? {}), transom: "glass", kneewall: "glass" },
        unitDoorStyles: "sliding",
        unitSlideSides: "left",
        unitHandleSides: "right",
        unitWidths: String(frames[g]),
        unitTransomHeights: p.unitTransomHeights[0] ?? "",
        unitKneewallHeights: p.unitKneewallHeights[0] ?? "",
      });
      outFrames.push(0);
    } else outFrames.push(frames[g]);
    if (g < p.units)
      push({
        panelTypes: p.panelTypes[g],
        unitMaterials: p.unitMaterials[g],
        unitDoorStyles: p.unitDoorStyles[g],
        unitSlideSides: p.unitSlideSides[g],
        unitHandleSides: p.unitHandleSides?.[g] ?? "right",
        unitWidths: String(Math.round((built[g] ?? 0) * 10) / 10),
        unitTransomHeights: p.unitTransomHeights[g],
        unitKneewallHeights: p.unitKneewallHeights[g],
      });
  }
  // A keep gap's neighbours are plain posts (0), the old unit's jambs.
  return {
    ...p,
    ...out,
    units: out.panelTypes.length,
    frameWidths: outFrames.some((v) => v > 0) ? outFrames : undefined,
  };
}

/**
 * Re-size the frame list to a new unit count. The two ENDS stay the ends (a
 * rep who measured the corner post still has it after adding a unit), and
 * between-gaps keep their index; new gaps start at zero.
 */
function resizeFrameWidths(old: string[] | undefined, units: number): string[] | undefined {
  if (!old || !old.some((v) => parseFloat(v) > 0)) return old;
  const oldUnits = old.length - 1;
  return Array.from({ length: units + 1 }, (_, i) => {
    if (i === 0) return old[0] ?? "";
    if (i === units) return old[oldUnits] ?? "";
    return i < oldUnits ? (old[i] ?? "") : "";
  });
}

/**
 * A glass wall's widths once entry/storm doors (the fixed 36in leaf) are
 * honoured, WITH THE REP'S PINS KEPT (user, 2026-11-09). It used to re-split
 * the whole wall evenly whenever the wall had a fixed-width door, so changing
 * ANY unit's type on such a wall threw away every width the rep had typed.
 * Now: a pinned unit keeps its number; a unit that BECOMES an entry/storm door,
 * or stops being one, is unpinned (36in, or back to the share); every other
 * unit shares what is left. A wall with no fixed-width door, before or after,
 * is left exactly as it was.
 */
function relayoutGlassWidths(
  w: WallSelection,
  prev?: WallSelection,
): { unitWidths: string[]; unitLocked: boolean[] } {
  const totalIn = unitSpaceIn(w);
  const flags = fixedDoorFlags(w);
  const prevFlags = prev ? fixedDoorFlags(prev) : flags;
  const pins = Array.from({ length: flags.length }, (_, i) => !!w.unitLocked?.[i]);
  if (!flags.some(Boolean) && !prevFlags.some(Boolean)) {
    return { unitWidths: w.unitWidths, unitLocked: w.unitLocked };
  }
  const locked = pins.map((l, i) => l && flags[i] === (prevFlags[i] ?? flags[i]));
  if (!locked.some(Boolean)) {
    return { unitWidths: distributeUnitWidths(totalIn, flags), unitLocked: locked };
  }
  const fixedW = (i: number) =>
    locked[i] ? parseFloat(w.unitWidths[i]) || 0 : flags[i] ? DOOR_UNIT_IN : null;
  const taken = flags.reduce((sum, _, i) => sum + (fixedW(i) ?? 0), 0);
  const free = flags.filter((_, i) => fixedW(i) === null).length;
  const share =
    free > 0 && totalIn - taken > 0 ? String(Math.round(((totalIn - taken) / free) * 10) / 10) : null;
  return {
    unitWidths: flags.map((_, i) => {
      // A pin keeps its own STRING: "" mid-delete must stay "", not "0".
      if (locked[i]) return w.unitWidths[i] ?? "";
      const f = fixedW(i);
      return f !== null ? String(f) : share ?? w.unitWidths[i] ?? "";
    }),
    unitLocked: locked,
  };
}

function applyGlassDim(
  w: WallSelection,
  field: "widthIn" | "heightIn",
  value: string,
): WallSelection {
  if (field !== "widthIn") return { ...w, [field]: value };
  const totalIn = unitSpaceIn({ ...w, widthIn: value });
  const locked =
    w.unitLocked.length === w.unitWidths.length
      ? w.unitLocked
      : Array(w.units).fill(false);
  const evenWidth =
    evenUnlockedWidth(totalIn, w.unitWidths, locked) ??
    (totalIn > 0 ? String(Math.round((totalIn / w.units) * 10) / 10) : "");
  const newWidths = Array.from({ length: w.units }, (_, i) =>
    locked[i] ? w.unitWidths[i] : evenWidth,
  );
  const sized = { ...w, widthIn: value, unitWidths: newWidths };
  return { ...sized, ...relayoutGlassWidths(sized) };
}

/**
 * A screen wall that should be even (evenUnitsWall) and is not, re-laid at
 * the next even count. Only an AUTO wall: a pinned width or a typed count is
 * the rep's, and is left as they set it.
 */
function evenScreenWall(w: ScreenWallSelection): ScreenWallSelection {
  const n = w.unitTypes?.length ?? 0;
  if (!evenUnitsWall(w) || n === 0 || n % 2 === 0) return w;
  if ((w.unitLocked ?? []).some(Boolean) || (parseInt(w.unitCount || "", 10) || 0) > 0) return w;
  const relaid = relayoutScreenUnits(unitSpaceIn(w), w.unitTypes, w.unitCount, true);
  return {
    ...w,
    frameWidths: resizeFrameWidths(w.frameWidths, relaid.unitTypes.length),
    unitTypes: relaid.unitTypes,
    unitWidths: relaid.unitWidths,
    unitLocked: relaid.unitTypes.map(() => false),
    gableGlass: w.gableGlass
      ? { ...w.gableGlass, count: gablePaneCount(relaid.unitWidths.length, w.id) }
      : null,
  };
}

function applyScreenDim(
  w: ScreenWallSelection,
  field: "widthIn" | "heightIn",
  value: string,
): ScreenWallSelection {
  if (field !== "widthIn") return { ...w, heightIn: value };
  // Units are laid out in what the FRAMES leave; the count may move with it.
  const resized = { ...w, widthIn: value };
  const { unitWidths, unitTypes, unitLocked } = recalcScreenUnits(
    String(unitSpaceIn(resized)),
    w.unitTypes,
    w.unitCount,
    evenUnitsWall(w),
  );
  return {
    ...w,
    widthIn: value,
    frameWidths: resizeFrameWidths(w.frameWidths, unitTypes.length),
    unitWidths,
    unitTypes,
    unitLocked,
    // Keep gable glass pane count in sync with unit count
    gableGlass: w.gableGlass
      ? { ...w.gableGlass, count: gablePaneCount(unitWidths.length, w.id) }
      : null,
  };
}

export function useConfigureState() {
  const [state, setState] = useState<ConfigureState>(initialState);

  // ─── Step 1 ────────────────────────────────────────────────────────────────

  const setProductLine = (pl: ProductLine) =>
    setState((prev) => {
      // Remember the wall type chosen for the line we're leaving, and restore the
      // one previously chosen for the line we're switching to (if any).
      const byLine = { ...prev.wallTypeByLine };
      if (prev.selectedProductLine && prev.wallType) {
        byLine[prev.selectedProductLine.id] = prev.wallType;
      }

      return {
        ...prev,
        selectedProductLine: pl,
        wallTypeByLine: byLine,
        wallType: byLine[pl.id] ?? null,
      };
    });

  const setRoofStyle = (style: ConfigureState["roofStyle"]) => {
    setState((prev) => {
      // RE-PICKING THE SAME STYLE IS A NO-OP. Everything below resets the
      // style's dependants (the roof shape, the walls), and configure.tsx
      // re-applies the camera's build type after EVERY hydration -- so coming
      // back from re-plotting points silently deselected a cover's roof shape
      // and Generate went red with nothing changed (user, 2026-10-07).
      if (prev.roofStyle === style) return prev;
      // For roof_only: clear walls entirely (no wall config)
      if (style === "roof_only") {
        return {
          ...prev,
          roofStyle: style,
          roofOnlySubStyle: null,
          numberOfWalls: null,
          wallCombo: null,
          walls: [],
        };
      }

      // Switching away from roof_only: clear sub-style
      // Also clear gable/wing glass when switching roof styles
      const updatedWalls = prev.walls.map((w0) => {
        // KEEP gaps exist only under an existing roof. Left on a new build the
        // wall billed short by the column's width and the render drew an empty
        // bay (QA 2026-10-29, finding 16).
        const w =
          style !== "under_existing" && w0.frameKeep?.some(Boolean)
            ? { ...w0, frameKeep: undefined }
            : w0;
        if (w.gableGlass === null) return w;
        const isGableWall = w.id === "B";
        const isWingWall = w.id === "A" || w.id === "C";
        if (isGableWall && style !== "gable") return { ...w, gableGlass: null };
        if (isWingWall && style !== "studio") return { ...w, gableGlass: null };
        return w;
      });

      return {
        ...prev,
        roofStyle: style,
        roofOnlySubStyle: null,
        walls: updatedWalls,
        // Under an existing roof, WALLS ONLY is the default (user,
        // 2026-10-28); the rep adds a gable or wing on the walls step.
        // updatedWalls has already cleared every gable/wing pane for it.
        ...(style === "under_existing" ? { includeGableWings: false } : {}),
      };
    });
  };

  const setRoofOnlySubStyle = (sub: "gable" | "studio") =>
    setState((prev) => ({ ...prev, roofOnlySubStyle: sub }));

  // Picked on the walls step now, so it can CHANGE after panes exist: a
  // wing left on A/C under a gable shape is drawn nowhere and still billed
  // (gableLineFor reads walls[].gableGlass). Clear what the new shape does
  // not carry; the builders seed the walls it does.
  const setUnderExistingShape = (shape: "gable" | "studio") =>
    setState((prev) => {
      if (prev.underExistingShape === shape) return prev;
      const keep = (id: string) => (shape === "gable" ? id === "B" : id !== "B");
      return {
        ...prev,
        underExistingShape: shape,
        walls: prev.walls.map((w) => (keep(w.id) ? w : { ...w, gableGlass: null })),
        screenRoom: {
          ...prev.screenRoom,
          walls: prev.screenRoom.walls.map((w) =>
            keep(w.id) ? w : { ...w, gableGlass: null },
          ),
        },
      };
    });

  // Under-existing only: toggle whether a new gable/wing infill is added above the
  // header. Turning it OFF ("walls only") drops any gable/wing glass selection and
  // its priced add-on from every wall, so nothing gable/wing is rendered or charged.
  // Turning it back ON just flips the flag — the active builder re-initializes a
  // default gable/wing config for eligible walls. Applies to BOTH builders: glass
  // rooms use state.walls, screen rooms use state.screenRoom.walls — each has its
  // own gableGlass field, so both must be cleared or the unused one goes stale.
  const setIncludeGableWings = (value: boolean, allOptions: Option[]) =>
    setState((prev) => {
      // Adding one needs a shape to draw; studio (wings) was the camera's
      // old default, so a design that never answered gets the same.
      if (value)
        return {
          ...prev,
          includeGableWings: true,
          underExistingShape: prev.underExistingShape ?? "studio",
        };

      const gableOptIds = [
        allOptions.find((o) => o.name.includes("Gable or Wing Glass Uninsulated")),
        allOptions.find((o) => o.name.includes("Gable or Wing Glass Comfort")),
        allOptions.find((o) => o.name.includes("Solid Wing Panel")),
      ]
        .filter((o): o is Option => !!o)
        .map((o) => o.id);

      const wallAddOns: Record<string, Record<string, string>> = {};
      Object.entries(prev.wallAddOns).forEach(([wallId, opts]) => {
        const next = { ...opts };
        gableOptIds.forEach((id) => delete next[id]);
        wallAddOns[wallId] = next;
      });

      return {
        ...prev,
        includeGableWings: false,
        walls: prev.walls.map((w) => ({ ...w, gableGlass: null })),
        screenRoom: {
          ...prev.screenRoom,
          walls: prev.screenRoom.walls.map((w) => ({ ...w, gableGlass: null })),
        },
        wallAddOns,
      };
    });

  const setRoofOnlyWidthIn = (val: string) =>
    setState((prev) => ({ ...prev, roofOnlyWidthIn: val }));

  const setRoofOnlyDepthIn = (val: string) =>
    setState((prev) => ({ ...prev, roofOnlyDepthIn: val }));

  const setRoofOnlyWallHeightIn = (val: string) =>
    setState((prev) => ({ ...prev, roofOnlyWallHeightIn: val }));

  const setRoofOnlyFrontPosts = (val: string) =>
    setState((prev) => ({ ...prev, roofOnlyFrontPosts: val }));

  const setRoofOnlySidePosts = (val: string) =>
    setState((prev) => ({ ...prev, roofOnlySidePosts: val }));

  const setRoofOnlyPierFootings = (on: boolean) =>
    setState((prev) => ({ ...prev, roofOnlyPierFootings: on }));

  const setRoofOnlySolidStyle = (style: SolidMaterial) =>
    setState((prev) => ({ ...prev, roofOnlySolidStyle: style }));

  const setRoofOnlyWing = (side: "left" | "right", on: boolean) =>
    setState((prev) => ({
      ...prev,
      [side === "left" ? "roofOnlyWingLeft" : "roofOnlyWingRight"]: on,
    }));

  const setRoofOnlyGableSolid = (on: boolean) =>
    setState((prev) => ({ ...prev, roofOnlyGableSolid: on }));

  const setNumberOfWalls = (n: 1 | 2 | 3) => {
    setState((prev) => {
      // Re-asserting the count a design ALREADY has must not rebuild its walls.
      // applyCapturePresets (configure.tsx) calls this after every hydration, so
      // re-plotting the camera points on a design that was already configured
      // restored the walls and then immediately replaced them with blank ones —
      // every dimension, panel type, material and add-on on step 5 gone (user
      // report, 2026-09-01). The length checks keep the rebuild for the one case
      // where the count agrees but the walls do not: coming back from roof_only,
      // which empties them.
      if (
        prev.numberOfWalls === n &&
        prev.walls.length === n &&
        prev.screenRoom.walls.length === n
      )
        return prev;
      // Changing the wall count must NOT discard the user's AB/BC pick — the
      // combo only selects which pair renders. 1 wall has no combo. For 2/3 walls
      // keep whatever was already chosen; only when nothing has been chosen yet
      // fall back to the historical per-count defaults (2 → AB, 3 → BC).
      const combo: "AB" | "BC" | null =
        n === 1 ? null : (prev.wallCombo ?? (n === 2 ? "AB" : "BC"));
      const ids: Array<"A" | "B" | "C"> =
        n === 1
          ? ["B"]
          : n === 3
            ? ["A", "B", "C"]
            : combo === "BC"
              ? ["B", "C"]
              : ["A", "B"];
      return {
        ...prev,
        numberOfWalls: n,
        walls: ids.map((id) => makeWall(id)),
        // Fresh walls carry no add-ons. Keeping the old ones billed a removed
        // wall's transom glass on the plain wall that came back under the same
        // id (QA 2026-10-29, finding 2).
        wallAddOns: {},
        screenRoom: {
          ...prev.screenRoom,
          walls: ids.map((id) => makeScreenWall(id)),
        },
        wallCombo: combo,
        projectionDistance: "",
      };
    });
  };

  // The wall combo selects which TWO walls are rendered (AB → A+B, BC → B+C).
  // - 2-wall room: the combo also defines which two walls exist, so rebuild them.
  // - 3-wall room: all three stay designed/priced; the combo only changes the
  //   rendered pair, so DON'T rebuild the walls (that would drop the third).
  const setWallCombo = (combo: "AB" | "BC") =>
    setState((prev) => {
      if (prev.numberOfWalls === 3) {
        return { ...prev, wallCombo: combo };
      }
      // Same combo, walls already built for it: nothing to do. Rebuilding here
      // is the same wipe setNumberOfWalls guards against — applyCapturePresets
      // re-asserts the camera's combo on every hydration.
      const ids = combo === "AB" ? ["A", "B"] : ["B", "C"];
      if (
        prev.wallCombo === combo &&
        prev.walls.length === 2 &&
        prev.walls.every((w, i) => w.id === ids[i])
      )
        return prev;
      const walls: WallSelection[] =
        combo === "AB"
          ? [makeWall("A"), makeWall("B")]
          : [makeWall("B"), makeWall("C")];
      const screenWalls: ScreenWallSelection[] =
        combo === "AB"
          ? [makeScreenWall("A"), makeScreenWall("B")]
          : [makeScreenWall("B"), makeScreenWall("C")];
      return {
        ...prev,
        wallCombo: combo,
        walls,
        wallAddOns: {},
        screenRoom: { ...prev.screenRoom, walls: screenWalls },
      };
    });

  const setProjectionDistance = (val: string) =>
    setState((prev) => ({ ...prev, projectionDistance: val }));

  const setMountHeight = (val: string) =>
    setState((prev) => ({ ...prev, mountHeight: val }));

  const setWallColor = (color: ConfigureState["wallColor"]) =>
    setState((prev) => ({ ...prev, wallColor: color }));

  // ─── Screen room setters ───────────────────────────────────────────────────

  // Writes BOTH builders — see applyGlassDim/applyScreenDim above.
  //
  // ONE HEIGHT UNDER A NEW ROOF (user, 2026-11-05, cb14c8bc): a studio or
  // gable sits on one plate height, so a height typed on any wall goes on
  // every wall. Per-wall heights let a gable's 8 ft side walls survive a
  // switch to a studio with B at 7 ft, and the side walls standing a foot
  // over the front wall drew the wing as a trapezoid. Under an existing roof
  // the walls stop at a traced line and keep their own heights.
  //
  // A height of 7 ft or less takes every transom off (NO_TRANSOM_MAX_IN):
  // the glass walls' transom units and the screen room's transom, held so a
  // keystroke on the way to 7'6" does not lose them (settleTransoms). Pass
  // the options so the wall's Transom Glass add-on goes and comes back with
  // them; wallAddOnLines drops it at pricing time either way.
  const setWallDimension = (
    wallId: "A" | "B" | "C",
    field: "widthIn" | "heightIn",
    value: string,
    allOptions: Option[] = [],
  ) =>
    setState((prev) => {
      const hit = (id: string) =>
        id === wallId || (field === "heightIn" && sharesPlateHeight(prev.roofStyle));
      let wallAddOns = prev.wallAddOns;
      const walls = prev.walls.map((w) => {
        if (!hit(w.id)) return w;
        const settled = settleTransoms(applyGlassDim(w, field, value), wallAddOns, allOptions);
        wallAddOns = settled.addOns;
        return settled.wall;
      });
      const screenWalls = prev.screenRoom.walls.map((w) =>
        hit(w.id) ? applyScreenDim(w, field, value) : w,
      );
      return {
        ...prev,
        walls,
        wallAddOns,
        screenRoom: {
          ...prev.screenRoom,
          walls: screenWalls,
          transom: settleScreenTransom(prev.screenRoom.transom, screenWalls)!,
        },
      };
    });
  const setScreenWallDimension = setWallDimension;

  const setScreenUnitWidth = (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    /** A typed width, or NULL for "hand this unit back to the share". */
    value: string | null,
  ) =>
    setState((prev) => ({
      ...prev,
      screenRoom: {
        ...prev.screenRoom,
        walls: prev.screenRoom.walls.map((w) => {
          if (w.id !== wallId) return w;
          const newWidths = [...w.unitWidths];
          const newLocked = [
            ...(w.unitLocked.length === w.unitWidths.length
              ? w.unitLocked
              : w.unitWidths.map(() => false)),
          ];
          // NULL MEANS AUTO, exactly as on a glass wall -- the two
          // builders draw the identical control, so fixing one and not the
          // other leaves a screen-room rep with the same dead end.
          const auto = value === null;
          newWidths[unitIndex] = value ?? "";
          newLocked[unitIndex] = !auto;
          const totalWidth = unitSpaceIn(w);
          const even = evenUnlockedWidth(totalWidth, newWidths, newLocked);
          if (even !== null)
            newLocked.forEach((l, i) => {
              if (!l) newWidths[i] = even;
            });
          else if (auto && totalWidth > 0)
            newWidths[unitIndex] = String(
              Math.round((totalWidth / newWidths.length) * 10) / 10,
            );
          return { ...w, unitWidths: newWidths, unitLocked: newLocked };
        }),
      },
    }));

  /**
   * How many panels this wall is divided into. "" puts it back on auto.
   *
   * Re-lays the wall through the SAME relayoutScreenUnits every other path
   * uses, so a hand-picked count keeps the door-position rescaling and the
   * fixed 36in leaves — the rep is choosing how the glass is divided, not
   * opting out of the door rules. Locks are dropped: they pin widths to unit
   * INDICES, and changing the count is exactly when those indices stop meaning
   * what they meant.
   */
  const setScreenUnitCount = (wallId: "A" | "B" | "C", value: string) =>
    setState((prev) => ({
      ...prev,
      screenRoom: {
        ...prev.screenRoom,
        walls: prev.screenRoom.walls.map((w) => {
          if (w.id !== wallId) return w;
          const relaid = relayoutScreenUnits(
            unitSpaceIn(w),
            w.unitTypes,
            value,
            evenUnitsWall(w),
          );
          return {
            ...w,
            unitCount: value,
            frameWidths: resizeFrameWidths(w.frameWidths, relaid.unitTypes.length),
            unitTypes: relaid.unitTypes,
            unitWidths: relaid.unitWidths,
            unitLocked: relaid.unitTypes.map(() => false),
            // Same sync applyScreenDim does — the gable's panes follow the
            // wall's. The PRICE is derived from this at quote time either way
            // (gableLineFor), so a stale count here would only mislead the eye.
            gableGlass: w.gableGlass
              ? {
                  ...w.gableGlass,
                  count: gablePaneCount(relaid.unitWidths.length, w.id),
                }
              : null,
          };
        }),
      },
    }));

  const setScreenUnitType = (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    type: ScreenUnitType,
  ) =>
    setState((prev) => ({
      ...prev,
      screenRoom: {
        ...prev.screenRoom,
        walls: prev.screenRoom.walls.map((w) => {
          if (w.id !== wallId) return w;
          const newTypes = [...w.unitTypes];
          newTypes[unitIndex] = type;
          // A unit that becomes a door, or stops being one, is UNPINNED (user,
          // 2026-11-09): a door is its fixed 36in leaf, and a door turned back
          // into a screen goes back to the share. Every OTHER pin stays.
          const locked = Array.from({ length: newTypes.length }, (_, i) =>
            i === unitIndex ? false : !!w.unitLocked?.[i],
          );
          if (!locked.some(Boolean)) {
            // Nothing pinned: the auto-divide, so the unit COUNT itself can
            // move. Adding a 36in door to a 96in wall leaves 60in, more than
            // one panel may carry, so the wall becomes three units.
            const relaid = relayoutScreenUnits(unitSpaceIn(w), newTypes, w.unitCount, evenUnitsWall(w));
            return {
              ...w,
              frameWidths: resizeFrameWidths(w.frameWidths, relaid.unitTypes.length),
              unitTypes: relaid.unitTypes,
              unitWidths: relaid.unitWidths,
              unitLocked: relaid.unitTypes.map(() => false),
            };
          }
          // Something is still pinned: the count stays, pins keep their width,
          // doors take 36in and the other panels share what is left. It used to
          // leave every other number where it was, so a 60/8 wall whose 60 went
          // to a door read 36/8, 44in of a 68in wall (user, 2026-11-09).
          return {
            ...w,
            unitTypes: newTypes,
            unitLocked: locked,
            unitWidths: shareScreenWidths(unitSpaceIn(w), newTypes, locked, w.unitWidths),
          };
        }),
      },
    }));

  /**
   * A screen wall's frame at one gap. Same rule as setWallFrameWidth, with
   * the screen room's own one: a DOOR keeps its fixed 36in leaf. The unit
   * COUNT does not move on a frame edit -- the rep is typing into a box whose
   * position depends on it, so re-counting would move the box under his
   * finger. Pinned widths stay; every other panel shares what is left.
   */
  const setScreenFrameWidth = (
    wallId: "A" | "B" | "C",
    gapIndex: number,
    value: string,
  ) =>
    setState((prev) => ({
      ...prev,
      screenRoom: {
        ...prev.screenRoom,
        walls: prev.screenRoom.walls.map((w) => {
          if (w.id !== wallId) return w;
          const n = w.unitWidths.length;
          const frameWidths = Array.from({ length: n + 1 }, (_, i) => w.frameWidths?.[i] ?? "");
          frameWidths[gapIndex] = value;
          const framed = { ...w, frameWidths };
          const space = unitSpaceIn(framed);
          const locked = Array.from({ length: n }, (_, i) => !!w.unitLocked?.[i]);
          const fixed = (i: number) => locked[i] || isScreenDoorUnit(w.unitTypes[i]);
          const width = (i: number) =>
            isScreenDoorUnit(w.unitTypes[i]) && !locked[i] ? DOOR_UNIT_IN : parseFloat(w.unitWidths[i]) || 0;
          const taken = w.unitWidths.reduce((s, _, i) => (fixed(i) ? s + width(i) : s), 0);
          const free = w.unitWidths.filter((_, i) => !fixed(i)).length;
          const share = free > 0 && space - taken > 0 ? String(Math.round(((space - taken) / free) * 10) / 10) : null;
          return {
            ...framed,
            unitWidths: w.unitWidths.map((uw, i) =>
              fixed(i) ? String(width(i)) : (share ?? uw),
            ),
          };
        }),
      },
    }));

  const setScreenKneewall = (update: {
    enabled?: boolean;
    heightIn?: string;
  }) =>
    setState((prev) => ({
      ...prev,
      screenRoom: {
        ...prev.screenRoom,
        kneewall: {
          ...prev.screenRoom.kneewall,
          ...update,
          walls: update.enabled === undefined
            ? prev.screenRoom.kneewall.walls
            : update.enabled
              ? prev.screenRoom.kneewall.walls?.length
                ? prev.screenRoom.kneewall.walls
                : prev.screenRoom.walls.map((w) => w.id)
              : [],
        },
      },
    }));

  const setScreenChairrail = (update: {
    enabled?: boolean;
    heightIn?: string;
  }) =>
    setState((prev) => ({
      ...prev,
      screenRoom: {
        ...prev.screenRoom,
        chairrail: {
          ...prev.screenRoom.chairrail,
          ...update,
          walls:
            update.enabled === undefined
              ? prev.screenRoom.chairrail.walls
              : update.enabled
                ? prev.screenRoom.chairrail.walls.length
                  ? prev.screenRoom.chairrail.walls
                  : prev.screenRoom.walls.map((w) => w.id)
                : [],
        },
      },
    }));

  /** Toggle a rail on ONE wall. Rails are per-wall, never per-unit. */
  const setScreenRailWall = (
    rail: "handrail" | "chairrail" | "kneewall",
    wallId: string,
    on: boolean,
  ) =>
    setState((prev) => {
      const cur = prev.screenRoom[rail].walls ?? prev.screenRoom.walls.map((w) => w.id);
      const walls = on
        ? cur.includes(wallId)
          ? cur
          : [...cur, wallId]
        : cur.filter((id) => id !== wallId);
      return {
        ...prev,
        screenRoom: {
          ...prev.screenRoom,
          [rail]: { ...prev.screenRoom[rail], walls },
        },
      };
    });

  const setScreenHandrail = (enabled: boolean) =>
    setState((prev) => ({
      ...prev,
      screenRoom: {
        ...prev.screenRoom,
        handrail: {
          enabled,
          walls: enabled
            ? prev.screenRoom.handrail.walls.length
              ? prev.screenRoom.handrail.walls
              : prev.screenRoom.walls.map((w) => w.id)
            : [],
        },
        // Handrail trumps chairrail — disable chairrail when handrail is turned on
        chairrail: enabled
          ? { ...prev.screenRoom.chairrail, enabled: false }
          : prev.screenRoom.chairrail,
      },
    }));

  // Transom is picked ONCE for the whole screen room (height included).
  // Never on a 7 ft room (screenTransomAllowed): the builder hides the box.
  const setScreenTransom = (enabled: boolean) =>
    setState((prev) =>
      enabled && !screenTransomAllowed(prev.screenRoom.walls)
        ? prev
        : {
            ...prev,
            screenRoom: {
              ...prev.screenRoom,
              // The rep's own choice: nothing held any more.
              transom: { ...prev.screenRoom.transom, enabled, held: false },
            },
          },
    );

  const setScreenGableRail = (on: boolean) =>
    setState((prev) => ({
      ...prev,
      screenRoom: { ...prev.screenRoom, gableRail: on },
    }));

  const setScreenTransomHeight = (value: string) =>
    setState((prev) => ({
      ...prev,
      screenRoom: {
        ...prev.screenRoom,
        transom: { ...prev.screenRoom.transom, heightIn: value },
      },
    }));

  // Screen-room wing/gable. Unlike the glass-room setter this one used to skip
  // wallAddOns entirely, so a SOLID wing on a screen room was configured, drawn
  // and quoted at $0 — it never reached pricing or the summary (user 2026-08-15).
  // The material is one choice for the whole room, so every wall's add-on is
  // re-synced, not just the edited one.
  const setScreenGableGlass = (
    wallId: "A" | "B" | "C",
    config: GableGlassConfig | null,
    allOptions: Option[],
  ) =>
    setState((prev) => {
      const walls = prev.screenRoom.walls.map((w) => {
        if (w.id === wallId)
          return evenScreenWall({
            ...w,
            // A screen room's gable is the same shape as a glass one, so it
            // needs the same even-pane rule -- see gablePaneCount.
            gableGlass: config
              ? { ...config, count: gablePaneCount(config.count, wallId) }
              : null,
          });
        // The wing MATERIAL is one choice for the whole room — pick solid on
        // A and C follows. Pane count stays per-wall (it tracks that wall's
        // own unit count). Walls with no wing config are left alone, so
        // initialising one wall can never invent a wing on another.
        if (!w.gableGlass || !config) return w;
        return {
          ...w,
          gableGlass: {
            ...w.gableGlass,
            glassType: config.glassType,
            solidStyle: config.solidStyle,
          },
        };
      });

      const wallAddOns = { ...prev.wallAddOns };
      walls.forEach((w) => {
        // priceGlass=false: a screen room's non-solid wing is screen mesh, which
        // has no catalog line — only solid wing panels are charged.
        wallAddOns[w.id] = applyGableAddOn(
          w.id,
          w.gableGlass,
          wallAddOns[w.id] || {},
          allOptions,
          false,
        );
      });

      return {
        ...prev,
        screenRoom: { ...prev.screenRoom, walls },
        wallAddOns,
      };
    });

  // Structure-wide solid style, shared across every solid section of the feature.
  const setSolidStyle = (
    feature: "transom" | "kneewall" | "wing",
    style: SolidMaterial,
  ) =>
    setState((prev) => ({
      ...prev,
      solidStyles: { ...prev.solidStyles, [feature]: style },
    }));

  const setSidingMatch = (sidingMatch: SidingMatch | null) =>
    setState((prev) => ({ ...prev, sidingMatch }));

  const setSolidPanelMaterial = (
    wallId: "A" | "B" | "C",
    material: SolidMaterial,
  ) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) =>
        w.id === wallId ? { ...w, solidPanelMaterial: material } : w,
      ),
    }));

  const setScreenKneewallSolidStyle = (solidStyle: SolidMaterial) =>
    setState((prev) => ({
      ...prev,
      screenRoom: {
        ...prev.screenRoom,
        kneewall: { ...prev.screenRoom.kneewall, solidStyle },
      },
    }));

  // ─── Line items ────────────────────────────────────────────────────────────

  const toggleLineItem = (optionId: string) => {
    setState((prev) => {
      const next = { ...prev.lineItems };
      const dims = { ...prev.lineItemDims };
      if (next[optionId] !== undefined) {
        delete next[optionId];
        delete dims[optionId]; // unchecking clears the typed dimensions too
      } else next[optionId] = "";
      return { ...prev, lineItems: next, lineItemDims: dims };
    });
  };

  // Store the raw sub-inputs AND the quantity they compute to, in one update —
  // two setters would make the row re-render between them and fight the input.
  const setLineItemDims = (
    optionId: string,
    dims: string[],
    quantity: string,
  ) =>
    setState((prev) => ({
      ...prev,
      lineItems: { ...prev.lineItems, [optionId]: quantity },
      lineItemDims: { ...prev.lineItemDims, [optionId]: dims },
    }));

  const getLineItemDims = (key: string): string[] =>
    state.lineItemDims[key] || [];

  // Store raw dims for a scope whose QUANTITY lives somewhere other than
  // `lineItems` (roof add-ons, per-wall add-ons). The caller still writes the
  // quantity through its own setter; this only remembers what was typed.
  const setDimsOnly = (key: string, dims: string[]) =>
    setState((prev) => ({
      ...prev,
      lineItemDims: { ...prev.lineItemDims, [key]: dims },
    }));

  const setLineItemQuantity = (optionId: string, quantity: string) =>
    setState((prev) => ({
      ...prev,
      lineItems: { ...prev.lineItems, [optionId]: nonNegative(quantity) },
    }));

  const setDeck = (
    patch: Partial<
      Pick<ConfigureState, "deckElevationIn" | "latticeMaterial" | "skirtingDir">
    >,
  ) => setState((prev) => ({ ...prev, ...patch }));

  const isLineItemChecked = (optionId: string) =>
    state.lineItems[optionId] !== undefined;

  const getLineItemQuantity = (optionId: string) =>
    state.lineItems[optionId] || "";

  // ─── Wall setters ──────────────────────────────────────────────────────────

  const setWallType = (option: Option, allOptions: Option[] = []) =>
    setState((prev) => {
      // Gable/wing glass GRADE follows the base wall type, so switching the wall
      // type after configuring a gable has to re-grade it AND re-price it —
      // otherwise a G1 room keeps quoting the cheaper single-pane gable option.
      const grade = gableGlassTypeForWallType(option.name);
      const walls = prev.walls.map((w) =>
        w.gableGlass && w.gableGlass.glassType !== "solid"
          ? { ...w, gableGlass: { ...w.gableGlass, glassType: grade } }
          : w,
      );
      const wallAddOns = { ...prev.wallAddOns };
      if (allOptions.length) {
        walls.forEach((w) => {
          if (!w.gableGlass) return;
          wallAddOns[w.id] = applyGableAddOn(
            w.id,
            w.gableGlass,
            wallAddOns[w.id] || {},
            allOptions,
          );
        });
      }

      return {
        ...prev,
        wallType: option,
        walls,
        wallAddOns,
        // Remember this choice for the current product line so it's restored on
        // switching back to this line later.
        wallTypeByLine: prev.selectedProductLine
          ? { ...prev.wallTypeByLine, [prev.selectedProductLine.id]: option }
          : prev.wallTypeByLine,
        // Reset frame color when switching to a wall type that sells none.
        // Otherwise keep the colour already chosen, but ONLY if the new type
        // actually offers it — switching a bronze 4" room to the all-season 6",
        // which is tan-only, used to keep "bronze" and draw the room in a frame
        // colour that is not for sale. Falls back to the first colour offered,
        // so the canvas shows the real frame instead of staying white.
        wallColor: (() => {
          const offered = frameColorsFor(option.name);
          if (!offered.length) return null;
          const keep = prev.wallColor as FrameColor | null;
          return keep && offered.includes(keep) ? keep : offered[0];
        })(),
      };
    });

  // Global default transom height (inches) — applies to all units unless overridden
  const setDefaultTransomHeight = (value: string) =>
    setState((prev) => ({ ...prev, defaultTransomHeightIn: value }));

  // Global default kneewall height (inches) — applies to all units unless overridden
  const setDefaultKneewallHeight = (value: string) =>
    setState((prev) => ({ ...prev, defaultKneewallHeightIn: value }));

  // Per-unit transom height override ("" = use global default)
  const setUnitTransomHeight = (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    value: string,
  ) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        const newHeights = [...w.unitTransomHeights];
        newHeights[unitIndex] = value;
        return { ...w, unitTransomHeights: newHeights };
      }),
    }));

  // Per-unit kneewall height override ("" = use global default)
  const setUnitKneewallHeight = (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    value: string,
  ) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        const newHeights = [...w.unitKneewallHeights];
        newHeights[unitIndex] = value;
        return { ...w, unitKneewallHeights: newHeights };
      }),
    }));

  const setSplitTransom = (wallId: "A" | "B" | "C", value: boolean) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) =>
        w.id === wallId ? { ...w, splitTransom: value } : w,
      ),
    }));

  const setSplitKneewall = (wallId: "A" | "B" | "C", value: boolean) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) =>
        w.id === wallId ? { ...w, splitKneewall: value } : w,
      ),
    }));

  // Per-unit door style — also syncs storm/french door add-on quantities
  /**
   * Flip which way ONE unit's operable panel slides.
   *
   * A toggle rather than a picker: there are exactly two answers, and the rep
   * is doing this at a kitchen table with a customer watching. It takes no
   * catalog and changes no width, so unlike the door style it cannot restructure
   * the wall -- which is why it does not go near relayoutGlassWidths.
   */
  /** Flip a hinged door's hardware side (and with it the hinge side). */
  const toggleUnitHandleSide = (wallId: "A" | "B" | "C", unitIndex: number) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        const sides = Array.from(
          { length: w.units },
          (_, i) => w.unitHandleSides?.[i] ?? DEFAULT_HANDLE_SIDE,
        );
        sides[unitIndex] = sides[unitIndex] === "left" ? "right" : "left";
        return { ...w, unitHandleSides: sides };
      }),
    }));

  const toggleUnitSlideDir = (wallId: "A" | "B" | "C", unitIndex: number) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        const dirs = Array.from(
          { length: w.units },
          (_, i) => w.unitSlideDirs?.[i] ?? DEFAULT_SLIDE_DIR,
        );
        dirs[unitIndex] = dirs[unitIndex] === "left" ? "right" : "left";
        return { ...w, unitSlideDirs: dirs };
      }),
    }));

  /** Swap two units on a wall: the configurator's drag-to-swap. */
  const swapUnits = (wallId: "A" | "B" | "C", a: number, b: number) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => (w.id === wallId ? swapWallUnits(w, a, b) : w)),
    }));

  const setUnitDoorStyle = (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    style: DoorStyle,
    allOptions: Option[],
  ) =>
    setState((prev) => {
      const updatedWalls = prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        const newStyles = [...w.unitDoorStyles];
        newStyles[unitIndex] = style;
        // entry/storm take the fixed 36in leaf; switching to or from one changes
        // this unit's width, so the rest of the wall re-shares what is left.
        const withStyle = { ...w, unitDoorStyles: newStyles };
        return { ...withStyle, ...relayoutGlassWidths(withStyle, w) };
      });

      const wallAddOns = { ...prev.wallAddOns };
      const updatedWall = updatedWalls.find((w) => w.id === wallId);
      if (updatedWall) {
        wallAddOns[wallId] = syncDoorStyleAddOns(
          updatedWall,
          { ...(wallAddOns[wallId] || {}) },
          allOptions,
        );
      }

      return { ...prev, walls: updatedWalls, wallAddOns };
    });

  // Set gable/wing glass config AND sync wallAddOns with the correct option quantity
  const setGableGlass = (
    wallId: "A" | "B" | "C",
    config: GableGlassConfig | null,
    allOptions: Option[],
  ) => {
    setState((prev) => {
      // Glass grade is not the caller's to choose — force it to whatever the
      // base wall type implies (callers pass a placeholder "uninsulated").
      const resolved: GableGlassConfig | null = config
        ? {
            ...config,
            count: gablePaneCount(config.count, wallId),
            glassType:
              config.glassType === "solid"
                ? "solid"
                : gableGlassTypeForWallType(prev.wallType?.name),
          }
        : null;

      const updatedWalls = prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        const next = { ...w, gableGlass: resolved };
        return evenUnitsWall(next) && next.units % 2 ? withUnits(next, next.units + 1) : next;
      });

      const wallAddOns = { ...prev.wallAddOns };
      wallAddOns[wallId] = applyGableAddOn(
        wallId,
        resolved,
        wallAddOns[wallId] || {},
        allOptions,
      );
      return { ...prev, walls: updatedWalls, wallAddOns };
    });
  };

  const setWallUnits = (wallId: "A" | "B" | "C", units: number) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => (w.id === wallId ? withUnits(w, units) : w)),
    }));

  // The gable wall steps 2 at a time: an odd count moves on in the direction
  // the rep pressed (user, 2026-10-17), floored at 2.
  const withUnits = (w: WallSelection, units: number): WallSelection => {
        let clamped = Math.max(1, Math.min(12, units));
        if (evenUnitsWall(w) && clamped % 2)
          clamped = clamped > w.units ? Math.min(12, clamped + 1) : Math.max(2, clamped - 1);
        const frameWidths = resizeFrameWidths(w.frameWidths, clamped);
        const frameKeep = resizeFrameKeep(w.frameKeep, clamped);
        const totalIn = unitSpaceIn({ ...w, units: clamped, frameWidths });
        const evenWidth =
          totalIn > 0 ? String(Math.round((totalIn / clamped) * 10) / 10) : "";
        // Keep locked widths, redistribute remaining among unlocked
        const oldLocked =
          w.unitLocked.length === w.unitWidths.length
            ? w.unitLocked
            : Array(clamped).fill(false);
        const newWidths = Array.from({ length: clamped }, (_, i) => {
          if (i < w.unitWidths.length && oldLocked[i]) return w.unitWidths[i];
          return evenWidth;
        });
        // ONE unit has nothing to share with, so a pin on it is meaningless:
        // it is the whole of what the frames leave, and it is stored that
        // way so nothing downstream can read a leftover pinned width.
        const newLocked = Array.from({ length: clamped }, (_, i) =>
          clamped > 1 && i < oldLocked.length ? oldLocked[i] : false,
        );
        if (clamped === 1 && totalIn > 0) newWidths[0] = String(Math.round(totalIn * 10) / 10);
        const newPanelTypes = Array.from(
          { length: clamped },
          (_, i) => w.panelTypes[i] ?? "fixed_glass",
        );
        const newMaterials = Array.from(
          { length: clamped },
          (_, i) =>
            w.unitMaterials[i] ?? {
              transom: "glass" as const,
              kneewall: "glass" as const,
            },
        );
        const newTransomHeights = Array.from(
          { length: clamped },
          (_, i) => w.unitTransomHeights[i] ?? "",
        );
        const newKneewallHeights = Array.from(
          { length: clamped },
          (_, i) => w.unitKneewallHeights[i] ?? "",
        );
        const newDoorStyles = Array.from(
          { length: clamped },
          (_, i) => w.unitDoorStyles[i] ?? "sliding",
        );
        const newSlideDirs = Array.from(
          { length: clamped },
          (_, i) => w.unitSlideDirs?.[i] ?? DEFAULT_SLIDE_DIR,
        );
        const newGable = w.gableGlass
          ? { ...w.gableGlass, count: gablePaneCount(clamped, w.id) }
          : null;
        const relaid = relayoutGlassWidths({
          ...w,
          units: clamped,
          frameWidths,
          unitWidths: newWidths,
          unitLocked: newLocked,
          panelTypes: newPanelTypes,
          unitDoorStyles: newDoorStyles,
        });
        return {
          ...w,
          units: clamped,
          frameWidths,
          frameKeep,
          unitWidths: relaid.unitWidths,
          unitLocked: relaid.unitLocked,
          panelTypes: newPanelTypes,
          unitMaterials: newMaterials,
          unitTransomHeights: newTransomHeights,
          unitKneewallHeights: newKneewallHeights,
          unitDoorStyles: newDoorStyles,
          unitSlideDirs: newSlideDirs,
          gableGlass: newGable,
        };
  };

  const setWallUnitWidth = (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    /** A typed width, or NULL for "hand this unit back to the share". */
    value: string | null,
  ) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        const newWidths = [...w.unitWidths];
        const newLocked = [
          ...(w.unitLocked.length === w.unitWidths.length
            ? w.unitLocked
            : Array(w.units).fill(false)),
        ];
        // NULL MEANS AUTO -- the lock button, and nothing a keyboard can
        // produce. "" was tried first and it is the wrong sentinel for a
        // reason worth keeping: "" is ALSO what the box holds halfway
        // through a delete. Backspacing to empty unlocked the unit, the
        // share instantly refilled the box with a number, and the next
        // backspace pinned it again -- so the field could not be cleared
        // and the lock flickered on every keypress (user, 2026-09-21: "it
        // only lets me get down to one digit then switches between locked
        // and unlocked"). An empty box is now just an empty box: still
        // pinned, still the rep's, waiting for the rest of the number.
        const auto = value === null;
        newWidths[unitIndex] = value ?? "";
        newLocked[unitIndex] = !auto;
        const totalIn = unitSpaceIn(w);
        const even = evenUnlockedWidth(totalIn, newWidths, newLocked);
        if (even !== null)
          newLocked.forEach((l, i) => {
            if (!l) newWidths[i] = even;
          });
        else if (auto && totalIn > 0)
          // The locks already spend the whole wall, so there is no share to
          // give -- but the box the rep just released must not be left blank.
          // The even split of the whole wall is what a wall-width edit lands
          // on in the same situation.
          newWidths[unitIndex] = String(
            Math.round((totalIn / w.units) * 10) / 10,
          );
        // An entry/storm door keeps its 36in leaf while the rep types
        // elsewhere; it used to take a share like any other unit.
        return { ...w, ...relayoutGlassWidths({ ...w, unitWidths: newWidths, unitLocked: newLocked }) };
      }),
    }));

  /**
   * The frame at ONE gap: 0 is the left end, `units` the right end, the rest
   * between units. A typed frame is pinned by being typed (there is no "auto"
   * frame, only zero), and the unlocked units re-share what is left -- the
   * same share a unit-width edit uses, so the two cannot disagree.
   */
  const setWallFrameWidth = (
    wallId: "A" | "B" | "C",
    gapIndex: number,
    value: string,
  ) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        const frameWidths = Array.from(
          { length: w.units + 1 },
          (_, i) => w.frameWidths?.[i] ?? "",
        );
        frameWidths[gapIndex] = value;
        const framed = { ...w, frameWidths };
        const locked =
          w.units > 1 && w.unitLocked.length === w.units
            ? w.unitLocked
            : Array(w.units).fill(false);
        const widths = Array.from({ length: w.units }, (_, i) => w.unitWidths[i] ?? "");
        const even = evenUnlockedWidth(unitSpaceIn(framed), widths, locked);
        const unitWidths =
          even === null ? widths : widths.map((uw, i) => (locked[i] ? uw : even));
        // Fixed-width doors keep their 36in leaf; relayout only acts when
        // the wall has one, and shares the rest of the unit space.
        return {
          ...framed,
          ...relayoutGlassWidths({ ...framed, unitWidths, unitLocked: locked }),
        };
      }),
    }));

  /** Flip one gap between a FRAME and a KEEP object (frameKeep). The width
   *  box keeps its number either way; only what it means changes. */
  const toggleWallFrameKeep = (wallId: "A" | "B" | "C", gapIndex: number) =>
    setState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        const frameKeep = keepGapsOf(w);
        frameKeep[gapIndex] = !frameKeep[gapIndex];
        return { ...w, frameKeep };
      }),
    }));

  const setWallPanelType = (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    panelTypeId: string,
    allOptions: Option[],
    featureOptionKeywords: Record<string, string>,
    panelTypeDefs: Array<{ id: string; addOnFeatures: string[] }>,
  ) => {
    setState((prev) => {
      const updatedWalls = prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        // A 7 ft wall takes no transom (NO_TRANSOM_MAX_IN); the picker hides them.
        const picked = transomAllowed(w.heightIn)
          ? panelTypeId
          : (WITHOUT_TRANSOM[panelTypeId] ?? panelTypeId);
        const newPanelTypes = w.panelTypes.map((pt, i) =>
          i === unitIndex ? picked : pt,
        );
        const withType = { ...w, panelTypes: newPanelTypes };
        return { ...withType, ...relayoutGlassWidths(withType, w) };
      });

      const updatedWall = updatedWalls.find((w) => w.id === wallId);
      const activeFeatures = new Set<string>();
      updatedWall?.panelTypes.forEach((ptId) => {
        const def = panelTypeDefs.find((p) => p.id === ptId);
        def?.addOnFeatures.forEach((f) => activeFeatures.add(f));
      });

      const wallAddOns = { ...prev.wallAddOns };
      const wallOptions = { ...(wallAddOns[wallId] || {}) };
      const wFt = inToCeilFt(updatedWall?.widthIn || "");
      const hFt = inToCeilFt(updatedWall?.heightIn || "");
      const wallSqft = String(wFt * hFt);

      Object.entries(featureOptionKeywords).forEach(([feature, keyword]) => {
        const option = allOptions.find(
          (o) =>
            o.category === "wall_type" &&
            o.name.toLowerCase().includes(keyword.toLowerCase()),
        );
        if (!option) return;
        const isGlassFeature = feature === "transom" || feature === "kneewall";
        // Only apply the glass upcharge when a unit that has this feature is
        // actually set to glass. Gating on isGlassFeature alone re-added the
        // upcharge on every panel-type change, pricing a solid kneewall/transom
        // as glass (mirrors the anyGlass check in setUnitMaterial).
        const anyGlass =
          isGlassFeature &&
          !!updatedWall?.panelTypes.some((ptId, i) => {
            const def = PANEL_TYPE_FEATURE_MAP[ptId];
            if (!def?.includes(feature)) return false;
            return updatedWall.unitMaterials[i]?.[feature] === "glass";
          });
        const isActive = wallOptions[option.id] !== undefined;
        const shouldBeActive = activeFeatures.has(feature) && anyGlass;
        if (shouldBeActive && !isActive) wallOptions[option.id] = wallSqft;
        else if (!shouldBeActive && isActive) delete wallOptions[option.id];
      });

      // Sync storm/french door counts — panel type may have changed away from a door
      const syncedOptions = updatedWall
        ? syncDoorStyleAddOns(updatedWall, wallOptions, allOptions)
        : wallOptions;

      wallAddOns[wallId] = syncedOptions;
      return { ...prev, walls: updatedWalls, wallAddOns };
    });
  };

  const setUnitMaterial = (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    feature: "transom" | "kneewall",
    material: "glass" | "solid",
    allOptions: Option[],
  ) => {
    setState((prev) => {
      const updatedWalls = prev.walls.map((w) => {
        if (w.id !== wallId) return w;
        const newMaterials = w.unitMaterials.map((m, i) =>
          i === unitIndex ? { ...m, [feature]: material } : m,
        );
        return { ...w, unitMaterials: newMaterials };
      });

      const updatedWall = updatedWalls.find((w) => w.id === wallId);
      const wFt = inToCeilFt(updatedWall?.widthIn || "");
      const hFt = inToCeilFt(updatedWall?.heightIn || "");
      const wallSqft = String(wFt * hFt);

      const anyGlass = updatedWall?.panelTypes.some((ptId, i) => {
        const def = PANEL_TYPE_FEATURE_MAP[ptId];
        if (!def?.includes(feature)) return false;
        return updatedWall.unitMaterials[i]?.[feature] === "glass";
      });

      const keyword =
        feature === "transom" ? "Transom Glass" : "Kneewall Glass";
      const option = allOptions.find(
        (o) =>
          o.category === "wall_type" &&
          o.name.toLowerCase().includes(keyword.toLowerCase()),
      );

      const wallAddOns = { ...prev.wallAddOns };
      const wallOptions = { ...(wallAddOns[wallId] || {}) };
      if (option) {
        if (anyGlass) wallOptions[option.id] = wallSqft;
        else delete wallOptions[option.id];
      }

      wallAddOns[wallId] = wallOptions;
      return { ...prev, walls: updatedWalls, wallAddOns };
    });
  };

  const toggleWallAddOn = (wallId: string, optionId: string) => {
    setState((prev) => {
      const wallAddOns = { ...prev.wallAddOns };
      const wallOptions = { ...(wallAddOns[wallId] || {}) };
      const dims = { ...prev.lineItemDims };
      if (wallOptions[optionId] !== undefined) {
        delete wallOptions[optionId];
        delete dims[`wall:${wallId}:${optionId}`]; // unchecking clears the dims
      } else wallOptions[optionId] = "";
      wallAddOns[wallId] = wallOptions;
      return { ...prev, wallAddOns, lineItemDims: dims };
    });
  };

  const setWallAddOnQuantity = (
    wallId: string,
    optionId: string,
    quantity: string,
  ) => {
    setState((prev) => {
      const wallAddOns = { ...prev.wallAddOns };
      const wallOptions = { ...(wallAddOns[wallId] || {}) };
      wallOptions[optionId] = nonNegative(quantity);
      wallAddOns[wallId] = wallOptions;
      return { ...prev, wallAddOns };
    });
  };

  // ─── Roof ──────────────────────────────────────────────────────────────────

  const setRoofType = (option: Option) =>
    setState((prev) => ({ ...prev, roofType: option }));

  const setRoofColorNote = (note: string) =>
    setState((prev) => ({ ...prev, roofColorNote: note }));

  const toggleRoofAddOn = (optionId: string) => {
    setState((prev) => {
      const next = { ...prev.roofAddOns };
      if (next[optionId] !== undefined) delete next[optionId];
      else next[optionId] = "";
      return { ...prev, roofAddOns: next };
    });
  };

  const setRoofAddOnQuantity = (optionId: string, quantity: string) =>
    setState((prev) => ({
      ...prev,
      roofAddOns: { ...prev.roofAddOns, [optionId]: nonNegative(quantity) },
    }));

  // ─── Customer ──────────────────────────────────────────────────────────────

  const setCustomerName = (name: string) =>
    setState((prev) => ({ ...prev, customerName: name }));
  const setCustomerEmail = (email: string) =>
    setState((prev) => ({ ...prev, customerEmail: email }));
  const setCustomerPhone = (phone: string) =>
    setState((prev) => ({ ...prev, customerPhone: phone }));
  const setNotes = (notes: string) => setState((prev) => ({ ...prev, notes }));

  // ─── Pricing ───────────────────────────────────────────────────────────────

  // The roof-cost formula, as a single source of truth for the UI (Step 6's
  // live subtotal and Step 9's summary line both called their own inline copy
  // of this before). calculateTotal/buildPriceBreakdown keep their own
  // internal computation of the same formula, unchanged.
  const getRoofCost = (): number => {
    if (!state.roofType) return 0;
    if (state.roofStyle === "roof_only") {
      const { sqft } = roofOnlyBilled(state);
      return state.roofType.unit_price * sqft;
    }
    return state.roofType.unit_price * walledRoofBilled(state).sqft;
  };

  // The walls the CURRENT room type actually uses. Screen rooms keep their own
  // wall array; everything else uses state.walls. Anything that prices or lists
  // per-wall data must go through this or screen rooms silently price nothing.
  const activeWalls = (): { id: string; widthIn: string; heightIn: string }[] =>
    isScreenRoomLine(state) ? state.screenRoom.walls : state.walls;

  /**
   * Underbuild wall up-charge — AUTOMATIC for under-existing 4"/6" rooms (it used
   * to be a hand-checked line in Wall → Additional Options, which meant it was
   * routinely missed). Quantity is wall AREA: the sum over every designed wall of
   * width x height in feet, each dimension rounded up the usual way (a 7'2" wall
   * counts as 8). Returns null when it doesn't apply so callers can skip the line.
   */
  const getUnderbuildCharge = (
    allOptions: Option[],
  ): { option: Option; qty: number; amount: number } | null => {
    if (!underbuildApplies(state)) return null;
    const option = allOptions.find((o) =>
      o.name.includes("Underbuild Wall Up Charge"),
    );
    if (!option) return null;
    const qty = underbuildSqFt(activeWalls());
    if (qty <= 0) return null;
    return { option, qty, amount: option.unit_price * qty };
  };

  /**
   * Bead Board / Soffit / Vinyl Siding — AUTOMATIC from the clad solid sections
   * (sidingSqFt). It used to be hand-checked with a typed sq ft, which is the
   * same trap the underbuild charge above was in: routinely missed, and typed
   * from the same dimensions the config already holds. Hidden from Wall →
   * additional options (VISUALLY_HANDLED_KEYWORDS) so it can't be double-added,
   * and any entry an older draft stored there is skipped when pricing.
   */
  const getSidingCharge = (
    allOptions: Option[],
  ): { option: Option; qty: number; amount: number } | null => {
    const option = allOptions.find((o) => o.name.includes("Bead Board"));
    if (!option) return null;
    const qty = sidingSqFt(state);
    if (qty <= 0) return null;
    return { option, qty, amount: option.unit_price * qty };
  };

  const calculateTotal = (allOptions: Option[]): number => {
    let total = 0;
    const getOption = (id: string) => allOptions.find((o) => o.id === id);
    const isScreenRoom = isScreenRoomLine(state);

    if (state.wallType) {
      if (isScreenRoom) {
        // Screen room — use screenRoom.walls
        state.screenRoom.walls.forEach((wall) => {
          const wFt = inToCeilFt(wall.widthIn);
          const hFt = inToCeilFt(wall.heightIn);
          total += state.wallType!.unit_price * wFt * hFt;
        });
        // Handrail — priced by total lin ft of all walls
        if (state.screenRoom.handrail.enabled) {
          const handrailOpt = allOptions.find((o) =>
            o.name.toLowerCase().includes("screen room aluminum handrails"),
          );
          if (handrailOpt) {
            const totalLinFt = handrailLinFt(state.screenRoom);
            total += handrailOpt.unit_price * totalLinFt;
          }
        }
        // Extra doors: first is free, each additional priced, and a storm
        // door replaces its additional-door charge (screenDoorCharges).
        const sd = screenDoorCharges(state.screenRoom.walls);
        if (sd.additional > 0) {
          const doorOpt = allOptions.find((o) =>
            o.name.toLowerCase().includes("additional screen door"),
          );
          if (doorOpt) total += doorOpt.unit_price * sd.additional;
        }
        if (sd.storms > 0) {
          const stormOpt = allOptions.find((o) => o.name.toLowerCase().includes("storm door"));
          if (stormOpt) total += stormOpt.unit_price * sd.storms;
        }
      } else {
        // Sunroom
        state.walls.forEach((wall) => {
          const wFt = inToCeilFt(billedWallWidthIn(wall));
          const hFt = inToCeilFt(wall.heightIn);
          total += state.wallType!.unit_price * wFt * hFt;
        });
      }
    }

    // Solid wings / solid gable on a patio cover. Priced off the SAME option and
    // the same counts as a walled room's (gableLineFor), because it is the same
    // panel. Outside the roofType branch on purpose: the panels exist whether or
    // not a roof type has been picked yet.
    const roPanels = roofOnlySolidPanels(state);
    if (roPanels > 0) {
      const solidOpt = allOptions.find((o) => o.name.includes("Solid Wing Panel"));
      if (solidOpt) total += solidOpt.unit_price * roPanels;
    }

    if (state.roofType) {
      if (state.roofStyle === "roof_only") {
        const { sqft } = roofOnlyBilled(state);
        if (sqft > 0) total += state.roofType.unit_price * sqft;
      } else {
        // +2 ft width overhang, +1 ft span overhang
        total += state.roofType.unit_price * walledRoofBilled(state).sqft;
      }
    }

    const deckAuto = deckAutoLines(state, allOptions);
    deckAuto.forEach((l) => (total += l.amount));
    const deckAutoIds = new Set(deckAuto.map((l) => l.option.id));

    Object.entries(state.lineItems).forEach(([optionId, qty]) => {
      const option = getOption(optionId);
      if (!option || deckAutoIds.has(optionId)) return;
      total += option.unit_price * (parseFloat(qty) || 0);
    });

    // Gable/wing is DERIVED from each wall's gableGlass, never read from
    // wallAddOns - see gableLineFor. Stored copies (stale, in every pre-fix
    // draft) are skipped so they can't double-count or undercount.
    const gableWalls = isScreenRoom ? state.screenRoom.walls : state.walls;

    // Per-wall add-ons: ONE derivation, shared with buildPriceBreakdown, so the
    // total and the list the customer reads cannot disagree about them.
    wallAddOnLines(state, allOptions).forEach((line) => {
      total += line.amount;
    });

    gableWalls.forEach((wall) => {
      const line = gableLineFor(
        wall.id,
        wall.gableGlass,
        allOptions,
        !isScreenRoom,
      );
      if (line) total += line.option.unit_price * line.qty;
    });

    Object.entries(state.roofAddOns).forEach(([optionId, qty]) => {
      const option = getOption(optionId);
      if (!option) return;
      total += option.unit_price * (parseFloat(qty) || 0);
    });

    const piers = roofOnlyPierLine(state, allOptions);
    if (piers) total += piers.amount;

    const underbuild = getUnderbuildCharge(allOptions);
    if (underbuild) total += underbuild.amount;

    const siding = getSidingCharge(allOptions);
    if (siding) total += siding.amount;

    return total;
  };

  // Every priced line WITH the step it was chosen on. buildPriceBreakdown
  // sorts and strips it; stepTotals sums it, so the step rail's figures are
  // the quote's own lines and always add up to the total.
  const pricedLines = (allOptions: Option[]) => {
    // Every line carries the configurator STEP it was chosen on, and the list
    // is sorted by it on the way out (user, 2026-09-30): demo, concrete, deck,
    // walls, roof, electrical, misc -- the order the rep built it in, so the
    // summary, the quote and the PDF read like the appointment did. The sort
    // is stable, so lines within a step keep the order they were added in.
    const items: Array<{
      step: number;
      name: string;
      amount: number;
      detail: string;
      /** The app added it; the summary says so. */
      auto?: boolean;
    }> = [];
    const stepOfCategory = (c: string) =>
      ({ demo: 2, concrete: 3, deck: 4, deck_options: 4, electrical: 7 })[c] ??
      8;
    const getOption = (id: string) => allOptions.find((o) => o.id === id);
    const isScreenRoom = isScreenRoomLine(state);

    if (state.wallType) {
      if (isScreenRoom) {
        state.screenRoom.walls.forEach((wall) => {
          const wFt = inToCeilFt(wall.widthIn);
          const hFt = inToCeilFt(wall.heightIn);
          const cost = state.wallType!.unit_price * wFt * hFt;
          if (cost > 0)
            items.push({
          step: 5,
              name: `Wall ${wall.id} — ${state.wallType!.name}`,
              amount: cost,
              detail: `${wall.widthIn}″ × ${wall.heightIn}″ → ${wFt} × ${hFt} ft (${wFt * hFt} sq ft)`,
            });
        });
        if (state.screenRoom.handrail.enabled) {
          const handrailOpt = allOptions.find((o) =>
            o.name.toLowerCase().includes("screen room aluminum handrails"),
          );
          if (handrailOpt) {
            const totalLinFt = handrailLinFt(state.screenRoom);
            const cost = handrailOpt.unit_price * totalLinFt;
            if (cost > 0)
              items.push({
          step: 5,
                auto: true,
                name: handrailOpt.name,
                amount: cost,
                detail: `${totalLinFt} lin ft`,
              });
          }
        }
        const sd = screenDoorCharges(state.screenRoom.walls);
        if (sd.storms > 0) {
          const stormOpt = allOptions.find((o) => o.name.toLowerCase().includes("storm door"));
          if (stormOpt)
            items.push({
              step: 5,
              auto: true,
              name: stormOpt.name,
              amount: stormOpt.unit_price * sd.storms,
              detail: `${sd.storms} storm door${sd.storms > 1 ? "s" : ""}`,
            });
        }
        if (sd.additional > 0) {
          const doorOpt = allOptions.find((o) =>
            o.name.toLowerCase().includes("additional screen door"),
          );
          if (doorOpt) {
            const extra = sd.additional;
            items.push({
          step: 5,
              auto: true,
              name: doorOpt.name,
              amount: doorOpt.unit_price * extra,
              detail: `${extra} additional door${extra > 1 ? "s" : ""}`,
            });
          }
        }
      } else {
        state.walls.forEach((wall) => {
          const billedIn = billedWallWidthIn(wall);
          const wFt = inToCeilFt(billedIn);
          const hFt = inToCeilFt(wall.heightIn);
          const cost = state.wallType!.unit_price * wFt * hFt;
          // With an EXISTING bay the line shows the sum it bills: the other
          // units added up, then rounded up (user, 2026-10-17). "144 x 113"
          // over a 10 ft bill reads as a mistake.
          const built = billedIn !== wall.widthIn ? builtUnitWidthsIn(wall) : [];
          const r = (n: number) => String(Math.round(n * 10) / 10);
          // KEEP gaps read as existing here: built around, not billed.
          const sized = [
            ...built.map((w, i) => ({ w, existing: wall.panelTypes[i] === "existing" })),
            ...(built.length ? [{ w: keepInOf(wall), existing: true }] : []),
          ];
          const widthText = built.length
            ? `${sized.filter((u) => !u.existing).map((u) => `${r(u.w)}″`).join(" + ")}${
                Math.abs((parseFloat(billedIn) || 0) - sized.filter((u) => !u.existing).reduce((t, u) => t + u.w, 0)) > 0.05
                  ? " + frames" : ""
              } = ${r(parseFloat(billedIn) || 0)}″ (${r(sized.filter((u) => u.existing).reduce((t, u) => t + u.w, 0))}″ existing not billed)`
            : `${wall.widthIn}″`;
          if (cost > 0)
            items.push({
          step: 5,
              name: `Wall ${wall.id} — ${state.wallType!.name}`,
              amount: cost,
              detail: `${widthText} × ${wall.heightIn}″ → ${wFt} × ${hFt} ft (${wFt * hFt} sq ft)`,
            });
        });
      }
    }

    const roPanels = roofOnlySolidPanels(state);
    if (roPanels > 0) {
      const solidOpt = allOptions.find((o) => o.name.includes("Solid Wing Panel"));
      if (solidOpt)
        items.push({
          step: 6,
          auto: true,
          name: solidOpt.name,
          amount: solidOpt.unit_price * roPanels,
          detail:
            state.roofOnlySubStyle === "gable"
              ? `Solid gable (${state.roofOnlySolidStyle}) — 2 pieces`
              : `Solid wing${roPanels > 1 ? "s" : ""} (${state.roofOnlySolidStyle}) — ${[
                  state.roofOnlyWingLeft && "left",
                  state.roofOnlyWingRight && "right",
                ]
                  .filter(Boolean)
                  .join(" + ")}`,
        });
    }

    if (state.roofType) {
      if (state.roofStyle === "roof_only") {
        const { w, d, sqft } = roofOnlyBilled(state);
        const cost = state.roofType.unit_price * sqft;
        if (cost > 0)
          items.push({
          step: 6,
            name: `Roof — ${state.roofType.name}`,
            amount: cost,
            // Both numbers, because the customer measured the first one and is
            // being charged for the second. Saying only "22 × 13 ft" over a
            // cover they know is 20 × 12 reads as a mistake.
            detail:
              `${inToCeilFt(state.roofOnlyWidthIn)} × ${inToCeilFt(state.roofOnlyDepthIn)} ft ` +
              `posts → billed ${w} × ${d} ft (${sqft} sq ft) at $${state.roofType.unit_price}/sq ft`,
          });
      } else {
        const { width, depth, w: effectiveW, d: effectiveD, sqft } =
          walledRoofBilled(state);
        const cost = state.roofType.unit_price * sqft;
        if (sqft > 0)
          items.push({
          step: 6,
            name: `Roof — ${state.roofType.name}`,
            amount: cost,
            detail: `(${width}+2) × (${depth}+1) ft = ${effectiveW} × ${effectiveD} ft (${sqft} sq ft incl. overhangs)`,
          });
      }
    }

    const piers = roofOnlyPierLine(state, allOptions);
    if (piers)
      items.push({
        step: 6,
        auto: true,
        name: piers.option.name,
        amount: piers.amount,
        detail: `${piers.qty} each (pier footing under every post)`,
      });

    const deckAuto = deckAutoLines(state, allOptions);
    const deckAutoIds = new Set(deckAuto.map((l) => l.option.id));

    Object.entries(state.lineItems).forEach(([optionId, qty]) => {
      const option = getOption(optionId);
      if (!option || deckAutoIds.has(optionId)) return;
      const quantity = parseFloat(qty) || 0;
      const cost = option.unit_price * quantity;
      if (cost > 0)
        items.push({
          step: stepOfCategory(option.category),
          name: option.name,
          amount: cost,
          detail: `${quantity} ${option.unit_type.replace(/_/g, " ")}`,
        });
    });

    deckAuto.forEach((l) =>
      items.push({ step: 4, auto: true, name: l.option.name, amount: l.amount, detail: l.detail }),
    );

    // Same derivation as calculateTotal - the two MUST agree, which is exactly
    // what a stored second copy of the pane count stopped doing.
    const breakdownGableWalls = isScreenRoom
      ? state.screenRoom.walls
      : state.walls;

    wallAddOnLines(state, allOptions).forEach((line) => {
      if (line.amount > 0)
        items.push({
          step: 5,
          auto: AUTO_WALL_ADD_ON.test(line.option.name),
          name: `Wall ${line.wallId} — ${line.option.name}`,
          amount: line.amount,
          detail: `${line.quantity} ${line.option.unit_type.replace(/_/g, " ")}`,
        });
    });

    breakdownGableWalls.forEach((wall) => {
      const line = gableLineFor(
        wall.id,
        wall.gableGlass,
        allOptions,
        !isScreenRoom,
      );
      if (!line) return;
      const cost = line.option.unit_price * line.qty;
      if (cost > 0)
        items.push({
          step: 5,
          auto: true,
          name: `Wall ${wall.id} - ${line.option.name}`,
          amount: cost,
          detail: `${line.qty} ${line.option.unit_type.replace(/_/g, " ")}`,
        });
    });

    Object.entries(state.roofAddOns).forEach(([optionId, qty]) => {
      const option = getOption(optionId);
      if (!option) return;
      const quantity = parseFloat(qty) || 0;
      const cost = option.unit_price * quantity;
      if (cost > 0)
        items.push({
          step: 6,
          name: option.name,
          amount: cost,
          detail: `${quantity} ${option.unit_type.replace(/_/g, " ")}`,
        });
    });

    const underbuild = getUnderbuildCharge(allOptions);
    if (underbuild)
      items.push({
          step: 5,
        auto: true,
        name: underbuild.option.name,
        amount: underbuild.amount,
        detail: `${underbuild.qty} sq ft (width x height of every wall, auto)`,
      });

    const siding = getSidingCharge(allOptions);
    if (siding)
      items.push({
          step: state.roofStyle === "roof_only" ? 6 : 5,
        auto: true,
        name: siding.option.name,
        amount: siding.amount,
        detail: `${siding.qty} sq ft (vinyl/hardieboard solid sections, auto)`,
      });

    return items;
  };

  const buildPriceBreakdown = (
    allOptions: Option[],
  ): Array<{ name: string; amount: number; detail: string; auto?: boolean }> =>
    pricedLines(allOptions)
      .sort((x, y) => x.step - y.step)
      .map(({ step: _step, ...line }) => line);

  const stepTotals = (allOptions: Option[]): Record<number, number> => {
    const out: Record<number, number> = {};
    for (const l of pricedLines(allOptions)) out[l.step] = (out[l.step] ?? 0) + l.amount;
    return out;
  };

  // ─── Validation ────────────────────────────────────────────────────────────

  /**
   * WHY generate/preview is blocked, in the order the rep would fix it. Empty
   * means ready.
   *
   * `canGenerate()` is derived from this rather than duplicating the rules —
   * a separate boolean would drift from the reasons the moment someone adds a
   * requirement to one and not the other, which is how the gable pane count
   * went wrong (see gableLineFor).
   *
   * Step numbers are in the strings on purpose: the rep is looking at a greyed
   * button on step 9 and needs to know where to go back to.
   */
  // EVERY MESSAGE IN HERE OPENS WITH `Step N:` OR `Photo:`, AND THAT PREFIX IS
  // NOW LOAD-BEARING: `blockerTarget` (below the hook) reads it back so the
  // summary screen can make each line a button that jumps to the field. A new
  // blocker written without one still renders, as plain text with no jump, and
  // tests/blockers.test.mjs fails on it.
  //
  // `forPreview` drops the engineering refusals (user, 2026-10-14: "still let
  // them do a live preview"). Both previews are free and show the design as
  // configured, and a rep locked out of even LOOKING over a rule he may not
  // know how to fix is the frustration this avoids. Missing fields still block
  // a preview: without them there is nothing to draw. Generate still refuses,
  // and so does the preview screen's own Generate button (configure hands it
  // the refusals as `engBlocked`).
  const generateBlockers = (
    wallCorners?: string | null,
    forPreview = false,
    // The catalog: "is a new deck ticked" is a question about option NAMES.
    allOptions: Option[] = [],
  ): string[] => {
    const out: string[] = [];
    // A patio cover has no walls, so it has no wall SYSTEM to choose — the
    // product line IS the wall system, and Step 1 hides that picker for this
    // style. So it is not required here either.
    const roofOnly = state.roofStyle === "roof_only";
    const needsProductLine = !roofOnly && !state.selectedProductLine;
    if (needsProductLine) out.push("Step 1: choose a product line");
    if (!state.roofStyle) out.push("Step 1: choose a roof style");
    if (needsProductLine || !state.roofStyle) return out;

    // WHAT ENGINEERING WILL NOT BUILD (user, 2026-09-21). The OVERRIDE flags
    // are filtered out here on purpose: they were given "with manual
    // override", so they are red on the field and nothing more. The rest each
    // name an alternative the rep can take in one tap, which is what makes
    // refusing them cheaper than a job that comes back after it is sold.
    if (!forPreview)
      for (const f of engineeringFlags(state))
        if (!f.override) out.push(`Step ${f.step}: ${f.message}`);

    // A room deck is DRAWN at this elevation, so it blocks a preview too; open
    // decking is priced only.
    if (
      !(parseFloat(state.deckElevationIn) > 0) &&
      (forPreview ? roomDeckOn : newDeckOn)(state, allOptions)
    )
      out.push("Step 4: enter the deck elevation");

    // EVERY wall needs dimensions, not just B. Checking only B let a 3-wall room
    // generate with A/C blank (their tabs were never opened), and a blank height
    // silently zeroed that wall's gable/wing flat base - see screenGableFlatIn.
    // Naming the wall and the missing field matters: a rep who never opened the
    // A tab has no way to guess that A is what is holding it up.
    const dimBlockers = (ws: { id: string; widthIn: string; heightIn: string }[]) => {
      if (ws.length === 0) return ["Step 5: add at least one wall"];
      const missing = ws
        .filter((w) => !w.widthIn || !w.heightIn)
        .map((w) => {
          const what =
            !w.widthIn && !w.heightIn
              ? "width and height"
              : !w.widthIn
                ? "a width"
                : "a height";
          return `wall ${w.id} needs ${what}`;
        });
      return missing.length ? [`Step 5: ${missing.join(", ")}`] : [];
    };

    /**
     * A unit that HAS a transom or kneewall must have a height for it, either
     * its own or the structure-wide default.
     *
     * Blank does not fail loudly - `scene.html` quietly substitutes a fraction
     * of the wall (transom 18%, kneewall 22%; see the tH/kH lines in
     * buildPanel), so the composite draws a plausible band that is not the band
     * the customer is buying, and the quote is built on it. A transom height
     * also SETS the gable/wing flat base, so a blank one silently zeroes that
     * too (see screenGableFlatIn). Guessed geometry that looks right is worse
     * than an empty field, so require it.
     *
     * Only units that actually carry the feature - a fixed_glass unit has
     * neither, and its height boxes are irrelevant.
     */
    const heightBlockers = (walls: WallSelection[]) => {
      const missing: Record<string, string[]> = { transom: [], kneewall: [] };
      walls.forEach((w) => {
        w.panelTypes.forEach((pt, i) => {
          const feats = PANEL_TYPE_FEATURE_MAP[pt] || [];
          const check = (
            feature: "transom" | "kneewall",
            perUnit: string[],
            fallback: string,
          ) => {
            if (!feats.includes(feature)) return;
            if (perUnit[i] || fallback) return;
            missing[feature].push(`wall ${w.id} unit ${i + 1}`);
          };
          check("transom", w.unitTransomHeights, state.defaultTransomHeightIn);
          check("kneewall", w.unitKneewallHeights, state.defaultKneewallHeightIn);
        });
      });
      return (["transom", "kneewall"] as const)
        .filter((f) => missing[f].length > 0)
        .map(
          (f) =>
            `Step 5: set a ${f} height - ${missing[f].join(", ")} (or one default for all)`,
        );
    };

    // A 3-wall room's two side walls may be DIFFERENT lengths (user,
    // 2026-09-15). A house is never square and a rep should be able to type
    // what they measured. This used to be refused, because the DRAWN footprint
    // is one rectangle and wall C at its own length runs past the front wall
    // and reads as the walls being detached. The renderer now normalizes both
    // sides to the DEEPER one on every 3-wall payload (server.js, the ABC arm
    // of the auto-fit rescale), so the box always closes and there is nothing
    // left to refuse. The size columns follow the same rule — see sizeFields()
    // in generate.tsx and dimensions_of() in checkpoints.py.

    // The capture and the wall count are two records of ONE fact, and only one
    // of them can be wrong. A _5pt (2-wall) capture under a 3-wall config makes
    // `_parse_capture` report three_wall=False, so the renderer draws the B/C
    // pair while the quote charges for A, B and C: session fce21e3d billed wall
    // A at $18,576 plus its transom and kneewall for a wall the customer never
    // sees. The reverse is the documented aliasing bug, where two wall slots
    // resolve to one spec and a wall is drawn twice.
    // Roof-only is exempt: it is ALWAYS captured with the 6-point set and has
    // no walls of its own. No capture yet is not blocked here — the photo step
    // is what supplies one, and dimBlockers already covers an empty config.
    if (state.roofStyle !== "roof_only") {
      const captured = captureWallCount(wallCorners);
      const configured = isScreenRoomLine(state)
        ? state.screenRoom.walls.length
        : state.walls.length;
      if (captured !== null && configured > 0 && captured !== configured)
        out.push(
          `Photo: the photo was plotted for ${captured} wall${captured === 1 ? "" : "s"} but this design has ${configured} — re-plot the photo, or change the wall count to match`,
        );
    }

    // Branch order mirrors the old canGenerate() exactly. Screen rooms are
    // checked FIRST and need no roof type at any roof style; roof-only needs no
    // walls; under-existing builds beneath the roof that is already there.
    if (isScreenRoomLine(state)) {
      if (!state.wallType) out.push("Step 5: choose a screen system");
      // Screen rooms carry ONE structure-wide transom/kneewall/chairrail rather
      // than per-unit ones, so turning a rail on without a height is the same
      // guessed-geometry problem in a single field. Handrail has no height.
      const sr = state.screenRoom;
      if (sr.transom.enabled && !sr.transom.heightIn)
        out.push("Step 5: transom is on but has no height");
      if (sr.kneewall.enabled && !sr.kneewall.heightIn)
        out.push("Step 5: kneewall is on but has no height");
      if (sr.chairrail.enabled && !sr.chairrail.heightIn)
        out.push("Step 5: chairrail is on but has no height");
      return [...out, ...dimBlockers(sr.walls)];
    }
    if (state.roofStyle === "roof_only") {
      if (!state.roofType) out.push("Step 6: choose a roof type");
      if (!state.roofOnlySubStyle)
        out.push("Step 6: choose a roof shape (gable or studio)");
      // A roof-only has no walls, so these ARE its geometry — nothing else in
      // the payload can stand in for them. Blank ones used to render a
      // hardcoded 18x10ft roof at a guessed height, which looks like a real
      // answer and is not one. Same reasoning as the transom/kneewall heights.
      const missing = (
        [
          [state.roofOnlyWidthIn, "a post width"],
          [state.roofOnlyDepthIn, "a post projection"],
          [state.roofOnlyWallHeightIn, "a wall height"],
          [state.mountHeight, "a mount height"],
        ] as const
      )
        .filter(([v]) => !v)
        .map(([, label]) => label);
      if (missing.length)
        out.push(`Step 6: the roof needs ${missing.join(", ")}`);
      return out;
    }
    if (state.roofStyle === "under_existing") {
      if (!state.wallType) out.push("Step 5: choose a wall type");
      return [
        ...out,
        ...dimBlockers(state.walls),
        ...heightBlockers(state.walls),
      ];
    }
    if (!state.roofType) out.push("Step 6: choose a roof type");
    if (!state.wallType) out.push("Step 5: choose a wall type");
    return [
      ...out,
      ...dimBlockers(state.walls),
      ...heightBlockers(state.walls),
    ];
  };

  const canGenerate = (wallCorners?: string | null, allOptions: Option[] = []): boolean =>
    generateBlockers(wallCorners, false, allOptions).length === 0;
  const canPreview = (wallCorners?: string | null, allOptions: Option[] = []): boolean =>
    generateBlockers(wallCorners, true, allOptions).length === 0;

  // ─── Build generate params ─────────────────────────────────────────────────

  const buildGenerateParams = (
    photoUri: string,
    box_x1: string,
    box_y1: string,
    box_x2: string,
    box_y2: string,
    // The catalog, for the same reason calculateTotal takes it: state.lineItems
    // is keyed by option ID, so "is the gutter on this quote" cannot be answered
    // without it. Defaults to empty so an old call site still type-checks — it
    // just draws no gutter.
    allOptions: Option[] = [],
  ) => {
    const selectedOptions: string[] = [];
    if (state.wallType) selectedOptions.push(state.wallType.id);
    if (state.roofType) selectedOptions.push(state.roofType.id);

    const isScreenRoom = isScreenRoomLine(state);

    // The SAME add-ons the quote charges for (wallAddOnLines) — so a screen
    // room's prompt cannot describe a glass transom, a glass kneewall or a
    // Cambridge door parked on the glass builder from before the line was
    // switched. `selectedOptions` is a render-key field, so the picture and the
    // price now go stale together or not at all.
    const activeAddOns = isScreenRoom ? {} : state.wallAddOns;

    const wallOptionsByWall: Record<string, string[]> = {};
    Object.entries(activeAddOns).forEach(([wallId, options]) => {
      wallOptionsByWall[wallId] = Object.keys(options);
      Object.keys(options).forEach((optionId) =>
        selectedOptions.push(optionId),
      );
    });

    Object.keys(state.roofAddOns).forEach((id) => selectedOptions.push(id));
    const uniqueOptions = [...new Set(selectedOptions)];

    // TWO sets of dimensions on purpose:
    //   widthIn/heightIn — EXACT entered inches. GEOMETRY (renderer + PnP camera
    //     solve) uses these. Ceiling them inflated the drawn box by up to 11" per
    //     dimension and manufactured the very "configured dims don't match the
    //     photo" mismatch the footprint auto-fit exists to correct.
    //   widthFt/heightFt — CEILED feet. Pricing rule + the human-readable prompt
    //     description ("10ft wide"); never used for geometry.
    // Also resolve per-unit heights with global defaults.
    // KEEP gaps leave as existing units (keepGapsToUnits).
    // The siding colour rides on every wall, so it reaches the renderer, the
    // prompt and the render key with no new field anywhere. Only with the
    // flag on. Not keyed to the photo: the photo's string is a local image on
    // capture and a bucket url after a reopen, and a retake is the same house.
    const sm = state.sidingMatch;
    const sidingHex =
      process.env.EXPO_PUBLIC_SIDING_MATCH === "1" && sm ? sm.hex : null;
    // The deck rides on every wall the same way (and in roofOnlyOpts).
    const deck = deckForBackend(state, allOptions);
    const foundation = deck ? null : foundationOf(state, allOptions);
    const under = {
      ...(deck ? { deck } : {}),
      ...(foundation ? { foundation } : {}),
    };
    const wallDataForBackend = state.walls.map((wall) => keepGapsToUnits({
      ...(sidingHex ? { sidingHex } : {}),
      ...under,
      id: wall.id,
      widthIn: wall.widthIn,
      heightIn: wall.heightIn,
      widthFt: String(inToCeilFt(wall.widthIn)),
      heightFt: String(inToCeilFt(wall.heightIn)),
      units: wall.units,
      panelTypes: wall.panelTypes,
      // Stamp the structure-wide solid styles onto every unit so the renderer /
      // prompt (which read per-unit) get one consistent style per feature.
      unitMaterials: wall.unitMaterials.map((m) => ({
        ...m,
        transomSolidStyle: state.solidStyles.transom,
        kneewallSolidStyle: state.solidStyles.kneewall,
      })),
      unitDoorStyles: wall.unitDoorStyles,
      // The SIDE, resolved here, because the renderer must not own a second
      // copy of the travel -> side inversion. A wall saved before this existed
      // has no array at all, so every unit falls to the default and draws what
      // it always drew.
      unitSlideSides: Array.from({ length: wall.units }, (_, i) =>
        operableSideFor(wall.unitSlideDirs?.[i] ?? DEFAULT_SLIDE_DIR),
      ),
      // Hinged doors: the HARDWARE side as the customer sees it from outside.
      unitHandleSides: Array.from({ length: wall.units }, (_, i) =>
        wall.unitHandleSides?.[i] ?? DEFAULT_HANDLE_SIDE,
      ),
      // Per-unit width overrides — absolute inches, normalized to sum to the exact
      // wall width so the renderer lays units out without a gap/overflow (mirrors
      // the screen-room path). Omitted before, so the 3D composite ignored every
      // width override the 2D visualizer showed.
      // Units are normalized onto the space the FRAMES leave, so units plus
      // frames add up to the wall exactly as the 2D drawing shows them.
      // builtUnitWidthsIn is the same number the engineering check judges.
      unitWidths:
        wall.unitWidths.length === wall.units || wall.units === 1
          ? builtUnitWidthsIn(wall).map((w) => String(Math.round(w * 10) / 10))
          : [],
      // [left end, between..., right end] inches. Sent only when one is
      // typed: an all-zero wall sends nothing and renders exactly as before.
      frameWidths: frameWidthsOf(wall).some((f) => f > 0)
        ? frameWidthsOf(wall)
        : undefined,
      unitTransomHeights: wall.unitTransomHeights.map(
        (h) => h || state.defaultTransomHeightIn,
      ),
      unitKneewallHeights: wall.unitKneewallHeights.map(
        (h) => h || state.defaultKneewallHeightIn,
      ),
      splitTransom: wall.splitTransom,
      splitKneewall: wall.splitKneewall,
      gableGlass: wall.gableGlass
        ? { ...wall.gableGlass, solidStyle: state.solidStyles.wing }
        : null,
      // Only the wall that CARRIES the gable/wing (B on gable roofs, A/C on studio)
      // gets the pentagon flat base, and it grows DOWN to the TRANSOM LINE: the flat
      // height = the configured transom height, so the flat's base lands at the same
      // height as the transom sill on the straight walls → one continuous header
      // around the corner. Both the transom and this flat are scaled by the same PnP
      // fit factor in the renderer, so they stay locked together as it resizes.
      gableFlatIn: (() => {
        const carries =
          (wall.id === "B" && state.roofStyle === "gable") ||
          (wall.id !== "B" && state.roofStyle === "studio");
        if (!carries || !wall.gableGlass) return 0;
        // Match the transom line used on the STRAIGHT walls. The wing wall usually
        // has no transom of its own, so search the whole structure for the transom
        // actually rendered (per-unit override || global default) and take the
        // deepest one — that's the header the wing base must land on.
        const transoms = state.walls.flatMap((w) =>
          w.unitTransomHeights.map(
            (h) => parseFloat(h || state.defaultTransomHeightIn) || 0,
          ),
        );
        const transomIn = transoms.length ? Math.max(...transoms) : 0;
        return Math.round(transomIn);
      })(),
    }, keepGapsOf(wall), frameWidthsOf(wall), builtUnitWidthsIn(wall)));

    // Screen rooms (2_inch) configure into state.screenRoom, NOT state.walls —
    // state.walls exists (setNumberOfWalls builds it) but stays dimensionless, so
    // sending it made the backend see widthFt "0" and silently substitute an
    // 18×10×8 default box of GLASS panels. Project the screen config onto the same
    // wallData shape instead, so parseConfig / getPnPDims / build_wall_description
    // all keep working and the renderer solves against the real footprint.
    // Screen doors are always 7ft — any extra wall height above that becomes an
    // automatic transom over the door, independent of the wall's manual transom
    // toggle (which only covers the non-door screen units).
    const screenTransom = state.screenRoom.transom;
    const screenWallDataForBackend = state.screenRoom.walls.map((wall) => {
      // On the gable/wing wall the transom is eaten out of the top of the wall
      // and drawn as the flat base of the gable/wing shape, so the units below
      // are shorter and carry NO transom band of their own.
      const gableFlatIn = screenGableFlatIn(wall, state.roofStyle, screenTransom);
      const bandIn = gableFlatIn > 0 || !screenTransom?.enabled
        ? 0
        : parseFloat(screenTransom.heightIn) || 0;
      const unitAreaIn = (parseFloat(wall.heightIn) || 0) - gableFlatIn;
      const doorTransomIn = Math.max(0, unitAreaIn - DOOR_MAX_IN);
      const panelTypes = wall.unitTypes.map((t) => {
        // A storm door is a glass hinged door: the renderer's own "door" with
        // door_style "storm" (unitDoorStyles below), its transom screen.
        if (t === "storm") return doorTransomIn > 0 ? "door_t" : "door";
        if (t === "door") return doorTransomIn > 0 ? "screen_door_t" : "screen_door";
        return bandIn > 0 ? "screen_t" : "screen";
      });
      const units = panelTypes.length;

      // Unit widths are absolute inches and the renderer lays units out
      // left-to-right by their own widths, so they must sum to the wall width or
      // the last unit overhangs / leaves a gap. Target the EXACT wall width —
      // targeting the CEILED width stretched every unit to fill up to 11" of
      // width the wall doesn't actually have.
      // builtUnitWidthsIn: normalized onto the space the FRAMES leave, the
      // same rule as a glass wall.
      const unitWidths = wall.unitWidths.length
        ? builtUnitWidthsIn(wall).map((w) => String(Math.round(w * 10) / 10))
        : [];
      const frames = frameWidthsOf(wall);

      const kneewall = state.screenRoom.kneewall;
      return {
        ...(sidingHex ? { sidingHex } : {}),
        id: wall.id,
        ...under,
        // Exact inches for geometry, ceiled feet for pricing/prompt — see the
        // note on wallDataForBackend above.
        widthIn: wall.widthIn,
        heightIn: wall.heightIn,
        widthFt: String(inToCeilFt(wall.widthIn)),
        heightFt: String(inToCeilFt(wall.heightIn)),
        units,
        panelTypes,
        unitWidths,
        frameWidths: frames.some((f) => f > 0) ? frames : undefined,
        // One transom for the whole room, fanned out per unit — except doors,
        // which always get their own auto transom above the fixed 7ft door.
        unitTransomHeights: Array.from({ length: units }, (_, i) => {
          if (isScreenDoorUnit(wall.unitTypes[i])) {
            return doorTransomIn > 0 ? String(doorTransomIn) : "";
          }
          return bandIn > 0 ? String(bandIn) : "";
        }),
        // Height of the gable/wing shape's flat base (0 = plain triangle).
        gableFlatIn,
        unitKneewallHeights: Array.from({ length: units }, () => ""),
        unitMaterials: Array.from({ length: units }, () => ({
          transom: "screen" as const,
          kneewall: "screen" as const,
        })),
        unitDoorStyles: Array.from({ length: units }, (_, i) =>
          wall.unitTypes[i] === "storm" ? ("storm" as const) : ("screen" as const),
        ),
        splitTransom: false,
        splitKneewall: false,
        // Screen rooms store the wing solid style ON gableGlass.solidStyle (the
        // ScreenRoomBuilder solid picker writes it via onGableGlassChange), so pass
        // it through RAW. Do NOT override with state.solidStyles.wing like the glass
        // path — the screen UI never sets that, so it would clobber the user's real
        // vinyl/hardieboard pick back to "panel" (no lap courses in the composite).
        gableGlass: wall.gableGlass,
      };
    });

    // gableFlatIn has four independent ways to come out 0, and a 0 shows up in
    // the composite as a plain triangle instead of the right trapezoid — with no
    // clue which input was missing. Print the reason with the payload.
    if (isScreenRoom) {
      console.log(
        "[configure] wing flat base per wall:",
        state.screenRoom.walls
          .map((w) => {
            const flat = screenGableFlatIn(w, state.roofStyle, screenTransom);
            if (flat > 0) return `${w.id}=${flat}in`;
            const why = !screenTransom?.enabled
              ? "transom off"
              : !w.gableGlass
                ? "no wing config on this wall"
                : w.id === "B"
                  ? "wall B (gable wall — studio wings are A/C)"
                  : state.roofStyle !== "studio"
                    ? `roof is ${state.roofStyle}, not studio`
                    : "transom height blank";
            return `${w.id}=0 (${why})`;
          })
          .join("  "),
      );
    }

    // Structure-wide screen features. Kneewall / chairrail / handrail run across
    // every wall rather than per unit, so they can't ride in wallData.
    const screenOptions = {
      kneewall: state.screenRoom.kneewall,
      // chairrail/handrail carry `walls` (the ids they are on) so scene.html can
      // draw them per WALL. An older payload without it means "every wall", which
      // is how the renderer treats a missing list.
      chairrail: state.screenRoom.chairrail,
      handrail: state.screenRoom.handrail,
      // Only when OFF, so every design that never touched it keeps the same
      // screenOptions string (and the same render key) as before.
      ...(state.screenRoom.gableRail === false ? { gableRail: false } : {}),
    };

    // For roof_only, use the sub-style for LoRA selection
    const effectiveRoofStyle =
      state.roofStyle === "roof_only" ? "roof_only" : state.roofStyle;

    return {
      photoUri,
      box_x1,
      box_y1,
      box_x2,
      box_y2,
      productLineId: state.selectedProductLine?.id,
      // wallSystem drives the backend's product-line behavior (screen vs glass,
      // LoRA). It was previously omitted, so generate.tsx always sent "" — fixed.
      wallSystem: state.selectedProductLine?.wall_system ?? "",
      selectedOptions: JSON.stringify(uniqueOptions),
      wallData: JSON.stringify(
        isScreenRoom ? screenWallDataForBackend : wallDataForBackend,
      ),
      // Empty string for non-screen lines so the backend can treat it as absent.
      screenOptions: isScreenRoom ? JSON.stringify(screenOptions) : "",
      lineItems: JSON.stringify(state.lineItems),
      wallAddOns: JSON.stringify(activeAddOns),
      wallOptionsByWall: JSON.stringify(wallOptionsByWall),
      roofAddOns: JSON.stringify(state.roofAddOns),
      roofStyle: effectiveRoofStyle,
      roofOnlySubStyle: state.roofOnlySubStyle,
      // A roof-only job has NO walls (`walls: []`), so its footprint cannot come
      // from wallData the way every other style's does — it has to travel on its
      // own. Without these the renderer fell back to a hardcoded 18x10ft box.
      // Exact inches, like every other geometry input; the ceiled feet in the
      // breakdown are for pricing only.
      roofOnlyWidthIn: state.roofOnlyWidthIn,
      roofOnlyDepthIn: state.roofOnlyDepthIn,
      roofOnlyWallHeightIn: state.roofOnlyWallHeightIn,
      // Everything ELSE a patio cover needs drawn, as one JSON field rather
      // than seven flat ones. Seven would have to be added to
      // buildGenerateParams, generate.tsx, preview.tsx, GenerateRequest,
      // _render_payload, server.js and RENDER_KEY_FIELDS apiece; this is the
      // same trick wallData already uses, and it keeps the render key to one
      // entry that changes whenever any of them does.
      //
      // The post counts are RESOLVED here rather than in the renderer, so the
      // posts in the picture are the posts the footings were priced on and
      // there is no second implementation to drift. `postCount` keeps the
      // meaning the renderer has always read (a studio's front; a gable's
      // positions down each side, BOTH corners included), so a renderer that
      // predates `frontPosts` still draws the sides right; `frontPosts` is a
      // gable's count across the gable end.
      roofOnlyOpts: JSON.stringify({
        ...(() => {
          const p = roofOnlyPosts(state);
          return state.roofOnlySubStyle === "gable"
            ? { postCount: p.side + 1, frontPosts: p.front }
            : { postCount: p.front };
        })(),
        solidStyle: state.roofOnlySolidStyle,
        // A cover has no walls, so its matched siding rides here.
        ...(sidingHex ? { sidingHex } : {}),
        ...(deck ? { deck } : {}),
        wingLeft: state.roofOnlySubStyle === "studio" && state.roofOnlyWingLeft,
        wingRight:
          state.roofOnlySubStyle === "studio" && state.roofOnlyWingRight,
        gableSolid:
          state.roofOnlySubStyle === "gable" && state.roofOnlyGableSolid,
        // The finished ceiling follows the ROOF, not the frame (user,
        // 2026-09-02). The colour only exists in the roof option's NAME
        // ("Roof 6\" Tan Gable"), so read it here — the renderer never sees
        // the catalog. White when nothing is picked yet.
        ceiling: /\btan\b/i.test(state.roofType?.name ?? "") ? "tan" : "white",
        // Drawn only when it is on the quote. A gutter the customer has not
        // bought should not be in the picture they are shown.
        // BOTH maps. The gutter is a ROOF ADD-ON and this looked only in
        // lineItems, so a gutter the customer had actually bought was never
        // drawn. That is a DRAWING bug, not a pricing one, and it predates
        // the automatic-quantity work that was removed on 2026-09-20.
        gutter: [
          ...Object.entries(state.lineItems),
          ...Object.entries(state.roofAddOns),
        ].some(([id, qty]) => {
          const name = allOptions.find((o) => o.id === id)?.name ?? "";
          return (
            name.includes("Gutter and Downspout") && (parseFloat(qty) || 0) > 0
          );
        }),
      }),
      underExistingShape: state.underExistingShape,
      // Which two walls to render (AB → A+B, BC → B+C); all designed walls priced.
      wallCombo: state.wallCombo ?? "",
      // Stringified for the router; generate.tsx converts back to a bool.
      includeGableWings: String(state.includeGableWings),
      // Entered in INCHES; the API/renderer contract is FEET (server.js does
      // ×12). EXACT division — never ceil a geometry input.
      mountHeight: state.mountHeight
        ? String((parseFloat(state.mountHeight) || 0) / 12)
        : "",
      roofColorNote: state.roofColorNote,
      wallColor: state.wallColor,
      projectionDistance: state.projectionDistance,
      customerName: state.customerName,
      customerEmail: state.customerEmail,
      // NO customerPhone here. It has no column to be written to, and it
      // already reaches the row inside draft_state, which every path to
      // createSession carries. A field nothing reads is the kind that later
      // gets mistaken for load-bearing.
      notes: state.notes,
    };
  };

  // ─── Draft support ─────────────────────────────────────────────────────────

  const serializeForDraft = (): Record<string, unknown> => {
    // hydrateFromDraft spreads the row's _meta into state. It is not the
    // design (every save writes a fresh one), and carrying it made the Home
    // dialog's "changed since opened" true on every saved design reached
    // from another screen (user, 2026-10-28).
    const { _meta, ...rest } = JSON.parse(JSON.stringify(state));
    return rest;
  };

  const hydrateFromDraft = (
    savedState: Record<string, unknown>,
    // Needed to turn door styles back into priced add-ons below. Defaults to []
    // so a caller that has not loaded the catalog yet degrades to "leave the
    // stored copy alone" — syncDoorStyleAddOns finds no option and touches
    // nothing — rather than deleting every add-on on the row.
    allOptions: Option[] = [],
  ) => {
    try {
      const saved = savedState as Partial<ConfigureState>;
      setState((prev) => {
        const merged = {
          ...prev,
          ...saved,
          // Drafts saved before the transom moved to a single structure-wide
          // setting have no screenRoom.transom — keep the default rather than
          // hydrating it away as undefined.
          screenRoom: (() => {
            const sr = { ...prev.screenRoom, ...(saved.screenRoom ?? {}) };
            // A draft saved before the gable wall's units went even (3 under
            // 4 panes) re-lays on open, unless the rep pinned something.
            return { ...sr, walls: (sr.walls ?? []).map(evenScreenWall) };
          })(),
          // Drafts saved before shared solid styles existed have none — keep the
          // default rather than hydrating the whole object away as undefined.
          solidStyles: { ...prev.solidStyles, ...(saved.solidStyles ?? {}) },
          // Missing = saved before pier footings existed: OFF, so a stored
          // quote does not gain a line (and a new total) just by being opened.
          roofOnlyPierFootings: saved.roofOnlyPierFootings ?? false,
          ...legacyPostOverrides(saved as Record<string, unknown>),
        };
        // The single count it replaced; legacyPostOverrides has carried it over.
        delete (merged as Record<string, unknown>).roofOnlyPostCount;
        // ── Re-derive the door add-ons instead of trusting the stored copy ──
        //
        // syncDoorStyleAddOns only ran from setUnitDoorStyle and
        // setWallPanelType, so the counts were only ever correct for a door the
        // rep touched IN THIS SESSION. Reopening a saved design restored
        // whatever was in wallAddOns at save time and never looked again, so a
        // design drawn with an entry door simply never gained its $6,487 line
        // and the rep had to re-pick the style on every door to make the quote
        // move (user, 2026-09-13).
        //
        // Same rule the gable pane count already follows: a stored copy of a
        // DERIVED value is always either redundant or stale, and the 55-draft
        // scan that found $42,920 of undercharging is what that cost last time.
        // Re-deriving here is idempotent — an already-correct draft comes back
        // byte-identical — and it repairs storm and french counts too.
        //
        // A design saved at 7 ft with transoms (before NO_TRANSOM_MAX_IN)
        // opens without them: the same rule as typing the height. Idempotent
        // like the rest: a design with none comes back as it was.
        let addOns: Record<string, Record<string, string>> = {
          ...(merged.wallAddOns ?? {}),
        };
        const walls =
          merged.walls?.map((w) => {
            const settled = settleTransoms(w, addOns, allOptions);
            addOns = settled.addOns;
            return settled.wall;
          }) ?? merged.walls;
        const sr = merged.screenRoom;
        const settledTransom = sr && settleScreenTransom(sr.transom, sr.walls ?? []);
        const screenRoom =
          sr && settledTransom !== sr.transom ? { ...sr, transom: settledTransom! } : sr;
        for (const wall of walls ?? [])
          addOns[wall.id] = syncDoorStyleAddOns(
            wall,
            addOns[wall.id] ?? {},
            allOptions,
          );
        return {
          ...merged,
          walls,
          screenRoom,
          wallAddOns: addOns,
        };
      });
    } catch (e) {
      console.warn("hydrateFromDraft failed:", e);
    }
  };

  return {
    state,
    setProductLine,
    buildPriceBreakdown,
    stepTotals,
    getRoofCost,
    setRoofStyle,
    setRoofOnlySubStyle,
    setUnderExistingShape,
    setIncludeGableWings,
    setRoofOnlyWidthIn,
    setRoofOnlyDepthIn,
    setRoofOnlyWallHeightIn,
    setRoofOnlyFrontPosts,
    setRoofOnlySidePosts,
    setRoofOnlyPierFootings,
    setRoofOnlySolidStyle,
    setRoofOnlyWing,
    setRoofOnlyGableSolid,
    setNumberOfWalls,
    setWallCombo,
    setProjectionDistance,
    setMountHeight,
    setWallColor,
    toggleLineItem,
    setLineItemQuantity,
    setDeck,
    isLineItemChecked,
    getLineItemQuantity,
    setWallType,
    setWallDimension,
    setDefaultTransomHeight,
    setDefaultKneewallHeight,
    setUnitTransomHeight,
    setUnitKneewallHeight,
    setSplitTransom,
    setSplitKneewall,
    setGableGlass,
    setWallUnits,
    setWallPanelType,
    setUnitMaterial,
    setUnitDoorStyle,
    toggleUnitSlideDir,
    toggleUnitHandleSide,
    swapUnits,
    toggleWallAddOn,
    setWallAddOnQuantity,
    setRoofType,
    setRoofColorNote,
    toggleRoofAddOn,
    setRoofAddOnQuantity,
    setCustomerName,
    setCustomerEmail,
    setCustomerPhone,
    setNotes,
    setScreenWallDimension,
    setScreenUnitWidth,
    setScreenFrameWidth,
    setScreenUnitType,
    setScreenUnitCount,
    setScreenKneewall,
    setScreenChairrail,
    setScreenHandrail,
    setScreenRailWall,
    setScreenTransom,
    setScreenTransomHeight,
    setScreenGableRail,
    setScreenGableGlass,
    setSolidPanelMaterial,
    setSolidStyle,
    setSidingMatch,
    setScreenKneewallSolidStyle,
    calculateTotal,
    canGenerate,
    canPreview,
    generateBlockers,
    buildGenerateParams,
    serializeForDraft,
    hydrateFromDraft,
    setLineItemDims,
    getLineItemDims,
    setDimsOnly,
    setWallUnitWidth,
    setWallFrameWidth,
    toggleWallFrameKeep,
  };
}

// ─── WHERE A BLOCKER IS FIXED ───────────────────────────────────────────────

/**
 * The step (and the wall) a blocker names, read back out of its own message.
 *
 * Every string `generateBlockers` emits already opens with `Step N:` or
 * `Photo:` - that convention predates this and is what makes the list readable
 * at all ("Step 5: wall B needs a height", never "walls must be dimensioned").
 * Reading it back is what lets the summary screen make each line a BUTTON that
 * goes there, so a rep who cannot generate is ONE TAP from the field instead
 * of hunting nine steps for the one that is short a number (user, 2026-09-27).
 *
 * PARSING A DISPLAYED STRING IS NORMALLY THE WRONG MOVE, and two things are
 * what make it safe here rather than a second source of truth:
 *
 *   - an unrecognised message returns null and renders as plain text, exactly
 *     as it does today. This can fail to OFFER a jump; it can never send the
 *     rep somewhere wrong.
 *   - `tests/blockers.test.mjs` sweeps every message the rules can produce through
 *     this function and fails on a null, so a blocker written WITHOUT the
 *     prefix is caught here rather than shipping as a dead row.
 *
 * The structured alternative - returning objects from generateBlockers - was
 * not taken because `canGenerate` derives from its LENGTH and every caller
 * renders the strings, so the shape change reaches four files to buy what one
 * regex and one test already hold.
 *
 * THE WALL MATTERS AS MUCH AS THE STEP. Step 5 opens on whichever tab was last
 * used, so "wall C needs a height" landing on wall B is the same hunt one
 * screen smaller. A row naming several walls takes the FIRST: they are fixed
 * in order, and WallTabs already marks the others.
 */
export type BlockerTarget = {
  /** Re-plot the capture - the camera screen, which is not a step. */
  photo?: boolean;
  step?: number;
  wallId?: "A" | "B" | "C";
  /**
   * The nativeID of the field itself. Landing at the TOP of a step is not
   * enough: step 5 opens on the gable/wing chooser and the wall-type grid, and
   * on an iPad the transom box is a screen and a half below them. A rep
   * pressed "set a transom height", saw wall types, and read it as the button
   * going nowhere (2026-09-30). configure.tsx scrolls this into view.
   */
  anchor?: string;
};

/** Every field a blocker can point INTO, as the nativeID it carries. */
export const BLOCKER_ANCHORS = {
  panelHeights: "blocker-panel-heights",
  wallDims: "blocker-wall-dims",
  roofOnlyDims: "blocker-roof-only-dims",
  deckElevation: "blocker-deck-elevation",
} as const;

export const blockerTarget = (reason: string): BlockerTarget | null => {
  if (/^Photo:/.test(reason)) return { photo: true };
  const step = Number(/^Step (\d+):/.exec(reason)?.[1]);
  if (!step) return null;
  // "wall B" in the dimension rows, "Wall B is one sliding window ..." at the
  // start of an engineering message - hence the i.
  const wall = /\bwall ([ABC])\b/i.exec(reason)?.[1];
  const anchor =
    /set a (transom|kneewall) height|(transom|kneewall|chairrail) is on but/.test(reason)
      ? BLOCKER_ANCHORS.panelHeights
      : step === 5 && /needs (a width|a height|width and height)|^Step 5: Wall [ABC] at /.test(reason)
        ? BLOCKER_ANCHORS.wallDims
        : /the roof needs/.test(reason)
          ? BLOCKER_ANCHORS.roofOnlyDims
          : /deck elevation/.test(reason)
            ? BLOCKER_ANCHORS.deckElevation
            : undefined;
  return {
    step,
    ...(wall && { wallId: wall.toUpperCase() as "A" | "B" | "C" }),
    ...(anchor && { anchor }),
  };
};

// ─── ENGINEERING LIMITS ───────────────────────────────────────────────────────

/**
 * The sizes engineering will actually build (user, 2026-09-21).
 *
 * A rep can type any number into this configurator, and until now the only
 * thing between a wall nobody can manufacture and a signed contract was
 * whether he happened to remember the limit. What that costs is not a bad
 * render -- it is a sold job coming back from engineering, at a customer's
 * table, after a price has been agreed.
 *
 * TWO KINDS, and the split is the user's rather than a judgement call:
 *
 *   OVERRIDE  the mount height, and the wall-height MAXIMUM. Both were given
 *             "with manual override", so they go red on the field and stop
 *             nothing. Engineering signs these off often enough that refusing
 *             them would make the app wrong more often than the rep is.
 *   HARD      everything else. Each one has a NAMED alternative -- a narrower
 *             unit, a fixed pane, a storm door -- so refusing costs one tap
 *             rather than the appointment. They go into generateBlockers,
 *             which already greys out Generate and prints the reason, so this
 *             needs no second gate of its own.
 *
 * Inches, because that is what the state holds; the messages convert.
 */
export const ENGINEERING_LIMITS = {
  /** Ground to the peak or the wing top. Studio and gable, GLASS AND SCREEN. */
  mountHeightMaxIn: 156, // 13 ft
  /**
   * A, B or C on a NEW roof, by system. Under an existing roof there is no
   * maximum: the customer's own roof already sets it and the rep cannot
   * choose otherwise.
   */
  wallHeightMaxIn: { "4_inch": 102, "6_inch": 108 }, // 8 ft 6 in / 9 ft
  /** The floor on a new build. The same for both systems. */
  wallHeightMinNewIn: 84, // 7 ft
  /** Under an existing roof the head is lower, and the floor comes down with it. */
  wallHeightMinUnderIn: { "4_inch": 79, "6_inch": 82 }, // 6 ft 7 in / 6 ft 10 in
  /** A sliding WINDOW or a sliding DOOR. One limit, both. */
  slidingMaxIn: 96, // 8 ft
  /** Narrower than this and it has to be a fixed pane instead. */
  slidingWindowMinIn: 48, // 4 ft
  /** Narrower than this and it has to be a storm or entry door instead. */
  slidingDoorMinIn: 60, // 5 ft
} as const;

export type EngineeringFlag = {
  /** Which control goes red. */
  field: "mountHeight" | "wallHeight" | "wallWidth" | "unitWidth" | "frameWidth";
  wallId?: "A" | "B" | "C";
  unitIndex?: number;
  /** Which frame gap, for a frameWidth flag: 0 = left end, units = right end. */
  frameIndex?: number;
  /** The step it is on, so the blocker list can say where to go. */
  step: 1 | 5;
  /**
   * ONE string, shown under the field AND in the blocker list, so the two can
   * never say different things about the same number. It names the wall, the
   * measurement and the limit, because in the blocker list there is no field
   * beside it to supply any of that.
   */
  message: string;
  /** Engineering will sign this off, so it warns and never blocks. */
  override: boolean;
};

/**
 * Every limit the current design breaks. Pure, so the test drives it directly.
 *
 * SILENT ON A BLANK FIELD. An empty height is already a blocker of its own
 * ("wall B needs a height"), and calling it 0 ft would add a second, louder
 * complaint about a box the rep has simply not reached yet.
 *
 * A PATIO COVER IS OUT OF SCOPE, deliberately: no rule was given for one, and
 * inventing a mount-height ceiling for a structure with no walls would be
 * this file guessing. A SCREEN ROOM gets the mount height and nothing else,
 * for the same reason -- its own walls are governed by the 48in panel rule
 * unitCountFor already enforces.
 */
/** A frame over 3 ft, on a glass OR a screen wall. Hard: the user said flag. */
function pushFrameFlags(
  w: FramedWall & { id: "A" | "B" | "C"; frameKeep?: boolean[] },
  out: EngineeringFlag[],
): void {
  const n = unitCountOf(w);
  const keep = keepGapsOf(w);
  frameWidthsOf(w).forEach((f, gap) => {
    if (f <= FRAME_WIDTH_MAX_IN || keep[gap]) return;
    const where =
      gap === 0 ? "left end" : gap === n ? "right end" : `between units ${gap} and ${gap + 1}`;
    out.push({
      field: "frameWidth",
      wallId: w.id,
      frameIndex: gap,
      step: 5,
      override: false,
      message: `Wall ${w.id} frame at the ${where} is ${ftInLabel(f)}, over the ${ftInLabel(FRAME_WIDTH_MAX_IN)} maximum.`,
    });
  });
}

export function engineeringFlags(state: ConfigureState): EngineeringFlag[] {
  const L = ENGINEERING_LIMITS;
  const out: EngineeringFlag[] = [];
  const roof = state.roofStyle;
  const sys = state.selectedProductLine?.wall_system;
  if (!roof || roof === "roof_only" || !sys) return out;
  const newRoof = roof === "studio" || roof === "gable";

  const mount = parseFloat(state.mountHeight) || 0;
  if (newRoof && mount > L.mountHeightMaxIn)
    out.push({
      field: "mountHeight",
      step: 1,
      override: true,
      message: `Mount height ${ftInLabel(mount)} is over the ${ftInLabel(L.mountHeightMaxIn)} maximum. Override only with engineering's sign-off.`,
    });

  // A screen room's walls are the 2in system's own problem and no rule was
  // given for them -- except the frame maximum, which the user gave for both
  // (2026-10-08). Everything past here is a 4in or 6in glass room.
  if (sys === "2_inch") {
    for (const w of state.screenRoom?.walls ?? []) pushFrameFlags(w, out);
    return out;
  }

  const season = sys === "4_inch" ? "3-season" : "all-season";
  const build = newRoof ? "new build" : "room under an existing roof";
  const hMax = L.wallHeightMaxIn[sys];
  const hMin = newRoof ? L.wallHeightMinNewIn : L.wallHeightMinUnderIn[sys];

  for (const w of state.walls) {
    const h = parseFloat(w.heightIn) || 0;
    if (h > 0) {
      if (newRoof && h > hMax)
        out.push({
          field: "wallHeight",
          wallId: w.id,
          step: 5,
          override: true,
          message: `Wall ${w.id} at ${ftInLabel(h)} is over the ${ftInLabel(hMax)} maximum for a ${season} ${build}. Override only with engineering's sign-off.`,
        });
      else if (h < hMin)
        out.push({
          field: "wallHeight",
          wallId: w.id,
          step: 5,
          override: false,
          message: `Wall ${w.id} at ${ftInLabel(h)} is under the ${ftInLabel(hMin)} minimum for a ${season} ${build}.`,
        });
    }

    // The unit rules are about what SLIDES, so they go through unitSlides --
    // the predicate the slide-direction control and the renderer already
    // share. A second definition of "is this a slider" is the drift this
    // codebase keeps paying for, and here it would put a red box on a fixed
    // pane or miss a door the rep switched back to sliding.
    // Units share what the frames leave, so a typed frame can take a unit
    // back under the 8 ft maximum (user, 2026-10-08).
    pushFrameFlags(w, out);
    const built = builtUnitWidthsIn(w);
    w.panelTypes.forEach((pt, i) => {
      const style = w.unitDoorStyles[i] ?? "sliding";
      if (!unitSlides(pt, style)) return;
      // The BUILT width, never the stored one: a pinned value the app has
      // since re-laid (unit count, frames) is stale -- see builtUnitWidthsIn.
      const uw = built[i] ?? 0;
      if (uw <= 0) return;
      const isDoor = pt === "door" || pt === "door_t";
      const kind = isDoor ? "door" : "window";
      // ONE UNIT: the unit's width IS the wall's width -- the same number,
      // set by the same box (user, 2026-09-21: "when there's only one unit
      // ... you'd just have to look at the entire wall width"). The rule
      // always fired on a single-unit wall, because an unset unit width
      // falls back to the even share and an even share of one is the whole
      // wall. What it had nowhere to LAND was the red: the per-unit boxes
      // only appear above one unit, so the flag pointed at a control that
      // is not on screen and the rep met it at Generate, phrased about a
      // "unit 1" he could not see.
      const whole = w.units === 1;
      const subject = whole
        ? `Wall ${w.id} is one sliding ${kind} ${ftInLabel(uw)} wide`
        : `Wall ${w.id} unit ${i + 1} is a sliding ${kind} ${ftInLabel(uw)} wide`;
      const flag = (message: string) =>
        out.push({
          field: whole ? "wallWidth" : "unitWidth",
          wallId: w.id,
          unitIndex: whole ? undefined : i,
          step: 5,
          override: false,
          message,
        });
      if (uw > L.slidingMaxIn)
        flag(
          `${subject}, over the ${ftInLabel(L.slidingMaxIn)} maximum. ${whole ? "Add units, or narrow the wall." : "Add a unit, or narrow this one."}`,
        );
      else if (isDoor && uw < L.slidingDoorMinIn)
        flag(
          `${subject}, under the ${ftInLabel(L.slidingDoorMinIn)} minimum. Narrower than that, use a storm or entry door.`,
        );
      else if (!isDoor && uw < L.slidingWindowMinIn)
        flag(
          `${subject}, under the ${ftInLabel(L.slidingWindowMinIn)} minimum. Narrower than that, use a fixed pane of glass.`,
        );
    });
  }
  return out;
}

/** The one flag on a given control, for the red treatment. */
export function flagFor(
  flags: EngineeringFlag[],
  field: EngineeringFlag["field"],
  wallId?: string,
  unitIndex?: number,
): EngineeringFlag | undefined {
  return flags.find(
    (f) =>
      f.field === field &&
      (wallId === undefined || f.wallId === wallId) &&
      (unitIndex === undefined || f.unitIndex === unitIndex),
  );
}

// ─── Exported constants ───────────────────────────────────────────────────────

export const PANEL_TYPE_FEATURE_MAP: Record<string, string[]> = {
  fixed_glass: [],
  fixed_transom: ["transom"],
  fixed_kneewall: ["kneewall"],
  fixed_tk: ["transom", "kneewall"],
  oper_kneewall: ["kneewall"],
  oper_tk: ["transom", "kneewall"],
  door: ["door_single"],
  door_t: ["door_single", "transom"],
  solid_panel: ["solid"],
  // A kept stone column / chimney: nothing built, nothing billed.
  existing: [],
};
