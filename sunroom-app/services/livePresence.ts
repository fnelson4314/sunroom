// LIVE SESSIONS (user, 2026-10-15): a sales manager watches an appointment as
// it happens. Two halves live here.
//
//   startLiveSession  the camera calls it the moment the MAIN photo is taken,
//                     so the design has a row from the start. The row is
//                     marked auto_created: it is not a save the rep asked for,
//                     and Home's "Discard & leave" deletes it.
//   publishLive       screens say where the rep is (configure's step and wall
//                     tab, the camera's points mid-plot). <LivePresence/> sends
//                     it as a heartbeat; the config itself reaches the row
//                     through the configurator's own auto-save.
import { postLive, saveDraft, uploadHousePhoto, type LiveState } from "@/services/api";
import { pingLive } from "@/services/livePing";

/** Upload the photo and create the auto row. Null when it could not (no
 *  signal): the design carries on exactly as before, row-less, and gets its
 *  row from Save or Generate the old way. */
export async function startLiveSession(photoUri: string, localId: string): Promise<string | null> {
  try {
    // The same object name the configurator uploads under, so it overwrites
    // rather than adding a second copy of the photo.
    const url = await uploadHousePhoto(photoUri, `draft-${localId}`);
    const r = await saveDraft({
      session_name: "New design",
      // _meta only: configure skips hydrating a row that carries nothing else,
      // so a new design keeps its own defaults (pier footings ON, etc.).
      draft_state: { _meta: { photoUri: url } },
      house_photo_url: url,
      auto_created: true,
    });
    pingLive(r.id, "new");
    return r.id;
  } catch (e) {
    console.warn("Live session not started (offline?):", e);
    return null;
  }
}

type Extra = Omit<LiveState, "screen" | "at" | "furthest">;
let extra: Extra = {};
const listeners = new Set<() => void>();

/** Merge what this screen knows about where the rep is. */
export function publishLive(patch: Extra) {
  extra = { ...extra, ...patch };
  listeners.forEach((l) => l());
}

export function clearLiveExtra() {
  extra = {};
}

export function readLiveExtra(): Extra {
  return extra;
}

export function onLiveChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export async function sendLive(sessionId: string, live: LiveState) {
  try {
    await postLive(sessionId, live);
    pingLive(sessionId, "live");
  } catch {
    // A missed heartbeat only makes the manager's "Live" badge go grey sooner.
  }
}

// Rows this device threw away. Home hides them at once: its focus refetch
// runs BEFORE the delete lands, and showed the card for a second (user).
const discarded = new Set<string>();
export const markDiscarded = (id: string) => void discarded.add(id);
export const isDiscarded = (id: string) => discarded.has(id);

/** What the rep's device sends the moment it leaves the design (Home, or
 *  any non-flow screen). Not live from that instant, rather than up to a
 *  minute later when the heartbeat goes stale (user, 2026-10-20). */
export const LEFT_SCREEN = "left";

/** "Live" = a heartbeat inside the last 60s, and the rep has not LEFT. The
 *  60s is only the fallback for a closed tab or lost signal. */
export function isLiveNow(live: { at?: string; screen?: string } | null | undefined, now = Date.now()): boolean {
  if (!live?.at || live.screen === LEFT_SCREEN) return false;
  const t = Date.parse(live.at);
  return Number.isFinite(t) && now - t < 60_000;
}
