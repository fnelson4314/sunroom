import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import * as Updates from "expo-updates";

/**
 * OVER-THE-AIR UPDATES THAT ACTUALLY ARRIVE (user, 2026-12-14: a fix
 * published days earlier was still missing on a phone in the field).
 *
 * app.json checks ON_LOAD only, and an iPhone keeps an app suspended for
 * days: coming back to it is not a load, so a phone that is never swiped
 * away never asked. Asked here too, each time the app comes back to the
 * front (at most every 15 minutes), and the download is fetched in the
 * background. Nothing reloads by itself: a rep may be mid-capture. The home
 * screen offers the restart (useUpdateReady).
 */
const EVERY_MS = 15 * 60_000;
let lastCheck = 0;

async function checkNow() {
  if (Date.now() - lastCheck < EVERY_MS) return;
  lastCheck = Date.now();
  try {
    const r = await Updates.checkForUpdateAsync();
    if (r.isAvailable) await Updates.fetchUpdateAsync();
  } catch {
    // Offline, or the server is down: the next return to the app tries again.
  }
}

const enabled = () => Platform.OS !== "web" && !__DEV__ && Updates.isEnabled;

/** Mounted once, in the root navigator. */
export function useUpdateCheck() {
  useEffect(() => {
    if (!enabled()) return;
    // The launch itself already checked (ON_LOAD); count it.
    lastCheck = Date.now();
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void checkNow();
    });
    return () => sub.remove();
  }, []);
}

/** A downloaded update waiting for a restart, and the restart. */
export function useUpdateReady(): { ready: boolean; restart: () => void } {
  const { isUpdatePending } = Updates.useUpdates();
  return {
    ready: enabled() && isUpdatePending,
    restart: () => {
      Updates.reloadAsync().catch(() => {});
    },
  };
}
