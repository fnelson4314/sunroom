/**
 * Native: the platform font. See appFonts.web.ts for the web typeface and why
 * the two differ. A separate file rather than a Platform.OS check, so the font
 * files are never pulled into a native bundle that does not use them.
 */
export function installAppFonts() {}
