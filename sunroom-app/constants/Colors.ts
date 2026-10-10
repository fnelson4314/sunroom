import { Brand } from "./Brand";

// The brand palette. Champion blue + signature red on a clean light surface in
// the normal build; the demo build swaps both families for a neutral pair, so
// the two are told apart at a glance across a room. See constants/Brand.ts.
//
// Only the brand families and the chrome move. Backgrounds, borders, text and
// the status colours are the product's own and stay put in both builds.
//
// THE JOBS, one each (2026-10 redesign):
//   chrome   the dark frame: app bar, quote cover. White type on it.
//   primary  "you can press this" and "this is selected". Nothing decorative.
//   accent   the brand mark's red, and destructive actions. Never a 2nd accent.
//   ink      text, in three steps. Secondary text is a real grey, not a tint.
//
// Neutrals are one cool family (a hair of blue, the same hue as the brand) so a
// white surface reads as paper on the canvas rather than as a floating card.
export const Colors = {
  primary: Brand.primary, // primary buttons, selection, links
  primaryDark: Brand.primaryDark, // pressed
  primaryTint: Brand.primaryTint, // selected-row wash, tinted buttons
  // The quiet wash behind a PICKED tile or toggle: the tint at 60%, so a
  // selected tile reads as chosen without becoming a blue block. Derived, so
  // the demo build's teal gets its own.
  primaryWash: `${Brand.primaryTint}99`,

  accent: Brand.accent, // brand mark, destructive
  accentDark: Brand.accentDark, // pressed
  accentTint: Brand.accentTint, // light wash

  chrome: Brand.chrome, // app bar
  chromeLine: "rgba(255,255,255,0.14)", // hairlines on the chrome
  chromeText: "rgba(255,255,255,0.72)", // unselected text on the chrome

  background: "#EEF1F4", // the canvas behind the work
  surface: "#FFFFFF", // the work itself: lists, panels, sheets
  surfaceAlt: "#F5F7F9", // inset wells, table heads, read-only fields
  border: "#DCE1E7", // the default seam
  borderStrong: "#C2CAD4", // control outlines (inputs, checkboxes, secondary buttons)

  text: {
    primary: "#0F1B2B", // ink
    secondary: "#455164", // supporting text, labels
    tertiary: "#687385", // hints, meta (4.6:1 on white)
    onPrimary: "#FFFFFF", // text/icons on blue or red fills
  },

  status: {
    complete: "#0B7A4B", // green
    failed: Brand.accent, // the brand accent doubles as error
    generating: "#B45309", // amber
    draft: "#687385", // grey
    queued: Brand.primary,
  },

  white: "#FFFFFF",
};
