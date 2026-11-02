/**
 * THE TWO FREE LOOKS ARE WARMED WHILE THE REP CONFIGURES (user, 2026-10-26:
 * "make these instant ... like switching tabs and it was already ready").
 *
 * Both used to start from nothing on the tap: upload the photo, solve the
 * scene (2.2s server-side, 1.2s of it re-preparing the photo), fetch the
 * viewer page and its 1MB bundle, or render the composite (3.1s). The
 * configurator now calls `warmLooks` a moment after each change, and the
 * preview screen and SceneViewer read the SAME caches through the same
 * functions, so a warmed answer is exactly what the tap would have fetched.
 *
 * Every cache is keyed on the full payload: any change that alters the
 * picture misses and is fetched fresh, never served stale.
 */
import { Image, Platform } from "react-native";
import {
  photoUploadName,
  previewComposite,
  sceneForViewer,
  sceneViewerHtml,
  uploadHousePhoto,
  type PreviewFit,
  type SceneConfig,
} from "@/services/api";

/** The payload both looks are built from, minus the photo URL. ONE mapping,
 *  shared by the configurator's warm-up and the preview screen. */
export function lookConfig(p: Record<string, string | null | undefined>) {
  return {
    box_x1: parseFloat(p.box_x1 ?? ""),
    box_y1: parseFloat(p.box_y1 ?? ""),
    box_x2: parseFloat(p.box_x2 ?? ""),
    box_y2: parseFloat(p.box_y2 ?? ""),
    wall_data: p.wallData || "",
    wall_system: p.wallSystem || "",
    roof_style: p.roofStyle || "",
    wall_color: p.wallColor || "white",
    mount_height: p.mountHeight || "",
    projection_distance: p.projectionDistance || "",
    include_gable_wings: p.includeGableWings !== "false",
    wall_combo: p.wallCombo || null,
    // Roof-only carries its footprint here, not in wall_data (it has none).
    roof_only_sub_style: p.roofOnlySubStyle || null,
    roof_only_width_in: p.roofOnlyWidthIn || "",
    roof_only_depth_in: p.roofOnlyDepthIn || "",
    roof_only_wall_height_in: p.roofOnlyWallHeightIn || "",
    roof_only_opts: p.roofOnlyOpts || "",
    wall_corners: p.wall_corners || "",
    screen_options: p.screenOptions || "",
  };
}
export type LookConfig = ReturnType<typeof lookConfig>;

// ── the photo, uploaded once per capture ────────────────────────────────────
const photos = new Map<string, Promise<string>>();
export function durablePhoto(photoUri: string): Promise<string> {
  let p = photos.get(photoUri);
  if (!p) {
    p = uploadHousePhoto(photoUri, photoUploadName("preview"));
    p.catch(() => photos.delete(photoUri)); // a failure is retried next time
    photos.set(photoUri, p);
  }
  return p;
}

// ── the composite ───────────────────────────────────────────────────────────
export type Composite = { url: string; fit: PreviewFit | null; photoUrl: string };
const composites = new Map<string, Promise<Composite>>();
export const compositeKey = (photoUri: string, c: LookConfig) =>
  JSON.stringify({ photoUri, ...c });

/** The composite for this design, from the warm cache or fresh. `fresh`
 *  is "Try again": it always re-renders. */
export function compositeFor(photoUri: string, c: LookConfig, fresh = false): Promise<Composite> {
  const key = compositeKey(photoUri, c);
  let p = fresh ? undefined : composites.get(key);
  if (!p) {
    p = durablePhoto(photoUri).then(async (photoUrl) => {
      const r = await previewComposite({ house_photo_url: photoUrl, ...c });
      // The image itself, so the screen paints it at once rather than
      // fetching a ~1MB JPEG after the tap.
      Image.prefetch(r.url).catch(() => {});
      return { ...r, photoUrl };
    });
    p.catch(() => composites.delete(key));
    // Only the latest design is worth holding: one entry, not a history.
    composites.clear();
    composites.set(key, p);
  }
  return p;
}

// ── the 3D scene, and the viewer's own assets ───────────────────────────────
const scenes = new Map<string, Promise<any>>();
export function sceneFor(config: SceneConfig): Promise<any> {
  const key = JSON.stringify(config);
  let p = scenes.get(key);
  if (!p) {
    p = sceneForViewer(config);
    p.catch(() => scenes.delete(key));
    if (scenes.size > 4) scenes.clear();
    scenes.set(key, p);
  }
  return p;
}

// THE VIEWER RUNS three.js r186, THE COMPOSITE r128 (2026-10-20). For the
// viewer only, scene.html's r128 tag is swapped for public/viewer/three-viewer.js
// (r186 + postprocessing + N8AO), inlined because the frame is a null-origin
// srcDoc. A failed fetch keeps r128: the same viewer, without the AO.
let threeCache: Promise<string | null> | null = null;
export function viewerThree(): Promise<string | null> {
  // Native has no origin of its own: read the same file off the web host.
  const base = Platform.OS === "web" ? "" : "https://sunroom-henna.vercel.app";
  threeCache ??= fetch(`${base}/viewer/three-viewer.js`)
    .then((r) => (r.ok ? r.text() : null))
    .then((t) => (t && t.includes("VIEWER_FX") ? t : null))
    .catch(() => null)
    .then((t) => {
      if (!t) threeCache = null; // retry on the next open
      return t;
    });
  return threeCache;
}

let page: Promise<string> | null = null;
/** scene.html, fetched once per app load (it changes only on a renderer deploy,
 *  and a deploy reloads the PWA). */
export function viewerPage(): Promise<string> {
  page ??= sceneViewerHtml();
  page.catch(() => (page = null));
  return page;
}

/**
 * Called by the configurator ~1.5s after the design stops changing, only once
 * it could be previewed. Fire and forget: every failure is swallowed here and
 * met again, with its real message, if the rep taps the button.
 *
 * The composite is a real Puppeteer render on the server (free, no AI), so it
 * is only warmed once the rep has paused; a design being typed into is not.
 */
export function warmLooks(photoUri: string, c: LookConfig) {
  viewerThree();
  viewerPage().catch(() => {});
  durablePhoto(photoUri)
    .then((photoUrl) => sceneFor({ house_photo_url: photoUrl, ...c }))
    .catch(() => {});
  compositeFor(photoUri, c).catch(() => {});
}
