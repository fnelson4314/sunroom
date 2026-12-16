// Native: every local photo is re-encoded as JPEG before it is uploaded.
//
// The photo library hands over iPhone originals as HEIC, which the renderer
// (Pillow) cannot open, and React Native's Blob cannot be read here, so
// api.ts's sniffImage check is skipped on native. A HEIC stored as .jpg broke
// every preview and render of e1fd1d7e (2026-12-15). Re-encoding also bakes in
// the EXIF rotation and drops the multi-MB original.
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";

export async function jpegPhoto(uri: string): Promise<string> {
  if (/^https?:|^data:/i.test(uri)) return uri;
  const out = await manipulateAsync(uri, [], { format: SaveFormat.JPEG, compress: 0.9 });
  return out.uri;
}
