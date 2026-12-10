import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** The width the app can actually use: an iPhone held sideways loses its
 *  notch side (and the same on the other side) to ScreenFrame, so a layout
 *  chosen from the full window width overran what was left. */
export function useUsableWidth() {
  const { width } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  return width - left - right;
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
  return flowBar(useUsableWidth());
}

/** The 2D wall drawing's box on a phone, or undefined (the builders' own
 *  680-wide default) on anything bigger. 62 = the screen's 16px gutters, the
 *  card's 1px border and its 14px padding, each side. The drawing used to stay
 *  680 wide on a phone, so it ran off both edges and dragged the width boxes
 *  and the hint text out of the card with it. */
export function usePhoneCanvasBox(): { maxWidth?: number; maxHeight?: number } {
  const width = useUsableWidth();
  return width < PHONE_MAX ? { maxWidth: Math.max(200, width - 62), maxHeight: 360 } : {};
}
