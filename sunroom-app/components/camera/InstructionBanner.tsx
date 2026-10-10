import { FontSize } from "@/constants/Typography";
import { StyleSheet, Text, View } from "react-native";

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
  existingRoof: "studio" | "gable";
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
};

// The point-plotting review screen's top banner. Previously five mutually-
// exclusive conditional <Text> blocks in the same visual slot (one of the four
// state combinations below, or the trace-phase hint, or the tap-to-remove
// hint) — now one computed sub-message. Purely presentational: every input
// here is state camera.tsx already computed from its point/phase data: this
// component never touches the touch-responder or geometry math.
export default function InstructionBanner({
  mainLine,
  inTracePhase,
  existingRoof,
  needsRoofTrace,
  underExisting,
  allPlaced,
  pointsPlaced,
  wallCount,
  wallCombo,
  cornerTopOpen,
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
    subLine =
      existingRoof === "gable"
        ? `Top ${ends.left} → up to the PEAK → Top ${ends.right}, then Done Tracing.`
        : `Top ${ends.left} → along the eave → Top ${ends.right}, then Done Tracing.`;
  } else if (needsRoofTrace && !allPlaced && pointsPlaced === 0) {
    subLine = `Under-existing L. Wall ${side} runs to the house, Wall ${front} runs across it. 5 corners, then trace the roofline.`;
  } else if (!needsRoofTrace && wallCount === 3 && pointsPlaced === 0) {
    subLine =
      "Square on the house first (Top A, Top C, Bottom C, Bottom A) — line it " +
      "up on a siding course. Then the two ground flags, right then left." +
      (underExisting
        ? " Top A and Top C go where the roof's underside meets the house." +
          " Last, points 7-8 on the roof's OUTER fascia at each front corner," +
          " out past the posts — not the ceiling above the flags."
        : "");
  } else if (!needsRoofTrace && wallCount !== 1 && pointsPlaced === 0) {
    subLine = `L-shape. Wall ${side} runs to the house, Wall ${front} runs across it. 4 corners, then the green one on the ground at the near corner.`;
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

  return (
    <View style={styles.banner}>
      <Text style={styles.mainText}>{mainLine}</Text>
      {subLine && <Text style={styles.subText}>{subLine}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: "absolute",
    top: 24,
    left: 16,
    right: 16,
    backgroundColor: "rgba(0,0,0,0.7)",
    borderRadius: 10,
    padding: 12,
    alignItems: "center",
    gap: 4,
  },
  mainText: {
    color: "#fff",
    fontSize: FontSize.callout,
    textAlign: "center",
    fontWeight: "600",
  },
  subText: {
    color: "rgba(255,255,255,0.6)",
    fontSize: FontSize.body,
    textAlign: "center",
  },
});
