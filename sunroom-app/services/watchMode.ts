// WATCH MODE (user, 2026-10-17: "no reason to have its own custom layout for
// the watching. It should be the exact same layout"). A manager watching a
// rep's live design is on the REAL flow screens (camera, configure, design,
// quote) with the rep's row loaded, plus the WatchBar on top. This module is
// the one place that says whether we are watching, whether the manager has
// pressed Override, and what the rep is doing right now.
//
// READ-ONLY UNTIL OVERRIDE is enforced here, not in every screen: on web a
// document-level CAPTURE listener swallows presses and typing inside the
// screen body (marked data-watch-guard by the root layout's screenLayout)
// before React sees them. Scrolling is a default action, never prevented, so
// the manager can still scroll; anything marked data-watch-allow (the step
// rail, the wall tabs) stays live so they can look around. Headers, dialogs
// and the chat sit outside the guard and work as normal.
import { Platform } from "react-native";
import { useSyncExternalStore } from "react";
import type { WatchRow } from "@/services/api";

export type WatchState = {
  id: string;
  override: boolean;
  /** Following = the screen moves with the rep. Off while overriding. */
  follow: boolean;
  /** The manager changed something this override (Done offers the chat). */
  changed: boolean;
  /** The latest row from the watch poll: config, points, presence. */
  row: WatchRow | null;
};

// Spread onto a View to keep it live while watching read-only. Only for
// controls that change nothing on the row: the free looks (photo preview and
// 3D, user 2026-10-30) write nothing, and configure's save path already
// refuses to write for a read-only watcher.
export const WATCH_ALLOW = { dataSet: { watchAllow: "1" } } as any;

let state: WatchState | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (next: WatchState | null) => {
  state = next;
  emit();
};

export const getWatch = () => state;
export function useWatch(): WatchState | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

export function startWatch(id: string, row: WatchRow | null = null) {
  installGuard();
  set({ id, override: false, follow: true, changed: false, row });
}
export const stopWatch = () => set(null);
export const setWatchRow = (row: WatchRow) => state && set({ ...state, row });
export const setFollow = (follow: boolean) => state && set({ ...state, follow });
// Override stops following (the manager drives); Done picks it back up.
export const setOverride = (override: boolean) =>
  state && set({ ...state, override, follow: !override, changed: override ? false : state.changed });
export const markOverrideChange = () => state && !state.changed && set({ ...state, changed: true });

/** Watching this row and NOT overriding: nothing may write. */
export const watchReadOnly = (id?: string | null) =>
  !!state && !state.override && (!id || id === state.id);
/** Watching this row WITH Override on: writes are the manager's. */
export const watchOverriding = (id?: string | null) =>
  !!state && state.override && (!id || id === state.id);

let installed = false;
function installGuard() {
  if (installed || Platform.OS !== "web" || typeof document === "undefined") return;
  installed = true;
  const block = (e: Event) => {
    if (!state || state.override) return;
    const t = e.target as Element | null;
    if (!t?.closest?.("[data-watch-guard]") || t.closest("[data-watch-allow]")) return;
    e.stopPropagation();
    // Never on pointer/touch START: that is what scrolling is made of.
    if (e.type !== "pointerdown" && e.type !== "touchstart" && e.type !== "mousedown") e.preventDefault();
  };
  for (const type of ["pointerdown", "mousedown", "touchstart", "click", "keydown", "beforeinput", "paste", "drop"])
    document.addEventListener(type, block, true);
}

// Done must not drop the last edit: a screen with a debounced save registers a
// flush, and finishOverride runs them before switching back to read-only.
const flushers = new Set<() => Promise<unknown> | void>();
export function onOverrideFlush(fn: () => Promise<unknown> | void): () => void {
  flushers.add(fn);
  return () => flushers.delete(fn);
}
export async function finishOverride(): Promise<boolean> {
  await Promise.all([...flushers].map((f) => Promise.resolve(f()).catch(() => {})));
  const changed = !!state?.changed;
  setOverride(false);
  return changed;
}
