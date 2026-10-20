import { Colors } from "@/constants/Colors";
import { Motion, Radius, Shadow } from "@/constants/Theme";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";

/**
 * A panel that floats over the page: the chat bubble and the photos sheet
 * (user, 2026-10-15: "make some animation when it opens ... don't make it
 * super blocky where it just pops up"). It grows out of its corner -- fade,
 * a short rise and a slight scale -- on a spring-like ease, and shrinks back
 * the same way before the Modal unmounts. Reduced motion gets a plain fade.
 *
 * `anchor` picks the corner it grows from: "top-right" sits under the header
 * bell, "center" is a centred sheet. On a phone-width window both become a
 * full-width sheet with a gutter.
 */
export default function FloatPanel({
  visible,
  onClose,
  children,
  anchor = "top-right",
  width = 380,
  style,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  anchor?: "top-right" | "center";
  width?: number;
  style?: ViewStyle;
}) {
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);
  const { width: winW } = useWindowDimensions();
  const narrow = winW < width + 48;
  // Built ONCE: an interpolate in the render body makes a new node per render
  // and strands the running animation (tests/animation.test.mjs).
  const fade = useMemo(() => t.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" }), [t]);
  const rise = useMemo(() => t.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }), [t]);
  const scale = useMemo(() => t.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }), [t]);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(t, {
        toValue: 1,
        duration: reduced ? Motion.fast : Motion.base,
        easing: Easing.out(Easing.back(1.4)),
        useNativeDriver: false,
      }).start();
    } else if (mounted) {
      Animated.timing(t, {
        toValue: 0,
        duration: Motion.fast,
        easing: Easing.in(Easing.quad),
        useNativeDriver: false,
      }).start(({ finished }) => finished && setMounted(false));
    }
  }, [visible]);

  if (!mounted) return null;

  const motion = reduced
    ? {}
    : { transform: [{ translateY: rise }, { scale }] };

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.backdrop, { opacity: fade }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <View
        pointerEvents="box-none"
        style={[
          styles.layer,
          anchor === "center" || narrow ? styles.center : styles.topRight,
        ]}
      >
        <Animated.View
          style={[
            styles.panel,
            { width: narrow ? "100%" : width, opacity: fade },
            // Grow out of the corner it is anchored to.
            anchor === "top-right" && !narrow
              ? ({ transformOrigin: "top right" } as object)
              : null,
            motion,
            style,
          ]}
        >
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(10,18,30,0.28)" },
  layer: { ...StyleSheet.absoluteFillObject, paddingHorizontal: 16, paddingTop: 64, paddingBottom: 16 },
  topRight: { alignItems: "flex-end" },
  center: { alignItems: "center" },
  panel: {
    maxHeight: "100%",
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    overflow: "hidden",
    ...Shadow.modal,
  },
});
