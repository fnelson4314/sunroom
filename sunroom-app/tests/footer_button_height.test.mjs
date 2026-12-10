// The cut-off bottom buttons on iPhone (2026-12-10). A full-width ("fill")
// button was flex: 1, which sizes from zero: alone in a footer (a column that
// sizes to its content) iOS's layout engine gave it no height, the footer
// shrank to its padding and the button hung out under the home-bar strip.
// Browsers size it to its content, so only a device showed it. Fill grows
// from the button's own size instead, and footers never shrink.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const button = read("components/ui/Button.tsx");
const fill = button.match(/^\s*fill:\s*\{([^}]*)\}/m);
assert.ok(fill, "Button has a fill style");
assert.ok(!/\bflex:\s*1\b/.test(fill[1]), "fill is not flex: 1 (zero height alone in a footer on iOS)");
assert.ok(/flexGrow:\s*1/.test(fill[1]), "fill grows to fill its row");
const layout = read("components/ui/Layout.tsx");
assert.ok(/footer:\s*\{[^}]*flexShrink:\s*0/.test(layout), "StickyFooter never shrinks");
console.log("footer buttons: fill grows from its own size, footers never shrink");
