/**
 * Which brand this build carries.
 *
 * Two builds run from one codebase:
 *
 *   default            the real thing. Champion's name, their promotion and
 *                      financing programs, their palette, and the live prices
 *                      from the catalog. This is what goes to appointments, and
 *                      it is the default so nothing about the existing workflow
 *                      changes.
 *
 *   EXPO_PUBLIC_BRAND=demo
 *                      a clean build with none of that: a neutral name, generic
 *                      programme wording, a different palette, and round
 *                      placeholder prices. This is what gets shown to anyone
 *                      outside the business.
 *
 * The split exists because a demo is shown to people who have not agreed to
 * anything. Champion's pricing and their financing terms are commercially
 * sensitive, so the demo build should not contain them at all, rather than
 * merely avoid displaying them.
 *
 * `EXPO_PUBLIC_*` variables are inlined by Expo at build time, so this resolves
 * to a constant and never reads the environment at runtime.
 */

export const IS_DEMO = process.env.EXPO_PUBLIC_BRAND === "demo";

type BrandSpec = {
  /** Shown on the login screen, the quote header and the PDF. */
  company: string;
  /** The savings promotion. Champion calls its own "Factory Direct". */
  promoName: string;
  /** The line item for what is left after the promotion. */
  investName: string;
  /** The same-day financing programme. */
  financeName: string;
  /**
   * Monthly payment factors, applied to the financed principal. These are a
   * lender's real terms in the Champion build, which is exactly why the demo
   * build carries round illustrative ones instead.
   */
  factorLong: number;
  factorShort: number;
  /** Palette. The demo deliberately does not use Champion blue and red. */
  primary: string;
  primaryDark: string;
  primaryTint: string;
  accent: string;
  accentDark: string;
  accentTint: string;
};

const CHAMPION: BrandSpec = {
  company: "CHAMPION",
  promoName: "Factory Direct Promotion",
  investName: "Factory Direct Investment",
  financeName: "YES! Program",
  factorLong: 0.0107,
  factorShort: 0.0198,
  primary: "#0A4A9F",
  primaryDark: "#063A7E",
  primaryTint: "#E7EFFA",
  accent: "#E1251B",
  accentDark: "#B81B14",
  accentTint: "#FCE9E8",
};

// Neutral placeholder identity. Swap `company` for the LLC's name once one is
// registered; nothing else here needs to change.
const DEMO: BrandSpec = {
  company: "SUNROOM",
  promoName: "Seasonal Promotion",
  investName: "Promotional Investment",
  financeName: "Same-Day Program",
  factorLong: 0.011,
  factorShort: 0.02,
  primary: "#1D5E63",
  primaryDark: "#164A4E",
  primaryTint: "#E4F0F0",
  accent: "#B4562A",
  accentDark: "#8E421F",
  accentTint: "#FBEDE5",
};

export const Brand: BrandSpec = IS_DEMO ? DEMO : CHAMPION;
