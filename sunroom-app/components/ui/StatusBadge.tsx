import Icon, { IconName } from "@/components/ui/Icon";
import { statusColor, statusLabel } from "@/constants/Status";
import { Radius } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { StyleSheet, Text, View } from "react-native";

// A TAG, not a pill (2026-10 redesign). It used to be a fully rounded pill with
// a border and an icon in front of every status, which on a list of twelve
// sessions put twelve outlined capsules down the right edge, each with its own
// glyph: the badge row was louder than the names. Now it is a small square
// tag: tinted ground, coloured label, nothing else. The colour and the word
// carry it.
//
// The one icon left is the one that MOVES: a render in progress is the only
// status that changes while the rep is looking at it.
const STATUS_ICONS: Record<string, IconName> = {
  generating: "loader",
  queued: "clock",
};

export default function StatusBadge({ status }: { status: string }) {
  const color = statusColor(status);
  const icon = STATUS_ICONS[status];
  return (
    <View style={[styles.badge, { backgroundColor: color + "16" }]}>
      {icon ? <Icon name={icon} size="xs" color={color} /> : null}
      <Text style={[styles.text, { color }]} numberOfLines={1}>
        {statusLabel(status)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radius.sm - 2,
  },
  text: {
    fontSize: FontSize.caption,
    fontWeight: "600",
  },
});
