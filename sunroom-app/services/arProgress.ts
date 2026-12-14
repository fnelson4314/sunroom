// AR PROGRESS: where a rep got to in the yard, so leaving the AR screen (a
// call, the app closed, Configure and back) doesn't mean setting the points
// again (user, 2026-12-11: "Definitely do the AR progress").
//
// Two halves, one per design:
//   - here, on the device (AsyncStorage): the steps and the points set, in
//     the AR session's world metres;
//   - in the native view, a saved ARWorldMap: what ARKit had mapped of the
//     place (modules/sightline-ar saveWorldMap / loadWorldMap). Loaded again,
//     ARKit recognises the place and puts its world back where it was, so
//     the saved points land where the rep set them.
//
// Points only mean something in the world they were set in. Each AR session
// has a frame id: a new one when it starts fresh, the saved one when it finds
// the saved place. A saved map remembers its frame (mapFrame), and only points
// set in that frame are offered back.
//
// Kept under the design's local id and, once it has one, its draft id (a
// design reopened later from the list has a new local id). Three weeks, as
// the native maps.
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ArRoom, TopTap, V3 } from "@/utils/arCapture";

const PREFIX = "sightline.ar.v1.";
const MAX_AGE_MS = 21 * 24 * 3600 * 1000;

export type ArIds = { localId?: string | null; draftId?: string | null };

/** The photo step (ar-capture.tsx), as far as the rep got. */
export type ArCaptureProgress = {
  frame: string;
  at: number;
  shape: string;
  existingRoof: boolean;
  combo: "AB" | "BC";
  phase: string;
  firstEnd: V3 | null;
  room: ArRoom | null;
  taps: TopTap[];
  topWall: number;
  /** Under an existing roof: the gable or wings filled (absent: yes). */
  fill?: boolean;
  /** A new roof's height at the house, feet, once aimed. */
  mount?: number | null;
  /** A patio cover's front beam, feet (absent: as at the house). */
  beam?: number | null;
  /** The photo was taken from this room. */
  shot?: boolean;
};

/** See it in the yard: where the design was put. */
export type ArYardProgress = { frame: string; at: number; room: ArRoom };

export type ArSaved = {
  v: 1;
  /** The native map's key (a file name). */
  map: string;
  /** The frame the saved map is in; null before one is saved. */
  mapFrame: string | null;
  mapAt: number;
  at: number;
  capture?: ArCaptureProgress;
  yard?: ArYardProgress;
};

const keysFor = (ids: ArIds) =>
  [ids.draftId ? `${PREFIX}d.${ids.draftId}` : null, ids.localId ? `${PREFIX}l.${ids.localId}` : null].filter(
    (k): k is string => !!k,
  );

/** A new AR session's frame id. */
export const newArFrame = () => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export async function loadArProgress(ids: ArIds): Promise<ArSaved | null> {
  for (const key of keysFor(ids)) {
    try {
      const raw = await AsyncStorage.getItem(key);
      if (!raw) continue;
      const saved = JSON.parse(raw) as ArSaved;
      if (saved?.v !== 1 || !saved.map) continue;
      if (Date.now() - (saved.at || 0) > MAX_AGE_MS) continue;
      return saved;
    } catch {
      // unreadable: as if there were none
    }
  }
  return null;
}

// One write at a time, so a quick run of saves can't land out of order.
let queue: Promise<unknown> = Promise.resolve();

/** Merges `patch` into the design's record (creating it) and returns it. */
export function saveArProgress(ids: ArIds, patch: (prev: ArSaved) => Partial<ArSaved>): Promise<ArSaved | null> {
  const keys = keysFor(ids);
  if (!keys.length) return Promise.resolve(null);
  const run = async () => {
    const prev = (await loadArProgress(ids)) ?? {
      v: 1 as const,
      map: `ar-${(ids.draftId || ids.localId || "").replace(/[^A-Za-z0-9_-]/g, "")}`.slice(0, 96),
      mapFrame: null,
      mapAt: 0,
      at: 0,
    };
    const next: ArSaved = { ...prev, ...patch(prev), v: 1, at: Date.now() };
    const json = JSON.stringify(next);
    await Promise.all(keys.map((k) => AsyncStorage.setItem(k, json)));
    return next;
  };
  const p = queue.then(run, run).catch(() => null);
  queue = p;
  return p;
}

export async function clearArProgress(ids: ArIds): Promise<void> {
  await Promise.all(keysFor(ids).map((k) => AsyncStorage.removeItem(k).catch(() => {})));
}

/** The steps saved for the photo step, if they are in the saved map's world. */
export const savedCapture = (s: ArSaved | null): ArCaptureProgress | null =>
  s?.capture && s.mapFrame && s.capture.frame === s.mapFrame ? s.capture : null;

/**
 * The room to put the design on in the yard: the later of where the design
 * was last put and the room the photo step measured, if in the saved map's
 * world.
 */
export function savedYardRoom(s: ArSaved | null): ArRoom | null {
  if (!s?.mapFrame) return null;
  const yard = s.yard?.frame === s.mapFrame ? s.yard : null;
  const cap = s.capture?.frame === s.mapFrame && s.capture.room ? s.capture : null;
  if (yard && (!cap || yard.at >= cap.at)) return yard.room;
  return cap?.room ?? null;
}
