import { Colors } from "@/constants/Colors";
import { Motion, Radius, Space } from "@/constants/Theme";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useEffect, useMemo, useRef } from "react";
import { Animated, Easing, StyleProp, StyleSheet, View, ViewStyle } from "react-native";

/**
 * Loading placeholders shaped like the content that is coming.
 *
 * The app used a bare centred `ActivityIndicator` on the session list, the
 * quote and the editor: a spinner in the middle of an empty screen tells the
 * user nothing except "wait", and the layout jumps when content lands. A
 * skeleton of the right shape says what is arriving and holds its space, so
 * there is no jump.
 *
 * Under reduced motion the pulse stops and the blocks sit at a fixed, still
 * visible tone.
 */

function usePulse() {
  const reduced = useReducedMotion();
  const value = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, {
          toValue: 1,
          duration: Motion.loop / 2,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(value, {
          toValue: 0,
          duration: Motion.loop / 2,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, value]);

  // Built once and reused. An interpolation created inline in a render body is
  // a NEW animated node each time, and a native-driver animation that is already
  // running keeps driving the old one — the pulse silently freezes. Same bug
  // that stopped the generate screen's spinner at the queue step.
  const pulse = useMemo(
    () => value.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0.9] }),
    [value],
  );

  return reduced ? 0.7 : pulse;
}

/** One placeholder block. Give it the size of the thing it stands in for. */
export function SkeletonBlock({
  width,
  height = 14,
  radius = Radius.sm,
  style,
}: {
  width?: number | `${number}%`;
  height?: number | `${number}%`;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const opacity = usePulse();
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        { width, height, borderRadius: radius, backgroundColor: Colors.surfaceAlt, opacity },
        style,
      ]}
    />
  );
}

/** The session-list card skeleton: name, meta line, badge, price, footer row. */
export function SkeletonSessionCard() {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.grow}>
          <SkeletonBlock width="62%" height={17} />
          <SkeletonBlock width="40%" height={13} style={styles.gapTop} />
        </View>
        <View style={styles.right}>
          <SkeletonBlock width={78} height={22} radius={Radius.pill} />
          <SkeletonBlock width={62} height={17} style={styles.gapTop} />
        </View>
      </View>
      <View style={styles.footer}>
        <SkeletonBlock width={92} height={13} />
        <SkeletonBlock width={70} height={30} radius={Radius.md} />
      </View>
    </View>
  );
}

/** A stack of session-card skeletons for the home list's first load. */
export function SkeletonList({ count = 4 }: { count?: number }) {
  return (
    <View style={styles.list}>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonSessionCard key={i} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Space.md, padding: Space.lg },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
    padding: Space.lg,
    gap: Space.lg,
  },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  grow: { flex: 1 },
  right: { alignItems: "flex-end" },
  gapTop: { marginTop: Space.sm },
  footer: {
    flexShrink: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
});
