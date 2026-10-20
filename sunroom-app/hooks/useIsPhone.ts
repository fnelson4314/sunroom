import { useWindowDimensions } from "react-native";

/** Below this width the app lays out for a PHONE (user, 2026-10-15: reps
 *  rarely use one, but it has to fit). The same 640 the flow tabs already
 *  switched to a menu at, so a tablet and a desktop never see the phone
 *  layout: an iPad in portrait is 744 at its narrowest. */
export const PHONE_MAX = 640;

export function useIsPhone() {
  return useWindowDimensions().width < PHONE_MAX;
}

/** The 2D wall drawing's box on a phone, or undefined (the builders' own
 *  680-wide default) on anything bigger. 62 = the screen's 16px gutters, the
 *  card's 1px border and its 14px padding, each side. The drawing used to stay
 *  680 wide on a phone, so it ran off both edges and dragged the width boxes
 *  and the hint text out of the card with it. */
export function usePhoneCanvasBox(): { maxWidth?: number; maxHeight?: number } {
  const { width } = useWindowDimensions();
  return width < PHONE_MAX ? { maxWidth: Math.max(200, width - 62), maxHeight: 360 } : {};
}
