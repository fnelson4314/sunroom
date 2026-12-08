// WHERE THE CAMERA'S MAGNIFIER GOES (user, 2026-12-08). Pure, so
// tests/camera_magnifier.test.mjs can run it.
//
// The first magnifier in this app (the siding match) sat above the finger and
// jumped below it within 150px of the top. A fingertip is never still, so at
// that line it flipped several times a second, and on a Surface with a mouse
// the cursor sat on the line and did the same. Two rules stop it:
//
//   1. It PARKS in the empty band beside the photo (above the photo on a phone
//      held upright), never on the photo and never chasing the finger.
//   2. Its side is chosen ONCE, when the finger goes down, opposite the finger,
//      and held for the whole drag. A new touch only moves it when it lands
//      clearly on the other half: inside the middle fifth it keeps the last
//      side, so tapping near the centre cannot make it bounce between drags.
//
// Same behaviour for finger, Apple Pencil, mouse and pen.

export type PhotoBox = {
  displayedW: number;
  displayedH: number;
  offsetX: number;
  offsetY: number;
};
export type Side = "left" | "right";

/** How much bigger the magnifier shows the photo. */
export const MAGNIFY = 3;

/**
 * The side for a touch that lands at `fingerX` (overlay pixels). Left 40% of
 * the photo -> the magnifier goes right; right 40% -> left; the middle fifth
 * keeps `prev`.
 */
export function pickMagnifierSide(prev: Side, fingerX: number, box: PhotoBox): Side {
  const f = (fingerX - box.offsetX) / Math.max(box.displayedW, 1);
  if (f < 0.4) return "right";
  if (f > 0.6) return "left";
  return prev;
}

/**
 * Where it parks, in overlay pixels: its top-left corner, its diameter, and
 * whether its caption goes under it or beside it.
 *
 *   A band beside the photo at least 140px wide (a landscape tablet or laptop):
 *   centred in that band, level with the top of the photo.
 *   Else a band above the photo at least 110px tall (a phone held upright):
 *   in that band, at the end on its side.
 *   Else (the photo fills the screen): in the top corner of the photo on its
 *   side, which is still away from the finger because the side is opposite it.
 */
export function magnifierSpot(
  overlayW: number,
  _overlayH: number,
  box: PhotoBox,
  side: Side,
): { x: number; y: number; size: number; caption: "below" | "beside" } {
  const sideBand = box.offsetX;
  if (sideBand >= 140) {
    const size = Math.min(200, sideBand - 24);
    const inset = (sideBand - size) / 2;
    return {
      x: side === "left" ? inset : box.offsetX + box.displayedW + inset,
      y: Math.max(8, box.offsetY),
      size,
      caption: "below",
    };
  }
  const topBand = box.offsetY;
  if (topBand >= 110) {
    const size = Math.min(160, topBand - 14);
    return {
      x: side === "left" ? 16 : overlayW - size - 16,
      y: (topBand - size) / 2,
      size,
      caption: "beside",
    };
  }
  const size = Math.round(Math.min(140, Math.max(100, box.displayedW * 0.3)));
  return {
    x: side === "left" ? box.offsetX + 12 : box.offsetX + box.displayedW - size - 12,
    y: box.offsetY + 12,
    size,
    caption: "below",
  };
}
