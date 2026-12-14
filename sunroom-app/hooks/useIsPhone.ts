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

/** How wide an 18pt semibold button label is in Apple's system font, in
 *  points at the default text size, with 2% to spare (the table runs up to
 *  1% under what the Mac measured). Per letter, from Apple's
 *  own SF Pro widths (scripts/device-sweep-apple-widths.json, weight 600, with
 *  its 18pt tracking); a letter not in the table counts as the widest. A flat
 *  9.7 a letter was too little for words with wide letters: the final sweep
 *  (2026-12-14) cut "Next: Summary" (129.8) on a 402-point iPhone. */
const LABEL_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 :&.,-";
const LABEL_TENTHS = [
  123, 118, 127, 128, 105, 101, 131, 133, 49, 99, 120, 100, 156, 132, 136, 114, 136, 117, 114, 112, 131, 122, 174, 123,
  119, 116, 99, 110, 99, 110, 101, 66, 109, 106, 44, 44, 100, 46, 159, 105, 105, 109, 109, 70, 94, 66, 105, 97, 143, 96,
  99, 95, 115, 84, 108, 113, 116, 112, 115, 102, 116, 115, 43, 54, 127, 54, 54, 82,
];
export function labelWidth(text: string) {
  let tenths = 0;
  for (const ch of text) {
    const i = LABEL_CHARS.indexOf(ch);
    tenths += i < 0 ? 174 : LABEL_TENTHS[i];
  }
  return (tenths / 10) * 1.02;
}

/** What a phone's Configure footer row needs, in default-size text: the 16px
 *  gutters, the total and its 12px gap (null: the total sits on the row
 *  below), the Back arrow (68) and its 8px gap, then the main button: 24px
 *  padding each side, its 18px icon and 8px gap, and its label (labelWidth).
 *  Apple's system font, measured on the Mac (2026-12-14): the 23pt bold total
 *  is 15 a digit or $ and 6.25 a comma ("$13,223" is 96). The browser's font
 *  is narrower, so its sweep saw this only at 360 wide; an iPhone SE cut off
 *  "Regenerate" beside a five-digit total. */
export function footerRowNeed(total: string | null, label: string, back: boolean) {
  let totalW = 0;
  if (total != null) {
    for (const ch of total) totalW += ch === "," || ch === "." ? 6.25 : 15;
    totalW += 12;
  }
  return 32 + totalW + (back ? 68 + 8 : 0) + 24 * 2 + 18 + 8 + labelWidth(label);
}

/** The same row OFF a phone (an iPad, an iPhone on its side, a browser), in
 *  points at text size `scale` (useFontScale): only the words grow with the
 *  text size; the padding, icons and gaps do not (an iPad mini at the largest
 *  standard text, simulator 2026-12-14). The 16px gutters, the 31pt bold total
 *  with tabular digits (20.1 a digit or $, 7.5 a comma, after its -0.4
 *  tracking) and the row's 16px gap, then the buttons 8 apart: Update draft &
 *  exit when it is in the row (`save`), Back with its word, and the main
 *  button (at least 168). A button is its 24px padding each side, 18px icon,
 *  8px gap and its label (labelWidth; "Update draft & exit" is 160 measured
 *  on the Mac, 162 with the spare). Measured with Apple's system font on the
 *  Mac: "$19,105,782" is 195. The row used to be chosen by width alone (640),
 *  and an iPad mini drew that total on top of Update draft & exit. */
export function footerWideNeed(total: string | null, label: string, back: boolean, save: string | null, scale = 1) {
  let totalW = 0;
  if (total != null) {
    for (const ch of total) totalW += ch === "," || ch === "." ? 7.5 : 20.1;
    totalW = totalW * scale + 16;
  }
  const button = (text: string) => 24 * 2 + 18 + 8 + labelWidth(text) * scale;
  return 32 + totalW + (save ? button(save) + 8 : 0) + (back ? button("Back") + 8 : 0) + Math.max(168, button(label));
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
