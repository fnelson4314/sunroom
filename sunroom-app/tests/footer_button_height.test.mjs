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
// The same trap twice more (2026-12-10): the wall's Units count had no width
// on iOS, and the ft/in input had no height in a content-sized column
// (Mount Height; Width and Height once Units wraps under them).
const code = (t) => t.replace(/\/\/.*$/gm, "");
const wb = code(read("components/configure/WallBuilder.tsx"));
const count = wb.match(/^\s*unitsCount:\s*\{([^}]*)\}/m);
assert.ok(count && !/\bflex:\s*1\b/.test(count[1]) && /minWidth:\s*\d+/.test(count[1]), "units count has a width on iOS");
const ftin = code(read("components/ui/FtInInput.tsx"));
const row = ftin.match(/^\s*row:\s*\{([^}]*)\}/m);
assert.ok(row && !/\bflex:\s*1\b/.test(row[1]) && /flexGrow:\s*1/.test(row[1]), "ft/in row grows from its content");
// The browser also needs to prove it: no gable may rely on CSS clip-path alone.
for (const f of ["components/configure/WallBuilder.tsx", "components/configure/ScreenRoomBuilder.tsx", "components/configure/RakeFrame.tsx"])
  assert.ok(!/\{\s*clipPath[^}]*\}\s*as any/.test(read(f)), `${f}: clip through PolygonClip (iOS has no clip-path)`);
console.log("footer buttons: fill grows from its own size, footers never shrink; units count and ft/in sized on iOS; gables clip on iOS");
