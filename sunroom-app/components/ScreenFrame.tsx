import { Colors } from "@/constants/Colors";
import { Space } from "@/constants/Theme";
import { useIsPhone } from "@/hooks/useIsPhone";
import { createContext, useContext } from "react";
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
 * The iPhone's cut-off bottom bars (2026-12-10) were NOT this frame: a readout
 * on the device showed the screen fit exactly. The bar itself was squeezed by
 * the list above it; see StickyFooter (components/ui/Layout.tsx).
 *
 * `bleed`: the screen draws edge to edge itself (the AR camera) and only
 * wants to know how much room to leave at the bottom: useScreenBottom().
 */
const PAGE: Record<string, string> = { camera: Colors.stage };
// Screens whose last row is a white bar (buttons or a total) on a phone.
const WHITE_BAR = new Set(["index", "configure", "quote", "session/[id]", "watch/[id]", "messages"]);

/** A drop-down menu's backdrop padding: under the app bar, clear of the
 *  phone's edges. 64 where there are none (a browser), as before. */
export function menuEdges(insets: { top: number; right: number; bottom: number; left: number }) {
  return {
    paddingTop: Math.max(64, insets.top + 48),
    paddingLeft: Space.md + insets.left,
    paddingRight: Space.md + insets.right,
    paddingBottom: Space.md + insets.bottom,
  };
}

const ScreenBottom = createContext(0);
/** Room to leave at the bottom of a `bleed` screen: the home bar. */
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
  const page = PAGE[name] ?? Colors.background;
  const bar =
    name === "camera"
      ? Colors.stage
      : WHITE_BAR.has(name) && (phone || name !== "index")
        ? Colors.surface
        : page;

  if (bleed) {
    return <ScreenBottom.Provider value={insets.bottom}>{children}</ScreenBottom.Provider>;
  }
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
