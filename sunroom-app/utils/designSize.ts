import { ftInLabel } from "@/hooks/useConfigureState";

/**
 * THE BUILD'S ACTUAL SIZE, in inches, read off a saved design (user,
 * 2026-10-20: a room built 8 ft 4 in showed "9 ft"). The width_ft/depth_ft/
 * height_ft columns are CEILED feet because pricing bills whole feet; a size
 * shown to the rep or the customer is the real measurement.
 *
 * Same picks as checkpoints.dimensions_of() and generate.tsx's sizeFields(),
 * without the rounding: width and height off wall B, depth off the DEEPER of
 * A and C, a screen room from its own wall array, a patio cover from its own
 * three fields. Anything missing is null, and the caller falls back to the
 * stored column.
 */
export function actualSizeIn(ds: any): { width: number | null; depth: number | null; height: number | null } {
  const num = (v: unknown) => {
    const n = parseFloat(String(v ?? ""));
    return n > 0 ? n : null;
  };
  if (!ds || typeof ds !== "object") return { width: null, depth: null, height: null };
  const walls: any[] =
    ds.selectedProductLine?.wall_system === "2_inch" && Array.isArray(ds.screenRoom?.walls)
      ? ds.screenRoom.walls
      : Array.isArray(ds.walls)
        ? ds.walls
        : [];
  const front = walls.find((w) => w?.id === "B");
  const sides = walls.filter((w) => w?.id === "A" || w?.id === "C").map((w) => num(w.widthIn) ?? 0);
  const deepest = sides.length ? Math.max(...sides) : 0;
  return {
    width: front ? num(front.widthIn) : num(ds.roofOnlyWidthIn),
    depth: sides.length ? (deepest || null) : num(ds.roofOnlyDepthIn),
    height: front ? num(front.heightIn) : num(ds.roofOnlyWallHeightIn),
  };
}

/** "8 ft 4 in" from the design, else the stored whole feet, else null. */
export function sizeLabel(inches: number | null, storedFt?: number | null): string | null {
  if (inches) return ftInLabel(inches);
  return storedFt ? `${storedFt} ft` : null;
}
