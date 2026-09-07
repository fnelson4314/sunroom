/**
 * Error reporting — WEB build.
 *
 * The backend's Sentry catches generations that fail. It cannot see any of what
 * a rep actually experiences: a white screen mid-appointment, a save that
 * silently does nothing, a quote that will not load. That is this half.
 *
 * Off unless `EXPO_PUBLIC_SENTRY_DSN` is set. It is inlined at BUILD time like
 * every EXPO_PUBLIC_* value, so a bundle either has reporting or it does not —
 * a DSN cannot be added to an already-built bundle. A DSN is public by design
 * (it only permits WRITING events), which is why it is safe in a bundle that
 * anyone can read.
 */

// NAMED imports, not `import * as Sentry`. A namespace import pulls the whole
// SDK in and gives the bundler nothing to drop — measured at +1.2MB on this
// bundle (1.7 -> 2.9MB), with Session Replay included despite being disabled.
// A rep loads this on cellular in a driveway; CLAUDE.md has a 430KB reduction
// halving DOMContentLoaded on this very app.
import { init, setTag, captureException } from "@sentry/browser";

const DSN = (process.env.EXPO_PUBLIC_SENTRY_DSN || "").trim();
const ENV = (process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT || "production").trim();

let started = false;

export function initObservability(): boolean {
  if (started || !DSN) return false;
  try {
    init({
      dsn: DSN,
      environment: ENV,
      // No IP, no cookies, no form values. A rep's screen has the customer's
      // name, address-adjacent photos and prices on it; none of that belongs in
      // a third-party dashboard.
      sendDefaultPii: false,
      // Errors only, same reasoning as the backend: tracing on a flow whose
      // slowest step is a two-minute AI call tells you nothing the logs do not,
      // and it is the part that costs money at volume.
      tracesSampleRate: 0,
      // Session Replay is deliberately NOT enabled. It would record the
      // customer's photo, name and quote.
      beforeSend(event) {
        // A quote or a session id can end up in a URL. Strip the query string
        // rather than trust that it never carries anything identifying.
        if (event.request?.url) {
          event.request.url = event.request.url.split("?")[0];
        }
        return event;
      },
    });
    setTag("component", "web");
    started = true;
    // print, not console.debug: this is the one line that says whether
    // reporting is on, and the backend equivalent was invisible for a whole
    // deploy because it went somewhere nobody reads.
    console.log(`[observability] Sentry initialised for web (env=${ENV})`);
    return true;
  } catch (e) {
    // A reporter that can break the app is worse than no reporter — this runs
    // in the root layout, so a throw here is a white screen.
    console.warn("[observability] Sentry init failed, continuing without it", e);
    return false;
  }
}

/**
 * Which rep hit this. The salesperson id, never the email — it is enough to
 * tell "everyone" from "one person's device", which is the question you
 * actually ask, without putting an identity in the dashboard.
 */
export function noteRep(salespersonId: string | null | undefined): void {
  if (!started) return;
  try {
    setTag("salesperson_id", salespersonId || "anonymous");
  } catch {
    // never let reporting break the caller
  }
}

/** Report a caught error that the app handled but should not have hit. */
export function reportError(e: unknown, context?: string): void {
  if (!started) return;
  try {
    captureException(e, context ? { tags: { context } } : undefined);
  } catch {
    // never let reporting break the caller
  }
}
