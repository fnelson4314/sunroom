// THE CAMERA SCREEN AS THE REP SAW IT, for Print all (user, 2026-10-15: "i
// literally want a screen shot ... so the entire thing as they are placed is
// in it"). Re-drawing the points on a canvas loses the guide lines, the keep
// objects and the roofline trace, and every new overlay feature would need
// drawing twice. A screenshot of the real overlay cannot drift from it.
//
// The node is the camera's photo area (the photo plus its overlay); `box` is
// where the photo sits inside it (camera.tsx's photoBox), so the letterbox
// bars are cropped off. Web only in practice: nodeToPng is a platform twin
// that returns null on native, and nothing below it runs then.
import { nodeToPng } from "@/services/contract/rasterize";
import { photoUploadName, updateSession, uploadHousePhoto } from "@/services/api";

export async function shotOfCapture(
  node: unknown,
  box: { x: number; y: number; w: number; h: number },
  scale = 2,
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

// The screenshot is taken at Confirm, and the row may not exist yet (the live
// row is still uploading, or there is no signal). Held here until there is
// one; <LivePresence/> calls flushCaptureShot whenever the draft id changes.
// ponytail: in memory only, so a refresh before the row exists loses it and
// Print all falls back to the drawn points. Persist it if that shows up.
let pending: string | null = null;

export function queueCaptureShot(dataUrl: string, draftId: string | null) {
  pending = dataUrl;
  if (draftId) void flushCaptureShot(draftId);
}

export async function flushCaptureShot(draftId: string | null) {
  if (!pending || !draftId) return;
  const shot = pending;
  try {
    const url = await uploadHousePhoto(shot, photoUploadName(`capture-${draftId}`));
    await updateSession(draftId, { capture_image_url: url });
    if (pending === shot) pending = null;
  } catch (e) {
    console.warn("Capture screenshot not saved yet:", e);
  }
}
