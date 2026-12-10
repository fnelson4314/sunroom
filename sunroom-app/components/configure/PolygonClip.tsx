import React from "react";
import { Platform, View, type StyleProp, type ViewStyle } from "react-native";
import { slopeLayers } from "./wallCanvasMath";

/**
 * Clips its children to a gable or wing outline.
 *
 * In a browser this is the CSS `clipPath` the drawings were tuned with, left
 * exactly as it was. React Native has NO clip-path (user, 2026-12-10, on an
 * iPhone: the gable drew as a full rectangle of glass and posts with the roof
 * line running across the panels). There, every SLOPED edge becomes a box
 * turned to lie along the slope with `overflow: hidden`, which hides what is
 * above that edge, and the content is turned back inside it so it draws
 * where it always did. The upright and level edges are the box's own sides,
 * so the caller's `overflow: hidden` (or none) handles them as before.
 *
 * Works for any CONVEX outline, which every gable and wing is.
 * EXPO_PUBLIC_NATIVE_CLIP=1 draws the native way in a browser, to check it.
 */
const NATIVE_CLIP =
  Platform.OS !== "web" || process.env.EXPO_PUBLIC_NATIVE_CLIP === "1";

export function PolygonClip({
  clipPath,
  px,
  width,
  height,
  style,
  children,
}: {
  /** The CSS outline, used as is in a browser. */
  clipPath: string;
  /** The same outline in pixels, for the native clip. */
  px: [number, number][];
  width: number;
  height: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}) {
  if (!NATIVE_CLIP)
    return <View pointerEvents="none" style={[style, { clipPath } as object]}>{children}</View>;
  let content: React.ReactNode = children;
  // Innermost first, so the first slope's box is the outermost.
  for (const l of slopeLayers(px, width, height).reverse()) {
    content = (
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: l.outer.left,
          top: l.outer.top,
          width: l.outer.size,
          height: l.outer.size,
          overflow: "hidden",
          transform: [{ rotate: `${l.angle}rad` }],
        }}
      >
        <View
          style={{
            position: "absolute",
            left: l.inner.left,
            top: l.inner.top,
            width,
            height,
            transform: [{ rotate: `${-l.angle}rad` }],
          }}
        >
          {content}
        </View>
      </View>
    );
  }
  return <View pointerEvents="none" style={style}>{content}</View>;
}
