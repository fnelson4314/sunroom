import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

/**
 * Why the thing next to this is greyed out.
 *
 * A disabled button with no explanation is a dead end: the rep is standing in
 * someone's back yard with a customer watching, and "Generate" is grey with no
 * reason given. Every disabled primary action in the app pairs with one of
 * these, listing what is still missing in the order the rep would fix it.
 *
 * Renders nothing when `reasons` is empty, so a caller can drop it in
 * unconditionally rather than repeating the same ternary at every call site.
 *
 * Keep the reasons SHORT and ACTIONABLE — name the step and the missing field
 * ("Step 5: wall B needs a height"), not a restatement of the rule ("walls must
 * be dimensioned"). One line each; if there are more than about four, the
 * screen has a bigger problem than this note can explain.
 *
 * `fix` TURNS A COMPLAINT INTO A DOOR (user, 2026-09-27). Given a reason it
 * returns the handler that goes to wherever that reason is fixed, or null. A
 * row with a handler becomes a button with a chevron; a row without one is the
 * plain text it always was, which is why a caller that knows no routes (the
 * preview screen) passes nothing and is unchanged.
 *
 * This component owns NO routing knowledge on purpose: it is rendered from two
 * screens whose targets have nothing in common, and the one that can navigate
 * is the one holding the step state.
 */
export default function BlockedNote({
  reasons,
  tone = "blocked",
  fix,
  maxHeight,
}: {
  reasons: string[];
  /** "blocked" = can't proceed yet. "info" = works, but worth knowing. */
  tone?: "blocked" | "info";
  /** Where this reason is fixed, or null for a row that cannot be jumped to. */
  fix?: (reason: string) => (() => void) | null;
  /**
   * The tallest the list may be before it scrolls inside the box. In a
   * footer that never shrinks, three long reasons at the largest text took
   * the whole of a small iPhone and pushed the buttons under them off the
   * bottom (sweep, 2026-12-14).
   */
  maxHeight?: number;
}) {
  if (reasons.length === 0) return null;
  const isInfo = tone === "info";
  const color = isInfo ? Colors.text.secondary : Colors.status.generating;
  const rows = <Rows reasons={reasons} color={color} fix={fix} />;

  return (
    <View style={[styles.box, isInfo && styles.boxInfo]}>
      <Icon
        name={isInfo ? "info" : "alert-circle"}
        size="sm"
        color={color}
        style={styles.icon}
      />
      {maxHeight ? (
        <ScrollView style={[styles.list, { maxHeight }]} contentContainerStyle={styles.listInner} nestedScrollEnabled>
          {rows}
        </ScrollView>
      ) : (
        <View style={[styles.list, styles.listInner]}>{rows}</View>
      )}
    </View>
  );
}

function Rows({
  reasons,
  color,
  fix,
}: {
  reasons: string[];
  color: string;
  fix?: (reason: string) => (() => void) | null;
}) {
  return (
    <>
      {reasons.map((r) => {
        const go = fix?.(r);
        if (!go)
          return (
            <Text key={r} style={[styles.text, { color }]}>
              {r}
            </Text>
          );
        return (
          <Pressable
            key={r}
            onPress={go}
            accessibilityRole="button"
            accessibilityHint="Goes to the step where this is fixed"
            // The rows sit 2px apart in a small box, so the target is grown
            // rather than the row: a taller row would space the list out and
            // make four reasons a scroll of their own.
            hitSlop={6}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Text style={[styles.text, styles.rowText, { color }]}>{r}</Text>
            <Icon name="chevron-right" size="sm" color={color} />
          </Pressable>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Space.sm,
    backgroundColor: Colors.surfaceAlt,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
  boxInfo: { backgroundColor: "transparent", borderColor: "transparent" },
  // Nudge the icon onto the first line's optical centre.
  icon: { marginTop: 1 },
  list: { flex: 1 },
  listInner: { gap: 2 },
  text: { fontSize: FontSize.small, lineHeight: 17 },
  row: { flexDirection: "row", alignItems: "center", gap: Space.xs },
  // The text takes the room and the chevron sits at the end, so every row's
  // affordance lines up whatever the reason says.
  rowText: { flex: 1 },
  pressed: { opacity: 0.55 },
});
