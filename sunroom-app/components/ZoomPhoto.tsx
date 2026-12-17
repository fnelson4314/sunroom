import { ReactNode, useState } from "react";
import { Pressable, StyleProp, ViewStyle } from "react-native";
import { WATCH_ALLOW } from "@/services/watchMode";
import PhotoViewer from "./PhotoViewer";

/**
 * A house photo or render that opens full screen on a tap, to pinch in on
 * (user, 2026-12-16: every screen with a before or after photo, the quote
 * excepted). Wraps the image already there, so no screen's layout changes.
 * Allowed while a manager watches read-only: it changes nothing.
 */
export default function ZoomPhoto({
  uri,
  children,
  style,
}: {
  uri: string | null | undefined;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        style={style}
        onPress={() => uri && setOpen(true)}
        disabled={!uri}
        accessibilityRole="imagebutton"
        accessibilityLabel="Open the photo to zoom in"
        {...WATCH_ALLOW}
      >
        {children}
      </Pressable>
      {/* Mounted only while open, so every open starts fresh: a kept-alive
          viewer reopened at the last zoom and scroll, the photo half off
          screen (user, 2026-12-16). */}
      {open ? <PhotoViewer uri={uri ?? null} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
