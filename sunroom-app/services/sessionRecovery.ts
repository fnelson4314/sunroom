import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * THE DESIGN IN PROGRESS SURVIVES A REFRESH (user, 2026-10-08: "if you refresh,
 * everything goes away").
 *
 * DesignSession held a new design -- photo, plotted points, configuration,
 * progress -- in memory only, so a reload, a deploy landing mid-appointment, or
 * iOS evicting the tab threw all of it away. This keeps ONE snapshot on the
 * DEVICE and DesignSession restores it before any screen mounts.
 *
 * On the device, deliberately not on the server: a new design gets a row only
 * when the rep asks (Save & exit, or Generate), and that rule exists because
 * unasked-for "Untitled Configuration" rows were filling the sessions list.
 *
 * WEB USES IndexedDB, NOT localStorage. A captured photo is a multi-megabyte
 * data: URI and localStorage's quota is about 5MB for the whole origin, so the
 * write that mattered most would be the one that failed. A `blob:` photo URL is
 * dead after a reload, so it is converted to a data: URI before it is kept.
 * Native keeps the file uri in AsyncStorage.
 *
 * NEVER THROWS. Recovery is a safety net: a private window, a full disk or a
 * blocked store must not break the screen it is protecting.
 */
export type RecoverySnapshot = {
  savedAt: number;
  draftId: string | null;
  localId: string;
  photoUri: string;
  capture: unknown;
  furthestStep: number;
  lastRender: unknown;
  draftState: Record<string, unknown> | null;
  quoteDraft: unknown;
  /** The row as it was when the rep opened it (DesignSession's Baseline). */
  baseline?: unknown;
  liveAuto?: boolean;
  /** Whose design this is. A copy from another user is never restored: an
   *  expired login skipped the sign-out cleanup, and the next rep on that
   *  tab got the previous rep's customer back (QA 2026-10-29, finding 17). */
  owner?: string | null;
};

// ONE COPY PER BROWSER TAB (user, 2026-10-20: two sessions open in two tabs,
// a refresh in one restored the OTHER tab's design and its photo was saved
// onto the wrong row). The tab's id lives in sessionStorage, which survives a
// reload of that tab and nothing else. Native has one app, so one copy.
const BASE = "sunroom.designInProgress.v1";
const KEY = (() => {
  try {
    if (typeof sessionStorage === "undefined") return BASE;
    let tab = sessionStorage.getItem("sunroom.tabId");
    if (!tab) {
      tab = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem("sunroom.tabId", tab);
    }
    return `${BASE}:${tab}`;
  } catch {
    return BASE;
  }
})();
// ponytail: closed tabs leave their copy behind; pruned after a week on load.
const STALE_MS = 7 * 24 * 3600 * 1000;
const DB = "sunroom-recovery";
const STORE = "kv";

const hasIdb = () => typeof indexedDB !== "undefined";

function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => open.result.close();
    };
  });
}

/** A blob: URL does not survive a reload; its bytes do, as a data: URI. */
async function durablePhoto(uri: string): Promise<string> {
  if (!uri.startsWith("blob:") || typeof FileReader === "undefined") return uri;
  try {
    const blob = await (await fetch(uri)).blob();
    return await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

export async function saveRecovery(s: RecoverySnapshot): Promise<void> {
  try {
    const snap = { ...s, photoUri: await durablePhoto(s.photoUri) };
    if (hasIdb()) await idb("readwrite", (st) => st.put(snap, KEY));
    else await AsyncStorage.setItem(KEY, JSON.stringify(snap));
  } catch (e) {
    console.warn("[recovery] could not save the design in progress:", e);
  }
}

export async function loadRecovery(): Promise<RecoverySnapshot | null> {
  try {
    const raw = hasIdb()
      ? await idb<RecoverySnapshot | undefined>("readonly", (st) => st.get(KEY))
      : JSON.parse((await AsyncStorage.getItem(KEY)) || "null");
    if (hasIdb()) void prune();
    return raw && typeof raw === "object" && raw.localId ? (raw as RecoverySnapshot) : null;
  } catch (e) {
    console.warn("[recovery] could not read the design in progress:", e);
    return null;
  }
}

/** Drop other tabs' copies a week old, and the old shared one. Never throws. */
async function prune(): Promise<void> {
  try {
    const keys = await idb<IDBValidKey[]>("readonly", (st) => st.getAllKeys());
    for (const k of keys) {
      if (k === KEY || typeof k !== "string" || !k.startsWith(BASE)) continue;
      const v = await idb<RecoverySnapshot | undefined>("readonly", (st) => st.get(k));
      if (k === BASE || !v || Date.now() - (v.savedAt || 0) > STALE_MS)
        await idb("readwrite", (st) => st.delete(k));
    }
  } catch {
    // Tidying only.
  }
}

export async function clearRecovery(): Promise<void> {
  try {
    if (hasIdb()) await idb("readwrite", (st) => st.delete(KEY));
    else await AsyncStorage.removeItem(KEY);
  } catch {
    // Nothing to protect on a failed clear; the next save overwrites it.
  }
}
