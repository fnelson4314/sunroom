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

/**
 * THE HIDDEN SWITCH (user, 2026-10-09): the same deployed web app can flip
 * into the demo brand on a device, with no second build. A press-and-hold on
 * the brand wordmark (login) or the account email (home) calls this.
 *
 * It is a localStorage flag read ONCE at module load, then a full reload,
 * because the palette is baked into every StyleSheet at import time and the
 * catalog cache key depends on it too. Re-rendering could never reach either.
 * Web only: native AsyncStorage is async and cannot be read at import.
 */
const DEMO_KEY = "sunroom.demoMode";

function readDemoFlag(): boolean {
  try {
    return (globalThis as any).localStorage?.getItem(DEMO_KEY) === "1";
  } catch {
    return false; // private window with storage blocked: the real build
  }
}

// Declared BELOW the key on purpose: reading DEMO_KEY before its `const`
// line is a TDZ error, which the try/catch would swallow as "not demo".
export const IS_DEMO =
  process.env.EXPO_PUBLIC_BRAND === "demo" || readDemoFlag();

/** False on native, where there is no synchronous storage to flip. */
export const CAN_TOGGLE_DEMO = (() => {
  try {
    return !!(globalThis as any).localStorage?.setItem;
  } catch {
    return false;
  }
})();

export function setDemoMode(on: boolean) {
  try {
    const ls = (globalThis as any).localStorage;
    if (on) ls.setItem(DEMO_KEY, "1");
    else ls.removeItem(DEMO_KEY);
  } catch {
    return;
  }
  (globalThis as any).location?.reload();
}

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
  /**
   * The app bar and the dark frame around the work (header, quote cover). A
   * deep shade of `primary`, so the frame is the brand without a second hue.
   */
  chrome: string;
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
  chrome: "#0B2142",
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
  chrome: "#12322F",
};

export const Brand: BrandSpec = IS_DEMO ? DEMO : CHAMPION;
