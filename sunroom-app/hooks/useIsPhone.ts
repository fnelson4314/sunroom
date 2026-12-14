import { useWindowDimensions } from "react-native";
import { fakeFontScale } from "@/utils/devInsets";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** The width the app can actually use: an iPhone held sideways loses its
 *  notch side (and the same on the other side) to ScreenFrame, so a layout
 *  chosen from the full window width overran what was left. */
export function useUsableWidth() {
  const { width } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  return width - left - right;
}

/** The usable width in DEFAULT-SIZE text: the width divided by the phone's
 *  text size (fontScale, 1 at the default; up to 1.35 at the largest standard
 *  setting, more with Larger Accessibility Sizes). A label that fits a 375
 *  wide phone at the default does not fit it at 1.24, so a rule about whether
 *  words fit side by side asks this, not the width (2026-12-11). */
export function useTextWidth() {
  const { fontScale } = useWindowDimensions();
  return useUsableWidth() / (fakeFontScale() ?? fontScale ?? 1);
}

/** The phone's text size: 1 at the default, 1.35 at the largest standard
 *  setting (the ?fontScale= stand-in on the web). For a box that has to hold
 *  a number of digits at whatever size they are drawn (LineItemRow). */
export function useFontScale() {
  const { fontScale } = useWindowDimensions();
  return fakeFontScale() ?? fontScale ?? 1;
}

/** Below this width the app lays out for a PHONE (user, 2026-10-15: reps
 *  rarely use one, but it has to fit). The same 640 the flow tabs already
 *  switched to a menu at, so a tablet and a desktop never see the phone
 *  layout: an iPad in portrait is 744 at its narrowest. */
export const PHONE_MAX = 640;

export function useIsPhone() {
  return useUsableWidth() < PHONE_MAX;
}

/** What fits in a FLOW screen's app bar (tabs, Examples, Definitions, Photos,
 *  bell, home). All of it is about 1030 wide with a back arrow, so it sat on top
 *  of itself on an iPad. The logo goes first (the house button does the same
 *  thing), then words, then the tabs become the menu. Examples keeps its word.
 *  Widths measured in a browser; tests/phone_layout.test.mjs adds them up. */
export function flowBar(width: number) {
  const tabs = width >= 744; // an iPad mini in portrait
  return {
    tabs,
    slimTabs: width < 800,
    // With the menu instead of tabs there is room, and Preview never had tabs.
    photosWord: !tabs || width >= 820,
    definitionsWord: width >= 910,
    logo: width >= 1040,
  };
}
export function useFlowBar() {
  // In default-size text: the bar is words, and at a larger text size an
  // iPad's Photos pill ran over Examples and Definitions (2026-12-11).
  return flowBar(useTextWidth());
}

/** The eave over a wall drawing: 40px at 680 wide (measured, 2026-12-11). */
const ROOF_EAVE = 1.06;

/** The 2D wall drawing's box on a phone, or undefined (the builders' own
 *  680-wide default) on anything bigger. 62 = the screen's 16px gutters, the
 *  card's 1px border and its 14px padding, each side. The drawing used to stay
 *  680 wide on a phone, so it ran off both edges and dragged the width boxes
 *  and the hint text out of the card with it. */
export function usePhoneCanvasBox(): { maxWidth?: number; maxHeight?: number } {
  const width = useUsableWidth();
  // The roof's eave is drawn ROOF_EAVE past the wall on the right, so the
  // drawing needs that much more than its own width.
  const room = Math.floor((width - 62) / ROOF_EAVE);
  if (width < PHONE_MAX) return { maxWidth: Math.max(200, room), maxHeight: 360 };
  // Tablet layouts narrower than the 680 drawing and its eave: iPad Split View
  // (694) and an iPhone on its side (667) clipped the drawing and the width
  // boxes on both sides; an iPad mini (744) cut 24px off the eave (2026-12-11).
  return room < 680 ? { maxWidth: room } : {};
}
