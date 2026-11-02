// THE CAMERA SCREEN AS THE REP SAW IT, for Print all (user, 2026-10-15: "i
// literally want a screen shot ... so the entire thing as they are placed is
// in it"). Re-drawing the points on a canvas loses the guide lines, the keep
// objects and the roofline trace, and every new overlay feature would need
// drawing twice. A screenshot of the real overlay cannot drift from it.
//
// The node is the camera's photo area (the photo plus its overlay); `box` is
// where the photo sits inside it (camera.tsx's photoBox), so the letterbox
// bars are cropped off. shotOfNode is a platform twin: a DOM clone on web,
// react-native-view-shot on native.
import { shotOfNode } from "@/services/contract/rasterize";
import { photoUploadName, updateSession, uploadHousePhoto } from "@/services/api";

// CONFIRM DOES NOT WAIT FOR THIS (user, 2026-10-30: the 1-4s rasterize read
// as a frozen screen). The node is CLONED synchronously, before the caller
// navigates away and the camera unmounts, and the clone is parked off screen
// in its own fixed-size box. RNW's atomic classes stay in the page's
// stylesheet, so the clone lays out exactly like the original, and the slow
// html-to-image pass runs on it in the background. The overlay is plain
// Views (no canvas), so cloneNode carries everything that is drawn.
export const shotOfCapture = shotOfNode;

// The screenshot is taken at Confirm, and the row may not exist yet (the live
// row is still uploading, or there is no signal). Held here until there is
// one; <LivePresence/> calls flushCaptureShot whenever the draft id changes.
// ponytail: in memory only, so a refresh before the row exists loses it and
// Print all falls back to the drawn points. Persist it if that shows up.
let pending: string | null = null;
// The design's row as LivePresence last reported it. The shot now lands after
// Confirm, so the live row can arrive WHILE it is being taken; without this
// the flush on that id change would find nothing pending and the shot would
// wait for a row id that never changes again.
let currentId: string | null = null;

export function queueCaptureShot(dataUrl: string, draftId: string | null) {
  pending = dataUrl;
  const id = draftId || currentId;
  if (id) void flushCaptureShot(id);
}

export async function flushCaptureShot(draftId: string | null) {
  currentId = draftId;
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
