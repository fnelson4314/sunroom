// The camera's point markers (2026-12-08): a hollow white ring with a centre
// dot, so the corner being aimed at stays visible through it, and a small dark
// tag beside it ("5 Bottom BC"). They replace numbered blue / green / orange
// discs, which covered the exact pixel and read as map pins. Colour is no longer
// a code: the point under the finger is the one blue thing, everything else is
// white with a dark edge so it holds on siding, sky and grass alike.
import { Colors } from "@/constants/Colors";
import { FontSize } from "@/constants/Typography";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

type Pt = { x: number; y: number };
const HALO = "rgba(0,0,0,0.45)";

export default function PointMarkers({
  points,
  width,
  height,
  active,
  tags,
}: {
  points: Pt[];
  width: number;
  height: number;
  /** The point under the finger, drawn blue and without a tag (the magnifier
   *  carries its name instead). */
  active: number | null;
  /** One label per point ("5 Bottom BC", or just "5" on a narrow screen). */
  tags: string[];
}) {
  if (!points.length || !width) return null;
  // Tags go OUTWARD, away from the middle of the shape, so they sit off the
  // outline rather than across it. Top points lift theirs above the point.
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  return (
    // Never the touch target: the overlay owns every gesture, and a marker that
    // became the event target would make locationX relative to ITSELF mid-drag.
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={height}>
        {points.map((p, i) =>
          i === active ? (
            <Circle key={i} cx={p.x} cy={p.y} r={12} fill="none" stroke={HALO} strokeWidth={6} />
          ) : (
            <Circle key={i} cx={p.x} cy={p.y} r={8} fill="none" stroke={HALO} strokeWidth={4.5} />
          ),
        )}
        {points.map((p, i) =>
          i === active ? (
            <Circle key={`a${i}`} cx={p.x} cy={p.y} r={12} fill="none" stroke={Colors.primary} strokeWidth={3.5} />
          ) : (
            <Circle key={`a${i}`} cx={p.x} cy={p.y} r={8} fill="none" stroke="#fff" strokeWidth={2} />
          ),
        )}
        {active !== null && points[active] ? (
          <Circle cx={points[active].x} cy={points[active].y} r={8.5} fill="none" stroke="#fff" strokeWidth={1.5} />
        ) : null}
        {points.map((p, i) => (
          <Circle key={`d${i}`} cx={p.x} cy={p.y} r={1.8} fill="#fff" />
        ))}
      </Svg>
      {points.map((p, i) => {
        if (i === active || !tags[i]) return null;
        const [num, ...rest] = tags[i].split(" ");
        const name = rest.join(" ");
        // A rough width, to keep a tag on screen near an edge.
        const estW = 26 + tags[i].length * 7;
        let left = p.x < cx;
        if (left && p.x - 14 - estW < 0) left = false;
        if (!left && p.x + 14 + estW > width) left = true;
        const top = p.y < cy - 4 ? p.y - 34 : p.y - 12;
        return (
          <View
            key={`t${i}`}
            style={[
              styles.tag,
              left ? { right: width - (p.x - 12) } : { left: p.x + 12 },
              { top: Math.max(2, Math.min(height - 26, top)) },
            ]}
          >
            <Text style={styles.tagNum}>{num}</Text>
            {name ? <Text style={styles.tagName}>{name}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: "rgba(15,18,21,0.78)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  tagNum: { color: "rgba(255,255,255,0.62)", fontSize: FontSize.tiny, fontWeight: "700" },
  tagName: { color: "#fff", fontSize: FontSize.tiny, fontWeight: "600" },
});
