/**
 * A rendered node, as PNG bytes — so the contract can carry the app's OWN
 * drawing instead of a second one made for paper.
 *
 * The worksheet's big box wants the wall visualizer that is already on screen
 * (user, 2026-09-21). pdf-lib takes images, not DOM, so something has to turn
 * the one into the other, and `html-to-image` is that something: it clones the
 * node, copies every COMPUTED style onto the clone, and paints it through an
 * SVG foreignObject. Copying the computed styles is the part worth paying for
 * — react-native-web renders atomic CSS classes, so a bare clone of the node
 * arrives with no styling at all and rasterizes to a stack of blank boxes.
 *
 * It has NO dependencies of its own and its CommonJS build inlines its
 * helpers, so it cannot repeat the pdf-lib/tslib interop failure that took the
 * quote screen white (see exportContract's header).
 *
 * WEB ONLY, as a platform FILE and not a `Platform.OS` check: CLAUDE.md
 * records that a runtime check does not keep a module out of the native
 * bundle, only a twin does. `rasterize.ts` beside this returns null, so a
 * native build exports a contract with the box left blank for the rep's pen —
 * which is what he has today.
 */
import { toPng } from "html-to-image";

export const CAN_RASTERIZE = true;

/**
 * `node` is whatever a View's ref gives you, which on react-native-web is the
 * DOM element itself.
 *
 * `scale` is resolution, not size: the node is rendered at its own CSS size
 * and multiplied up, so what the rep has zoomed the page to cannot change how
 * sharp the print is. 3 puts a 504pt-wide box on paper at about 216 dpi.
 *
 * NEVER THROWS. A missing drawing is a blank box the rep draws in; an
 * exception here would lose him the whole contract at the table.
 */
export async function nodeToPng(node: unknown, scale = 3): Promise<string | null> {
  if (!node) return null;
  try {
    return await toPng(node as HTMLElement, {
      pixelRatio: scale,
      // The form is white paper. Without this the PNG is transparent and the
      // glass fills read against whatever the PDF viewer puts behind them.
      backgroundColor: "#ffffff",
    });
  } catch {
    return null;
  }
}

// THE CAMERA SCREEN FOR PRINT ALL (utils/captureShot). The node is CLONED
// synchronously into an off-screen box before the caller navigates away, then
// rasterized in the background and cropped to the photo.
export function shotOfNode(
  node: unknown,
  box: { x: number; y: number; w: number; h: number },
  scale = 2,
): Promise<string | null> {
  if (!node || typeof document === "undefined") return Promise.resolve(null);
  const el = node as HTMLElement;
  const rect = el.getBoundingClientRect();
  const holder = document.createElement("div");
  holder.style.cssText =
    `position:fixed;left:-${Math.ceil(rect.width) + 200}px;top:0;` +
    `width:${rect.width}px;height:${rect.height}px;overflow:hidden;pointer-events:none;`;
  const clone = el.cloneNode(true) as HTMLElement;
  clone.style.width = `${rect.width}px`;
  clone.style.height = `${rect.height}px`;
  holder.appendChild(clone);
  document.body.appendChild(holder);
  return rasterize(clone, box, scale).finally(() => holder.remove());
}

async function rasterize(
  node: HTMLElement,
  box: { x: number; y: number; w: number; h: number },
  scale: number,
): Promise<string | null> {
  const png = await nodeToPng(node, scale);
  if (!png) return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new window.Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = png;
    });
    const c = document.createElement("canvas");
    c.width = Math.round(box.w * scale);
    c.height = Math.round(box.h * scale);
    c.getContext("2d")!.drawImage(
      img,
      box.x * scale, box.y * scale, box.w * scale, box.h * scale,
      0, 0, c.width, c.height,
    );
    return c.toDataURL("image/jpeg", 0.9);
  } catch {
    return png;
  }
}

