import { Motion } from "@/constants/Theme";
import { useRef } from "react";
import { Animated, Easing } from "react-native";
import { useReducedMotion } from "./useReducedMotion";

/**
 * Tactile press feedback: a control dips slightly under the finger and springs
 * back when released. Section 4.5 of the design rules asks for this on every
 * interactive surface; before this the app had opacity changes and nothing
 * else, so nothing felt like it was actually being pressed.
 *
 * Spread the returned handlers onto a `Pressable` and put `style` on an
 * `Animated.View` (or use `Animated.createAnimatedComponent`).
 *
 *   const press = usePressScale();
 *   <Pressable {...press.handlers}>
 *     <Animated.View style={press.style}>...</Animated.View>
 *   </Pressable>
 *
 * Under reduced motion the scale is pinned to 1 and the handlers are no-ops,
 * so the control still shows its pressed colour but never moves.
 */
export function usePressScale(scaleTo: number = Motion.pressScale) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;

  const to = (value: number) =>
    Animated.timing(scale, {
      toValue: value,
      duration: Motion.fast,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();

  return {
    handlers: reduced
      ? {}
      : {
          onPressIn: () => to(scaleTo),
          onPressOut: () => to(1),
        },
    style: { transform: [{ scale }] },
  };
}
