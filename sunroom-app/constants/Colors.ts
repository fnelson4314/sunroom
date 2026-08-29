import { Brand } from "./Brand";

// The brand palette. Champion blue + signature red on a clean light surface in
// the normal build; the demo build swaps both families for a neutral pair, so
// the two are told apart at a glance across a room. See constants/Brand.ts.
//
// Only the two brand families move. Backgrounds, borders, text and the status
// colours are the product's own and stay put in both builds.
//
// Accessibility note: secondary/tertiary text were lightened greys (#6B7280 /
// #9CA3AF) that read poorly on light backgrounds. They're darkened here so small
// labels are legible (WCAG AA against the light surface).
export const Colors = {
  primary: Brand.primary, // primary buttons, active states, tabs
  primaryDark: Brand.primaryDark, // pressed/hover, header bars
  primaryTint: Brand.primaryTint, // wash for selected chips / active fills

  accent: Brand.accent, // key CTAs, emphasis, active highlights
  accentDark: Brand.accentDark, // pressed
  accentTint: Brand.accentTint, // light wash

  background: "#F4F6F9", // clean light cool-grey backdrop
  surface: "#FFFFFF", // cards and panels
  surfaceAlt: "#EEF2F8", // subtle blue-tinted inset panels
  border: "#D7DEE7", // light grey-blue border

  text: {
    primary: "#16202E", // near-black navy
    secondary: "#465364", // darkened for legible small text (was #6B7280)
    tertiary: "#6B7280", // darkened for legible hints (was #9CA3AF)
    onPrimary: "#FFFFFF", // text/icons on blue or red fills
  },

  status: {
    complete: "#057A55", // green
    failed: Brand.accent, // the brand accent doubles as error
    generating: "#C2410C", // amber-orange
    draft: "#6B7280", // grey
    queued: Brand.primary,
  },

  white: "#FFFFFF",
};
