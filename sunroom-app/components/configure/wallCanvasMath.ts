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
