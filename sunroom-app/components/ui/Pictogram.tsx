import { Colors } from "@/constants/Colors";
import { Platform } from "react-native";
import Svg, { Line, Path, Polygon, Rect, Text as SvgText } from "react-native-svg";

/**
 * Line drawings (2026-10 redesign). The wall-count tiles on Setup show which
 * walls get built, which a numeral could not. The roof styles had drawings too
 * and lost them (user, 2026-10-11): reps know those four by name. RoofStudio
 * stays for the login screen's brand panel.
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

/**
 * Plan views, looking down (redrawn 2026-10-11). The existing house is the grey
 * mass, labelled; the new room is the tinted floor it encloses, and the walls
 * being built are the heavy lines around that floor, lettered the way the wall
 * builder letters them (A left, B front, C right). The floor is what makes the
 * three read as rooms rather than as three bent lines.
 */
const PW = 96;
const PH = 66;
const WALL = 3.6;

function Plan({ width = 104, children }: { width?: number; children: React.ReactNode }) {
  return (
    <Svg width={width} height={(width * PH) / PW} viewBox={`0 0 ${PW} ${PH}`}>
      {children}
    </Svg>
  );
}

function planInk(selected?: boolean) {
  return {
    wall: selected ? Colors.primary : Colors.text.secondary,
    floor: selected ? Colors.primaryTint : "#F1F4F7",
    letter: selected ? Colors.primary : Colors.text.tertiary,
  };
}

const LABEL_FONT = Platform.OS === "web" ? "Barlow, sans-serif" : undefined;

function HouseLabel({ x, y }: { x: number; y: number }) {
  return (
    <SvgText
      x={x}
      y={y}
      fill="#8A95A3"
      fontSize={7}
      fontWeight="600"
      letterSpacing={1}
      textAnchor="middle"
      fontFamily={LABEL_FONT}
    >
      HOUSE
    </SvgText>
  );
}

function Letter({ x, y, c, children }: { x: number; y: number; c: string; children: string }) {
  return (
    <SvgText
      x={x}
      y={y}
      fill={c}
      fontSize={9}
      fontWeight="700"
      textAnchor="middle"
      fontFamily={LABEL_FONT}
    >
      {children}
    </SvgText>
  );
}

/** One wall being built: a heavy line with square ends, so corners close. */
function NewWall({ d, c }: { d: string; c: string }) {
  return (
    <Path d={d} stroke={c} strokeWidth={WALL} fill="none" strokeLinecap="square" strokeLinejoin="miter" />
  );
}

export function WallsOne({ selected, width }: Props) {
  const k = planInk(selected);
  return (
    <Plan width={width}>
      {/* A nook: the house wraps three sides, the new wall closes the fourth. */}
      <Path d="M2 2 H94 V50 H70 V18 H26 V50 H2 Z" fill={HOUSE} stroke={HOUSE_LINE} strokeWidth={1} />
      <Rect x={26} y={18} width={44} height={32} fill={k.floor} />
      <HouseLabel x={48} y={12} />
      <NewWall d="M26 50 H70" c={k.wall} />
      <Letter x={48} y={62} c={k.letter}>B</Letter>
    </Plan>
  );
}

export function WallsTwo({ selected, width }: Props) {
  const k = planInk(selected);
  return (
    <Plan width={width}>
      {/* An inside corner of the house: two walls close it. */}
      <Path d="M2 2 H94 V18 H28 V64 H2 Z" fill={HOUSE} stroke={HOUSE_LINE} strokeWidth={1} />
      <Rect x={28} y={18} width={46} height={32} fill={k.floor} />
      <HouseLabel x={61} y={12} />
      <NewWall d="M28 50 H74 V18" c={k.wall} />
      <Letter x={51} y={62} c={k.letter}>B</Letter>
      <Letter x={84} y={37} c={k.letter}>C</Letter>
    </Plan>
  );
}

export function WallsThree({ selected, width }: Props) {
  const k = planInk(selected);
  return (
    <Plan width={width}>
      {/* Off a flat wall of the house: left, front and right. */}
      <Rect x={2} y={2} width={92} height={16} fill={HOUSE} stroke={HOUSE_LINE} strokeWidth={1} />
      <Rect x={22} y={18} width={52} height={32} fill={k.floor} />
      <HouseLabel x={48} y={12} />
      <NewWall d="M22 18 V50 H74 V18" c={k.wall} />
      <Letter x={12} y={37} c={k.letter}>A</Letter>
      <Letter x={48} y={62} c={k.letter}>B</Letter>
      <Letter x={84} y={37} c={k.letter}>C</Letter>
    </Plan>
  );
}

/**
 * A patio cover from above, with a dot for every post it stands on (user,
 * 2026-10-11). The rep sets two counts on a gable, and the diagram is what
 * makes "posts down each side, not counting the front corners" unambiguous:
 * the dots ARE the pier footings, and they move as the counts do.
 */
export function CoverPostPlan({
  sub,
  front,
  side,
  width = 168,
}: {
  sub: "gable" | "studio";
  front: number;
  side: number;
  width?: number;
}) {
  const VW = 120;
  const VH = 96;
  const x0 = 18;
  const x1 = 102;
  const yHouse = 16;
  const yFront = 78;
  const spots: [number, number][] = [];
  for (let i = 0; i < front; i++)
    spots.push([x0 + ((x1 - x0) * i) / Math.max(1, front - 1), yFront]);
  if (sub === "gable")
    for (const x of [x0, x1])
      for (let i = 1; i <= side; i++)
        spots.push([x, yFront - ((yFront - yHouse) * i) / side]);
  const mid = (x0 + x1) / 2;
  return (
    <Svg width={width} height={(width * VH) / VW} viewBox={`0 0 ${VW} ${VH}`}>
      <Rect x={2} y={2} width={VW - 4} height={yHouse - 2} fill={HOUSE} stroke={HOUSE_LINE} strokeWidth={1} />
      <HouseLabel x={VW / 2} y={12} />
      <Rect x={x0} y={yHouse} width={x1 - x0} height={yFront - yHouse} fill={Colors.primaryTint} />
      <Path
        d={`M${x0} ${yHouse} V${yFront} H${x1} V${yHouse}`}
        stroke={Colors.primary}
        strokeWidth={1.4}
        fill="none"
      />
      {sub === "gable" && (
        <Line
          x1={mid}
          y1={yHouse}
          x2={mid}
          y2={yFront}
          stroke={Colors.primary}
          strokeWidth={1}
          strokeDasharray="3 3"
          opacity={0.6}
        />
      )}
      {spots.map(([x, y], i) => (
        <Rect key={i} x={x - 3.6} y={y - 3.6} width={7.2} height={7.2} rx={1.2} fill={Colors.primary} />
      ))}
      <Letter x={mid} y={92} c={Colors.text.tertiary}>B</Letter>
      {sub === "gable" && (
        <>
          <Letter x={8} y={50} c={Colors.text.tertiary}>A</Letter>
          <Letter x={112} y={50} c={Colors.text.tertiary}>C</Letter>
        </>
      )}
    </Svg>
  );
}
