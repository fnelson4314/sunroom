import { Colors } from "@/constants/Colors";
import { Platform } from "react-native";
import Svg, { Line, Path, Polygon, Rect, Text as SvgText } from "react-native-svg";

/**
 * Line drawings of the choices that are SHAPES (2026-10 redesign).
 *
 * "Studio / Single", "Under Existing", "Roof Only": the names are trade terms,
 * and the rep is often explaining them to a homeowner who has never heard any
 * of them. A drawing answers "which one is that" for both of them at once. The
 * wall count was a giant numeral, which repeated the label and said nothing
 * about which walls get built; the plan views below show it.
 *
 * Drawn like a builder's sketch: the existing house is a flat grey mass, the
 * new work is a line in ink (brand blue when picked). Same stroke everywhere so
 * a grid of them reads as one set.
 */

type Props = {
  selected?: boolean;
  width?: number;
  /** White line work on the dark brand panel (the login screen). */
  onDark?: boolean;
};

const W = 96;
const H = 60;
const HOUSE = "#E3E8EE";
const HOUSE_LINE = "#B9C2CD";
const GROUND = "#B9C2CD";

function ink(selected?: boolean, onDark?: boolean) {
  if (onDark) return "rgba(255,255,255,0.92)";
  return selected ? Colors.primary : Colors.text.secondary;
}

function Frame({ width = 88, children }: { width?: number; children: React.ReactNode }) {
  return (
    <Svg width={width} height={(width * H) / W} viewBox={`0 0 ${W} ${H}`}>
      {children}
    </Svg>
  );
}

const sw = 1.8;

/** A glazed wall, from x0 to x1, between y0 (top) and the ground. */
function Glazing({
  x0,
  x1,
  y0,
  c,
  glass = "#F3F7FC",
}: {
  x0: number;
  x1: number;
  y0: number;
  c: string;
  glass?: string;
}) {
  const n = Math.max(2, Math.round((x1 - x0) / 15));
  const step = (x1 - x0) / n;
  return (
    <>
      <Rect x={x0} y={y0} width={x1 - x0} height={54 - y0} fill={glass} stroke={c} strokeWidth={sw} />
      {Array.from({ length: n - 1 }, (_, i) => (
        <Line key={i} x1={x0 + step * (i + 1)} y1={y0} x2={x0 + step * (i + 1)} y2={54} stroke={c} strokeWidth={1.2} />
      ))}
      <Line x1={x0} y1={46} x2={x1} y2={46} stroke={c} strokeWidth={1.2} />
    </>
  );
}

function Ground() {
  return <Line x1={2} y1={54.9} x2={94} y2={54.9} stroke={GROUND} strokeWidth={1.4} />;
}

export function RoofStudio({ selected, width, onDark }: Props) {
  const c = ink(selected, onDark);
  return (
    <Frame width={width}>
      <Rect
        x={4}
        y={8}
        width={30}
        height={47}
        fill={onDark ? "rgba(255,255,255,0.08)" : HOUSE}
        stroke={onDark ? "rgba(255,255,255,0.3)" : HOUSE_LINE}
        strokeWidth={1}
      />
      <Glazing x0={34} x1={84} y0={30} c={c} glass={onDark ? "rgba(255,255,255,0.06)" : undefined} />
      <Path d="M34 19 L90 28" stroke={c} strokeWidth={sw + 0.6} strokeLinecap="round" />
      <Line x1={84} y1={27} x2={84} y2={30} stroke={c} strokeWidth={sw} />
      <Polygon points="34,19 84,27 84,30 34,30" fill={c} opacity={0.12} />
      <Ground />
    </Frame>
  );
}

export function RoofGable({ selected, width }: Props) {
  const c = ink(selected);
  return (
    <Frame width={width}>
      <Rect x={6} y={14} width={84} height={41} fill={HOUSE} stroke={HOUSE_LINE} strokeWidth={1} />
      <Glazing x0={24} x1={72} y0={32} c={c} />
      <Polygon points="20,32 48,12 76,32" fill="#F3F7FC" stroke={c} strokeWidth={sw + 0.4} strokeLinejoin="round" />
      <Line x1={48} y1={12} x2={48} y2={32} stroke={c} strokeWidth={1.2} />
      <Ground />
    </Frame>
  );
}

export function RoofUnderExisting({ selected, width }: Props) {
  const c = ink(selected);
  return (
    <Frame width={width}>
      <Rect x={4} y={10} width={28} height={45} fill={HOUSE} stroke={HOUSE_LINE} strokeWidth={1} />
      {/* The roof that is already there: part of the house, so house grey. */}
      <Path d="M24 16 L92 24 L92 28 L24 20 Z" fill={HOUSE_LINE} />
      <Line x1={88} y1={27.5} x2={88} y2={30} stroke={HOUSE_LINE} strokeWidth={1.4} />
      <Glazing x0={32} x1={86} y0={27} c={c} />
      <Ground />
    </Frame>
  );
}

export function RoofOnly({ selected, width }: Props) {
  const c = ink(selected);
  return (
    <Frame width={width}>
      <Rect x={4} y={8} width={30} height={47} fill={HOUSE} stroke={HOUSE_LINE} strokeWidth={1} />
      <Polygon points="34,19 90,27 90,30 34,22" fill={c} opacity={0.14} />
      <Path d="M34 19 L90 27" stroke={c} strokeWidth={sw + 0.6} strokeLinecap="round" />
      {[52, 70, 86].map((x) => (
        <Line key={x} x1={x} y1={22 + ((x - 34) / 56) * 8} x2={x} y2={54} stroke={c} strokeWidth={sw + 0.4} />
      ))}
      <Ground />
    </Frame>
  );
}

/**
 * Plan views, looking down. The house is the grey band at the top; the walls
 * being built are the ink lines, lettered the way the wall builder letters
 * them (A left, B front, C right).
 */
function Letter({ x, y, c, children }: { x: number; y: number; c: string; children: string }) {
  return (
    <SvgText
      x={x}
      y={y}
      fill={c}
      fontSize={9}
      fontWeight="700"
      textAnchor="middle"
      fontFamily={Platform.OS === "web" ? "Barlow, sans-serif" : undefined}
    >
      {children}
    </SvgText>
  );
}

export function WallsOne({ selected, width }: Props) {
  const c = ink(selected);
  return (
    <Frame width={width}>
      {/* A nook: the house wraps three sides, the new wall closes the fourth. */}
      <Path d="M4 4 H92 V44 H70 V14 H26 V44 H4 Z" fill={HOUSE} stroke={HOUSE_LINE} strokeWidth={1} />
      <Line x1={26} y1={44} x2={70} y2={44} stroke={c} strokeWidth={sw + 1.2} strokeLinecap="round" />
      <Letter x={48} y={56} c={c}>B</Letter>
    </Frame>
  );
}

export function WallsTwo({ selected, width }: Props) {
  const c = ink(selected);
  return (
    <Frame width={width}>
      {/* An inside corner of the house: two walls close it. */}
      <Path d="M4 4 H92 V14 H30 V56 H4 Z" fill={HOUSE} stroke={HOUSE_LINE} strokeWidth={1} />
      <Path d="M30 44 H76 V14" stroke={c} strokeWidth={sw + 1.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Letter x={53} y={55} c={c}>B</Letter>
      <Letter x={84} y={32} c={c}>C</Letter>
    </Frame>
  );
}

export function WallsThree({ selected, width }: Props) {
  const c = ink(selected);
  return (
    <Frame width={width}>
      {/* Off a flat wall of the house: left, front and right. */}
      <Rect x={4} y={4} width={88} height={10} fill={HOUSE} stroke={HOUSE_LINE} strokeWidth={1} />
      <Path d="M22 14 V44 H74 V14" stroke={c} strokeWidth={sw + 1.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Letter x={14} y={32} c={c}>A</Letter>
      <Letter x={48} y={55} c={c}>B</Letter>
      <Letter x={82} y={32} c={c}>C</Letter>
    </Frame>
  );
}
