import type { TextStyle } from "react-native";

/**
 * Central text-size scale.
 *
 * Use a named `FontSize` token instead of a raw `fontSize: <number>` in styles,
 * so type sizing stays consistent and can be tuned in ONE place (important for
 * accessibility / legibility passes).
 *
 *   import { FontSize } from "@/constants/Typography";
 *   label: { fontSize: FontSize.body }
 *
 * Values are React Native points (px). This scale covers the app's body and
 * heading range. A few bespoke one-off sizes - large status icons, the splash
 * number, PDF/print sizes above ~30px - are intentionally left as literals at
 * their call sites; they are not part of the reusable text scale.
 *
 * TYPEFACE: Barlow on the web (utils/appFonts.web.ts), the platform font on
 * native. One family. Hierarchy comes from size and weight, never from a
 * second face. Barlow is a grotesk drawn from highway signage: compact, sturdy,
 * and a long way from the default UI sans every generated app ships with. It is
 * also narrower than the system faces, which is why every step of the scale
 * below sits one point above the 2026-08 values: same line lengths, larger type.
 *
 * SCALE SHAPE (2026-08-23): the reading sizes (11 to 17) are unchanged, because
 * they were already tuned for legibility in dense configurator rows. The
 * heading sizes above them were widened: ten of the sixteen tokens used to sit
 * inside a 9px band, so a "title" barely outranked body text and no screen
 * could establish a focal point. Headings now climb properly, which is what
 * lets the grand total, the render, and each step title actually lead.
 */
export const FontSize = {
  micro: 12, //        smallest incidental text (rare)
  tiny: 13, //         dense secondary text
  caption: 14, //      hints, captions, tag labels
  small: 15, //        secondary labels, helper text
  body: 16, //         default body text and most field labels
  callout: 17, //      slightly emphasized body / text inputs
  label: 18, //        strong labels, selected options, row prices
  subhead: 20, //      small headings
  heading: 23, //      card / sub-section headings
  title: 27, //        step + screen titles
  sectionTitle: 31, // large section titles
  largeTitle: 36, //   big totals / hero numbers
  display: 40, //      large display heading
  displayLarge: 46, // oversized display number
  icon: 48, //         glyph icons rendered as text (status ✓ / ✕)
} as const;

export type FontSizeToken = keyof typeof FontSize;

/**
 * Standard font weights (React Native expects these as strings).
 */
export const FontWeight = {
  regular: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
  heavy: "800",
} as const;

/**
 * Line heights, as multipliers applied to a `FontSize`. Display type needs to
 * sit tighter than body copy or big headings look like a list of lines.
 */
export const LineHeight = {
  display: 1.1, //  hero numbers and display headings
  heading: 1.2, //  titles and section headings
  body: 1.45, //    default running text
  relaxed: 1.6, //  longer explanatory copy
} as const;

/** Helper: `lineHeight` in points for a size token. */
export const leading = (size: number, ratio: number) => Math.round(size * ratio);

/**
 * Uppercase category label (e.g. "PREPARED FOR", "TOTAL"). Used sparingly, as
 * a section label - not stacked above every heading in the app.
 */
export const Overline: Pick<
  TextStyle,
  "fontSize" | "fontWeight" | "letterSpacing" | "textTransform"
> = {
  fontSize: FontSize.caption,
  fontWeight: FontWeight.bold,
  letterSpacing: 0.8,
  textTransform: "uppercase",
};

/**
 * TABULAR FIGURES. Apply to any number that updates in place or sits in a
 * column: the running total in the configurator footer, prices in a breakdown,
 * financing amounts, the render counter. Proportional digits change width as
 * the value changes, so a live total visibly jitters while a rep is talking.
 */
export const Numeric: Pick<TextStyle, "fontVariant"> = {
  fontVariant: ["tabular-nums"],
};
