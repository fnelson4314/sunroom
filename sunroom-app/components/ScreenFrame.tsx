import { Colors } from "@/constants/Colors";
import { useIsPhone } from "@/hooks/useIsPhone";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Keeps every screen's content clear of the phone's own edges: the home bar
 * at the bottom, and the notch side of an iPhone held sideways. The header
 * (AppHeader) already clears the status bar at the top.
 *
 * Bottom bars stay in place and simply sit higher; the strip under them is
 * painted the bar's colour, so the bar looks like it runs to the bottom edge
 * the way iOS bars do. On a browser every inset is 0 and this is a no-op.
 *
 * MEASURED, NOT ASSUMED (2026-12-10). On a real iPhone (iOS 26) the native
 * stack laid each screen out a status bar's height lower than the top of the
 * display without making it any shorter, so the bottom ~57pt hung off the
 * screen and every bottom bar's buttons were cut in half, even with the home
 * bar allowed for. A browser does not do this, so no screenshot showed it.
 * The frame now measures where its own bottom edge really is and lifts the
 * content by whatever hangs past the display, whatever the cause.
 *
 * `bleed`: the screen draws edge to edge itself (the AR camera) and only
 * wants to know how much room to leave at the bottom: useScreenBottom().
 */
const PAGE: Record<string, string> = { camera: Colors.stage };
// Screens whose last row is a white bar (buttons or a total) on a phone.
const WHITE_BAR = new Set(["index", "configure", "quote", "session/[id]", "watch/[id]"]);

const ScreenBottom = createContext(0);
/** Room to leave at the bottom of a `bleed` screen: home bar plus any overhang. */
export const useScreenBottom = () => useContext(ScreenBottom);

export default function ScreenFrame({
  name,
  bleed = false,
  children,
}: {
  name: string;
  bleed?: boolean;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const phone = useIsPhone();
  const { height: windowH } = useWindowDimensions();
  const ref = useRef<View>(null);
  // How far this screen's bottom edge hangs below the display.
  const [overhang, setOverhang] = useState(0);
  const measure = useCallback(() => {
    if (Platform.OS === "web") return;
    // After the frame settles: a push animates sideways only, so the vertical
    // position measured mid-animation is already the final one.
    requestAnimationFrame(() =>
      ref.current?.measureInWindow((_x, y, _w, h) => {
        if (!h) return;
        const over = Math.round(y + h - windowH);
        // Ignore nonsense (a sheet sliding up, a screen being torn down).
        const next = over > 1 && over < 200 ? over : 0;
        setOverhang((cur) => (Math.abs(cur - next) > 1 ? next : cur));
      }),
    );
  }, [windowH]);

  const bottom = insets.bottom + overhang;
  const page = PAGE[name] ?? Colors.background;
  const bar =
    name === "camera"
      ? Colors.stage
      : WHITE_BAR.has(name) && (phone || name !== "index")
        ? Colors.surface
        : page;

  if (bleed) {
    return (
      <View ref={ref} onLayout={measure} style={styles.fill}>
        <ScreenBottom.Provider value={bottom}>{children}</ScreenBottom.Provider>
      </View>
    );
  }
  return (
    <View ref={ref} onLayout={measure} style={[styles.fill, { backgroundColor: page }]}>
      <View
        style={[
          styles.fill,
          { marginBottom: bottom, marginLeft: insets.left, marginRight: insets.right },
        ]}
      >
        <ScreenBottom.Provider value={0}>{children}</ScreenBottom.Provider>
      </View>
      {bottom > 0 ? (
        <View
          pointerEvents="none"
          style={[styles.strip, { bottom: overhang, height: insets.bottom, backgroundColor: bar }]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strip: { position: "absolute", left: 0, right: 0 },
});
