import { Asset } from "expo-asset";

/**
 * THE APP TYPEFACE, ON THE WEB: Barlow.
 *
 * react-native-web gives every Text and TextInput the font stack it calls
 * "System": `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, ...`. Rather
 * than add `fontFamily` to several hundred styles, the four names at the front of
 * that stack are declared here as @font-face families that point at Barlow. A
 * page's own @font-face shadows an installed font of the same name, so whichever
 * of the four the browser would have picked, it gets Barlow.
 *
 * What that buys over a global `* { font-family }` rule: an element that names
 * its OWN family is untouched. The icon font (Feather) and the quote's PDF
 * markup both do, and an `!important` override would have turned every icon into
 * a letter.
 *
 * Bundled with the app (the font files ride the export as assets), never fetched
 * from Google: reps work an hour from the last cell tower, and a typeface that
 * only arrives with signal would change the whole app's metrics the moment it did.
 *
 * Native keeps the platform font (see appFonts.ts). The web app is where the reps
 * are, and RN Text has no inherited font to hang this on.
 */
const FACES: [weight: number, module: number][] = [
  [400, require("@expo-google-fonts/barlow/400Regular/Barlow_400Regular.ttf")],
  [500, require("@expo-google-fonts/barlow/500Medium/Barlow_500Medium.ttf")],
  [600, require("@expo-google-fonts/barlow/600SemiBold/Barlow_600SemiBold.ttf")],
  [700, require("@expo-google-fonts/barlow/700Bold/Barlow_700Bold.ttf")],
  [800, require("@expo-google-fonts/barlow/800ExtraBold/Barlow_800ExtraBold.ttf")],
];

const ALIASES = ["-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "Barlow"];

let installed = false;

export function installAppFonts() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const rules: string[] = [];
  for (const [weight, mod] of FACES) {
    let uri: string;
    try {
      uri = Asset.fromModule(mod).uri;
    } catch {
      continue;
    }
    for (const family of ALIASES)
      rules.push(
        `@font-face{font-family:"${family}";font-weight:${weight};font-style:normal;` +
          `font-display:swap;src:url("${uri}") format("truetype");}`,
      );
  }
  const style = document.createElement("style");
  style.setAttribute("data-app-fonts", "barlow");
  style.textContent = rules.join("\n");
  document.head.appendChild(style);
}
