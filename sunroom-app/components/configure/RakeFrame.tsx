import { View } from "react-native";
import Svg, { G, Polygon, Polyline } from "react-native-svg";
import { eaveBands, shade } from "./canvasLook";

/**
 * The frame along a gable or wing's sloped and vertical edges, at the SAME
 * visible width as the wall frame under it (user, 2026-10-15: the gable frame
 * read thinner than the walls'). The VERTICAL edges are drawn inside the
 * shape, as below; the SLOPED ones are the roof member, drawn ON the slope
 * and out past the low corner as an eave (eaveBands, 2026-10-17).
 *
 * Strokes are centred on the edge and the SAME clipPath as the shape cuts off
 * the outer half, so a stroke of 2w shows exactly w inside. (Clipped to the
 * SVG's rectangle alone, the outer half showed everywhere off the box edge.) Three passes: the inner edge line
 * (2w), the frame (2w - 2, leaving that line 1px wide), and the outer outline
 * (2px, showing 1) -- the same edge and ring the wall's frame carries.
 *
 * TWO LAYERS, so a gable mullion runs INTO the rake instead of stopping at a
 * line (user, 2026-10-15, circled on an iPhone). `layer="edge"` draws only
 * the inner edge line and goes UNDER the mullions; `layer="frame"` draws the
 * band and the outline and goes OVER them. The mullion then covers the edge
 * line where it crosses it, and the band covers the mullion's top, so the
 * edge line only shows between panes, the way the wall's glass edges do.
 */
export function RakeFrame({
  layer = "frame",
  clipPath,
  px,
  width,
  height,
  member,
  color,
  edge,
  overhang = 0,
}: {
  layer?: "edge" | "frame";
  clipPath: string;
  px: [number, number][];
  width: number;
  height: number;
  member: number;
  color: string;
  edge: string;
  /** How far the roof member runs past the wall's low corner (eaveBands). */
  overhang?: number;
}) {
  if (!width || !height || px.length < 3) return null;
  // The VERTICAL edges only, inside the shape as before. The sloped edges are
  // the roof member, drawn outside the shape below (eaveBands). Each vertical
  // runs up past its top so the clip, not a butt cap, ends it under the slope.
  const n = px.length;
  const verticals: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = px[i];
    const b = px[(i + 1) % n];
    if (a[0] !== b[0]) continue;
    const yTop = Math.min(a[1], b[1]) - member * 4;
    verticals.push(`${a[0]},${Math.max(a[1], b[1])} ${a[0]},${yTop}`);
  }
  const line = (stroke: string, w: number) =>
    verticals.map((pts, i) => (
      <Polyline key={i} points={pts} fill="none" stroke={stroke} strokeWidth={w} />
    ));
  const sides = (
    <View
      pointerEvents="none"
      style={[{ position: "absolute", left: 0, top: 0, width, height }, { clipPath } as any]}
    >
      <Svg width={width} height={height}>
        {layer === "edge" ? (
          line(edge, member * 2)
        ) : (
          <>
            {line(color, Math.max(1, member * 2 - 2))}
            {line(shade(color, -0.32), 2)}
          </>
        )}
      </Svg>
    </View>
  );
  if (layer === "edge") return sides;

  const e = eaveBands(px, width, height, member, overhang);
  const W = e.left + width + e.right;
  const H = e.top + e.bottom;
  const X = (x: number) => x + e.left;
  const Y = (y: number) => y + e.top;
  const outline = shade(color, -0.32);
  e.bands.sort((a, b) => a.x0 - b.x0);
  const joined =
    e.bands.length === 2 && Math.abs(e.bands[0].x1 - e.bands[1].x0) < 0.01;
  return (
    <>
      {sides}
      <View
        pointerEvents="none"
        style={{ position: "absolute", left: -e.left, top: -e.top, width: W, height: H }}
      >
        <Svg width={W} height={H}>
          {joined && (() => {
            const [a, b] = e.bands;
            const pt = (x: number, y: number) => `${X(x)},${Y(y)}`;
            const top = [pt(a.x0, a.y0 - a.d), pt(a.x1, a.y1 - a.d), pt(b.x1, b.y1 - b.d)];
            const back = [...top].reverse();
            return (
              <>
                <Polygon
                  points={[pt(a.x0, a.y0), pt(a.x1, a.y1), pt(b.x1, b.y1), ...back].join(" ")}
                  fill={color}
                />
                <Polyline
                  points={[pt(a.x0, a.y0), ...top, pt(b.x1, b.y1)].join(" ")}
                  stroke={outline}
                  strokeWidth={1}
                  fill="none"
                  strokeLinejoin="miter"
                />
              </>
            );
          })()}
          {e.bands.map((b, i) => {
            const p0 = [X(b.x0), Y(b.y0)];
            const p1 = [X(b.x1), Y(b.y1)];
            const q1 = [X(b.x1), Y(b.y1 - b.d)];
            const q0 = [X(b.x0), Y(b.y0 - b.d)];
            const pt = (p: number[]) => `${p[0]},${p[1]}`;
            return (
              <G key={i}>
                {/* A gable's two slopes are ONE shape (below); as two
                    polygons sharing an edge, antialiasing left a white
                    sliver at the peak (user, 2026-10-17). */}
                {!joined && <Polygon points={[p0, p1, q1, q0].map(pt).join(" ")} fill={color} />}
                {/* The underside: the panel's light edge line over the panel,
                    nothing over the corner posts (it ruled a seam across
                    their tops), and the dark outline under the overhang,
                    which is an outer edge. */}
                {[
                  [b.x0, 0, outline],
                  [member, width - member, edge],
                  [width, b.x1, outline],
                ].map(([from, to, stroke], k) => {
                  let xa = Math.max(b.x0, from as number);
                  let xb = Math.min(b.x1, to as number);
                  const yAt = (x: number) => b.y0 + ((b.y1 - b.y0) * (x - b.x0)) / (b.x1 - b.x0);
                  // The panel's edge only where the panel is: the band is
                  // dropped onto the wall at its low corners, and there the
                  // line would rule across the wall's top frame.
                  if (stroke === edge && b.y1 !== b.y0) {
                    const xh = b.x0 + ((height - b.y0) * (b.x1 - b.x0)) / (b.y1 - b.y0);
                    if (b.y1 > b.y0) xb = Math.min(xb, xh);
                    else xa = Math.max(xa, xh);
                  }
                  if (xb - xa < 0.5) return null;
                  return (
                    <Polyline
                      key={k}
                      points={`${X(xa)},${Y(yAt(xa))} ${X(xb)},${Y(yAt(xb))}`}
                      stroke={stroke as string}
                      strokeWidth={1}
                      fill="none"
                    />
                  );
                })}
                {/* The outer edge, plus a plumb cut wherever an end is open. */}
                {!joined && <Polyline
                  points={[...(b.cut0 ? [p0] : []), q0, q1, ...(b.cut1 ? [p1] : [])].map(pt).join(" ")}
                  stroke={outline}
                  strokeWidth={1}
                  fill="none"
                  strokeLinejoin="miter"
                />}
              </G>
            );
          })}
        </Svg>
      </View>
    </>
  );
}

/**
 * A gable/wing mullion, built the SAME WAY the wall builds the divider it
 * continues: a plain frame-coloured strip, with each 1px edge line drawn as a
 * border on the GLASS side of it (the wall's edge lines are the glass's own
 * borders). Drawing the edges as the strip's own borders instead rounded
 * differently at a fractional zoom: at 1.25x a mullion came out a device
 * pixel narrower than the post under it (measured, 2026-10-15).
 *
 * `left` and `width` include the two edge lines.
 */
export function GableMullion({
  left,
  width,
  color,
  edge,
}: {
  left: number;
  width: number;
  color: string;
  edge: string;
}) {
  const line = { position: "absolute" as const, top: 0, bottom: 0, width: 1, borderColor: edge };
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left, width }}>
      <View style={[line, { left: 0, borderRightWidth: 1 }]} />
      <View style={{ position: "absolute", top: 0, bottom: 0, left: 1, right: 1, backgroundColor: color }} />
      <View style={[line, { right: 0, borderLeftWidth: 1 }]} />
    </View>
  );
}
