import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { useDesignSession } from "@/contexts/DesignSession";
import { confirmLeave } from "@/utils/confirm";
import { goHome } from "@/utils/goHome";
import { Pressable, StyleSheet } from "react-native";

// "Leave this design" escape hatch, in the header of EVERY flow screen.
//
// A red-outlined HOME icon (user request 2026-08-27, replacing the labelled
// "✕ Exit" they had asked for on 2026-08-23 and then lived with). The colour is
// the part that matters and does not change: FlowNav (the centre dropdown) is
// the blue "way forward" through the steps, and blue is the app's only
// interactive colour — so this, the way OUT, stays outlined in the danger
// colour rather than competing as a second blue control. Before a render exists
// nothing on this path is saved, and the button has to look like the one that
// can cost you the appointment.
//
// The icon is `home`, not `x`: it names the destination. Note the house glyph
// also means "a session" in the home list, so the round red frame is doing real
// work here — it is what stops this reading as "the customer's house".
//
// The warning is not decorative, and it is now literally true: a draft row is
// written ONLY by an explicit "Save draft" or by generating (which needs a row
// to hang the render on). The flow menu used to write one too, which put
// unasked-for "Untitled Configuration" rows in the session list; it now keeps
// in-progress work in the shared session instead. So a user who leaves from
// Photo/Configure really does lose the photo, the plotted points and the
// configuration.
//
// `goHome()` — the same "go home" the New Design buttons in editor/quote and
// session detail use. It is NOT a bare `router.dismissAll()`: that dispatches
// POP_TO_TOP, which is dropped in silence when there is nothing to pop, and
// that is the stack you get after a reload. See utils/goHome.ts.
export default function ExitToHome() {
  const { lastRender } = useDesignSession();

  // Warn on every step, but never lie about WHAT is lost. Before a render, the
  // configuration only lives in memory, so leaving throws the design away. Once
  // a render exists the design is in the user's sessions and only the unsaved
  // edits on top of it go — saying "you'll lose everything" there would be
  // false, and a warning people learn is false is a warning they stop reading.
  // (Deliberately no "nothing has been saved yet": by the Generate screen a
  // session row already exists, so that claim would be wrong on one of the very
  // steps this button appears on.)
  const saved = !!lastRender;
  const leave = () =>
    confirmLeave(
      saved
        ? "Anything you've changed since your last render will be lost. The " +
          "generated design itself stays in your sessions."
        : "You'll lose this design: the photo, the plotted points and " +
          "everything you've configured. This can't be undone.",
      goHome,
      {
        title: saved ? "Leave this design?" : "Leave and lose your progress?",
        confirmText: "Discard & leave",
      },
    );

  return (
    <Pressable
      onPress={leave}
      hitSlop={10}
      accessibilityRole="button"
      // The only name this control has now that the label is gone. Not
      // optional: an icon alone is not a name.
      accessibilityLabel="Leave this design and go back to the home screen"
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Icon name="home" size="lg" color={Colors.accentDark} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Square dimensions, not a pill with one glyph rattling around inside it.
  // 44 is the platform minimum touch target on both iOS and Android, which is
  // the right size for the one control a rep reaches for while talking to a
  // customer; hitSlop above widens it further.
  //
  // marginRight is the SCREEN GUTTER (Space.lg = 16), the same inset every
  // screen's content uses, so the button lines up with the column edge instead
  // of sitting tight against the display.
  button: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.pill,
    borderWidth: Hairline.thick,
    borderColor: Colors.accent,
    backgroundColor: Colors.accentTint,
    marginRight: Space.lg,
  },
  pressed: { backgroundColor: "#F8D5D3" },
});
