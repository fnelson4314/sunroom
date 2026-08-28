import * as Notifications from "expo-notifications";
import Constants from "expo-constants";

/**
 * "Your design is ready" — delivered while the rep is doing something else.
 *
 * A generation takes two to three minutes, which is exactly long enough for the
 * rep to lock the phone and keep talking to the customer. This has two halves,
 * because one of them cannot be built yet:
 *
 *  1. **Local (built).** Fired by the generate screen's poller the moment the
 *     status flips. Covers the app sitting behind another app.
 *  2. **Remote (blocked on EAS).** A locked iPhone suspends JS, so the poller
 *     stops and only a real push from the server arrives. That needs an Expo
 *     push token, and `getExpoPushTokenAsync` needs an EAS projectId this app
 *     does not have yet — there is no `eas.json` and no `extra.eas.projectId`
 *     in app.json. `pushToken()` returns null until `npx eas init` is run; the
 *     backend already carries the token through to the Celery task, so the
 *     remote half starts working with no further code change.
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
 * The device's Expo push token, or null when one cannot be obtained — which is
 * the normal case until this app has an EAS projectId. Callers must treat null
 * as "no remote push", never as an error.
 */
export async function pushToken(): Promise<string | null> {
  try {
    if (!(await ensureNotifyPermission())) return null;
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
