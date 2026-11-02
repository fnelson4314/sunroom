/**
 * The native half of the rasterizer twins — see `rasterize.web.ts`.
 *
 * react-native-view-shot snapshots the real view, so the contract's worksheet
 * box and the Print all capture carry the app's own drawing on an iPad too.
 * A platform FILE keeps view-shot out of the web bundle and html-to-image out
 * of this one.
 *
 * NEVER THROWS, same as the web twin: a missing drawing is a blank box.
 */
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { PixelRatio } from "react-native";
import { captureRef } from "react-native-view-shot";

export const CAN_RASTERIZE = true;

/** `scale` is ignored: view-shot captures at the screen's own pixel ratio. */
export async function nodeToPng(node?: unknown, _scale?: number): Promise<string | null> {
  if (!node) return null;
  try {
    return await captureRef(node as any, { format: "png", result: "data-uri" });
  } catch {
    return null;
  }
}

/**
 * The view, cropped to `box` (in the view's own points), as a JPEG file uri.
 * Started synchronously by the caller before it navigates: the native
 * snapshot is queued before the view can unmount.
 */
export async function shotOfNode(
  node: unknown,
  box: { x: number; y: number; w: number; h: number },
): Promise<string | null> {
  if (!node) return null;
  try {
    const uri = await captureRef(node as any, { format: "jpg", quality: 0.95, result: "tmpfile" });
    const r = PixelRatio.get();
    const out = await manipulateAsync(
      uri,
      [{ crop: { originX: box.x * r, originY: box.y * r, width: box.w * r, height: box.h * r } }],
      { compress: 0.9, format: SaveFormat.JPEG },
    );
    return out.uri;
  } catch {
    return null;
  }
}
