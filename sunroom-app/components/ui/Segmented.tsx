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
  fill = false,
  counts = true,
  lines = 1,
}: {
  options: readonly { key: K; label: string; count?: number }[];
  value: K;
  onChange: (key: K) => void;
  accessibilityLabel?: string;
  /** Run the full width of its row, the segments sharing it (a phone). */
  fill?: boolean;
  /** Show the counts. Off where they do not fit beside the words. */
  counts?: boolean;
  /**
   * Lines a label may take. Two for a label of several words ("Studio: wings
   * on A and C" needs 178 pt; half an iPhone SE row is about 146, and the 80%
   * shrink below does not save it at a larger text size, 2026-12-14). One for
   * single words, which would break mid-word.
   */
  lines?: 1 | 2;
}) {
  // A phone: the iOS-style full-width switch. Its content width at the
  // default text size was 336 of a 375 phone's 343, so a larger text size or
  // a narrower phone pushed "Archived" off the edge (user's dad's iPhone,
  // 2026-12-11). Filled, the segments share the row and never run past it.
  return (
    <View
      style={[styles.track, fill && styles.trackFill]}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
    >
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.count ? `${o.label}, ${o.count}` : o.label}
            style={({ hovered }: any) => [
              styles.seg,
              fill && styles.segFill,
              hovered && !on && styles.segHover,
              on && styles.segOn,
            ]}
          >
            <Text
              style={[styles.label, fill && styles.labelFill, lines > 1 && styles.labelWrap, on && styles.labelOn]}
              numberOfLines={lines}
              maxFontSizeMultiplier={1.3}
              // iOS: shrink a little before cutting a word short.
              adjustsFontSizeToFit={fill}
              minimumFontScale={0.8}
            >
              {o.label}
            </Text>
            {counts && o.count !== undefined && o.count > 0 ? (
              <Text style={[styles.count, on && styles.countOn]} maxFontSizeMultiplier={1.3}>
                {o.count}
              </Text>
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
  // In a row (home's filter line) the width comes from growing, not stretch.
  trackFill: { alignSelf: "stretch", flexGrow: 1, flexShrink: 1, minWidth: 0 },
  segFill: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "auto",
    minWidth: 0,
    justifyContent: "center",
    // Tight: at 320 wide with larger text the four words need all of it.
    paddingHorizontal: Space.xs,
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
  labelFill: { flexShrink: 1, minWidth: 0 },
  labelWrap: { textAlign: "center", paddingVertical: Space.xs },
  labelOn: { color: Colors.text.primary, fontWeight: "600" },
  count: {
    fontSize: FontSize.tiny,
    fontWeight: "600",
    color: Colors.text.tertiary,
  },
  countOn: { color: Colors.text.secondary },
});
