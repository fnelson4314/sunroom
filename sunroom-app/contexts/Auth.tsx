import { BASE_URL } from "@/services/api";
import {
  accessToken,
  serverRequiresAuth,
  signIn as doSignIn,
  signOut as doSignOut,
  supabase,
} from "@/services/auth";
import type { Session } from "@supabase/supabase-js";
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
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthValue>({
  loading: true,
  required: false,
  session: null,
  isAdmin: false,
  email: null,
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
function adminFromSession(session: Session | null): boolean {
  const role = (session?.user?.app_metadata as { role?: string } | undefined)?.role;
  return String(role ?? "").toLowerCase() === "admin";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [required, setRequired] = useState(false);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const needsAuth = await serverRequiresAuth(BASE_URL);
      if (!alive) return;
      setRequired(needsAuth);
      if (needsAuth) {
        const { data } = await supabase.auth.getSession();
        if (!alive) return;
        setSession(data.session);
      }
      setLoading(false);
    })();

    // Keeps the gate honest for the whole app lifetime: a refresh failure or a
    // sign-out in another tab arrives here and drops us back to the login
    // screen, instead of leaving a signed-out app looking signed in.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      if (alive) setSession(next);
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
    isAdmin: adminFromSession(session),
    email: session?.user?.email ?? null,
    signIn: async (email, password) => {
      setSession(await doSignIn(email, password));
    },
    signOut: async () => {
      await doSignOut();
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
