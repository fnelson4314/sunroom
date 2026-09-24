/**
 * THE CONFIGURED WALLS, SIDE BY SIDE, FOR THE WORKSHEET'S BIG BOX.
 *
 * Page 5 of the contract is Champion's CW18 worksheet, whose big dot-grid box
 * is where the rep sketches the room he has just sold. He has already told
 * the app every fact in that sketch, so the app puts its own drawing there —
 * A, B, C left to right, the way he reads the room (user, 2026-09-21).
 *
 * IT DRAWS NOTHING ITSELF. The picture is the configurator's own canvas —
 * `WallCanvas` for a glass room, `ScreenWallCanvas` for a screen room, both
 * MOVED out of their builders rather than copied. This file only lays them
 * out, which is why the caller hands it a `renderWall`: the two product lines
 * keep their own canvases and their own props, and nothing here has to know
 * what a panel type is.
 *
 * ONE SCALE ACROSS EVERY WALL, and laying them in a ROW is what makes that
 * fall out for free: each wall takes the share of the width that its own
 * width is of the total, so a 23ft front wall reads as twice a 10ft side
 * wall with no fitting to do. They sit on a common floor line, because these
 * are elevations of one room and hanging them from the top would put three
 * different floors on the page.
 *
 * ── IT IS LAID OUT AT THE CONFIGURATOR'S OWN SIZE, THEN SHRUNK BY THE PDF ──
 *
 * The first version laid the row out at the BOX's size, 504pt wide, and every
 * frame came out fat (user, 2026-09-21: "why is all the framing so thick").
 * The reason is worth keeping: a canvas's frames are FIXED PIXELS —
 * `frameWidth` is 7 for a 4" system, the padding is 12, the slide pill has
 * its own height — all chosen against the configurator's 680px canvas. Draw
 * that same canvas 150px wide and the glass shrinks by 4.5x while the frames
 * do not, so the wall turns into mostly frame.
 *
 * So the row is built at NATIVE size — the widest wall gets the 680px it has
 * in the configurator — and `exportContract` contains the raster into the
 * box. Every fixed pixel scales with everything else because the shrinking
 * happens after the drawing, not during it. Scaling the inputs instead would
 * mean finding and dividing every hard-coded pixel in both builders, and
 * missing one is a frame that stays fat.
 *
 * THE LABELS ARE PRE-MULTIPLIED for the same reason, so "WALL A" lands at
 * 8.5pt on paper after that shrink rather than at whatever is left of it.
 */
import { Colors } from "@/constants/Colors";
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

/** Just enough of a wall to label and size it; the canvas knows the rest. */
export type LayoutWall = { id: string; widthIn: string };

/**
 * The configurator's own canvas width, which every fixed pixel in both
 * builders was chosen against. The widest wall is drawn at this, so the
 * frame-to-glass ratio on paper is the one the rep has been looking at.
 */
const CONFIG_CANVAS_W = 680;
/** ...and its height cap, so a tall narrow wall behaves the same way too. */
const CONFIG_CANVAS_H = 480;
/** The gutter between two walls, at native size. */
const GAP = 14;
/** Point size the wall letter should PRINT at, once the raster is shrunk. */
const LABEL_PT = 8.5;

/**
 * How wide the row comes out at native size, so a caller can work out the
 * shrink without measuring a mounted node — `onLayout` is not reliable on
 * web (CLAUDE.md records it not firing on a cold load at all) and the review
 * screen needs this on its first render.
 */
export function sheetWidthFor(walls: LayoutWall[]): number {
  if (!walls.length) return 1;
  const widths = walls.map((w) => Math.max(parseFloat(w.widthIn) || 0, 1));
  const total = widths.reduce((a, b) => a + b, 0);
  return (CONFIG_CANVAS_W * total) / Math.max(...widths) + GAP * (walls.length - 1);
}

export default function ContractWallLayout({
  walls,
  renderWall,
  width,
}: {
  walls: LayoutWall[];
  /** The configurator's canvas for wall `i`, fitted to the box it is given. */
  renderWall: (i: number, maxWidth: number, maxHeight: number) => ReactNode;
  /** The worksheet box's width in points — the size this will END UP at. */
  width: number;
}) {
  if (!walls.length) return null;

  const widths = walls.map((w) => Math.max(parseFloat(w.widthIn) || 0, 1));
  const total = widths.reduce((a, b) => a + b, 0);
  // Native size: the widest wall at the configurator's own canvas width.
  const usable = (CONFIG_CANVAS_W * total) / Math.max(...widths);
  const sheetW = sheetWidthFor(walls);
  // What the export's contain will multiply this by, so the label can undo it.
  const shrink = width / sheetW;

  return (
    <View style={[styles.sheet, { width: sheetW }]}>
      {walls.map((w, i) => {
        const cell = (widths[i] / total) * usable;
        return (
          <View key={w.id} style={{ width: cell }}>
            {renderWall(i, cell, CONFIG_CANVAS_H)}
            <Text
              style={[
                styles.label,
                { fontSize: LABEL_PT / shrink, marginTop: 6 / shrink },
              ]}
            >
              {`WALL ${w.id}`}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // White, because this is rasterized onto white paper and a transparent
  // background leaves the glass fills reading against the PDF viewer's.
  sheet: {
    backgroundColor: "#fff",
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    gap: GAP,
  },
  label: { fontWeight: "700", color: Colors.text.primary, textAlign: "center" },
});
