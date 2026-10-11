import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import { Pressable, StyleSheet, Text, View } from "react-native";

/**
 * A small count, changed a step at a time: minus, the number, plus.
 *
 * For counts the rep adjusts by one or two from a sensible default (a cover's
 * posts), where a keyboard is slower than two taps and a typed value would have
 * to be corrected afterwards anyway. `step` lets a count that must stay odd move
 * in twos, so it can never pass through a wrong value on the way.
 */
export default function Stepper({
  value,
  onChange,
  min,
  max = 99,
  step = 1,
  accessibilityLabel,
}: {
  value: number;
  onChange: (next: number) => void;
  min: number;
  max?: number;
  step?: number;
  accessibilityLabel: string;
}) {
  const canDec = value - step >= min;
  const canInc = value + step <= max;
  return (
    <View
      style={styles.row}
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ now: value, min, max }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "increment" && canInc) onChange(value + step);
        if (e.nativeEvent.actionName === "decrement" && canDec) onChange(value - step);
      }}
    >
      <Pressable
        onPress={() => canDec && onChange(value - step)}
        disabled={!canDec}
        accessibilityRole="button"
        accessibilityLabel={`Fewer: ${accessibilityLabel}`}
        hitSlop={4}
        style={({ pressed, hovered }: any) => [
          styles.btn,
          styles.btnLeft,
          (pressed || hovered) && canDec && styles.btnActive,
          !canDec && styles.btnOff,
        ]}
      >
        <Icon name="minus" size="sm" color={canDec ? Colors.primary : Colors.text.tertiary} />
      </Pressable>
      <View style={styles.value}>
        <Text style={styles.valueText}>{value}</Text>
      </View>
      <Pressable
        onPress={() => canInc && onChange(value + step)}
        disabled={!canInc}
        accessibilityRole="button"
        accessibilityLabel={`More: ${accessibilityLabel}`}
        hitSlop={4}
        style={({ pressed, hovered }: any) => [
          styles.btn,
          styles.btnRight,
          (pressed || hovered) && canInc && styles.btnActive,
          !canInc && styles.btnOff,
        ]}
      >
        <Icon name="plus" size="sm" color={canInc ? Colors.primary : Colors.text.tertiary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "stretch",
    height: 44,
    borderWidth: Hairline.thick,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
    overflow: "hidden",
    alignSelf: "flex-start",
  },
  btn: {
    width: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  btnLeft: { borderRightWidth: Hairline.base, borderRightColor: Colors.border },
  btnRight: { borderLeftWidth: Hairline.base, borderLeftColor: Colors.border },
  btnActive: { backgroundColor: Colors.primaryTint },
  btnOff: { backgroundColor: Colors.surfaceAlt },
  value: {
    minWidth: 48,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  valueText: {
    ...Numeric,
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
});
