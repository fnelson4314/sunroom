import { router } from "expo-router";

/**
 * Back to the home session list, from anywhere, whatever the stack looks like.
 *
 * ASK WHETHER HOME IS IN THE STACK, not whether the stack is deep. That is the
 * whole of it, and the two previous versions both asked the wrong question.
 *
 * `router.dismissAll()` dispatches POP_TO_TOP, which pops to the BOTTOM of the
 * stack -- whatever that happens to be. `router.canDismiss()` only reports that
 * some stack holds more than one route. Neither of them knows anything about
 * home, so `canDismiss() ? dismissAll() : replace("/")` is right only while
 * `(tabs)` is the bottom route, and it fails in both directions otherwise:
 *
 *   [(tabs), camera, configure]  POP_TO_TOP -> [(tabs)]     correct
 *   [configure, preview]         POP_TO_TOP -> [configure]  the CONFIG SCREEN
 *   [editor, quote]              POP_TO_TOP -> [editor]     "it went back a page"
 *
 * Both of those are reported symptoms (user, 2026-09-18), and the trigger the
 * user guessed at is right: a WEB DEPLOY reloads the PWA on whatever URL the
 * rep is on. The navigator is then rebuilt from that URL, and there is no
 * `unstable_settings.initialRouteName` in app/_layout.tsx, so nothing backfills
 * `(tabs)` underneath a directly-loaded /configure or /editor -- that route
 * becomes the bottom of the stack. One `router.push` later (configure -> preview,
 * editor -> quote) the stack is two deep with the wrong route at the bottom,
 * `canDismiss()` says true, and Home pops the rep back into their own design.
 *
 * `dismissTo` dispatches POP_TO, which pops back to home when it is in the
 * stack and REPLACES the current route with it when it is not. That is exactly
 * the two behaviours this function used to hand-roll, keyed on the right fact,
 * so it also keeps the nice case: walking the flow normally still pops back to
 * the home screen that is already mounted instead of remounting it.
 *
 * Verified against the REAL @react-navigation StackRouter in
 * tests/go_home.test.mjs, which asserts where the user LANDS rather than which
 * method was called -- the old test asserted `dismissAll` for the good case,
 * which is how it passed while the button was broken.
 */
export function goHome() {
  router.dismissTo("/");
}
