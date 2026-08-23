import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * True when the user has asked the OS to reduce motion (iOS Settings >
 * Accessibility > Motion, Android "Remove animations", or the browser's
 * `prefers-reduced-motion` on web, which react-native-web maps onto this same
 * API).
 *
 * Every animating component in the app consults this and degrades to an
 * instant, static equivalent. Motion in this app is confirmation and
 * wait-covering, never information, so removing it never removes meaning.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (alive) setReduced(value);
    });
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduced,
    );
    return () => {
      alive = false;
      sub?.remove();
    };
  }, []);

  return reduced;
}
