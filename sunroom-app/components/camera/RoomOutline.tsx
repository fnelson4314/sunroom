// The live room outline on the camera screen (capture assist, live 2026-11-14).
// Draws what utils/captureAssist.ts works out from the points; owns no geometry.
import { StyleSheet, View } from "react-native";
import Svg, { Line, Polygon } from "react-native-svg";
import type { Outline, Pt } from "@/utils/captureAssist";

const pts = (q: Pt[]) => q.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

export default function RoomOutline({
  outline,
  width,
  height,
  roofOnly,
}: {
  outline: Outline;
  width: number;
  height: number;
  // A patio cover has no walls: posts and a top instead of glass.
  roofOnly?: boolean;
}) {
  return (
    // Never the touch target: the overlay owns every gesture, and a child that
    // took one would make locationX relative to itself (the point would jump).
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={height}>
        {outline.top && (
          <Polygon
            points={pts(outline.top)}
            fill={roofOnly ? "rgba(40,44,50,0.55)" : "none"}
            stroke="#fff"
            strokeWidth={2}
            strokeDasharray={roofOnly ? undefined : "6 5"}
            strokeLinejoin="round"
          />
        )}
        {outline.walls.map((q, i) =>
          roofOnly ? (
            <Line key={i} x1={q[1].x} y1={q[1].y} x2={q[2].x} y2={q[2].y} stroke="#fff" strokeWidth={4} />
          ) : (
            <Polygon
              key={i}
              points={pts(outline.faces[i].poly)}
              fill="rgba(210,232,250,0.38)"
              stroke="#fff"
              strokeWidth={3}
              strokeLinejoin="round"
            />
          ),
        )}
        {!roofOnly &&
          // Three bay lines read as a wall rather than a sheet. Under an
          // existing roof they run up to the traced line, like the wall does.
          outline.faces.flatMap((f, i) =>
            f.bays.map(([a, b], k) => (
              <Line key={`${i}-${k}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgba(255,255,255,0.8)" strokeWidth={1.5} />
            )),
          )}
      </Svg>
    </View>
  );
}
