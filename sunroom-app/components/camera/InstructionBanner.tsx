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
  const { left, right, side, front } = wallLetters(wallCombo);

  let subLine: string | null = null;
  if (inTracePhase) {
    // Points 1 and 2 are POSITIONAL (far-left top, far-right top), so these name
    // the walls by letter — "the side wall" would point at the wrong one on BC.
    subLine =
      existingRoof === "gable"
        ? `Now trace the underside of the existing roof: start at point 1 (top of Wall ${left}), tap upward to the roof PEAK, then back down to point 2 (top of Wall ${right}). Then tap “Done Tracing”.`
        : `Now trace the underside of the existing roof: tap along its slope from point 1 (top of Wall ${left}) across to point 2 (top of Wall ${right}), following the eave. Then tap “Done Tracing”.`;
  } else if (needsRoofTrace && !allPlaced && pointsPlaced === 0) {
    subLine = `Under-Existing: two walls form an L. Wall ${side} runs back to the house, Wall ${front} runs parallel to the house. First place the 5 corner points, then you'll trace the existing roofline above them.`;
  } else if (!needsRoofTrace && wallCount === 3 && pointsPlaced === 0) {
    subLine =
      "Three walls on a flat house wall. First trace the SQUARE where the room " +
      "meets the house (points 1-4: top-left, top-right, bottom-right, " +
      "bottom-left) - use a siding course or brick line to keep it straight. " +
      "Then tap the two ground flags marking the outer corners: point 5 on the " +
      "RIGHT (walls B and C), point 6 on the LEFT (walls A and B)." +
      (underExisting
        ? " Last, points 7 and 8 on the OUTER EDGE of the existing roof at" +
          " each front corner - the gutter or fascia line, OUT PAST the posts" +
          " and higher up the photo than the ceiling. The overhang gets cut" +
          " off there, so that edge is where the new walls stop. Tapping the" +
          " ceiling straight above the flags instead leaves a gap under the" +
          " roof."
        : "");
  } else if (!needsRoofTrace && wallCount !== 1 && pointsPlaced === 0) {
    subLine = `The two visible walls form an L: Wall ${side} is the SIDE wall running back to the house, Wall ${front} runs parallel to the house. Place points 1-4 at their top and bottom corners (top-left, top-right, bottom-right, bottom-left), then point 5 (green) on the ground at the nearest corner where the two walls meet.${
      wallCount === 3
        ? " (3-wall: you capture these two visible walls now; the 3rd wall is priced/added later in the configurator.)"
        : ""
    }`;
  } else if (!needsRoofTrace && wallCount === 1 && pointsPlaced === 0) {
    subLine = "Trace the nook corners where the sunroom will attach";
  } else if (cornerTopOpen) {
    // The optional corner top (off unless CAPTURE_CORNER_TOP_POINT). Worth it
    // only when the post is really in the photo — on a new build there's nothing
    // to click and a guess drags the whole solve toward it, so confirming with
    // the required points is the right move there.
    subLine =
      "Re-creating a structure that's already built (LORA capture)? Add point 6 on the TOP of that corner post. It stops the drawn corner sitting low. Building new with nothing there yet? Just confirm.";
  } else if (pointsPlaced > 0 && !allPlaced) {
    subLine = "Tap an existing point to remove it and re-place from there";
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
