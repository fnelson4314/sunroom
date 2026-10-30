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
/** The signed-in user's id, or null (signed out, or auth off in development). */
export async function currentUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

export async function accessToken(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Force a token refresh after the BACKEND rejected one supabase still considers
 * valid. Returns whether a usable session survived.
 *
 * The two can genuinely disagree — clock skew, an audience change, a signing-key
 * rotation — and when they do, `getSession()` keeps handing back the same token
 * the server just refused.
 *
 * SINGLE-FLIGHT, and that is the whole point of the shape here. The caller is an
 * axios response interceptor, and the home screen fires several requests at
 * once, so a failing token produces several 401s within a few milliseconds. One
 * refresh per 401 means several concurrent refreshes, each taking supabase-js's
 * auth lock, contending with each other and with any sign-in already in flight.
 * That turned a recoverable 401 into a hung Sign in button.
 *
 * It also does NOT sign anyone out. An interceptor that can end the session is
 * an interceptor that can bounce a rep straight back to the login screen the
 * moment any single request 401s, including right after a successful sign-in.
 * supabase-js already emits SIGNED_OUT for a genuinely dead refresh token, and
 * the auth gate is listening for exactly that.
 */
let refreshInFlight: Promise<boolean> | null = null;

export function refreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const { data, error } = await supabase.auth.refreshSession();
      return !error && !!data.session;
    } catch {
      return false;
    } finally {
      // Cleared on the next tick so the 401s arriving in this same burst all
      // join THIS refresh instead of queueing a second one behind it.
      setTimeout(() => {
        refreshInFlight = null;
      }, 0);
    }
  })();
  return refreshInFlight;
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
  // HARD DEADLINE. The whole app is held behind this answer, so a bare fetch
  // here is a single point of permanent failure: a refused connection rejects
  // immediately, but a STALLED one (flaky wifi, a half-open socket, a VPN
  // adapter in a bad state) never settles at all, and the gate spins forever
  // with no error anywhere to explain it.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(`${baseUrl}/`, { signal: ctrl.signal });
    if (!res.ok) return true;
    const body = await res.json();
    return body?.auth_required !== false;
  } catch {
    // Unreachable or too slow: assume auth IS required. Failing closed shows a
    // login screen, which is recoverable; failing open would hand out the app.
    return true;
  } finally {
    clearTimeout(timer);
  }
}
