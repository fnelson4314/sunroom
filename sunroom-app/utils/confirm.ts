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

export type DialogRequest = {
  title: string;
  message: string;
  confirmText: string;
  /** null hides the cancel button, which is what makes a one-button notice. */
  cancelText: string | null;
  destructive: boolean;
  resolve: (confirmed: boolean) => void;
};

let present: ((d: DialogRequest) => void) | null = null;

/** DialogHost calls this on mount. Not for anything else. */
export function _setDialogPresenter(fn: ((d: DialogRequest) => void) | null) {
  present = fn;
}

function ask(
  d: Omit<DialogRequest, "resolve">,
): Promise<boolean> {
  return new Promise((resolve) => {
    if (present) {
      present({ ...d, resolve });
      return;
    }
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

/** Two-button confirm. `onConfirm` runs only if the user confirms. */
export function confirmLeave(
  message: string,
  onConfirm: () => void,
  {
    title = "Leave this design?",
    confirmText = "Leave",
    cancelText = "Stay",
    destructive = true,
  }: {
    title?: string;
    confirmText?: string;
    cancelText?: string;
    destructive?: boolean;
  } = {},
) {
  ask({ title, message, confirmText, cancelText, destructive }).then((ok) => {
    if (ok) onConfirm();
  });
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
