import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { persistPhoto } from "@/services/localFiles";
import { currentUserId } from "@/services/auth";
import {
  saveDraft,
  startGeneration,
  updateDraft,
  updateSession,
  uploadHousePhoto,
} from "@/services/api";

/**
 * Work that could not reach the server yet.
 *
 * Reps sell in driveways, and the good appointments are the ones an hour past
 * the last cell tower. Everything that does not strictly need a server — the
 * photo, the configuration, the price, the quote, the PDF — has to work there,
 * and the two things that DO need one (the AI render and the customer link)
 * have to happen by themselves later, without the rep babysitting them.
 *
 * Two kinds of entry:
 *
 * - **`draft`** — a configuration that failed to save. Replayed as a draft save.
 * - **`generation`** — the rep pressed Generate with no signal. Carries
 *   everything needed to reproduce the whole online sequence later: the photo
 *   (copied somewhere permanent), the config to save, the session fields to
 *   stamp, and the exact generate payload.
 *
 * **A generation entry SUPERSEDES the draft entry for the same design**, and a
 * later draft never downgrades a parked generation. Both carry the same
 * `draftState`; keeping both would save the config twice and, for a
 * never-synced design, create two rows — and a downgrade would silently throw
 * away a render the rep believes is coming.
 *
 * **Ordered, and it stops at the first failure.** A failure here almost always
 * means "still offline", so grinding through the rest to fail identically just
 * burns battery.
 *
 * **Deletes are NOT queued.** A queued delete would destroy a row someone may
 * have restored in the meantime; it fails loudly at the time instead.
 */

const KEY = "sunroom.offline.queue.v2";
// localId -> the server id the flusher created for it.
//
// Without this, a design can sync TWICE as two rows. Signal comes back for a
// moment mid-appointment, the queued draft syncs and creates a row — but the
// app is holding a draftId of null and never learns that row's id, so the next
// thing parked for the same design (the render) creates a second row and the
// design's picture and its configuration end up on different sessions.
const KEY_IDS = "sunroom.offline.ids.v1";
// v1 held drafts only, under its own key. Folded in on first read so a rep who
// updates mid-appointment does not lose what was already parked.
const KEY_V1 = "sunroom.offline.drafts.v1";

type Base = {
  /** null for a design that has never reached the server. */
  draftId: string | null;
  /** Client-side key, so a never-saved design still has one queue slot. */
  localId: string;
  sessionName: string;
  draftState: Record<string, unknown>;
  queuedAt: number;
  /** Who parked it. On a shared iPad the next rep to sign in must not replay
   *  it as themselves (QA 2026-10-29, finding 5). Absent on entries parked
   *  before this existed: those flush for whoever is signed in, as before. */
  owner?: string | null;
};

export type QueuedDraft = Base & { kind?: "draft" };

export type QueuedGeneration = Base & {
  kind: "generation";
  /** A local file URI, copied out of the cache so it cannot be purged. */
  photoUri: string;
  /** Columns stamped onto the session row (dimensions, price, notes). */
  sessionFields: Record<string, unknown>;
  /** The startGeneration payload, minus session_id and house_photo_url. */
  generation: Record<string, unknown>;
};

export type QueueEntry = QueuedDraft | QueuedGeneration;

const isGeneration = (e: QueueEntry): e is QueuedGeneration =>
  e.kind === "generation";

const sameDesign = (
  a: { draftId: string | null; localId: string },
  b: { draftId: string | null; localId: string },
) => a.localId === b.localId || (!!a.draftId && a.draftId === b.draftId);

const storage = {
  get: async (): Promise<QueueEntry[]> => {
    try {
      const raw = await AsyncStorage.getItem(KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      const items: QueueEntry[] = Array.isArray(parsed) ? parsed : [];
      const legacyRaw = await AsyncStorage.getItem(KEY_V1);
      if (legacyRaw) {
        await AsyncStorage.removeItem(KEY_V1);
        const legacy = JSON.parse(legacyRaw);
        if (Array.isArray(legacy) && legacy.length) {
          const merged = [...legacy, ...items];
          await AsyncStorage.setItem(KEY, JSON.stringify(merged));
          return merged;
        }
      }
      return items;
    } catch {
      return [];
    }
  },
  set: async (items: QueueEntry[]) => {
    try {
      await AsyncStorage.setItem(KEY, JSON.stringify(items));
    } catch (e) {
      console.warn("Could not write offline queue:", e);
    }
  },
};

const ids = {
  get: async (): Promise<Record<string, string>> => {
    try {
      const raw = await AsyncStorage.getItem(KEY_IDS);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  },
  remember: async (localId: string, serverId: string) => {
    try {
      const map = await ids.get();
      map[localId] = serverId;
      await AsyncStorage.setItem(KEY_IDS, JSON.stringify(map));
    } catch (e) {
      console.warn("Could not record the synced id:", e);
    }
  },
};

/** The server id this design was given by an earlier sync, if any. */
async function knownServerId(
  localId: string,
  draftId: string | null,
): Promise<string | null> {
  if (draftId) return draftId;
  const map = await ids.get();
  return map[localId] ?? null;
}

export async function pendingCount(): Promise<number> {
  return (await storage.get()).length;
}

/** How many parked entries are waiting to RENDER, so the wording can say so. */
export async function pendingGenerations(): Promise<number> {
  return (await storage.get()).filter(isGeneration).length;
}

/** Drop every earlier entry for the same design. */
const supersede = (items: QueueEntry[], entry: QueueEntry) =>
  items.filter((i) => !sameDesign(i, entry));

/** Park a configuration that could not be saved. */
export async function queueDraft(input: {
  draftId: string | null;
  localId: string;
  sessionName: string;
  draftState: Record<string, unknown>;
}): Promise<void> {
  const entry = {
    ...input,
    draftId: await knownServerId(input.localId, input.draftId),
    owner: await currentUserId(),
  };
  const items = await storage.get();
  // A parked generation already carries this design's config AND its render
  // intent. Replacing it with a plain draft would silently drop the render the
  // rep believes is coming, so the newer config is merged INTO it instead — the
  // entry keeps its place and its render payload.
  //
  // The render payload deliberately does NOT follow the edit: it was captured
  // when Generate was pressed, and that is exactly what happens online too,
  // where an auto-save rewrites draft_state while a render from the older
  // config is already in flight.
  const parked = items.find((i) => isGeneration(i) && sameDesign(i, entry));
  if (parked) {
    await storage.set(
      items.map((i) =>
        i === parked
          ? {
              ...i,
              draftState: entry.draftState,
              sessionName: entry.sessionName,
              draftId: entry.draftId ?? i.draftId,
            }
          : i,
      ),
    );
    return;
  }
  await storage.set([
    ...supersede(items, entry as QueueEntry),
    { ...entry, kind: "draft", queuedAt: Date.now() },
  ]);
}

/**
 * Forget a parked DRAFT for this design, after the rep discarded the changes
 * it carries: replaying it once signal returns would put them straight back.
 * A parked GENERATION is left alone, because it is a render the rep was told
 * is coming.
 */
export async function dropParkedDraft(design: {
  draftId: string | null;
  localId: string;
}): Promise<void> {
  const items = await storage.get();
  const kept = items.filter((i) => isGeneration(i) || !sameDesign(i, design));
  if (kept.length !== items.length) await storage.set(kept);
}

/**
 * Park a whole generation: photo, config and render request.
 *
 * The photo is COPIED into permanent storage first. A camera capture lives in
 * the cache directory, which the OS may reclaim at any time — and losing it
 * loses the appointment, since it is the one input that cannot be re-entered
 * from a kitchen table an hour later.
 */
export async function queueGeneration(
  input: Omit<QueuedGeneration, "kind" | "queuedAt">,
): Promise<void> {
  const entry = {
    ...input,
    draftId: await knownServerId(input.localId, input.draftId),
    owner: await currentUserId(),
  };
  const items = await storage.get();
  const photoUri = await persistPhoto(entry.photoUri, entry.localId);
  await storage.set([
    ...supersede(items, entry as QueueEntry),
    { ...entry, photoUri, kind: "generation", queuedAt: Date.now() },
  ]);
}

let flushing = false;

/** Send everything parked, oldest first. Returns how many are still waiting. */
export async function flushQueue(): Promise<number> {
  if (flushing) return pendingCount();
  flushing = true;
  try {
    let items = await storage.get();
    // Only what the SIGNED-IN rep parked. Another rep's entries keep their
    // place until that rep signs in on this device again.
    const me = await currentUserId();
    const mine = (e: QueueEntry) => e.owner === undefined || e.owner === me;
    for (;;) {
      const entry = items.find(mine);
      if (!entry) break;
      try {
        if (isGeneration(entry)) {
          await replayGeneration(entry);
        } else {
          await replayDraft(entry);
        }
        items = items.filter((i) => i !== entry);
        await storage.set(items);
      } catch (e: any) {
        // A 4xx is the server saying no, and retrying will not change its mind
        // — drop it so one bad entry cannot wedge the queue behind it. Anything
        // else (no network, 5xx) keeps its place in line.
        //
        // 401/403/408/429 are the exceptions: those mean "not now", not
        // "never" — an expired token must never eat a rep's configuration.
        const status = e?.response?.status;
        const retryable = [401, 403, 408, 429].includes(status);
        if (status && status >= 400 && status < 500 && !retryable) {
          console.warn("Dropping unsyncable entry:", status, entry.localId);
          items = items.filter((i) => i !== entry);
          await storage.set(items);
          continue;
        }
        break;
      }
    }
    return items.length;
  } finally {
    flushing = false;
  }
}

async function replayDraft(entry: QueuedDraft): Promise<void> {
  const existing = await knownServerId(entry.localId, entry.draftId);
  if (existing) {
    await updateDraft(existing, {
      session_name: entry.sessionName,
      draft_state: entry.draftState as any,
    });
    return;
  }
  const saved = await saveDraft({
    session_name: entry.sessionName,
    draft_state: entry.draftState as any,
  });
  // Remember it, or anything parked for this design later creates a second row.
  await ids.remember(entry.localId, saved.id);
}

/**
 * The whole online sequence the rep could not run: upload the photo, make sure
 * a session row exists and holds the config, then ask for the render.
 *
 * Same order as generate.tsx's `startPipeline`, deliberately. If that sequence
 * changes, this one changes with it.
 */
async function replayGeneration(entry: QueuedGeneration): Promise<void> {
  const photoUrl = await uploadHousePhoto(
    entry.photoUri,
    entry.draftId || entry.localId,
  );

  let sessionId = await knownServerId(entry.localId, entry.draftId);
  if (sessionId) {
    await updateDraft(sessionId, {
      session_name: entry.sessionName,
      draft_state: entry.draftState as any,
    });
  } else {
    // Never synced. The config has to land before the render does — a render
    // with no configuration behind it is a picture nobody can price or edit.
    const saved = await saveDraft({
      session_name: entry.sessionName,
      draft_state: entry.draftState as any,
    });
    sessionId = saved.id;
    await ids.remember(entry.localId, sessionId!);
  }

  await updateSession(sessionId!, {
    ...entry.sessionFields,
    house_photo_url: photoUrl,
  });

  await startGeneration({
    ...(entry.generation as any),
    session_id: sessionId!,
    house_photo_url: photoUrl,
  });
}

/** A stable id for a design that has never been saved. */
export function newLocalId(): string {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Whether the platform can tell us it is offline. Only the browser answers
 * honestly; on native we find out by trying, which is what this queue exists to
 * make safe.
 */
export function knownOffline(): boolean {
  if (Platform.OS !== "web") return false;
  const nav: any = globalThis.navigator;
  return !!nav && nav.onLine === false;
}

/**
 * Did this fail because there is no network, rather than because the server
 * refused it? A refusal has to surface to the rep; a dead network must not.
 */
export function isNetworkError(e: any): boolean {
  if (knownOffline()) return true;
  if (!e) return false;
  // A server that answered at all is not a network failure — except a 5xx,
  // which is just as un-fixable from a driveway and is worth parking.
  if (e.response) return e.response.status >= 500;
  return (
    e.code === "ERR_NETWORK" ||
    e.code === "ECONNABORTED" ||
    /network|timeout|failed to fetch/i.test(String(e.message ?? ""))
  );
}
