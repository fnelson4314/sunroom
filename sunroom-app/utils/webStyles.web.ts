import { Colors } from "@/constants/Colors";

/**
 * The few things only CSS can say, on the web build (2026-10 redesign).
 *
 * Focus. A browser draws its own black focus ring on every input, which on a
 * blue-and-white app reads as a glitch rather than as "you are typing here".
 * This swaps it for a ring in the brand blue. It is a ring, not a removal:
 * someone tabbing through the quote still sees exactly where they are.
 *
 * Inputs that draw their own focus (FtInInput, the search box) set
 * `outlineStyle: "none"` inline, which wins over this sheet.
 */
let installed = false;

export function installWebStyles() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const css = `
    input:focus-visible, textarea:focus-visible {
      outline: 2px solid ${Colors.primary}66;
      outline-offset: 1px;
    }
    [role="button"]:focus-visible, [role="tab"]:focus-visible,
    [role="radio"]:focus-visible, [role="checkbox"]:focus-visible {
      outline: 2px solid ${Colors.primary}99;
      outline-offset: 2px;
    }
    ::selection { background: ${Colors.primaryTint}; }
  `;
  const style = document.createElement("style");
  style.setAttribute("data-app", "web-styles");
  style.textContent = css;
  document.head.appendChild(style);
}
