import * as Notifications from "expo-notifications";
import Constants from "expo-constants";

/**
 * "Your design is ready" — delivered while the rep is doing something else.
 *
 * A generation takes two to three minutes, which is exactly long enough for the
 * rep to lock the phone and keep talking to the customer. Two halves:
 *
 *  1. **Local.** Fired by the generate screen's poller the moment the status
 *     flips. Covers the app sitting behind another app.
 *  2. **Remote.** A locked iPhone suspends JS, so only a real push from the
 *     server arrives. That needs the Expo push token (`pushToken()`, from the
 *     EAS projectId in the app config); the backend carries it to the task.
 *
 * Managers' message notifications use the same token, registered per account
 * (services/pushRegistration, backend app/push.py push_to); `onMessageTap`
 * opens the conversation a tapped one is about.
 *
 * This is the NATIVE file. `notify.web.ts` is its twin and uses the browser's
 * own Notification API — which is what keeps this native module out of the web
 * bundle, where it can do nothing anyway.
 */

/** Ask once, up front. Safe to call repeatedly; the OS only prompts once. */
export async function ensureNotifyPermission(): Promise<boolean> {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const asked = await Notifications.requestPermissionsAsync();
    return !!asked.granted;
  } catch {
    return false;
  }
}

/**
 * Show a notification now. Never throws and never blocks the caller — a render
 * that finished is not worth failing over a notification permission.
 */
export async function notify(title: string, body: string): Promise<void> {
  try {
    if (!(await ensureNotifyPermission())) return;
    // trigger: null = deliver immediately.
    await Notifications.scheduleNotificationAsync({
      content: { title, body },
      trigger: null,
    });
  } catch (e) {
    console.warn("Could not post notification:", e);
  }
}

/**
 * The device's Expo push token, or null when one cannot be obtained (no
 * permission, no EAS projectId). Callers must treat null as "no remote push",
 * never as an error. `ask: false` never prompts: it only reads a permission
 * already given.
 */
export async function pushToken(ask = true): Promise<string | null> {
  try {
    const allowed = ask
      ? await ensureNotifyPermission()
      : (await Notifications.getPermissionsAsync()).granted;
    if (!allowed) return null;
    const projectId =
      (Constants?.expoConfig?.extra as any)?.eas?.projectId ??
      (Constants as any)?.easConfig?.projectId;
    if (!projectId) return null;
    const t = await Notifications.getExpoPushTokenAsync({ projectId });
    return t?.data ?? null;
  } catch (e) {
    console.warn("No push token:", e);
    return null;
  }
}

const handledTaps = new Set<string>();

/**
 * A manager tapped a message notification (user, 2026-12-15: "click into it
 * right away"): `fn` gets the rep whose conversation to open. Covers a tap
 * while the app runs and the tap that launched it; each tap is handled once,
 * even if this is subscribed again after a sign-in. Returns the unsubscribe.
 */
export function onMessageTap(fn: (repId: string) => void): () => void {
  const take = (r: Notifications.NotificationResponse | null | undefined) => {
    if (!r) return;
    const id = r.notification.request.identifier;
    if (handledTaps.has(id)) return;
    handledTaps.add(id);
    const data = (r.notification.request.content.data ?? {}) as Record<string, unknown>;
    if (data.kind === "message" && typeof data.rep_id === "string" && data.rep_id) fn(data.rep_id);
  };
  try {
    const sub = Notifications.addNotificationResponseReceivedListener(take);
    void Notifications.getLastNotificationResponseAsync().then(take).catch(() => {});
    return () => sub.remove();
  } catch {
    return () => {};
  }
}
