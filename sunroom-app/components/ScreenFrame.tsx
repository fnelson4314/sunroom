import { Colors } from "@/constants/Colors";
import { useIsPhone } from "@/hooks/useIsPhone";
import { createContext, useContext } from "react";
import { Platform, StyleSheet, View } from "react-native";
import {
  SafeAreaProvider,
  useSafeAreaFrame,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

/**
 * Keeps every screen's content clear of the phone's own edges: the home bar
 * at the bottom, and the notch side of an iPhone held sideways. The header
 * (AppHeader) already clears the status bar at the top.
 *
 * Bottom bars stay in place and simply sit higher; the strip under them is
 * painted the bar's colour, so the bar looks like it runs to the bottom edge
 * the way iOS bars do. On a browser every inset is 0 and this is a no-op.
 *
 * ASKED OF iOS, NOT ASSUMED (2026-12-10). On a real iPhone (iOS 26) each
 * screen under the custom header came out about 57pt taller than the room
 * left for it, so its bottom bar hung off the display with the buttons cut in
 * half. Browsers don't do this, so no screenshot showed it. Measuring the
 * frame from JS (measureInWindow) didn't see it either: that reads React's
 * own layout, which thinks the frame fits. So each screen has its own
 * SafeAreaProvider. That one asks iOS for this view's own safe area, and
 * iOS counts everything below the safe bottom edge, the part off the display
 * included. Padding by that keeps the bar on screen whatever the cause.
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

type Props = { name: string; bleed?: boolean; children: React.ReactNode };

export default function ScreenFrame(props: Props) {
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  // A browser has nothing to ask (and the dev inset override must hold).
  if (Platform.OS === "web") return <Body {...props} outer={insets} />;
  return (
    <SafeAreaProvider style={styles.fill} initialMetrics={{ insets, frame }}>
      <Body {...props} outer={insets} />
    </SafeAreaProvider>
  );
}

function Body({
  name,
  bleed = false,
  children,
  outer,
}: Props & { outer: { bottom: number; left: number; right: number } }) {
  // This screen's own insets (see above); never less than the window's.
  const own = useSafeAreaInsets();
  const phone = useIsPhone();
  const bottom = Math.max(own.bottom, outer.bottom);
  const left = Math.max(own.left, outer.left);
  const right = Math.max(own.right, outer.right);

  const page = PAGE[name] ?? Colors.background;
  const bar =
    name === "camera"
      ? Colors.stage
      : WHITE_BAR.has(name) && (phone || name !== "index")
        ? Colors.surface
        : page;

  if (bleed) {
    return (
      <View style={styles.fill}>
        <ScreenBottom.Provider value={bottom}>{children}</ScreenBottom.Provider>
      </View>
    );
  }
  return (
    <View style={[styles.fill, { backgroundColor: page }]}>
      <View style={[styles.fill, { marginBottom: bottom, marginLeft: left, marginRight: right }]}>
        <ScreenBottom.Provider value={0}>{children}</ScreenBottom.Provider>
      </View>
      {bottom > 0 ? (
        <View pointerEvents="none" style={[styles.strip, { height: bottom, backgroundColor: bar }]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strip: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
