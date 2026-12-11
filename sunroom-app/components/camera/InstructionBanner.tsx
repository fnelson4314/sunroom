import { FontSize } from "@/constants/Typography";
import { Colors } from "@/constants/Colors";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

type WallCombo = "AB" | "BC" | null;

// The two visible walls form an L. Two DIFFERENT questions about them, which
// used to be conflated into one `{side, front}` and gave BC the wrong words:
//
//   left/right — where the wall sits IN THE PHOTO. Point 1 is always the far
//     top-left and point 2 the far top-right, so the point LABELS need this.
//   side/front — what the wall IS. The FRONT wall runs parallel to the house;
//     the SIDE wall runs back to the house. The banner text needs this.
//
// Letter convention (matches Step1Setup's "A + B = Left side + Front" /
// "B + C = Front + Right side", and the renderer's own bSpec/cSpec pick):
//   A = left side wall,  B = FRONT wall (parallel to the house),  C = right side.
// So the combo says which corner of the room you are standing at:
//   AB → you see the left side (A) then the front (B): left=A, right=B.
//   BC → you see the front (B) then the right side (C): left=B, right=C.
//
// left/right is therefore the SAME for both combos as it always was — the bug
// was only that BC called its left wall the "side" wall and its right wall the
// "front" wall, which is backwards (user 2026-08-24). Under AB the two happen
// to coincide, which is why AB always read correctly and hid this.
//
// Exported so camera.tsx uses this exact mapping instead of its own copy. The
// copy is how the two drifted apart in the first place; this file stays pure
// formatting and never touches camera.tsx's touch/geometry code.
export function wallLetters(wallCombo: WallCombo): {
  left: string;
  right: string;
  side: string;
  front: string;
} {
  return wallCombo === "AB"
    ? { left: "A", right: "B", side: "A", front: "B" }
    : { left: "B", right: "C", side: "C", front: "B" };
}

// The CORNER each outer top point sits on, which is not always the wall's own
// letter (user, 2026-10-08). On a BC build the far-left top is the end of wall
// B, and that end is the AB corner of the house whether or not an A wall is
// being built -- so it reads "AB", not "B". Same on AB's right end (BC), and a
// one-wall nook is the front wall alone, so both ends are corners. A 3-wall
// capture's tops are on the house, at the A and C ends.
export function cornerNames(
  wallCount: 1 | 2 | 3,
  wallCombo: WallCombo,
): { left: string; right: string } {
  if (wallCount === 3) return { left: "A", right: "C" };
  if (wallCount === 1) return { left: "AB", right: "BC" };
  return wallCombo === "AB"
    ? { left: "A", right: "BC" }
    : { left: "AB", right: "C" };
}

type Props = {
  // The main line, already fully computed by camera.tsx (trace-phase / trace-
  // complete / getInstruction(...) — unchanged logic, just handed down).
  mainLine: string;
  inTracePhase: boolean;
  /** Under-existing AND a capture whose top points sit on the roof edge (not
   *  the 3-wall square, whose top points are on the house wall). */
  needsRoofTrace: boolean;
  /** Under-existing, whatever shape the capture is. */
  underExisting?: boolean;
  allPlaced: boolean;
  pointsPlaced: number;
  wallCount: 1 | 2 | 3;
  wallCombo: WallCombo;
  // Required points are all placed and the optional corner-top slot is still
  // free — camera.tsx owns that decision (it reads the capture flag).
  cornerTopOpen: boolean;
  /** A short screen (a phone on its side): one slim card, no sketch, so the
   *  photo keeps the height. */
  compact?: boolean;
  /** A small sketch of the capture with the next (or dragged) point marked.
   *  Omitted while tracing a roofline or a keep region. */
  sketch?: SketchState | null;
};

export type SketchState = {
  shape: 1 | 2 | 3;
  /** Points placed so far. */
  placed: number;
  /** Points the capture asks for (the optional corner top included). */
  total: number;
  /** The point under the finger, if any. */
  active: number | null;
};

// Where each point sits on the sketch, per capture shape, in tap order
// (camera.tsx getPointLabels). 76 x 50 box.
const SKETCH: Record<1 | 2 | 3, { pts: [number, number][]; lines: string }> = {
  // The nook: one opening, four corners.
  1: { pts: [[18, 6], [58, 6], [58, 44], [18, 44]], lines: "M18 6 H58 V44 H18 Z" },
  // The L: far ends on the house, both walls meeting at the near corner.
  2: {
    pts: [[8, 6], [68, 6], [68, 34], [8, 34], [38, 46], [38, 14]],
    lines: "M8 6 L38 14 L68 6 M8 34 L38 46 L68 34 M8 6 V34 M68 6 V34 M38 14 V46",
  },
  // Off a flat wall: the square on the house, then the two ground flags.
  3: {
    pts: [[18, 4], [58, 4], [58, 28], [18, 28], [70, 46], [6, 46]],
    lines: "M18 4 H58 V28 H18 Z M18 28 L6 46 L70 46 L58 28",
  },
};

function CaptureSketch({ shape, placed, total, active }: SketchState) {
  const s = SKETCH[shape];
  return (
    <Svg width={76} height={50} viewBox="0 0 76 50">
      <Path d={s.lines} fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth={1.4} strokeLinejoin="round" />
      {s.pts.slice(0, total).map(([x, y], i) =>
        i === active ? (
          <Circle key={i} cx={x} cy={y} r={5} fill={Colors.primary} stroke="#fff" strokeWidth={2} />
        ) : i < placed ? (
          <Circle key={i} cx={x} cy={y} r={2.8} fill="#fff" />
        ) : i === placed && active === null ? (
          // The next point to place: an open ring, a size up.
          <Circle key={i} cx={x} cy={y} r={4.2} fill="rgba(15,18,21,0.9)" stroke="#fff" strokeWidth={1.6} />
        ) : (
          <Circle key={i} cx={x} cy={y} r={2.4} fill="rgba(15,18,21,0.9)" stroke="rgba(255,255,255,0.45)" strokeWidth={1.2} />
        ),
      )}
    </Svg>
  );
}

// The point-plotting review screen's top banner. Previously five mutually-
// exclusive conditional <Text> blocks in the same visual slot (one of the four
// state combinations below, or the trace-phase hint, or the tap-to-remove
// hint) — now one computed sub-message. Purely presentational: every input
// here is state camera.tsx already computed from its point/phase data: this
// component never touches the touch-responder or geometry math.
export default function InstructionBanner({
  mainLine,
  inTracePhase,
  needsRoofTrace,
  underExisting,
  allPlaced,
  pointsPlaced,
  wallCount,
  wallCombo,
  cornerTopOpen,
  sketch,
  compact,
}: Props) {
  const { side, front } = wallLetters(wallCombo);
  const ends = cornerNames(wallCount, wallCombo);

  // Sub-lines are ORIENTATION, shown before the first tap. Reps know the terms,
  // so these say which corners in what order and nothing else — the per-point
  // labels in camera.tsx carry the rest, one at a time (user, 2026-09-02).
  // The two qualifiers that survived the trim each have a documented mis-click
  // behind them: the roof's OUTER edge vs the ceiling, and the corner-post top
  // being worth a guess only when the post is really there.
  let subLine: string | null = null;
  if (inTracePhase) {
    // Points 1 and 2 are POSITIONAL (far-left top, far-right top), so these name
    // them by the corner they sit on, the same names as their point labels.
    // GENERIC on purpose (user, 2026-11-04): the rep traces the top of what
    // they are building, which is not always the roofline (a solid gable
    // already there is not traced). No shape words; training covers it.
    subLine = `Top ${ends.left} → trace the line your new walls will go up to → Top ${ends.right}, then Done Tracing.`;
  } else if (wallCount === 3 && pointsPlaced === 0) {
    subLine =
      "4 corners on the house, lined up on a siding course. Then 2 ground points, right then left." +
      (underExisting ? " Then trace the roofline." : "");
  } else if (needsRoofTrace && !allPlaced && pointsPlaced === 0) {
    subLine = `Wall ${side} runs to the house, Wall ${front} runs across it. 5 corners, then trace the roofline.`;
  } else if (!needsRoofTrace && wallCount !== 1 && pointsPlaced === 0) {
    subLine = `Wall ${side} runs to the house, Wall ${front} runs across it. 4 corners, then the ground point at the near corner.`;
  } else if (!needsRoofTrace && wallCount === 1 && pointsPlaced === 0) {
    subLine = "The four corners of the nook opening";
  } else if (cornerTopOpen) {
    // The optional corner top (off unless CAPTURE_CORNER_TOP_POINT). Worth it
    // only when the post is really in the photo — on a new build there's nothing
    // to click and a guess drags the whole solve toward it, so confirming with
    // the required points is the right move there.
    subLine =
      "Post already built? Add point 6 on its top. Nothing there yet? Just confirm — a guess drags the solve.";
  } else if (pointsPlaced > 0 && !allPlaced) {
    // NOT "tap to remove" any more: touching a marker drags it. That hint
    // outlived the tap-to-truncate behaviour it described.
    subLine = "Drag any point to adjust it";
  }

  if (compact) {
    return (
      <View style={[styles.banner, styles.bannerCompact]} pointerEvents="none" accessibilityLiveRegion="polite">
        <Text style={styles.mainText} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {mainLine}
        </Text>
        {subLine && (
          <Text style={[styles.subText, styles.subCompact]} numberOfLines={2} maxFontSizeMultiplier={1.3}>
            {subLine}
          </Text>
        )}
      </View>
    );
  }
  if (!sketch) {
    return (
      <View style={styles.banner} pointerEvents="none" accessibilityLiveRegion="polite">
        <Text style={styles.mainText}>{mainLine}</Text>
        {subLine && <Text style={styles.subText}>{subLine}</Text>}
      </View>
    );
  }
  return (
    <View style={[styles.banner, styles.bannerRow]} pointerEvents="none" accessibilityLiveRegion="polite">
      <CaptureSketch {...sketch} />
      <View style={styles.textCol}>
        <Text style={[styles.mainText, styles.left]}>{mainLine}</Text>
        {subLine && <Text style={[styles.subText, styles.left]}>{subLine}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: "absolute",
    top: 24,
    left: 16,
    right: 16,
    backgroundColor: "rgba(15,18,21,0.86)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    borderRadius: 12,
    padding: 12,
    alignItems: "center",
    gap: 4,
  },
  // Short screen: hugging the top, tighter padding (camera.tsx's photo area
  // starts under it: photoAreaShort).
  bannerCompact: { top: 6, paddingVertical: 6, paddingHorizontal: 12, gap: 2 },
  subCompact: { fontSize: FontSize.small },
  // With the sketch: sketch on the left, the words beside it.
  bannerRow: { flexDirection: "row", gap: 14, paddingVertical: 8, paddingHorizontal: 14 },
  textCol: { flex: 1, gap: 2 },
  left: { textAlign: "left" },
  mainText: {
    color: "#fff",
    fontSize: FontSize.callout,
    textAlign: "center",
    fontWeight: "600",
  },
  subText: {
    color: "rgba(255,255,255,0.68)",
    fontSize: FontSize.body,
    textAlign: "center",
  },
});
