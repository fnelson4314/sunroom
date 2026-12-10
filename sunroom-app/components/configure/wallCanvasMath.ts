// Shared by WallBuilder's and ScreenRoomBuilder's live-scale canvas preview.
// Only the pure box-fitting algorithm lives here — each caller keeps its own
// tuned constants (max width/height, min width), so this extraction cannot
// change either system's rendered proportions, only where the formula lives.
//
// Fits a wall's TRUE aspect ratio inside a max box, shrinking width (never
// stretching height past its cap) once the height limit is hit — pinning
// width and only flexing height used to draw tall walls far wider than they
// are (see the WallBuilder/ScreenRoomBuilder comments this replaced).
/**
 * The KING POST under a gable peak, drawn wider than a plain divider. The
 * extra is kept EVEN and is taken half from each unit beside it, so the post
 * widens about its own centre and nothing after it moves. It used to be
 * `round(fw * 1.7)` added in the flow: every unit right of the peak slid 5px,
 * the gable mullions past the peak missed the dividers under them by 4.5px,
 * and the right-hand frame came out 5px thin (2026-10-15).
 */
export function kingPostPx(fw: number): { width: number; half: number } {
  const half = Math.round((fw * 1.7 - fw) / 2);
  return { width: fw + 2 * half, half };
}

/**
 * Whole-pixel unit widths that add up to EXACTLY `target`. Rounding each unit
 * on its own let the errors pile up across the row and land in the right-hand
 * frame, which came out 12, 13 or 16px against 14 on the left -- and a gable's
 * side, always the true width, then stepped in or out over it (2026-10-15).
 * Cumulative rounding keeps every unit within half a pixel of its true share
 * and puts nothing left over anywhere.
 */
export function fillPx(exact: number[], target: number, min: number): number[] {
  const sum = exact.reduce((a, b) => a + b, 0) || 1;
  const scale = target / sum;
  let acc = 0;
  let prev = 0;
  return exact.map((w) => {
    acc += w * scale;
    const r = Math.round(acc);
    const px = Math.max(min, r - prev);
    prev = r;
    return px;
  });
}

export function fitCanvasToBox(
  aspectRatio: number,
  maxWidth: number,
  maxHeight: number,
  minWidth: number,
): { width: number; height: number } {
  let width = maxWidth;
  let height = Math.round(maxWidth / aspectRatio);
  if (height > maxHeight) {
    height = maxHeight;
    width = Math.max(minWidth, Math.round(maxHeight * aspectRatio));
  }
  return { width, height };
}

// ─── Native gable clip (PolygonClip) ───────────────────────────────────────

type Pt = [number, number];

/** The sloped edges, each turned so the outline's inside is on its +v side. */
export function slopeEdges(px: Pt[]) {
  const n = px.length;
  const cx = px.reduce((s, p) => s + p[0], 0) / n;
  const cy = px.reduce((s, p) => s + p[1], 0) / n;
  const edges: { p0: Pt; u: Pt; v: Pt; angle: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = px[i];
    const b = px[(i + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    // Upright and level edges are the box's own.
    if (len < 1e-6 || Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6) continue;
    let u: Pt = [dx / len, dy / len];
    let v: Pt = [-u[1], u[0]];
    if (v[0] * (cx - a[0]) + v[1] * (cy - a[1]) < 0) {
      u = [-u[0], -u[1]];
      v = [-v[0], -v[1]];
    }
    edges.push({ p0: a, u, v, angle: Math.atan2(u[1], u[0]) });
  }
  return edges;
}

/**
 * Where each turned box goes. A box of side S turned by `angle` about its own
 * centre (React Native's transform origin) has its top-left corner at
 * p0 - u*S/2, so its top edge lies along the slope and it covers S/2 either
 * side of p0; its centre is p0 + v*S/2. The content inside is turned back by
 * -angle about ITS centre, which lands at R(-angle)(box centre - that corner)
 * in the turned box's own coordinates.
 */
export function slopeLayers(px: Pt[], width: number, height: number) {
  const S = 4 * (width + height) + 100;
  return slopeEdges(px).map(({ p0, u, v, angle }) => {
    const c: Pt = [p0[0] + (v[0] * S) / 2, p0[1] + (v[1] * S) / 2];
    const q: Pt = [p0[0] - (u[0] * S) / 2, p0[1] - (u[1] * S) / 2];
    const d: Pt = [width / 2 - q[0], height / 2 - q[1]];
    const inner: Pt = [d[0] * u[0] + d[1] * u[1], d[0] * v[0] + d[1] * v[1]];
    return {
      outer: { left: c[0] - S / 2, top: c[1] - S / 2, size: S },
      inner: { left: inner[0] - width / 2, top: inner[1] - height / 2 },
      angle,
    };
  });
}
