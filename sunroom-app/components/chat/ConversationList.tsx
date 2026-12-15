import { Colors } from "@/constants/Colors";
import { Hairline, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import type { Conversation } from "@/services/api";
import { initials, listTime } from "@/utils/chat";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from "react-native";

/**
 * A manager's inbox: one row per rep, newest first, like iMessage (user,
 * 2026-12-15). Reps who have not written yet follow, so a manager can start
 * a conversation with anyone.
 */
export default function ConversationList({
  convos,
  selected,
  onPick,
  style,
}: {
  convos: Conversation[] | null;
  selected?: string | null;
  onPick: (repId: string) => void;
  style?: ViewStyle;
}) {
  if (convos === null) {
    return (
      <View style={[styles.wrap, style]}>
        <ActivityIndicator color={Colors.primary} style={{ marginTop: Space.lg }} />
      </View>
    );
  }
  return (
    <ScrollView style={[styles.wrap, style]}>
      {convos.length === 0 ? <Text style={styles.empty}>No reps to message yet.</Text> : null}
      {convos.map((c) => {
        const unread = c.unread > 0;
        const preview = c.last_at
          ? `${c.last_mine ? "You: " : ""}${c.last_body}`
          : "No messages yet";
        return (
          <Pressable
            key={c.rep_id}
            onPress={() => onPick(c.rep_id)}
            accessibilityRole="button"
            accessibilityLabel={`${c.name}${unread ? `, ${c.unread} unread` : ""}`}
            style={({ pressed }) => [
              styles.row,
              selected === c.rep_id && styles.rowOn,
              pressed && { backgroundColor: Colors.surfaceAlt },
            ]}
          >
            <View style={styles.dotCol}>{unread ? <View style={styles.dot} /> : null}</View>
            <View style={styles.avatar}>
              <Text style={styles.avatarText} maxFontSizeMultiplier={1.3}>{initials(c.name)}</Text>
            </View>
            <View style={styles.main}>
              <View style={styles.top}>
                <Text style={[styles.name, unread && styles.strong]} numberOfLines={1}>{c.name}</Text>
                <Text style={styles.when} maxFontSizeMultiplier={1.3}>{listTime(c.last_at)}</Text>
              </View>
              <View style={styles.top}>
                <Text style={[styles.preview, !c.last_at && styles.quiet, unread && styles.previewUnread]} numberOfLines={2}>
                  {preview}
                </Text>
                {unread ? (
                  <View style={styles.count}>
                    <Text style={styles.countText} maxFontSizeMultiplier={1.3}>{c.unread > 9 ? "9+" : c.unread}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: Colors.surface },
  empty: { padding: Space.lg, fontSize: FontSize.small, color: Colors.text.secondary, textAlign: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingRight: Space.md,
    paddingVertical: Space.md,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  rowOn: { backgroundColor: Colors.primaryTint },
  dotCol: { width: 14, alignItems: "flex-end" },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: Colors.primary },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.chrome,
  },
  avatarText: { color: Colors.white, fontSize: FontSize.tiny, fontWeight: "700" },
  main: { flex: 1, minWidth: 0, gap: 2 },
  top: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  name: { flex: 1, fontSize: FontSize.body, fontWeight: "600", color: Colors.text.primary },
  strong: { fontWeight: "800" },
  when: { fontSize: FontSize.micro, color: Colors.text.tertiary },
  preview: { flex: 1, fontSize: FontSize.small, color: Colors.text.secondary, lineHeight: 19 },
  previewUnread: { color: Colors.text.primary },
  quiet: { fontStyle: "italic", color: Colors.text.tertiary },
  count: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.accent,
  },
  countText: { color: Colors.white, fontSize: FontSize.tiny, fontWeight: "700" },
});
