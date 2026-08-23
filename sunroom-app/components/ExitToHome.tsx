import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import { confirmLeave } from "@/utils/confirm";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text } from "react-native";

// "Leave this design" escape hatch, in the header of EVERY flow screen.
//
// Deliberately a LABELLED button, not a bare icon: the salesperson is in front
// of a customer and needs the way out to be obvious, not discovered (user
// request 2026-08-23). FlowNav (the centre dropdown) is for moving BETWEEN
// steps and keeps its filled-blue treatment; this is the way OUT, so it is
// outlined in the danger colour instead of competing as a second solid pill.
//
// The warning is not decorative. Nothing on this path autosaves: the draft row
// is only written when Configure navigates via FlowNav (its onBeforeNavigate
// hook) or on generate, so a user who leaves from Photo/Configure really does
// lose the photo, the plotted points and the configuration.
//
// `router.dismissAll()` — pops the whole stack back to the tab root — is the
// same "go home" the existing New Design buttons in editor/quote use.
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
      () => router.dismissAll(),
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
      accessibilityLabel="Leave this design and go back to the home screen"
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Icon name="x" size="sm" color={Colors.accent} />
      <Text style={styles.label}>Exit</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.xs + 1,
    borderRadius: Radius.pill,
    borderWidth: Hairline.thick,
    borderColor: Colors.accent,
    backgroundColor: Colors.accentTint,
    paddingLeft: Space.sm + 2,
    paddingRight: Space.md,
    paddingVertical: 7,
    marginRight: Space.xs,
  },
  pressed: { backgroundColor: "#F8D5D3" },
  label: {
    fontSize: FontSize.small,
    fontWeight: "800",
    color: Colors.accentDark,
  },
});
