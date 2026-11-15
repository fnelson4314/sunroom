type PricedDesign = { label: string; total_price?: number | null };

/** Read-only highlights; incomplete legacy snapshots never imply absent features. */
export function designHighlights(left: unknown, right: unknown): string[] {
  const object = (value: unknown): Record<string, any> | null =>
    value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : null;
  const a = object(left), b = object(right);
  if (!a || !b) return ["Configuration details are unavailable for one or both saved designs."];
  const lines: string[] = [];
  const names: Record<string, string> = {
    studio: "Studio", gable: "Gable", under_existing: "Under existing roof",
    roof_only: "Patio cover", white: "White", tan: "Tan", bronze: "Bronze",
    panel: "Panel", vinyl: "Vinyl", hardieboard: "Hardieboard",
  };
  const change = (label: string, first: unknown, second: unknown) => {
    if (first == null || second == null || first === "" || second === "" || first === second) return;
    lines.push(`${label}: ${names[String(first)] ?? first} → ${names[String(second)] ?? second}`);
  };
  const productName = (s: Record<string, any>) => {
    const product = object(s.selectedProductLine);
    return product?.product_name ?? product?.name;
  };
  change("Product", productName(a), productName(b));
  change("Roof", a.roofStyle, b.roofStyle);
  change("Frame color", a.wallColor, b.wallColor);
  const screen = (s: Record<string, any>) => object(s.selectedProductLine)?.wall_system === "2_inch";
  const walls = (s: Record<string, any>) => {
    const values = screen(s) ? object(s.screenRoom)?.walls : s.walls;
    return Array.isArray(values) ? values.map(object).filter((w): w is Record<string, any> => !!w) : [];
  };
  const aw = walls(a), bw = walls(b);
  for (const wall of aw) {
    const other = bw.find((w) => w.id === wall.id);
    if (!other) continue;
    const doors = (w: Record<string, any>, isScreen: boolean) => {
      const units = isScreen ? w.unitTypes : w.panelTypes;
      if (!Array.isArray(units)) return null;
      return units.filter((unit) => unit === "door" || (isScreen ? unit === "storm" : unit === "door_t")).length;
    };
    change(`Wall ${wall.id} door openings`, doors(wall, screen(a)), doors(other, screen(b)));
    for (const [key, label] of [["widthIn", "width"], ["heightIn", "height"]]) {
      const first = Number(wall[key]), second = Number(other[key]);
      if (first > 0 && second > 0) change(`Wall ${wall.id} ${label}`, `${first} in`, `${second} in`);
    }
  }
  if (a.roofStyle === "roof_only" && b.roofStyle === "roof_only") {
    change("Cover roof", a.roofOnlySubStyle, b.roofOnlySubStyle);
    for (const [key, label] of [["roofOnlyWidthIn", "Cover width"], ["roofOnlyDepthIn", "Cover depth"], ["roofOnlyWallHeightIn", "Post height"]]) {
      if (Number(a[key]) > 0 && Number(b[key]) > 0)
        change(label, `${Number(a[key])} in`, `${Number(b[key])} in`);
    }
  }
  if (screen(a) && screen(b)) {
    const transom = (s: Record<string, any>) => {
      const feature = object(object(s.screenRoom)?.transom);
      if (!feature || typeof feature.enabled !== "boolean") return null;
      return !feature.enabled ? "Off" : Number(feature.heightIn) > 0 ? `On · ${Number(feature.heightIn)} in high` : "On · height not recorded";
    };
    change("Transom screen", transom(a), transom(b));
    const kneewallMaterial = (s: Record<string, any>) => {
      const feature = object(object(s.screenRoom)?.kneewall);
      if (!feature?.enabled || (Array.isArray(feature.walls) && feature.walls.length === 0)) return null;
      return feature.solidStyle;
    };
    change("Kneewall material", kneewallMaterial(a), kneewallMaterial(b));
    for (const [key, label] of [["kneewall", "Kneewall"], ["handrail", "Handrail"], ["chairrail", "Chairrail"]]) {
      const describe = (s: Record<string, any>) => {
        const feature = object(object(s.screenRoom)?.[key]);
        if (!feature || typeof feature.enabled !== "boolean") return null;
        if (!feature.enabled) return "Off";
        const ids = Array.isArray(feature.walls) ? feature.walls : walls(s).map((w) => w.id);
        if (!ids.length) return "No walls selected";
        return `Walls ${[...ids].sort().join(", ")}${Number(feature.heightIn) > 0 ? ` · ${Number(feature.heightIn)} in high` : ""}`;
      };
      change(label, describe(a), describe(b));
    }
  }
  return lines.length ? lines : ["No differences found in the saved details covered by these highlights. Other options may differ."];
}

export function savedPrice(value: number | null | undefined): string {
  return value != null && Number.isFinite(value)
    ? "$" + value.toLocaleString("en-US", { maximumFractionDigits: 2 })
    : "Price unavailable";
}

export function comparisonPrice(left?: PricedDesign, right?: PricedDesign): string {
  const a = left?.total_price;
  const b = right?.total_price;
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b))
    return "A saved price is needed for both designs to compare costs.";
  const cents = Math.round(b * 100) - Math.round(a * 100);
  if (cents === 0) return "Both designs have the same saved price.";
  return `${right!.label} is ${savedPrice(Math.abs(cents) / 100)} ${cents > 0 ? "more" : "less"} than ${left!.label}.`;
}
