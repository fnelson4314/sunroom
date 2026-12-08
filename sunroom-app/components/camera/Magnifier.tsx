// The camera's parked magnifier (2026-12-08). Where it goes and which side it
// takes are decided in utils/magnifier.ts; this only draws it.
import { Colors } from "@/constants/Colors";
import { FontSize } from "@/constants/Typography";
import {
  MAGNIFY,
  magnifierSpot,
  type PhotoBox,
  type Side,
} from "@/utils/magnifier";
import type { ReactNode } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line } from "react-native-svg";

type Pt = { x: number; y: number };
const BORDER = 3;

export default function Magnifier({
  photoUri,
  at,
  box,
  overlayW,
  overlayH,
  side,
  label,
  renderOverlay,
}: {
  photoUri: string;
  /** The point being moved, in overlay pixels. */
  at: Pt;
  box: PhotoBox;
  overlayW: number;
  overlayH: number;
  side: Side;
  /** What is being moved, e.g. "5 · Bottom BC". */
  label: string;
  /** The outline drawn again inside the lens: `project` maps an overlay point
   *  into lens pixels, `size` is the lens's inner diameter. */
  renderOverlay?: (project: (p: Pt) => Pt, size: number) => ReactNode;
}) {
  const spot = magnifierSpot(overlayW, overlayH, box, side);
  const inner = spot.size - BORDER * 2;
  const r = inner / 2;
  const project = (p: Pt): Pt => ({
    x: (p.x - at.x) * MAGNIFY + r,
    y: (p.y - at.y) * MAGNIFY + r,
  });
  // Crosshair arms with a gap in the middle, so the exact pixel stays visible.
  const gap = 8;
  const arm = Math.max(14, inner * 0.22);
  const arms: [number, number, number, number][] = [
    [r - gap - arm, r, r - gap, r],
    [r + gap, r, r + gap + arm, r],
    [r, r - gap - arm, r, r - gap],
    [r, r + gap, r, r + gap + arm],
  ];
  const captionStyle =
    spot.caption === "below"
      ? { left: spot.x, top: spot.y + spot.size + 8, width: spot.size, alignItems: "center" as const }
      : side === "left"
        ? { left: spot.x + spot.size + 12, top: spot.y + spot.size / 2 - 13 }
        : { right: overlayW - spot.x + 12, top: spot.y + spot.size / 2 - 13 };

  return (
    // Never the touch target: the overlay owns every gesture (see camera.tsx).
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={[
          styles.lens,
          { left: spot.x, top: spot.y, width: spot.size, height: spot.size, borderRadius: spot.size / 2 },
        ]}
      >
        <Image
          source={{ uri: photoUri }}
          resizeMode="stretch"
          style={{
            position: "absolute",
            left: r - (at.x - box.offsetX) * MAGNIFY,
            top: r - (at.y - box.offsetY) * MAGNIFY,
            width: box.displayedW * MAGNIFY,
            height: box.displayedH * MAGNIFY,
          }}
        />
        {renderOverlay?.(project, inner)}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width={inner} height={inner}>
            {arms.map(([x1, y1, x2, y2], i) => (
              <Line key={`h${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(0,0,0,0.5)" strokeWidth={3} />
            ))}
            {arms.map(([x1, y1, x2, y2], i) => (
              <Line key={`w${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fff" strokeWidth={1.2} />
            ))}
            <Circle cx={r} cy={r} r={1.8} fill="#fff" />
          </Svg>
        </View>
      </View>
      <View style={[styles.captionRow, captionStyle]}>
        <View style={styles.caption}>
          <Text style={styles.captionText} numberOfLines={1}>
            {label}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  lens: {
    position: "absolute",
    overflow: "hidden",
    borderWidth: BORDER,
    borderColor: "#fff",
    backgroundColor: Colors.stage,
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  captionRow: { position: "absolute" },
  caption: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: Colors.primary,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.5)",
  },
  captionText: { color: "#fff", fontSize: FontSize.tiny, fontWeight: "600" },
});
