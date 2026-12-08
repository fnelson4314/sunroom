// The live room outline on the camera screen (capture assist, live 2026-11-14).
// Draws what utils/captureAssist.ts works out from the points; owns no geometry.
//
// Restyled 2026-12-08 (the camera-points mockup): a light white wash instead of
// a 38% blue that hazed the photo, thin white edges with a dark edge of their
// own so they hold on light siding, softer bay lines, and the wall's letter on
// each face. While a point is being dragged the walls it reshapes are tinted
// blue and their edges go dashed, so the rep sees what that point moves.
import { StyleSheet, View } from "react-native";
import Svg, { G, Line, Polygon, Rect, Text as SvgText } from "react-native-svg";
import type { Outline, Pt } from "@/utils/captureAssist";

const pts = (q: Pt[]) => q.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
const HALO = "rgba(0,0,0,0.4)";
const LIVE_FILL = "rgba(47,111,208,0.22)";

// A face is "live" while a corner of it is the point under the finger.
const touches = (poly: Pt[], at: Pt | null | undefined) =>
  !!at && poly.some((p) => Math.abs(p.x - at.x) < 0.5 && Math.abs(p.y - at.y) < 0.5);

export default function RoomOutline({
  outline,
  width,
  height,
  roofOnly,
  active,
  letters,
}: {
  outline: Outline;
  width: number;
  height: number;
  // A patio cover has no walls: posts and a top instead of glass.
  roofOnly?: boolean;
  /** The point being dragged, if any (overlay pixels). */
  active?: Pt | null;
  /** The wall letter for each face, in outline.faces order; none to skip. */
  letters?: string[] | null;
}) {
  const live = outline.faces.map((f) => touches(f.poly, active));
  return (
    // Never the touch target: the overlay owns every gesture, and a child that
    // took one would make locationX relative to itself (the point would jump).
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={height}>
        {outline.top && (
          roofOnly ? (
            <Polygon
              points={pts(outline.top)}
              fill="rgba(40,44,50,0.55)"
              stroke="#fff"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          ) : (
            <G>
              <Polygon points={pts(outline.top)} fill="none" stroke={HALO} strokeWidth={3.5} strokeDasharray="5 4" strokeLinejoin="round" />
              <Polygon points={pts(outline.top)} fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth={1.5} strokeDasharray="5 4" strokeLinejoin="round" />
            </G>
          )
        )}
        {roofOnly
          ? outline.walls.map((q, i) => (
              <G key={i}>
                <Line x1={q[1].x} y1={q[1].y} x2={q[2].x} y2={q[2].y} stroke={HALO} strokeWidth={6} />
                <Line x1={q[1].x} y1={q[1].y} x2={q[2].x} y2={q[2].y} stroke="#fff" strokeWidth={4} />
              </G>
            ))
          : outline.faces.map((f, i) => (
              <Polygon
                key={i}
                points={pts(f.poly)}
                fill={live[i] ? LIVE_FILL : "rgba(255,255,255,0.12)"}
              />
            ))}
        {!roofOnly &&
          // Three bay lines read as a wall rather than a sheet. Under an
          // existing roof they run up to the traced line, like the wall does.
          outline.faces.flatMap((f, i) =>
            f.bays.map(([a, b], k) => (
              <Line key={`${i}-${k}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgba(255,255,255,0.5)" strokeWidth={1} />
            )),
          )}
        {!roofOnly &&
          outline.faces.map((f, i) => (
            <G key={`e${i}`}>
              <Polygon points={pts(f.poly)} fill="none" stroke={HALO} strokeWidth={4.5} strokeLinejoin="round" />
              <Polygon
                points={pts(f.poly)}
                fill="none"
                stroke="#fff"
                strokeWidth={2}
                strokeDasharray={live[i] ? "7 5" : undefined}
                strokeLinejoin="round"
              />
            </G>
          ))}
        {!roofOnly &&
          letters &&
          outline.faces.map((f, i) => {
            if (!letters[i] || f.poly.length < 3) return null;
            const c = {
              x: f.poly.reduce((s, p) => s + p.x, 0) / f.poly.length,
              y: f.poly.reduce((s, p) => s + p.y, 0) / f.poly.length,
            };
            return (
              <G key={`l${i}`}>
                <Rect x={c.x - 12} y={c.y - 11} width={24} height={22} rx={5} fill="rgba(15,18,21,0.78)" stroke="rgba(255,255,255,0.3)" strokeWidth={1} />
                <SvgText x={c.x} y={c.y + 4.5} fill="#fff" fontSize={13} fontWeight="700" textAnchor="middle">
                  {letters[i]}
                </SvgText>
              </G>
            );
          })}
      </Svg>
    </View>
  );
}

