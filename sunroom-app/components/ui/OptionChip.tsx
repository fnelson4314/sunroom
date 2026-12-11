import { Colors } from "@/constants/Colors";
import { Hairline, Motion, Radius, Space } from "@/constants/Theme";
import { FontSize, LineHeight, leading } from "@/constants/Typography";
import { usePressScale } from "@/hooks/usePressScale";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

type Props = {
  label: string;
  description?: string;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
  // A 2-item decision and a 4+-item decision read identically today (one
  // minWidth for every grid). Size lets a bigger/rarer decision (e.g. product
  // line) read differently from a small binary choice (e.g. a yes/no toggle
  // rendered as chips), without inventing a new visual language per step.
  size?: "compact" | "regular" | "wide";
  /**
   * A small drawing of the choice (components/ui/Pictogram.tsx), shown above
   * the label. For choices that are SHAPES - a roof, a wall layout - where a
   * line drawing answers "which one is that" faster than its name does.
   */
  art?: (selected: boolean) => React.ReactNode;
};

// A CHOICE TILE: one of a set, exactly one of which is picked. It used to mark
// the pick with a full blue wash, a blue border and a check, which on a step with
// three grids put a blue block in every row. Now the tile stays white and the
// pick is a RADIO, the control people already read as "one of these": a filled
// ring in the corner plus a brand-coloured outline. Two cues, neither of them
// colour alone, and the label stays ink so it reads at the same weight as the
// rest of the screen.
export default function OptionChip({
  label,
  description,
  selected,
  disabled,
  onPress,
  size = "regular",
  art,
}: Props) {
  const press = usePressScale();

  return (
    <Pressable
      style={sizeStyles[size]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      accessibilityLabel={description ? `${label}. ${description}` : label}
      {...press.handlers}
    >
      {({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => (
        <Animated.View
          style={[
            styles.card,
            padStyles[size],
            hovered && !selected && !disabled && styles.hovered,
            selected && styles.selected,
            pressed && !disabled && !selected && styles.pressed,
            disabled && styles.disabled,
            press.style,
          ]}
        >
          {art ? <View style={styles.art}>{art(!!selected)}</View> : null}
          <View style={styles.headRow}>
            <View style={styles.text}>
              <Text style={styles.name}>{label}</Text>
              {description ? <Text style={styles.desc}>{description}</Text> : null}
            </View>
            <Radio on={!!selected} />
          </View>
        </Animated.View>
      )}
    </Pressable>
  );
}

/** The radio mark itself, exported for the few hand-built choice rows. */
export function Radio({ on }: { on: boolean }) {
  return (
    <View style={[styles.radio, on && styles.radioOn]}>
      {on ? <View style={styles.radioDot} /> : null}
    </View>
  );
}

// maxWidth: a card is never wider than its row. Its text's one-line width
// is its starting size in the wrapping row, so with a long description at a
// larger text size it ran off a 320 wide phone instead of wrapping (2026-12-11).
const sizeStyles = StyleSheet.create({
  compact: { minWidth: "31%", maxWidth: "100%", flexGrow: 1 },
  regular: { minWidth: "47%", maxWidth: "100%", flexGrow: 1 },
  wide: { minWidth: "100%" },
});

const padStyles = StyleSheet.create({
  compact: { paddingVertical: Space.md, paddingHorizontal: Space.md },
  regular: { paddingVertical: 14, paddingHorizontal: Space.lg },
  wide: { paddingVertical: 14, paddingHorizontal: Space.lg },
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    // Always 1.5 so selecting does not nudge the layout by half a pixel.
    borderWidth: Hairline.thick,
    borderColor: Colors.border,
    gap: Space.md,
    // RNW only: lets hover/selection ease rather than snap.
    transitionDuration: `${Motion.fast}ms`,
    transitionProperty: "border-color, background-color",
  } as any,
  hovered: { borderColor: Colors.borderStrong },
  selected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryWash,
  },
  pressed: { backgroundColor: Colors.surfaceAlt },
  disabled: { opacity: 0.45 },
  art: { alignItems: "flex-start" },
  headRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: Space.md,
  },
  text: { flex: 1, gap: 2 },
  name: {
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  desc: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
    lineHeight: leading(FontSize.small, LineHeight.body),
  },
  radio: {
    width: 20,
    height: 20,
    marginTop: 1,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  radioOn: { borderColor: Colors.primary, borderWidth: 6 },
  radioDot: { width: 0, height: 0 },
});
