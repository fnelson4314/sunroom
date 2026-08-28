import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { Platform } from "react-native";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";

/**
 * Supabase Auth client — sign in, sign out, and the access token to send with
 * every backend call.
 *
 * Why the library rather than three fetch calls to GoTrue: token refresh and
 * session persistence. A hand-rolled refresh works right up until the rep is
 * mid-appointment with an hour-old session, and that is not the moment to
 * discover the retry logic was wrong.
 *
 * Storage: AsyncStorage on native, the browser's own localStorage on web
 * (passing AsyncStorage on web works but writes through a shim, and web already
 * has the real thing). `detectSessionInUrl` is web-only — it is what consumes
 * the fragment on a password-recovery or invite link.
 */
const isWeb = Platform.OS === "web";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: isWeb ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: isWeb,
  },
});

/**
 * The current access token, or null when signed out.
 *
 * Reads through getSession(), which refreshes an expired token rather than
 * handing one back that the backend will reject. Never cache the result — that
 * is how a stale token outlives its refresh.
 */
export async function accessToken(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function signIn(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  return data.session;
}

export async function signOut() {
  await supabase.auth.signOut();
}

/**
 * Whether THIS server wants a login. Asked of the backend rather than read from
 * a local flag, so the client cannot be configured out of sync with the server
 * it is talking to — the two failure modes being a login screen you can't get
 * past, and (much worse) no login screen in front of a server that wants one.
 *
 * On an unreachable backend this answers `true`. Failing closed here means the
 * worst case is "asks you to sign in and can't", never "lets you in".
 */
export async function serverRequiresAuth(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/`);
    if (!res.ok) return true;
    const body = await res.json();
    return body?.auth_required !== false;
  } catch {
    return true;
  }
}
