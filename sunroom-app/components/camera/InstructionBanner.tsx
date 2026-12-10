import Icon, { type IconName } from "@/components/ui/Icon";
import { FontSize } from "@/constants/Typography";
import { useIsPhone } from "@/hooks/useIsPhone";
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

/** What to do now, computed by camera.tsx. `title` is the one thing to read. */
export type Instruction = {
  /** The point's number, in the colour its marker will be. */
  badge?: string;
  icon?: IconName;
  color: string;
  /** "2 of 6", "3 points added". */
  step?: string;
  title: string;
  detail?: string;
};

/** The photo starts here. FIXED, never measured: points are stored in overlay
 *  pixels, so a photo area that moved with the text would move them too. */
export const BANNER_HEIGHT = 108;

type Props = {
  instruction: Instruction;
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
};

// The point-plotting review screen's top banner. Previously five mutually-
// exclusive conditional <Text> blocks in the same visual slot (one of the four
// state combinations below, or the trace-phase hint, or the tap-to-remove
// hint) — now one computed sub-message. Purely presentational: every input
// here is state camera.tsx already computed from its point/phase data: this
// component never touches the touch-responder or geometry math.
export default function InstructionBanner({
  instruction,
  inTracePhase,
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
    subLine = `Wall ${side} runs to the house, Wall ${front} runs across it. 4 corners, then the green ground point.`;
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

  // A point's own explanation first. The orientation line joins it only before
  // the first tap; "drag to adjust" would just be noise beside it.
  const { detail } = instruction;
  const phone = useIsPhone();
  const sub =
    detail && subLine && pointsPlaced === 0 ? `${detail}. ${subLine}` : (detail ?? subLine);

  return (
    // Never takes a touch: a long line may hang over the top of the photo, and
    // the corner the rep wants can be under it.
    <View style={styles.banner} pointerEvents="none" accessibilityLiveRegion="polite">
      <View style={styles.row}>
        <View style={[styles.badge, { backgroundColor: instruction.color }]}>
          {instruction.badge ? (
            <Text style={styles.badgeText}>{instruction.badge}</Text>
          ) : instruction.icon ? (
            <Icon name={instruction.icon} size="lg" color="#fff" />
          ) : null}
        </View>
        <View style={styles.words}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, phone && { fontSize: FontSize.heading }]}>{instruction.title}</Text>
            {instruction.step ? <Text style={styles.step}>{instruction.step}</Text> : null}
          </View>
          {sub ? <Text style={styles.subText}>{sub}</Text> : null}
        </View>
      </View>
    </View>
  );
}

// A SOLID bar across the top, not a see-through card (rep feedback,
// 2026-11-24): grey type on 70% black over a photo was hard to read outdoors.
// The corner's name is the biggest thing on the screen and nothing is dimmed.
const styles = StyleSheet.create({
  banner: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    minHeight: BANNER_HEIGHT,
    justifyContent: "center",
    backgroundColor: "#0B1526",
    borderBottomWidth: 3,
    borderBottomColor: "#fff",
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: 900,
    gap: 16,
  },
  badge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 3,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: "#fff", fontSize: FontSize.title, fontWeight: "800" },
  words: { flexShrink: 1, gap: 2 },
  titleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: 12,
  },
  title: { color: "#fff", fontSize: FontSize.sectionTitle, fontWeight: "800" },
  step: { color: "#fff", fontSize: FontSize.subhead, fontWeight: "600" },
  subText: {
    color: "#fff",
    fontSize: FontSize.label,
    lineHeight: 23,
    fontWeight: "500",
  },
});
