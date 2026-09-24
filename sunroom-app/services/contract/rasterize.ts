/**
 * The native half of the rasterizer twins — see `rasterize.web.ts`.
 *
 * There is no DOM here, so the worksheet's box is left blank for the rep's
 * pen, which is exactly what he has today. This file exists so that
 * `html-to-image` never enters a native bundle: a `Platform.OS` check does
 * not keep a module out (CLAUDE.md records measuring that), a platform FILE
 * does.
 */
export const CAN_RASTERIZE = false;

export async function nodeToPng(_node?: unknown, _scale?: number): Promise<string | null> {
  return null;
}
