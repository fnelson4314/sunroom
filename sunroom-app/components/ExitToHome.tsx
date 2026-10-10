import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { useDesignSession } from "@/contexts/DesignSession";
import { confirmLeave } from "@/utils/confirm";
import { goHome } from "@/utils/goHome";
import { openSaveDraft, saveBeforeLeaving } from "@/utils/leaveSaver";
import { Pressable, StyleSheet } from "react-native";

// "Leave this design" escape hatch, in the header of EVERY flow screen.
//
// A red-outlined HOME icon (user request 2026-08-27, replacing the labelled
// "✕ Exit" they had asked for on 2026-08-23 and then lived with). The colour is
// the part that matters and does not change: FlowNav (the centre dropdown) is
// the blue "way forward" through the steps, and blue is the app's only
// interactive colour — so this, the way OUT, stays outlined in the danger
// colour rather than competing as a second blue control.
//
// The icon is `home`, not `x`: it names the destination. Note the house glyph
// also means "a session" in the home list, so the round red frame is doing real
// work here — it is what stops this reading as "the customer's house".
//
// `goHome()` — the same "go home" the New Design buttons in editor/quote and
// session detail use. It is NOT a bare `router.dismissAll()`: that dispatches
// POP_TO_TOP, which is dropped in silence when there is nothing to pop, and
// that is the stack you get after a reload. See utils/goHome.ts.

export type FlowScreen = "camera" | "configure" | "preview" | "generate" | "editor" | "quote";

/**
 * WHAT LEAVING COSTS, by screen and by whether the design has a row, said
 * exactly (user, 2026-10-08: the old "anything you've changed since your last
 * render will be lost" was false -- edits ARE saved -- and scared reps). A
 * warning people learn is false is one they stop reading, so every line here
 * is a fact about the code:
 *
 *   no row      Nothing is in the sessions list. Leaving really does discard
 *               the photo, the points and the configuration. Red, as before.
 *               On the configurator it also OFFERS the save (offerSave): the
 *               dialog's main button is "Save & exit", the same save box as
 *               the footer button of that name (user, 2026-10-08). Telling
 *               the rep to go and find a button was a detour, and named one
 *               ("Save draft") that is not on the screen.
 *   configure   Home SAVES FIRST (leaveSaver) and then leaves, so "saved" is
 *               true including the edit made a second ago. The render is not
 *               redrawn, and it says so when there is one.
 *   camera      Points re-plotted here reach the row only when the rep
 *               continues to the design; the saved design itself is safe.
 *   generate    The row exists (the screen creates it first) and the render
 *               runs on the server whether or not anyone is watching.
 *   the rest    Nothing on them is unsaved: the configurator saved on the way
 *               out, versions and renders are rows, quote inputs save as typed.
 *
 * Exported pure so the test can sweep every case.
 */
export function leaveCopy(
  screen: FlowScreen,
  saved: boolean,
  hasRender: boolean,
): {
  title: string;
  message: string;
  confirmText: string;
  destructive: boolean;
  /** Show "Save & exit" as the dialog's main button. */
  offerSave: boolean;
} {
  if (!saved && screen !== "generate")
    return {
      title: "Leave without saving?",
      message:
        "This design hasn't been saved yet. Leaving without saving discards " +
        "the photo, the plotted points and everything you've configured.",
      confirmText: "Discard & leave",
      destructive: true,
      offerSave: screen === "configure",
    };
  if (screen === "configure")
    return {
      title: "Go to home?",
      message:
        "Your design will be saved to your sessions, including the changes " +
        "you just made." +
        (hasRender ? " The render stays as it is until you generate again." : ""),
      confirmText: "Save & go home",
      destructive: false,
      offerSave: false,
    };
  if (screen === "camera")
    return {
      title: "Go to home?",
      message:
        "Your saved design stays in your sessions. Points you've moved on " +
        "this screen are only kept once you continue to the design.",
      confirmText: "Go home",
      destructive: false,
      offerSave: false,
    };
  if (screen === "generate")
    return {
      title: "Go to home?",
      message:
        "The render keeps going and will show up in your sessions when it's done.",
      confirmText: "Go home",
      destructive: false,
      offerSave: false,
    };
  return {
    title: "Go to home?",
    message: "Everything is saved in your sessions. You can pick up where you left off.",
    confirmText: "Go home",
    destructive: false,
    offerSave: false,
  };
}

export default function ExitToHome({ screen }: { screen: FlowScreen }) {
  const { draftId, lastRender, resetSession } = useDesignSession();
  const saved = !!draftId || !!lastRender;

  const leave = () => {
    const copy = leaveCopy(screen, saved, !!lastRender);
    confirmLeave(
      copy.message,
      async () => {
        // Only the configurator has edits that are not on the row yet, and
        // only it may write: see utils/leaveSaver.ts for why.
        if (screen === "configure") await saveBeforeLeaving();
        goHome();
        // DISCARD MEANS DISCARD: an unsaved design is also kept on the device
        // so a refresh cannot lose it (services/sessionRecovery), and leaving
        // through this button is the rep saying to throw it away. Reset AFTER
        // navigating, so the screen being left never re-renders empty.
        if (!saved && screen !== "generate") resetSession(null);
      },
      {
        title: copy.title,
        confirmText: copy.confirmText,
        destructive: copy.destructive,
        alt: copy.offerSave ? { text: "Save & exit", onPress: () => openSaveDraft() } : undefined,
      },
    );
  };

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
