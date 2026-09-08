import { router } from "expo-router";

/**
 * Back to the home session list, from anywhere, whether or not there is a
 * navigation stack to pop.
 *
 * `router.dismissAll()` alone is NOT that. It dispatches POP_TO_TOP, and React
 * Navigation drops that action silently when the stack holds a single route:
 * no error, no warning in production, no navigation. That is exactly the state
 * the app is in whenever the navigator was rebuilt from the URL rather than
 * walked into -- a web reload (iOS Safari discards a backgrounded tab, so
 * "after being away for a while" is the trigger), or an auth blip that
 * unmounts AuthGate's children and remounts them. There is no
 * `unstable_settings.initialRouteName` in app/_layout.tsx, so nothing backfills
 * `(tabs)` under a directly-loaded /configure, /editor or /quote: that route is
 * the whole stack.
 *
 * The symptom was the Home button showing its confirm dialog, resolving true,
 * and then doing nothing at all. `confirmLeave` has no catch, but there was
 * nothing to catch either -- the action was handled by no navigator and thrown
 * away. Same for New design on the editor, quote and session screens.
 *
 * `replace("/")` is the fallback because it needs no history, and configure.tsx
 * already goes home that way. `dismissAll` is kept for the normal case: it pops
 * back to the home screen that is already mounted, keeping its list state,
 * instead of remounting it.
 */
export function goHome() {
  if (router.canDismiss()) router.dismissAll();
  else router.replace("/");
}
