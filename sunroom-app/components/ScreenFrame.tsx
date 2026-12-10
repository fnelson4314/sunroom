import { Colors } from "@/constants/Colors";
import { useIsPhone } from "@/hooks/useIsPhone";
import { HeaderHeightContext } from "@react-navigation/elements";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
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
 * THREE GUARDS, because which one is right can only be seen on a device:
 * 1. the screen's own safe area from iOS (above);
 * 2. measureInWindow: how far the frame's bottom is past the window;
 * 3. a cap: the frame is never taller than the window below the header.
 *    The 57pt matches the header's bar (119pt) minus the status bar (62pt),
 *    as if the screen were sized without the custom header in it.
 * What each one read is kept in `frameReadout` and shown in the home menu,
 * so a screenshot from the device says which was needed.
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

/** The last numbers a home-screen frame read on the device (menu readout). */
export let frameReadout = "";
/** TEMPORARY: named boxes (x@y h) measured on the device, for the readout. */
export const readouts: Record<string, string> = {};
export function readBox(key: string, v: View | null) {
  if (Platform.OS === "web" || !v) return;
  requestAnimationFrame(() =>
    v.measureInWindow((_x, y, _w, h) => {
      readouts[key] = `${Math.round(h)}@${Math.round(y)}`;
    }),
  );
}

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
  const native = Platform.OS !== "web";
  const { height: windowH } = useWindowDimensions();
  const headerH = useContext(HeaderHeightContext) ?? 0;
  const cap = native && headerH > 0 ? windowH - headerH : undefined;

  const ref = useRef<View>(null);
  const innerRef = useRef<View>(null);
  const pageRef = useRef<View>(null);
  const [overhang, setOverhang] = useState(0);
  const onLayout = useCallback(
    () => {
      if (!native) return;
      requestAnimationFrame(() =>
        ref.current?.measureInWindow((_x, y, _w, h) => {
          if (!h) return;
          const over = Math.round(y + h - windowH);
          const next = over > 1 && over < 200 ? over : 0;
          setOverhang((cur) => (Math.abs(cur - next) > 1 ? next : cur));
          if (name === "index" || name === "session/[id]")
            frameReadout = `win ${Math.round(windowH)} · head ${Math.round(headerH)} · frame ${Math.round(h)}@${Math.round(y)} · ins ${Math.round(outer.bottom)}/${Math.round(own.bottom)} · over ${over}`;
        }),
      );
    },
    [native, windowH, headerH, name, outer.bottom, own.bottom],
  );
  const bottom = Math.max(own.bottom, outer.bottom + overhang);
  const left = Math.max(own.left, outer.left);
  const right = Math.max(own.right, outer.right);

  const page = PAGE[name] ?? Colors.background;
  const bar =
    name === "camera"
      ? Colors.stage
      : WHITE_BAR.has(name) && (phone || name !== "index")
        ? Colors.surface
        : page;

  const frameStyle = [styles.fill, cap ? { maxHeight: cap } : null];
  if (bleed) {
    return (
      <View ref={ref} onLayout={onLayout} style={frameStyle}>
        <ScreenBottom.Provider value={bottom}>{children}</ScreenBottom.Provider>
      </View>
    );
  }
  return (
    <View ref={ref} onLayout={onLayout} style={[frameStyle, { backgroundColor: page }]}>
      <View
        ref={innerRef}
        onLayout={() => name === "index" && readBox("inner", innerRef.current)}
        style={[styles.fill, { marginBottom: bottom, marginLeft: left, marginRight: right }]}
      >
        <View ref={pageRef} onLayout={() => name === "index" && readBox("page", pageRef.current)} style={styles.fill}>
          <ScreenBottom.Provider value={0}>{children}</ScreenBottom.Provider>
        </View>
      </View>
      {bottom > 0 ? (
        <View
          pointerEvents="none"
          style={[styles.strip, { bottom: Math.max(0, bottom - Math.max(own.bottom, outer.bottom)), height: Math.max(own.bottom, outer.bottom), backgroundColor: bar }]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strip: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
