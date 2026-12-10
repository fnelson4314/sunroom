import { Colors } from "@/constants/Colors";
import { useIsPhone } from "@/hooks/useIsPhone";
import { StyleSheet, View } from "react-native";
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
 * Not used by the AR screen (full-bleed camera; it insets its own panel) or
 * by the login screen (no navigator around it; it insets itself).
 */
const PAGE: Record<string, string> = { camera: Colors.stage };
// Screens whose last row is a white bar (buttons or a total) on a phone.
const WHITE_BAR = new Set(["index", "configure", "quote", "session/[id]", "watch/[id]"]);

export default function ScreenFrame({ name, children }: { name: string; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const phone = useIsPhone();
  const page = PAGE[name] ?? Colors.background;
  const bar =
    name === "camera"
      ? Colors.stage
      : WHITE_BAR.has(name) && (phone || name !== "index")
        ? Colors.surface
        : page;
  return (
    <View style={[styles.fill, { backgroundColor: page }]}>
      <View
        style={[
          styles.fill,
          { marginBottom: insets.bottom, marginLeft: insets.left, marginRight: insets.right },
        ]}
      >
        {children}
      </View>
      {insets.bottom > 0 ? (
        <View pointerEvents="none" style={[styles.strip, { height: insets.bottom, backgroundColor: bar }]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strip: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
