import { Platform } from "react-native";
import type { EdgeInsets } from "react-native-safe-area-context";

/**
 * Web only, for layout checks: `?insets=59,0,34,0` (top,right,bottom,left)
 * makes the web app lay out as if it had an iPhone's notch and home bar, so a
 * browser screenshot shows what the phone shows. Remembered for the tab
 * (sessionStorage) so it survives navigation. Native never reads it.
 */
export function fakeInsets(): EdgeInsets | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  try {
    const q = new URLSearchParams(window.location.search).get("insets");
    if (q) window.sessionStorage.setItem("fakeInsets", q);
    const v = q ?? window.sessionStorage.getItem("fakeInsets");
    if (!v) return null;
    const [top, right, bottom, left] = v.split(",").map(Number);
    if (![top, right, bottom, left].every(Number.isFinite)) return null;
    return { top, right, bottom, left };
  } catch {
    return null;
  }
}

/**
 * Web only, for layout checks: `?fontScale=1.24` stands in for the phone's
 * text size (Settings, Display & Brightness, Text Size), which a browser does
 * not have: React Native for web always reports 1. scripts/device-sweep.mjs
 * passes it along with the larger text it draws. Native never reads it.
 */
export function fakeFontScale(): number | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  try {
    const q = new URLSearchParams(window.location.search).get("fontScale");
    if (q) window.sessionStorage.setItem("fakeFontScale", q);
    const v = Number(q ?? window.sessionStorage.getItem("fakeFontScale"));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
