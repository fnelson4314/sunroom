import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { StyleSheet, Text, View } from "react-native";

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
 */
export default function BlockedNote({
  reasons,
  tone = "blocked",
}: {
  reasons: string[];
  /** "blocked" = can't proceed yet. "info" = works, but worth knowing. */
  tone?: "blocked" | "info";
}) {
  if (reasons.length === 0) return null;
  const isInfo = tone === "info";
  const color = isInfo ? Colors.text.secondary : Colors.status.generating;

  return (
    <View style={[styles.box, isInfo && styles.boxInfo]}>
      <Icon
        name={isInfo ? "info" : "alert-circle"}
        size="sm"
        color={color}
        style={styles.icon}
      />
      <View style={styles.list}>
        {reasons.map((r) => (
          <Text key={r} style={[styles.text, { color }]}>
            {r}
          </Text>
        ))}
      </View>
    </View>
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
  list: { flex: 1, gap: 2 },
  text: { fontSize: FontSize.small, lineHeight: 17 },
});
