import { IS_DEMO } from "@/constants/Brand";
import { fakeAdmin } from "@/utils/devInsets";
import { BASE_URL } from "@/services/api";
import {
  accessToken,
  serverRequiresAuth,
  signIn as doSignIn,
  signOut as doSignOut,
  supabase,
} from "@/services/auth";
import type { Session } from "@supabase/supabase-js";
import { noteRep } from "@/services/observability";
import { clearContractDrafts } from "@/services/contract/contractDraft";
import { clearRecovery } from "@/services/sessionRecovery";
import { stopWatch } from "@/services/watchMode";
import { unregisterDevice } from "@/services/pushRegistration";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

/**
 * Who is signed in, and whether this server even asks.
 *
 * `required` comes from the BACKEND (GET / → auth_required), not from a local
 * flag, so one .env switch moves both halves together. Until that answer
 * arrives, `loading` is true and the app shows nothing — rendering the flow
 * first and the login screen a moment later would flash the app at someone who
 * has not signed in.
 */
type AuthValue = {
  loading: boolean;
  required: boolean;
  session: Session | null;
  isAdmin: boolean;
  email: string | null;
  /** The rep's own name, for anything they put in front of a customer. */
  displayName: string | null;
  /** The rep's phone, off user_metadata.phone (the thank-you letter). */
  phone: string | null;
  /**
   * The signed-in account's id — the same value the backend stores as a
   * session's `salesperson_id`. Exposed so a screen can ask "is this MY
   * session", which is not the same question as "who am I": the contract
   * names whoever DID the job, and an admin reviewing a rep's design must not
   * put their own name on it.
   */
  userId: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthValue>({
  loading: true,
  required: false,
  session: null,
  isAdmin: false,
  email: null,
  displayName: null,
  phone: null,
  userId: null,
  signIn: async () => {},
  signOut: async () => {},
});

/**
 * The admin role, read from app_metadata — the same claim the backend reads,
 * and for the same reason: user_metadata is writable by the signed-in user, so
 * a role stored there is a role anyone can grant themselves.
 *
 * This is a UI hint ONLY. It decides whether to render the "All sessions"
 * toggle; the backend decides whether to answer, and a forged claim here just
 * earns a 403.
 */
/**
 * The rep's display name, off user_metadata.
 *
 * user_metadata is writable by the signed-in user, which is exactly why the
 * ADMIN role above refuses to come from here. It is fine for a name: the worst
 * a rep can do is write their own name wrong on their own contract, and no
 * permission hangs off it.
 *
 * Falls back through the keys Supabase's own UI writes, then to nothing --
 * never to the email, because "fnelson4314@gmail.com" printed on the Champion
 * Rep line of a customer's contract is worse than an empty line the rep fills
 * in themselves.
 */
function nameFromSession(session: Session | null): string | null {
  const m = (session?.user?.user_metadata ?? {}) as Record<string, unknown>;
  for (const key of ["display_name", "full_name", "name"]) {
    const v = m[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

function adminFromSession(session: Session | null): boolean {
  const role = (session?.user?.app_metadata as { role?: string } | undefined)?.role;
  return String(role ?? "").toLowerCase() === "admin";
}

/** Reject if `p` has not settled within `ms`. */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    }),
  ]).finally(() => clearTimeout(timer)) as Promise<T>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [required, setRequired] = useState(false);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      // `loading` gates the ENTIRE app, so every path out of this block has to
      // end with it false. Before the try/finally, an exception anywhere in here
      // rejected the async IIFE and nothing ever cleared the flag: the app sat
      // on a full-screen spinner permanently, with only an unhandled rejection
      // in the console to show for it.
      try {
        const needsAuth = await serverRequiresAuth(BASE_URL);
        if (!alive) return;
        setRequired(needsAuth);
        if (needsAuth) {
          // getSession() refreshes an expired token over the NETWORK, so it
          // inherits every stall the connection has. Capped for the same reason
          // as the probe above: a login screen is recoverable, an infinite
          // spinner is not.
          const { data } = await withTimeout(
            supabase.auth.getSession(),
            8000,
            "session restore",
          );
          if (!alive) return;
          setSession(data.session);
        }
      } catch (e) {
        // Land on the login screen rather than a dead spinner. A genuinely
        // valid session comes back on the next load, or after signing in again.
        console.warn("Auth bootstrap failed, showing sign-in:", e);
      } finally {
        if (alive) setLoading(false);
      }
    })();

    // Keeps the gate honest for the whole app lifetime: a refresh failure or a
    // sign-out in another tab arrives here and drops us back to the login
    // screen, instead of leaving a signed-out app looking signed in.
    let lastUser: string | null | undefined;
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      // ANY end of a session, not only the button: an expired login used to
      // skip this, so the next rep on a shared iPad got the last rep's design,
      // contract drafts and watch mode back (QA 2026-10-29, finding 17).
      const user = next?.user?.id ?? null;
      if (lastUser && user !== lastUser) {
        void clearContractDrafts();
        void clearRecovery();
        stopWatch();
      }
      lastUser = user;
      if (alive) setSession(next);
      // Tag reports with WHICH rep, so "everyone" and "one person's device" are
      // distinguishable. The id, never the email — that is enough to answer the
      // question without putting an identity in a third-party dashboard.
      noteRep(next?.user?.id ?? null);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const value: AuthValue = {
    loading,
    required,
    session,
    // Demo mode is never an admin: that hides the Stats dashboard (every rep's
    // real won/quoted value) and pins the list to the signed-in account's own
    // sessions instead of everyone's customers.
    isAdmin: !IS_DEMO && (adminFromSession(session) || (!required && fakeAdmin())),
    email: session?.user?.email ?? null,
    displayName: nameFromSession(session),
    phone: String(session?.user?.user_metadata?.phone ?? "").trim() || null,
    userId: session?.user?.id ?? null,
    signIn: async (email, password) => {
      setSession(await doSignIn(email, password));
    },
    signOut: async () => {
      await unregisterDevice();
      await doSignOut();
      // Customer details typed into a contract stay on the device otherwise.
      await clearContractDrafts();
      // So would the design in progress: the customer's house photo and their
      // configuration, on a shared iPad (services/sessionRecovery).
      await clearRecovery();
      setSession(null);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

/** Has the caller got past the gate? True whenever the server isn't asking. */
export function useSignedIn(): boolean {
  const { required, session } = useAuth();
  return !required || !!session;
}

export { accessToken };
