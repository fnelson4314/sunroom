import { Alert, Platform } from "react-native";

/**
 * App dialogs: a confirm with two buttons, and a one-button notice.
 *
 * These used to be `window.confirm` / `window.alert` on web and `Alert.alert`
 * on native. That shipped a real trap: Chrome's dialogs carry a "prevent this
 * page from creating additional dialogs" checkbox, and ticking it once
 * suppresses EVERY dialog on the page for the rest of the session. Since
 * `window.confirm` then returns false without showing anything, the Exit button
 * stopped working entirely and there was no way back to the home screen. A
 * browser control that can permanently disable the app's navigation is not a
 * control the app can depend on.
 *
 * So dialogs are now rendered by the app itself, through `DialogHost` (mounted
 * once in `_layout`) and the existing `ConfirmModal`. The call sites did not
 * change: `confirmLeave(message, onConfirm, opts)` still reads the same.
 */

/** true = confirm, false = cancel/dismiss, "alt" = the optional third button. */
export type DialogResult = boolean | "alt";

export type DialogRequest = {
  title: string;
  message: string;
  confirmText: string;
  /** null hides the cancel button, which is what makes a one-button notice. */
  cancelText: string | null;
  destructive: boolean;
  /** An optional third action (ConfirmModal draws it as the main button). */
  altText?: string | null;
  resolve: (result: DialogResult) => void;
};

type Presenter = (d: DialogRequest) => void;

/**
 * The presenter lives on globalThis, NOT in a module binding, and DialogHost
 * re-registers on every render. Both halves are load-bearing, and each one
 * fixes a real way the Home button went dead mid-session (2026-09-08):
 *
 * - A plain `let present` is reset by Fast Refresh. Metro re-evaluates this
 *   module whenever it, or anything in its import graph, changes -- and again
 *   when the dev client reconnects to Metro after the machine sleeps. The
 *   binding goes back to null while the MOUNTED DialogHost still holds the old
 *   module's copy, so nothing re-registers.
 * - Worse, the registration can survive while the component behind it does not.
 *   `present` then points at the `setCurrent` of an unmounted DialogHost, React
 *   18 drops that update without a warning, and `ask()` returns a promise that
 *   never settles. That is the silent one: no dialog, no error, and
 *   `confirmLeave` never reaches `onConfirm`, so pressing Home does nothing at
 *   all. It is what was actually happening.
 *
 * globalThis means a re-evaluated module finds the live registration instead of
 * null. Re-registering per render means a stale one is corrected on the next
 * render, which a refresh always causes. And clearing is CONDITIONAL: an
 * unmounting host may only clear its own registration, or the cleanup of the
 * instance being replaced would wipe the one that just replaced it.
 */
const PRESENTER_KEY = "__sunroomDialogPresenter";

type PresenterHolder = { [PRESENTER_KEY]?: Presenter | null };

function slot(): PresenterHolder {
  return globalThis as unknown as PresenterHolder;
}

/** DialogHost calls this on every render. Not for anything else. */
export function _setDialogPresenter(fn: Presenter) {
  slot()[PRESENTER_KEY] = fn;
}

/**
 * DialogHost calls this when it unmounts, passing the same function it
 * registered. A host that has already been replaced is a no-op.
 */
export function _clearDialogPresenter(fn: Presenter) {
  if (slot()[PRESENTER_KEY] === fn) slot()[PRESENTER_KEY] = null;
}

function ask(
  d: Omit<DialogRequest, "resolve">,
): Promise<DialogResult> {
  return new Promise((resolve) => {
    const present = slot()[PRESENTER_KEY];
    if (present) {
      present({ ...d, resolve });
      return;
    }
    console.warn(
      "confirm: no DialogHost registered, falling back to a browser dialog. " +
        "If this appears in production, the host is not mounted.",
    );
    // No host mounted. Only reachable if something asks for a dialog outside
    // the app tree; fall back to the platform rather than returning a promise
    // that never settles, which is the failure this whole module exists to
    // avoid.
    if (Platform.OS === "web") {
      resolve(
        typeof window !== "undefined" ? window.confirm(d.message) : false,
      );
      return;
    }
    Alert.alert(d.title, d.message, [
      { text: d.cancelText ?? "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: d.confirmText, style: "destructive", onPress: () => resolve(true) },
    ]);
  });
}

/**
 * Two-button confirm. `onConfirm` runs only if the user confirms. `alt` adds a
 * third button, whose handler runs instead when that one is pressed.
 */
export function confirmLeave(
  message: string,
  onConfirm: () => void,
  {
    title = "Leave this design?",
    confirmText = "Leave",
    cancelText = "Stay",
    destructive = true,
    alt,
  }: {
    title?: string;
    confirmText?: string;
    cancelText?: string;
    destructive?: boolean;
    alt?: { text: string; onPress: () => void };
  } = {},
) {
  ask({ title, message, confirmText, cancelText, destructive, altText: alt?.text ?? null }).then(
    (result) => {
      if (result === "alt") alt?.onPress();
      else if (result === true) onConfirm();
    },
  );
}

/**
 * One-button notice, replacing `alert()`. Same suppression problem: a rep who
 * ticked that checkbox would silently stop being told when a save failed.
 */
export function notice(message: string, title = "Heads up") {
  ask({
    title,
    message,
    confirmText: "OK",
    cancelText: null,
    destructive: false,
  });
}
