import { Colors } from "@/constants/Colors";
import { FontSize } from "@/constants/Typography";
import type { SolidMaterial } from "@/hooks/useConfigureState";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { solidEdge } from "./canvasLook";

// Shared solid-panel primitives used by both WallBuilder and ScreenRoomBuilder.
// Previously each file carried its own copy; the two had drifted only in
// imperceptible cosmetics (seam opacity, 1px padding). This is the canonical one.

// The house's siding colour when the rep matched it ("Match house siding?",
// being tested). WallCanvas provides it, so every vinyl/hardieboard section in
// the wall drawing (kneewall, transom, wing, gable) takes it, the same rule as
// scene.html's kneewallHex. Panel stays the system's white.
export const SidingColor = React.createContext<string | null>(null);

const VINYL_LINE = "rgba(0,0,0,0.14)";
const HARDI_LINE = "rgba(0,0,0,0.18)";

// Solid material fill: flat panel, or vinyl (4") / hardieboard (8") with
// proportional horizontal seam lines. `areaHeightIn` is the real-world height of
// the filled area in inches (drives seam spacing); `defaultIn` is only used if it
// parses to nothing.
export function SolidFill({
  width,
  height,
  material,
  areaHeightIn,
  baseColor,
  defaultIn = 30,
}: {
  width: number;
  height: number;
  material: SolidMaterial;
  areaHeightIn: string;
  baseColor: string;
  defaultIn?: number;
}) {
  const siding = React.useContext(SidingColor);
  if (siding && material !== "panel") baseColor = siding;
  if (material === "panel")
    return <View style={{ width, height, backgroundColor: baseColor, ...solidEdge }} />;
  const areaH = Math.max(1, parseFloat(areaHeightIn) || defaultIn);
  const boardIn = material === "vinyl" ? 4 : 8;
  // WHOLE BOARDS, EVENLY SPACED: the nearest whole number of courses, each the
  // same height. Counting nominal 4"/8" courses down from the top left a
  // sliver at the bottom, whose seam sat a pixel or two off the rail and read
  // as one thick doubled line (user, 2026-10-15). A drawing of siding, not a
  // cut list: the board size stays within half a board of nominal.
  const boards = Math.max(1, Math.round(areaH / boardIn));
  const lineColor = material === "vinyl" ? VINYL_LINE : HARDI_LINE;
  return (
    <View
      style={{ width, height, backgroundColor: baseColor, overflow: "hidden", ...solidEdge }}
    >
      {Array.from({ length: boards - 1 }).map((_, i) => (
        <View
          key={i}
          style={{
            position: "absolute",
            // Inside the 1px outline (absolute children sit in the padding box).
            top: Math.round(((i + 1) / boards) * (height - 2)),
            left: 0,
            right: 0,
            // A BORDER, not a 1.5px-tall box (user, 2026-10-15: "some lines
            // randomly thicker than others"). At a fractional zoom (Windows
            // 125%/150%, a pinched browser) each box lands on a different
            // fraction of a device pixel and rounds to 1 or 2 of them; a
            // border width is snapped to whole device pixels, the same for
            // every seam on the screen.
            height: 0,
            borderTopWidth: 1.5,
            borderTopColor: lineColor,
          }}
        />
      ))}
    </View>
  );
}

// Solid-panel material picker: Solid Panel / Vinyl (4") / Hardieboard (8").
export function SolidStylePicker({
  value,
  onChange,
}: {
  value: SolidMaterial;
  onChange: (m: SolidMaterial) => void;
}) {
  return (
    <View style={{ flexDirection: "row", gap: 6, marginTop: 6 }}>
      {[
        { v: "panel" as const, l: "Solid Panel" },
        { v: "vinyl" as const, l: 'Vinyl (4")' },
        { v: "hardieboard" as const, l: 'Hardieboard (8")' },
      ].map((opt) => (
        <TouchableOpacity
          key={opt.v}
          style={{
            flex: 1,
            paddingVertical: 7,
            borderRadius: 7,
            borderWidth: 1.5,
            borderColor: value === opt.v ? "#6b4228" : Colors.border,
            backgroundColor: value === opt.v ? "#fdf2ee" : Colors.surface,
            alignItems: "center",
          }}
          onPress={() => onChange(opt.v)}
        >
          <Text
            style={{
              fontSize: FontSize.caption,
              fontWeight: "600",
              color: value === opt.v ? "#6b4228" : Colors.text.secondary,
            }}
          >
            {opt.l}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}
