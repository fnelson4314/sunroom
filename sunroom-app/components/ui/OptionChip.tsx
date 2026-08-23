import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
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
};

// The Tint + Border selection recipe from DESIGN.md: a tinted background plus
// a matching coloured border marks "selected", never colour alone. A check
// mark now confirms it a third way, so the state survives being glanced at
// across a coffee table and does not depend on colour vision.
export default function OptionChip({
  label,
  description,
  selected,
  disabled,
  onPress,
  size = "regular",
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
      {({ pressed }) => (
        <Animated.View
          style={[
            styles.card,
            padStyles[size],
            selected && styles.selected,
            pressed && !disabled && !selected && styles.pressed,
            disabled && styles.disabled,
            press.style,
          ]}
        >
          <View style={styles.headRow}>
            <Text style={[styles.name, selected && styles.nameSelected]}>{label}</Text>
            {selected ? <Icon name="check" size="sm" color={Colors.primary} /> : null}
          </View>
          {description ? <Text style={styles.desc}>{description}</Text> : null}
        </Animated.View>
      )}
    </Pressable>
  );
}

const sizeStyles = StyleSheet.create({
  compact: { minWidth: "31%", flexGrow: 1 },
  regular: { minWidth: "47%", flexGrow: 1 },
  wide: { minWidth: "100%" },
});

const padStyles = StyleSheet.create({
  compact: { padding: Space.md },
  regular: { padding: Space.lg },
  wide: { padding: Space.lg },
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: Hairline.thick,
    borderColor: Colors.border,
    gap: 3,
  },
  headRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Space.sm,
  },
  selected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
  pressed: { backgroundColor: Colors.background },
  disabled: { opacity: 0.4 },
  name: {
    flexShrink: 1,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  nameSelected: { color: Colors.primary, fontWeight: "700" },
  desc: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
    lineHeight: leading(FontSize.small, LineHeight.body),
  },
});
