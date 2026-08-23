import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

type Props = {
  title: string;
  hint?: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
};

// The one chevron-header expand/collapse idiom (WallBuilder's pre-existing
// "Panel Details" section is the reference), replacing three coexisting
// collapsible implementations across WallBuilder/ScreenRoomBuilder.
export default function Collapsible({ title, hint, expanded, onToggle, children }: Props) {
  return (
    <View style={[styles.card, expanded && styles.cardExpanded]}>
      <TouchableOpacity
        style={styles.header}
        onPress={onToggle}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={title}
      >
        <View style={styles.headText}>
          <Text style={styles.label}>{title}</Text>
          {hint ? <Text style={styles.hint}>{hint}</Text> : null}
        </View>
        <Icon
          name={expanded ? "chevron-up" : "chevron-down"}
          size="md"
          color={expanded ? Colors.primary : Colors.text.tertiary}
        />
      </TouchableOpacity>
      {expanded && <View style={styles.body}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  // Open is a state worth seeing at a glance in a long configurator step.
  cardExpanded: { borderColor: Colors.primary + "55" },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
  },
  headText: { flex: 1, gap: 2 },
  label: {
    fontSize: FontSize.callout,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  hint: { fontSize: FontSize.caption, color: Colors.text.tertiary },
  body: { borderTopWidth: Hairline.thin, borderTopColor: Colors.border },
});
