import { Colors } from "@/constants/Colors";
import { Hairline, Motion, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

/**
 * A SEGMENTED CONTROL: one of a few views of the same thing (2026-10 redesign).
 *
 * Home's All / Drafts / Complete / Archived were four ghost BUTTONS with the
 * selected one tinted, which reads as four actions rather than one switch with
 * four positions. This is the control iOS, Linear and every mail client use for
 * exactly that, so nobody has to learn it.
 */
export default function Segmented<K extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: readonly { key: K; label: string; count?: number }[];
  value: K;
  onChange: (key: K) => void;
  accessibilityLabel?: string;
}) {
  return (
    <View style={styles.track} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={({ hovered }: any) => [
              styles.seg,
              hovered && !on && styles.segHover,
              on && styles.segOn,
            ]}
          >
            <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
              {o.label}
            </Text>
            {o.count !== undefined && o.count > 0 ? (
              <Text style={[styles.count, on && styles.countOn]}>{o.count}</Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const ease =
  Platform.OS === "web"
    ? ({ transitionDuration: `${Motion.fast}ms`, transitionProperty: "background-color, box-shadow" } as any)
    : null;

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    alignSelf: "flex-start",
    backgroundColor: "#E4E8EE",
    borderRadius: Radius.md,
    padding: 3,
    gap: 2,
  },
  seg: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: Space.md,
    minHeight: 34,
    borderRadius: Radius.sm,
    ...ease,
  },
  segHover: { backgroundColor: "rgba(255,255,255,0.55)" },
  segOn: {
    backgroundColor: Colors.surface,
    borderWidth: Hairline.thin,
    borderColor: Colors.border,
    shadowColor: "#0B1A30",
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  label: {
    fontSize: FontSize.small,
    fontWeight: "500",
    color: Colors.text.secondary,
  },
  labelOn: { color: Colors.text.primary, fontWeight: "600" },
  count: {
    fontSize: FontSize.tiny,
    fontWeight: "600",
    color: Colors.text.tertiary,
  },
  countOn: { color: Colors.text.secondary },
});
