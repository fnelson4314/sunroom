import React from "react";
import { View } from "react-native";
import Svg, { G, Polygon, Polyline } from "react-native-svg";
import { eaveBands, shade } from "./canvasLook";
import { PolygonClip } from "./PolygonClip";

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
  ends = [0, 0],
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
  /** A TYPED end frame's extra width, left and right, so the gable's vertical
   *  sides are as wide as the wall's end frames under them (user, 2026-10-20). */
  ends?: [number, number];
}) {
  if (!width || !height || px.length < 3) return null;
  // The VERTICAL edges only, inside the shape as before. The sloped edges are
  // the roof member, drawn outside the shape below (eaveBands). Each vertical
  // runs up past its top so the clip, not a butt cap, ends it under the slope.
  //
  // PLAIN BOXES, not SVG strokes (user, 2026-10-20: the gable's right side
  // sat a pixel or two off the wall's). A stroke centred on the edge is
  // anti-aliased at an in-between zoom (90%, 110%, 125%) while the wall's
  // frame is a CSS box that snaps to device pixels, so the two landed on
  // different pixels. A box built like the wall's frame snaps the same way:
  // `member` wide, the frame colour, the dark outline on the OUTER side and
  // the light edge line on the inner side, where the wall's glass edge is.
  const n = px.length;
  const verticals: { x: number; y0: number; y1: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = px[i];
    const b = px[(i + 1) % n];
    if (a[0] !== b[0]) continue;
    verticals.push({ x: a[0], y0: Math.min(a[1], b[1]) - member * 4, y1: Math.max(a[1], b[1]) });
  }
  const outlineC = shade(color, -0.32);
  // The shape's clip, with its VERTICAL edges pushed 8px out. The clip is
  // anti-aliased and the wall's frame under it is not, so wherever the
  // drawing sat on a half pixel the clip shaved the side's 1px outline off
  // (user, 2026-10-20: the dark line ran up the left side of the gable and
  // stopped short on the right; measured 163 left, 192 right at 90% zoom).
  // Only the slope trims the sides now; the box's own edge ends them.
  // And its BOTTOM pushed 1px down, for the same reason: the shape usually
  // ends on a half pixel inside the wall's top row, and there the panel's own
  // bottom edge under the side bled through the clip's anti-aliasing as a
  // grey line across the post (measured 208 -> 170 at 2x, 181 at 1x, screen
  // wing, 2026-10-28). The `foot` below fills that 1px.
  const sideClip = `polygon(${px
    .map(([x, y]) => `${x <= 0 ? x - 8 : x >= width ? x + 8 : x}px ${y >= height ? y + 1 : y}px`)
    .join(", ")})`;
  const sides = (
    <PolygonClip
      clipPath={sideClip}
      px={px}
      width={width}
      height={height}
      style={{ position: "absolute", left: 0, top: 0, width, height }}
    >
      {layer === "frame" &&
        verticals.map((v, i) => {
          const isLeft = v.x < width / 2;
          const w = member + (isLeft ? ends[0] : ends[1]);
          const side = isLeft ? { left: 0 } : { right: 0 };
          return (
            <React.Fragment key={i}>
              {/* The foot: frame colour with only the outer outline, which is
                  what the wall has there, from 1px above the shape's bottom
                  to 1px below it. Drawn BEHIND the side so the two never share
                  an anti-aliased row edge to edge (that left 191 at 1.25x). */}
              {v.y1 >= height && (
                <View
                  style={{
                    position: "absolute",
                    top: height - 1,
                    height: 2,
                    width: w,
                    ...side,
                    backgroundColor: color,
                    ...(isLeft
                      ? { borderLeftWidth: 1, borderLeftColor: outlineC }
                      : { borderRightWidth: 1, borderRightColor: outlineC }),
                  }}
                />
              )}
              <View
                style={{
                  position: "absolute",
                  top: v.y0,
                  height: v.y1 - v.y0,
                  width: w,
                  ...side,
                  backgroundColor: color,
                  borderLeftWidth: 1,
                  borderRightWidth: 1,
                  borderLeftColor: isLeft ? outlineC : edge,
                  borderRightColor: isLeft ? edge : outlineC,
                }}
              />
            </React.Fragment>
          );
        })}
    </PolygonClip>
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
                  points={[pt(a.x0 + 0.5, a.y0), pt(a.x0 + 0.5, a.y0 - a.d), ...top.slice(1, -1), pt(b.x1 - 0.5, b.y1 - b.d), pt(b.x1 - 0.5, b.y1)].join(" ")}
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
                {/* A plumb cut is drawn HALF A PIXEL INSIDE the band's end:
                    a 1px stroke centred on the edge lands half outside it,
                    faint, beside the side member's crisp CSS outline, so at
                    a wing's house end the outline looked broken where the
                    band crosses it (user, 2026-10-28). */}
                {!joined && <Polyline
                  points={[
                    ...(b.cut0 ? [[p0[0] + 0.5, p0[1]], [q0[0] + 0.5, q0[1]]] : [q0]),
                    ...(b.cut1 ? [[q1[0] - 0.5, q1[1]], [p1[0] - 0.5, p1[1]]] : [q1]),
                  ].map(pt).join(" ")}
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
  // Each edge line is the border of a transparent box that ENDS at the
  // strip, as the wall's own pane ends at its divider. A 1px box carrying a
  // 1px border snapped half a device pixel off that at 1.25x: the mullion
  // drew one device px narrower on its left than the post below it
  // (measured on every screen gable and wing, 2026-10-28).
  const line = { position: "absolute" as const, top: 0, bottom: 0, width: 4, borderColor: edge };
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left, width }}>
      <View style={[line, { left: -3, borderRightWidth: 1 }]} />
      <View style={{ position: "absolute", top: 0, bottom: 0, left: 1, right: 1, backgroundColor: color }} />
      <View style={[line, { right: -3, borderLeftWidth: 1 }]} />
    </View>
  );
}
