import StepDots, { StepDotItem } from "@/components/ui/StepDots";
import { Colors } from "@/constants/Colors";
import { Hairline, Motion, Radius, Space } from "@/constants/Theme";
import { FontSize, Numeric, Overline } from "@/constants/Typography";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useEffect, useMemo, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";

type Props = {
  currentStep: number; // 1-based position within the VISIBLE steps
  totalSteps: number; // count of visible steps (may be < 9 when steps are skipped)
  stepLabels: string[]; // labels for each visible step, length === totalSteps
  onStepPress: (step: number) => void; // 1-based position within visible steps
};

export default function StepIndicator({
  currentStep,
  totalSteps,
  stepLabels,
  onStepPress,
}: Props) {
  const currentLabel = stepLabels[currentStep - 1] ?? "";
  const reduced = useReducedMotion();
  const pct = totalSteps > 0 ? currentStep / totalSteps : 0;
  const progress = useRef(new Animated.Value(pct)).current;

  // The bar slides to the new step rather than jumping. This is the one place
  // motion carries information: it shows how far the step just moved, and in
  // which direction, which a hard cut does not.
  useEffect(() => {
    if (reduced) {
      progress.setValue(pct);
      return;
    }
    const anim = Animated.timing(progress, {
      toValue: pct,
      duration: Motion.base,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // animating width, which the native driver cannot do
    });
    anim.start();
    return () => anim.stop();
  }, [pct, reduced, progress]);

  // Built once: an inline interpolation is a fresh animated node on every
  // render. This one is JS-driven so it would not freeze, but keeping every
  // interpolation stable is the rule now (see Skeleton / generate's StatusMark).
  const width = useMemo(
    () => progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
    [progress],
  );

  const items: StepDotItem[] = stepLabels.map((label, index) => {
    const stepNumber = index + 1;
    return {
      key: label,
      label,
      state:
        stepNumber < currentStep
          ? "done"
          : stepNumber === currentStep
            ? "current"
            : "future",
    };
  });

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.stepCount}>
          Step <Text style={Numeric}>{currentStep}</Text> of{" "}
          <Text style={Numeric}>{totalSteps}</Text>
        </Text>
        <Text style={styles.stepName} numberOfLines={1}>
          {currentLabel}
        </Text>
      </View>

      <View
        style={styles.barTrack}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: totalSteps, now: currentStep }}
      >
        <Animated.View style={[styles.barFill, { width }]} />
      </View>

      <StepDots
        items={items}
        variant="light"
        layout="wrap"
        onPress={(index) => onStepPress(index + 1)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    paddingTop: Space.md,
    paddingBottom: Space.sm,
    paddingHorizontal: Space.lg,
    borderBottomWidth: Hairline.thin,
    borderBottomColor: Colors.border,
    gap: Space.sm,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: Space.md,
  },
  // One of the app's few sanctioned uppercase labels: it names where you are
  // in a closed set, which is exactly what an overline is for.
  stepCount: { ...Overline, color: Colors.text.tertiary },
  stepName: {
    flexShrink: 1,
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  barTrack: {
    height: 5,
    backgroundColor: Colors.surfaceAlt,
    borderRadius: Radius.pill,
    overflow: "hidden",
  },
  barFill: {
    height: 5,
    backgroundColor: Colors.primary,
    borderRadius: Radius.pill,
  },
});
