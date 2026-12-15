/**
 * Web twin of `notify.ts`. Same exports, no `expo-notifications`.
 *
 * The browser's own Notification API does the whole job here, and it fires
 * while the tab is in the background — which is the case that matters, since a
 * generation takes two to three minutes and the rep is talking to a customer.
 *
 * Metro resolves this file for web. That is what keeps `expo-notifications` —
 * a native module that can do nothing at all in a browser — out of the web
 * bundle, instead of shipping it and branching on `Platform.OS` at runtime.
 */

/** Ask once. Safe to call repeatedly; the browser only prompts once. */
export async function ensureNotifyPermission(): Promise<boolean> {
  const N = (globalThis as any).Notification;
  if (!N) return false;
  if (N.permission === "granted") return true;
  if (N.permission === "denied") return false;
  try {
    return (await N.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

/**
 * Show a notification now. Never throws — a render that finished is not worth
 * failing over a notification permission.
 */
export async function notify(title: string, body: string): Promise<void> {
  try {
    if (!(await ensureNotifyPermission())) return;
    new (globalThis as any).Notification(title, { body });
  } catch (e) {
    console.warn("Could not post notification:", e);
  }
}

/**
 * Always null on web: an Expo push token needs a registered service worker and
 * a native project. Callers must treat null as "no remote push", not an error.
 */
export async function pushToken(_ask = true): Promise<string | null> {
  return null;
}

/** No push on the web, so no tap to follow. */
export function onMessageTap(_fn: (repId: string) => void): () => void {
  return () => {};
}
