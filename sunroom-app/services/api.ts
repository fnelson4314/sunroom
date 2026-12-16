import { jpegPhoto } from "./jpegPhoto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import axios from "axios";
import { IS_DEMO } from "@/constants/Brand";
import { API_KEY, SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";
import { accessToken, refreshSession } from "./auth";

// Where the backend lives. Per-environment via `EXPO_PUBLIC_API_URL`, the same
// mechanism EXPO_PUBLIC_BRAND already uses, and it defaults to the four-terminal
// dev setup so nothing changes for local work:
//
//   EXPO_PUBLIC_API_URL=https://api.example.com npx expo export -p web
//
// It was a hardcoded localhost with a Railway URL commented out above it, which
// docs/DEPLOYMENT.md calls a prerequisite for any deploy: a web bundle built from it
// points every device at the BUILDING machine's own localhost. EXPO_PUBLIC_* is
// inlined at BUILD time, not read at runtime, so this is baked per bundle.
// Trailing slashes are stripped because the axios paths all start with "/" and
// "https://host//sessions" is not the same route to every proxy.
export const BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, "") || "http://localhost:8000";

// The on-disk catalog. Bumped only if the payload shape changes.
// Brand-scoped on purpose. A demo run must never leave its placeholder prices
// in the cache that a real appointment falls back to offline, and vice versa.
const CATALOG_KEY = IS_DEMO ? "sunroom.catalog.demo.v1" : "sunroom.catalog.v1";

/**
 * Replace every price with a round placeholder.
 *
 * The demo build keeps the real catalog's SHAPE - the product lines, the option
 * names, the categories and unit types - because that is what makes the
 * configurator worth demonstrating, and none of it is secret. What it does not
 * keep is a single one of the actual prices, which are the commercially
 * sensitive part.
 *
 * The numbers below are authored, not derived: nothing here is computed from a
 * real price, so no rounding or scaling can be worked backwards.
 */
const DEMO_LINE_PRICE: Record<string, number> = {
  "2_inch": 15000,
  "4_inch": 22000,
  "6_inch": 29000,
};
const DEMO_UNIT_PRICE: Record<string, number> = {
  each: 450,
  sq_ft: 45,
  lin_ft: 30,
};

/**
 * Champion's own product names, made generic: "G1" is their glass package and
 * "21-LE Cambridge" their door line. Every matcher keyed on one of these words
 * also accepts the demo word ("Premium"; "Comfort"/"Insulated" already match
 * without G1), so the demo still prices doors and gable glass. Change a word
 * here and grep the matchers for its twin.
 */
export function demoName(name: string): string {
  return name.replace(/21-LE Cambridge/gi, "Premium").replace(/\s*\bG1\b/g, "");
}

export function demoPrices(catalog: any) {
  if (!catalog) return catalog;
  // /catalog/full answers with `product_lines`. This used to rewrite a
  // `products` key the endpoint never sends, so every demo build showed the
  // REAL product-line base prices and names while the options were scrubbed.
  const line = (p: any) => ({
    ...p,
    name: typeof p.name === "string" ? demoName(p.name) : p.name,
    product_name:
      typeof p.product_name === "string" ? demoName(p.product_name) : p.product_name,
    base_price: DEMO_LINE_PRICE[p.wall_system] ?? 20000,
  });
  return {
    ...catalog,
    product_lines: (catalog.product_lines ?? []).map(line),
    ...(catalog.products ? { products: catalog.products.map(line) } : {}),
    options: (catalog.options ?? []).map((o: any) => ({
      ...o,
      name: typeof o.name === "string" ? demoName(o.name) : o.name,
      unit_price: DEMO_UNIT_PRICE[o.unit_type] ?? 250,
    })),
  };
}

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": API_KEY,
  },
});

// Every request carries the caller's identity when there is one.
//
// Read fresh per request, never cached: accessToken() goes through
// supabase-js's getSession(), which refreshes an expired token instead of
// handing back one the backend will reject. A token captured once at module
// load is a session that works for an hour and then quietly stops.
//
// With auth off there is no session and no header, and the backend does not
// look for one — the same client code serves both modes.
api.interceptors.request.use(async (cfg) => {
  const token = await accessToken();
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

// Turn the two auth-shaped failures into messages a screen can show, and keep
// them APART, because they need opposite responses from the rep.
//
//   401  the token is genuinely no good. Recoverable only by signing in again.
//   503  the SERVER cannot verify right now (its key-fetch is failing). The
//        session is fine and the rep must not be sent to the login screen,
//        where they would sign in successfully and still see nothing.
//
// Before this, every failure reached the home screen as the same hardcoded
// "Is the backend running?" — which was actively misleading during a real
// outage where the backend was running and answering, just 503ing on auth.
export const onResponseError = async (error: any) => {
  const status = error?.response?.status;
  if (status === 401) {
    // One refresh attempt before giving up, and ONLY for a request that
    // actually carried a token. A 401 does not always mean supabase-js knows
    // the session is dead: the backend can reject a token supabase still
    // considers current (clock skew, an audience change, a key rotation).
    //
    // Requests made with no token at all are a different thing entirely —
    // they happen on the login screen — and asking to refresh a session that
    // does not exist there just adds a failed round trip to every attempt.
    const cfg = error?.config;
    const hadToken = !!cfg?.headers?.Authorization;
    const recovered =
      hadToken && !cfg.__retried401 ? await refreshSession() : false;
    if (recovered) {
      // REPLAY the request, don't just apologise for it. This used to refresh
      // the token and then reject anyway with "try again", so the refresh only
      // ever helped the NEXT request the rep happened to make — and every
      // screen that catches its own failure quietly showed an empty state
      // until the rep navigated away and back. The camera's re-plot load is
      // the sharp one: a swallowed 401 there shows a live camera over an
      // existing design, which reads as "start a new capture".
      //
      // __retried401 rides on the request config, so one bad token costs one
      // extra round trip and cannot loop; the request interceptor puts the
      // fresh token on during the replay.
      cfg.__retried401 = true;
      return api(cfg);
    }
    error.message = "Your session has expired — sign in again.";
  } else if (status === 503) {
    error.message =
      error?.response?.data?.detail ??
      "The server can't verify your sign-in right now. Try again shortly.";
  }
  return Promise.reject(error);
};

api.interceptors.response.use((r) => r, onResponseError);

/** The row this request named no longer exists (deleted, e.g. a discarded
 *  live row). Not a network error: retrying or parking it can never land,
 *  so the caller has to drop the id (see configure's forgetDeadRow). */
export const isRowGone = (e: any): boolean => e?.response?.status === 404;

// ─── Catalog ─────────────────────────────────────────────

let catalogCache: any = null;

export async function deleteSession(sessionId: string): Promise<void> {
  // Use fetch directly to avoid axios redirect behavior that can change DELETE to GET
  // — which also means the axios interceptor isn't in play, so the token goes on
  // by hand here. Without it this route 401s the moment auth is turned on.
  const token = await accessToken();
  const res = await fetch(`${BASE_URL}/sessions/${sessionId}`, {
    method: "DELETE",
    headers: {
      "X-API-Key": API_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
}

/**
 * Product lines, options and dimensions — everything the configurator and the
 * pricing need.
 *
 * Cached to DISK, not just to the module. Without that, a rep who opens the app
 * in a driveway with no signal cannot configure anything at all: the
 * configurator's first act is this call, and its failure path is a dead-end
 * "Could not load catalog" screen. The catalog changes rarely and a stale price
 * list beats no appointment, so a cached copy is served whenever the network
 * cannot be reached.
 *
 * Every successful fetch refreshes the copy, and home warms it on focus, so the
 * disk copy is normally minutes old by the time signal disappears.
 */
export const getFullCatalog = async () => {
  if (catalogCache) return catalogCache;
  try {
    const response = await api.get("/catalog/full");
    catalogCache = IS_DEMO ? demoPrices(response.data) : response.data;
    AsyncStorage.setItem(CATALOG_KEY, JSON.stringify(catalogCache)).catch(
      () => {},
    );
    return catalogCache;
  } catch (e) {
    const raw = await AsyncStorage.getItem(CATALOG_KEY).catch(() => null);
    if (raw) {
      console.warn("Catalog: serving the cached copy (offline)");
      catalogCache = JSON.parse(raw);
      return catalogCache;
    }
    throw e;
  }
};

export const getProductLines = async () => {
  const response = await api.get("/catalog/products");
  return response.data;
};

export const getOptions = async (category?: string) => {
  const response = await api.get("/catalog/options", {
    params: { category },
  });
  return response.data;
};

// ─── Sessions ────────────────────────────────────────────

export const createSession = async (data: {
  product_line_id: string;
  selected_options: string[];
  width_ft?: number;
  depth_ft?: number;
  height_ft?: number;
  total_price?: number;
  customer_name?: string;
  customer_email?: string;
  // NO salesperson_id — the backend stamps the owner from the verified
  // identity. A client that can name its own owner can claim anyone's rows.
  notes?: string;
  house_photo_url?: string;
  // The full wizard state, so a session created straight from Generate (no
  // draft row behind it) reopens with its configuration intact.
  draft_state?: Record<string, unknown>;
}) => {
  const response = await api.post("/sessions/", data);
  return response.data;
};

/**
 * Every salesperson's sessions. 403 unless the token carries the admin role, so
 * only call it behind that check. Deliberately separate from getMySessions:
 * folding "see everything" into the normal list would silently break the
 * separation between the two accounts for whoever happened to be admin.
 */
export const getAllSessions = async () => {
  const response = await api.get("/sessions/all");
  return response.data;
};

/**
 * salesperson_id -> email, for the admin dashboard. Admin only; answers {} when
 * there are no accounts to list (auth off), so the caller must cope with a
 * missing name rather than treat it as an error.
 */
export const getRepEmails = async (): Promise<Record<string, string>> => {
  const response = await api.get("/sessions/reps");
  return response.data ?? {};
};

// ── Example photos (past jobs) ───────────────────────────────────────────────
// The tag INDEX is fetched once per app load and filtered on the device; the
// photos themselves are past customers' homes in a PRIVATE bucket, so each is
// reached through a signed link the backend mints for an hour.
export type GalleryEntry = { id: string; tags: Record<string, string>; reviewed?: boolean };

let galleryIndex: Promise<GalleryEntry[]> | null = null;
export const getGalleryIndex = (): Promise<GalleryEntry[]> => {
  if (!galleryIndex) {
    galleryIndex = api.get("/gallery/index").then((r) => r.data ?? []);
    // A failed fetch must not be cached, or the screen stays empty until reload.
    galleryIndex.catch(() => { galleryIndex = null; });
  }
  return galleryIndex;
};

const galleryUrlCache = new Map<string, { url: string; at: number }>();
const GALLERY_URL_TTL_MS = 50 * 60 * 1000; // links are signed for 60 minutes
export const getGalleryUrls = async (
  ids: string[],
  size: "thumb" | "full",
): Promise<Record<string, string>> => {
  const now = Date.now();
  const out: Record<string, string> = {};
  const need: string[] = [];
  for (const id of ids) {
    const hit = galleryUrlCache.get(`${size}:${id}`);
    if (hit && now - hit.at < GALLERY_URL_TTL_MS) out[id] = hit.url;
    else need.push(id);
  }
  for (let i = 0; i < need.length; i += 40) {
    const r = await api.post("/gallery/urls", { ids: need.slice(i, i + 40), size });
    for (const [id, url] of Object.entries<string>(r.data ?? {})) {
      galleryUrlCache.set(`${size}:${id}`, { url, at: now });
      out[id] = url;
    }
  }
  return out;
};

// ─── Rep feedback ─────────────────────────────────────────────────────────────
export type FeedbackKind = "bug" | "change" | "feature";
export type FeedbackStatus = "new" | "approved" | "denied" | "done";
export type Feedback = {
  id: string;
  created_at: string;
  kind: FeedbackKind;
  description: string;
  prompt: string | null;
  status: FeedbackStatus;
  submitter_email: string | null;
  submitter_name: string | null;
  session_id: string | null;
  context: Record<string, unknown> | null;
};

/** Any rep. Who sent it is taken from the token, server side. */
export const submitFeedback = async (data: {
  kind: FeedbackKind;
  description: string;
  session_id?: string | null;
  context?: Record<string, unknown>;
}): Promise<void> => {
  await api.post("/feedback/", data);
};

/** Admin only. */
export const listFeedback = async (): Promise<Feedback[]> =>
  (await api.get("/feedback/")).data ?? [];

/** Admin only. */
export const updateFeedback = async (
  id: string,
  data: { prompt?: string; status?: FeedbackStatus },
): Promise<Feedback> => (await api.patch(`/feedback/${id}`, data)).data;

export const getSession = async (sessionId: string) => {
  const response = await api.get(`/sessions/${sessionId}`);
  return response.data;
};

export const updateSession = async (sessionId: string, data: object) => {
  const response = await api.patch(`/sessions/${sessionId}`, data);
  return response.data;
};

/**
 * This salesperson's sessions. Takes no id: the backend derives the owner from
 * the verified identity. The old `/sessions/salesperson/{id}` took it from the
 * URL, so anyone could list anyone's sessions by guessing an id.
 *
 * Always filtered by the caller, admin included — see getAllSessions.
 */
export const getMySessions = async () => {
  const response = await api.get("/sessions/mine");
  return response.data;
};

// ─── Draft sessions ───────────────────────────────────────

export const saveDraft = async (data: {
  session_name: string;
  draft_state: Record<string, unknown>;
  // The uploaded (https) house photo. Omit it when there is nothing uploaded —
  // the backend only writes the column when it is truthy, so an offline save
  // cannot blank a url an earlier save managed to store.
  house_photo_url?: string;
  // The camera's live row (see startLiveSession), not a save the rep asked for.
  auto_created?: boolean;
}): Promise<{ id: string; status: string; session_name: string }> => {
  const response = await api.post("/sessions/draft/save", data);
  return response.data;
};

export const updateDraft = async (
  draftId: string,
  data: {
    session_name?: string;
    draft_state?: Record<string, unknown>;
    // Only the top-level keys that changed, merged into the row's own copy.
    draft_patch?: Record<string, unknown>;
    house_photo_url?: string;
    // An explicit Save: the row stops being a live auto-created one.
    confirm?: boolean;
  },
): Promise<{ id: string }> => {
  const response = await api.patch(`/sessions/draft/save/${draftId}`, data);
  return response.data;
};

export const loadDraft = async (
  draftId: string,
): Promise<{
  id: string;
  session_name: string;
  draft_state: Record<string, unknown>;
  // Configure needs these to re-seed the flow context after a browser refresh,
  // which lands there with an empty DesignSession and no other way to learn a
  // render exists. They are SELECTED EXPLICITLY by GET /sessions/draft/load —
  // this type once declared them on the assumption that the endpoint returned
  // the whole row, which it did not, so the seeding silently never ran.
  //
  // active_render_key is DERIVED server-side from the active checkpoint. The
  // checkpoints array itself is not sent: it reaches 326KB on a row whose
  // render_key embeds a base64 data-uri photo.
  render_url?: string | null;
  render_urls?: string[] | null;
  house_photo_url?: string | null;
  active_checkpoint?: string | null;
  active_render_key?: string | null;
  // So the Home button's Discard can put the total back too: the quote screen
  // persists a recomputed total, which follows the config the rep is about to
  // throw away. Absent from an older API, and then simply not restored.
  total_price?: number | null;
  auto_created?: boolean | null;
  capture_image_url?: string | null;
}> => {
  const response = await api.get(`/sessions/draft/load/${draftId}`);
  return response.data;
};

// ─── Live sessions + manager chat (2026-10-15) ──────────

export type LiveState = {
  screen: string;
  step?: number;
  furthest?: number;
  wall?: string;
  /** Points being plotted on the camera, 0-1 photo space. */
  capture?: number[][];
  /** Server time of the last heartbeat. */
  at?: string;
};

export type ExtraPhoto = { url: string; at: string };

/** The rep's heartbeat. Owner only; the server ignores anyone else. */
export const postLive = async (sessionId: string, live: LiveState) => {
  await api.post(`/sessions/${sessionId}/live`, live);
};

export type WatchRow = {
  id: string;
  session_name: string | null;
  customer_name: string | null;
  salesperson_id: string | null;
  salesperson_name: string | null;
  status: string | null;
  draft_state: Record<string, unknown> | null;
  house_photo_url: string | null;
  render_url: string | null;
  render_urls: string[] | null;
  total_price: number | null;
  live: LiveState | null;
  extra_photos: ExtraPhoto[] | null;
  auto_created: boolean | null;
};

/** When a manager last overrode this design (watch screen), or null. The
 *  rep's configurator polls it as the fallback for the "override" ping. */
export const getOverrideMark = async (sessionId: string): Promise<string | null> =>
  (await api.get(`/sessions/${sessionId}/override`)).data?.override_at ?? null;

/** Admin only. An unchanged row comes back as {unchanged: true}. */
export const watchSession = async (
  sessionId: string,
  etag?: string,
): Promise<{ etag: string; unchanged?: boolean; row?: WatchRow }> =>
  (await api.get(`/sessions/${sessionId}/watch`, { params: etag ? { etag } : {} })).data;

/**
 * MESSAGES ARE ONE CONVERSATION PER REP (user, 2026-12-15: "Just like how
 * iMessage is ... the conversations get saved"). A manager's inbox has a row
 * per rep; a rep has one conversation, with the managers. `session_id` only
 * says which design a message was about (null from Home or the inbox).
 */
export type ChatMessage = {
  id: string;
  created_at: string;
  session_id: string | null;
  rep_id?: string;
  sender_id: string;
  sender_name: string | null;
  /** Sent to the rep (by a manager); false = sent by the rep to the managers. */
  to_rep: boolean;
  body: string;
  read_at: string | null;
  mine?: boolean;
  /** "About: <customer>": the design it was sent from, when there was one. */
  session_label?: string | null;
};

/** One row of the inbox. */
export type Conversation = {
  rep_id: string;
  name: string;
  last_body: string;
  last_at: string | null;
  last_mine: boolean;
  last_sender: string;
  /** Messages in it addressed to me that I have not read. */
  unread: number;
};

const conversationPath = (repId: string) => `/messages/people/${encodeURIComponent(repId)}`;

export const getConversations = async (): Promise<Conversation[]> =>
  (await api.get("/messages/people")).data ?? [];

export const getConversation = async (
  repId: string,
): Promise<{ rep_id: string; name: string; messages: ChatMessage[] }> =>
  (await api.get(conversationPath(repId))).data;

/** `sessionId` tags the message with the design it was sent from. A design the
 *  server does not have yet (still offline) is not worth losing the message
 *  over, so a refusal of the tag sends it untagged. */
export const sendToConversation = async (
  repId: string,
  body: string,
  sessionId?: string | null,
): Promise<ChatMessage> => {
  if (sessionId) {
    try {
      return (await api.post(conversationPath(repId), { body, session_id: sessionId })).data;
    } catch (e: any) {
      const status = e?.response?.status;
      if (status !== 400 && status !== 404 && status !== 422) throw e;
    }
  }
  return (await api.post(conversationPath(repId), { body })).data;
};

export const markConversationRead = async (repId: string): Promise<void> => {
  await api.post(`${conversationPath(repId)}/read`);
};

/** This device notifies the signed-in account (managers get a banner when a
 *  rep writes; nobody else is ever pushed a message). */
export const savePushToken = async (token: string, platform: string): Promise<void> => {
  await api.post("/messages/push-token", { token, platform });
};

export const removePushToken = async (token: string): Promise<void> => {
  await api.post("/messages/push-token/remove", { token });
};

// ─── Generation ──────────────────────────────────────────

export const startGeneration = async (data: {
  session_id: string;
  house_photo_url: string;
  selected_options: string[];
  box_x1: number;
  box_y1: number;
  box_x2: number;
  box_y2: number;
  wall_data?: string;
  wall_system?: string;
  roof_style?: string;
  wall_color?: string;
  mount_height?: string;
  projection_distance?: string;
  roof_only_sub_style?: string | null;
  // Roof-only has no walls, so its footprint cannot ride in wall_data.
  roof_only_width_in?: string;
  roof_only_depth_in?: string;
  roof_only_wall_height_in?: string;
  // JSON: postCount, solidStyle, wingLeft/wingRight, gableSolid,
  // ceiling, gutter. See buildGenerateParams for why these travel as one.
  roof_only_opts?: string;
  under_existing_shape?: string | null;
  include_gable_wings?: boolean;
  wall_combo?: string | null;
  wall_corners?: string;
  // Screen rooms (2_inch) only: structure-wide kneewall / chairrail / handrail.
  // JSON string; "" for every other product line.
  screen_options?: string;
  // Fingerprint of the render-affecting inputs (contexts/DesignSession
  // renderKey). Stored on the checkpoint this generation creates, so switching
  // back to it later and pressing Generate reuses the render instead of paying
  // for the same picture twice.
  render_key?: string;
  // Expo push token of the device that started this generation, when there is
  // one. Sent per generation rather than kept in a device registry: the only
  // thing anyone wants notifying about is the render they just asked for.
  push_token?: string;
}) => {
  try {
    const response = await api.post("/generate/", data);
    return response.data;
  } catch (err: any) {
    console.error(
      "startGeneration error:",
      JSON.stringify(err?.response?.data, null, 2),
    );
    throw err;
  }
};

/**
 * 3D composite only — no AI, no credits. Used by the pre-generation preview so
 * the salesperson can confirm the configured structure sits correctly on the
 * house before spending a generation. Synchronous: resolves with the image URL.
 */
// How well the CONFIGURED structure fits the plotted markers. reprojErr is in
// photo pixels — the PnP solve floors around ~16px on hand-clicked markers, so
// a high value means no camera can align the box and the render comes out
// tilted. drawnFt differs from configuredFt when the renderer overrode the
// footprint to fit the photo.
export type PreviewFit = {
  reprojErr: number;
  groundErr: number;
  configuredHeightFt: number;
  solvedHeightFt: number;
  configuredFt: { side: number; front: number };
  drawnFt: { side: number; front: number };
};

export type PreviewResult = { url: string; fit: PreviewFit | null };

export const previewComposite = async (data: {
  house_photo_url: string;
  box_x1: number;
  box_y1: number;
  box_x2: number;
  box_y2: number;
  wall_data?: string;
  wall_system?: string;
  roof_style?: string;
  wall_color?: string;
  mount_height?: string;
  projection_distance?: string;
  include_gable_wings?: boolean;
  wall_combo?: string | null;
  wall_corners?: string;
  screen_options?: string;
}): Promise<PreviewResult> => {
  // session_id/selected_options are required by the shared request model but
  // unused by the preview (it writes no session row).
  const response = await api.post(
    "/generate/preview",
    {
      session_id: "00000000-0000-0000-0000-000000000000",
      selected_options: [],
      ...data,
    },
    // The only SYNCHRONOUS endpoint: mask prep, a Puppeteer render (which the
    // backend itself allows 90s for, and which pays a browser cold-start on the
    // first call) and two Supabase uploads all happen before it answers. The
    // 30s default aborted the client while the render went on to succeed —
    // "timeout of 30000ms exceeded" on a composite that was fine. Sit outside
    // the backend's own budget so a real failure surfaces as a real error.
    { timeout: 120000 },
  );
  return { url: response.data.composite_url, fit: response.data.fit ?? null };
};

/**
 * The 3D VIEWER's scene: the configured structure, solved, with no image.
 *
 * Cheap — no Chrome, no AI, no credits, nothing written. The renderer splits
 * its camera solve out of the render path, so this is milliseconds of linear
 * algebra and a few KB back (the house photo is stripped; the viewer draws a
 * plain sky). Takes the SAME fields as previewComposite because it goes through
 * the same payload builder: the rep rotates the structure that would actually
 * be rendered, not a near-miss.
 */
export type SceneConfig = Parameters<typeof previewComposite>[0];

export const sceneForViewer = async (data: SceneConfig): Promise<any> => {
  const response = await api.post(
    "/generate/scene",
    {
      session_id: "00000000-0000-0000-0000-000000000000",
      selected_options: [],
      ...data,
    },
    { timeout: 60000 },
  );
  return response.data;
};

/**
 * The viewer page itself — the SAME scene.html the composite renders through,
 * relayed by the API.
 *
 * Fetched rather than pointed at with an iframe src, because an iframe carries
 * no Authorization header. The page comes back as HTML and the caller puts it
 * in a sandboxed frame; the scene it draws arrives separately.
 */
export const sceneViewerHtml = async (): Promise<string> => {
  const response = await api.get("/generate/scene.html", {
    responseType: "text",
    timeout: 60000,
  });
  return response.data as string;
};

/**
 * Follow-up change on an existing render, in the salesperson's own words
 * ("make the kneewall match the house"). Synchronous — one image-model call —
 * and the result is APPENDED to the session's render list, so every earlier
 * version stays available in the gallery if a request doesn't land.
 */
export const refineRender = async (data: {
  session_id: string;
  request: string;
  source_render_url?: string;
}): Promise<{ status: string; session_id: string }> => {
  // Returns immediately — the edit runs as a Celery job. Poll refineStatus.
  const response = await api.post("/generate/refine", data);
  return response.data;
};

export type RefineStatus = {
  session_id: string;
  refine_status: "working" | "complete" | "failed" | null;
  error: string | null;
  render_url: string | null;
  render_urls: string[];
};

export const getRefineStatus = async (
  sessionId: string,
): Promise<RefineStatus> => {
  const response = await api.get(`/generate/refine/status/${sessionId}`);
  return response.data;
};

// ─── Checkpoints ─────────────────────────────────────────────
// Restore points inside one session: each is a config plus the renders it
// produced. The session row's live columns always mirror the ACTIVE one, so
// every other screen keeps reading render_url / draft_state / total_price with
// no idea checkpoints exist.

export type Checkpoint = {
  id: string;
  label: string;
  created_at: string;
  render_urls: string[];
  render_url: string | null;
  total_price: number | null;
  render_key?: string;
  // Used only for read-only comparison highlights. Restoration stays server-owned.
  draft_state?: Record<string, unknown> | null;
};

/**
 * Materialize a pre-checkpoint session's current state as its first checkpoint.
 * Idempotent server-side (refuses when the list is non-empty), so a re-mount
 * can't fill the list with copies of one design.
 */
export const createCheckpoint = async (
  sessionId: string,
): Promise<{ checkpoints: Checkpoint[]; active_checkpoint: string | null }> => {
  const response = await api.post(`/sessions/${sessionId}/checkpoints`);
  return response.data;
};

/** Make a checkpoint live again — its config, renders and price all together. */
export const activateCheckpoint = async (
  sessionId: string,
  checkpointId: string,
): Promise<{
  active_checkpoint: string;
  render_url: string | null;
  render_urls: string[];
  total_price: number | null;
  checkpoints: Checkpoint[];
  /** The photo the restored version was drawn on (absent from older APIs). */
  house_photo_url?: string | null;
}> => {
  const response = await api.post(
    `/sessions/${sessionId}/checkpoints/${checkpointId}/activate`,
  );
  return response.data;
};

/**
 * Drop one saved version. The renders stay in storage — this is the same
 * bookkeeping the rest of the feature is, so a URL a customer already has keeps
 * working. Deleting the ACTIVE version makes the newest survivor live, which is
 * why the response carries the row's new render list and price: the caller has
 * to follow, exactly as it does after a switch. Refused with 400 when it is the
 * only version left.
 */
export const deleteCheckpoint = async (
  sessionId: string,
  checkpointId: string,
): Promise<{
  checkpoints: Checkpoint[];
  active_checkpoint: string | null;
  render_url: string | null;
  render_urls: string[];
  total_price: number | null;
}> => {
  const response = await api.delete(
    `/sessions/${sessionId}/checkpoints/${checkpointId}`,
  );
  return response.data;
};

export const renameCheckpoint = async (
  sessionId: string,
  checkpointId: string,
  label: string,
): Promise<{ checkpoints: Checkpoint[] }> => {
  const response = await api.patch(
    `/sessions/${sessionId}/checkpoints/${checkpointId}`,
    { label },
  );
  return response.data;
};

export const getGenerationStatus = async (sessionId: string) => {
  const response = await api.get(`/generate/status/${sessionId}`);
  return response.data;
};

export const cancelGeneration = async (sessionId: string): Promise<void> => {
  await api.post(`/generate/cancel/${sessionId}`);
};

// ─── Storage ─────────────────────────────────────────────

// The photo already lives in our bucket — a reopened design's photoUri IS its
// stored URL. Re-uploading it under a fresh name (generate used
// `temp-${Date.now()}`) repointed house_photo_url on every generation, and
// photoUri is the FIRST field of the render key, so every existing checkpoint's
// key was silently invalidated: a reopened design then compared as CHANGED for
// ever, and Regenerate showed "this replaces your current design render" after
// the rep had changed nothing. It also left one duplicate copy of the same
// photo in the bucket per generation. A re-taken or re-plotted photo is a local
// file:// or data: uri, so it still uploads normally.
// An object name a stranger cannot guess. The renders bucket is PUBLIC — the
// share page, the renderer and Celery all fetch by plain URL — and it is not
// anonymously listable, so a name is the only thing protecting an object.
// Renders are `<uuid>.jpg` and were always fine; house photos were named
// `temp-<epoch ms>`, a 13-digit clock reading, and a photo of a customer's
// house is the one thing in that bucket worth guessing at. A DRAFT keeps its
// deterministic `draft-<localId>` name on purpose so re-plotting overwrites
// instead of littering the bucket — localId already carries its own random
// suffix. Forward-only: objects already stored keep the names they have.
export const photoUploadName = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const STORED_PHOTO_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/renders/`;

/**
 * WHAT THESE BYTES ACTUALLY ARE, read from the first twelve of them rather
 * than from whatever the response claimed.
 *
 * THE BUG THIS EXISTS FOR (production, found in Sentry 2026-09-21): twenty
 * `/generate/preview` failures over eight days, all "cannot identify image
 * file", all from one rep on an iPhone. Four objects in the bucket, named
 * `.jpg` and served as `image/jpeg`, begin `<!DOCTYPE` — they are THIS WEB
 * APP'S OWN index.html.
 *
 * The SPA rewrite in web-host/vercel.json is what makes it silent:
 *
 *     { "src": "/(.*)", "dest": "/index.html" }
 *
 * Correct for a single-page app, and it means a path on our own origin NEVER
 * 404s. So when `photoUri` goes bad — a dead `blob:` after iOS Safari evicts
 * the tab, an app-origin path after a state round trip — `fetch()` returns
 * 200 with a web page, `.blob()` hands it over, and the upload below used to
 * label it `image/jpeg` and store it. Supabase does not validate. It stores,
 * it serves 200, and the rep finds out two screens later when the renderer
 * 502s with a message about a BytesIO object.
 *
 * A LABEL CANNOT CATCH THIS and neither can a status code: the response was
 * 200, and `blob.type` is only ever what the server said. Only the bytes know.
 *
 * The accepted list is what Pillow can open on the backend, because that is
 * the thing which has to read it. HEIC is named rather than lumped into
 * "unknown": iOS shoots it, the image-library picker can hand one over, and
 * `pillow-heif` is not installed — so it would fail server-side in exactly the
 * same confusing way, and the rep deserves to know which problem they have.
 */
export function sniffImage(head: Uint8Array): { ok: boolean; what: string } {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, n) => head[i + n] === b);
  if (at(0, 0xff, 0xd8, 0xff)) return { ok: true, what: "jpeg" };
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return { ok: true, what: "png" };
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return { ok: true, what: "gif" };
  if (at(0, 0x42, 0x4d)) return { ok: true, what: "bmp" };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50))
    return { ok: true, what: "webp" };
  // An ISO-BMFF box: HEIC, HEIF and friends all carry `ftyp` at offset 4.
  if (at(4, 0x66, 0x74, 0x79, 0x70)) return { ok: false, what: "heic" };
  // `<` — a document, which in practice is always our own index.html.
  if (at(0, 0x3c)) return { ok: false, what: "html" };
  return { ok: false, what: "unknown" };
}

/** What to tell the rep, who can only fix this by taking the photo again. */
const PHOTO_PROBLEM: Record<string, string> = {
  html: "the app got a web page instead of an image, which usually means the photo was lost when the page reloaded",
  heic: "it is in Apple's HEIC format, which the renderer cannot read",
  unknown: "the file does not look like an image",
};

/**
 * What the rep reads when storage refuses the photo. Storage answers with JSON
 * ({"statusCode":"403","error":"Unauthorized","message":"new row violates
 * row-level security policy"}), and that went on the Generate screen verbatim
 * (iPhone SE simulator, 2026-12-14). A refusal is a sign-in problem the rep
 * can act on; anything else keeps storage's own message, without the braces.
 */
export function photoUploadError(status: number, body: string): string {
  let parsed: { statusCode?: string | number; error?: string; message?: string } | null = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }
  const code = Number(parsed?.statusCode ?? status);
  if (code === 401 || code === 403 || /row-level security/i.test(parsed?.message ?? body))
    return "Photo upload failed: the upload was refused. Sign out and back in, then try again.";
  const detail = parsed?.message || parsed?.error || body.trim() || `error ${status}`;
  return `Photo upload failed: ${detail}`;
}

// ONE UPLOAD PER PHOTO, AND EVERY UPLOAD A NEW OBJECT (2026-10-28, Kevin's
// Surface). Callers pass a stable name (`draft-<localId>`), and the bucket
// has NO UPDATE policy, so the second PUT to that name always answered 400:
// a retaken photo never replaced the first one (the row kept it), and the
// configurator, which only remembers a SUCCESSFUL upload, re-sent the whole
// photo (7.9MB from the Surface) before every auto-save, 34 times on one
// design. Keyed by the caller's name AND the local photo, so the camera's
// live row and the configurator share one upload and a retake gets its own.
// A failure is not remembered, so the next save retries.
const photoUploads = new Map<string, Promise<string>>();

export const uploadHousePhoto = async (
  localUri: string,
  sessionId: string,
): Promise<string> => {
  if (localUri.startsWith(STORED_PHOTO_PREFIX)) return localUri;
  const key = `${sessionId}|${localUri}`;
  const known = photoUploads.get(key);
  if (known) return known;
  const p = putHousePhoto(
    localUri,
    `${sessionId}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  );
  photoUploads.set(key, p);
  p.catch(() => photoUploads.delete(key));
  return p;
};

const putHousePhoto = async (localUri: string, name: string): Promise<string> => {
  const response = await fetch(await jpegPhoto(localUri));
  const blob = await response.blob();

  const filename = `house-photos/${name}.jpg`;

  // UPLOAD AS THE REP, NOT AS THE ANON KEY (2026-09-21).
  //
  // This is the ONLY client-side write to storage, and it used to authenticate
  // with SUPABASE_ANON_KEY -- which ships inside the public web bundle, so the
  // storage policies had to grant the `anon` role SELECT and INSERT on the
  // whole bucket to make it work. Measured on the live project: that let
  // anyone holding the bundle LIST every object, house-photos included, and
  // the unguessable filenames from photoUploadName() bought nothing against
  // someone who can simply ask for the list.
  //
  // Sending the session token makes the request `authenticated`, which is what
  // lets those policies be narrowed to real signed-in reps.
  //
  // The anon key stays as the FALLBACK, and it is not laziness: `apikey` is the
  // project identifier and is always required, and with AUTH_ENABLED=false in
  // local development there is no session at all. A dev build still uploads;
  // it is production, where auth is on, that gets the tighter identity.
  // NOTHING THAT IS NOT AN IMAGE GOES INTO THE BUCKET. A bad object poisons
  // the row permanently — every preview and every generation for that design
  // fails until the photo is taken again — so this fails HERE, while the rep
  // is still holding the camera, rather than two screens later inside the
  // renderer where the message names a BytesIO object.
  //
  // Guarded on the methods existing: this is the web app reps actually use,
  // and a React Native Blob polyfill without `arrayBuffer` should still be
  // able to upload rather than throw on the check itself.
  if (typeof blob.slice === "function" && typeof (blob as any).arrayBuffer === "function") {
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const seen = sniffImage(head);
    if (!seen.ok) {
      throw new Error(
        `That photo could not be read — ${PHOTO_PROBLEM[seen.what] ?? PHOTO_PROBLEM.unknown}. ` +
          "Take or choose the photo again.",
      );
    }
  }

  const token = await accessToken();
  const uploadResponse = await fetch(
    `${SUPABASE_URL}/storage/v1/object/renders/${filename}`,
    {
      method: "PUT",
      headers: {
        // No token = no Authorization header. The project key is a publishable
        // `sb_publishable_` key now (audit 2026-11, C-1), which is NOT a JWT and
        // is refused as a bearer token; `apikey` alone already means "anon".
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        apikey: SUPABASE_ANON_KEY,
        "Content-Type": "image/jpeg",
        "x-upsert": "true",
      },
      body: blob,
    },
  );

  if (!uploadResponse.ok) {
    throw new Error(photoUploadError(uploadResponse.status, await uploadResponse.text()));
  }

  return `${SUPABASE_URL}/storage/v1/object/public/renders/${filename}`;
};
