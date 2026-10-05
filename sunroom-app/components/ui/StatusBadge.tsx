import Icon, { IconName } from "@/components/ui/Icon";
import { statusColor, statusLabel } from "@/constants/Status";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { StyleSheet, Text, View } from "react-native";

// A status glyph is real semantic state, not decoration, so each status gets
// the icon that says what it is. Sized down to caption (13px) to match every
// other pill in the app; it was previously set at body (15px) with 3px of
// padding, which read as a button rather than a label.
const STATUS_ICONS: Record<string, IconName> = {
  complete: "check-circle",
  failed: "alert-circle",
  cancelled: "slash",
  generating: "loader",
  queued: "clock",
  draft: "edit-3",
  saved_draft: "bookmark",
  quoted: "file-text",
  sent: "send",
  won: "award",
  lost: "x-circle",
};

export default function StatusBadge({ status }: { status: string }) {
  const color = statusColor(status);
  const icon = STATUS_ICONS[status];
  return (
    <View style={[styles.badge, { backgroundColor: color + "18", borderColor: color + "33" }]}>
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
    gap: 5,
    paddingHorizontal: Space.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    borderWidth: Hairline.base,
  },
  text: {
    fontSize: FontSize.caption,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
});
