import ConfirmModal from "@/components/ui/ConfirmModal";
import {
  _clearDialogPresenter,
  _setDialogPresenter,
  type DialogRequest,
  type DialogResult,
} from "@/utils/confirm";
import { useCallback, useEffect, useState } from "react";

/**
 * Renders whatever `confirmLeave` / `notice` ask for. Mounted ONCE, above the
 * navigator, so a dialog survives the screen underneath it navigating away.
 *
 * This exists because the browser's own dialogs could be switched off
 * permanently by the user (Chrome's "prevent this page from creating additional
 * dialogs"), which silently disabled the Exit button and left no way home. See
 * utils/confirm.ts.
 */
export default function DialogHost() {
  const [current, setCurrent] = useState<DialogRequest | null>(null);

  const presentDialog = useCallback((next: DialogRequest) => {
    setCurrent((prev) => {
      // Two dialogs at once is a bug, but a dropped promise is a hang: settle
      // the one being replaced instead of leaving its caller waiting forever.
      prev?.resolve(false);
      return next;
    });
  }, []);

  // No dependency array: this re-registers on EVERY render, on purpose.
  //
  // With `[]` it ran once, and a Fast Refresh could then leave the registration
  // and the mounted component out of sync -- either the module binding reset to
  // null, or, silently and much worse, the registration outlived its component
  // and pointed at the setState of an unmounted host. React 18 drops that
  // update with no warning, so `ask()` never settled and the Home button did
  // nothing: no dialog, no error, nothing in the console. Re-registering per
  // render means the next render after a refresh repairs it, and a render is
  // exactly what a refresh causes. It costs one assignment.
  useEffect(() => {
    _setDialogPresenter(presentDialog);
  });

  // Unmount only. Conditional inside, so a host being REPLACED cannot clear the
  // registration its replacement has already made.
  useEffect(() => () => _clearDialogPresenter(presentDialog), [presentDialog]);

  if (!current) return null;

  const finish = (result: DialogResult) => {
    current.resolve(result);
    setCurrent(null);
  };

  return (
    <ConfirmModal
      visible
      title={current.title}
      body={current.message}
      confirmLabel={current.confirmText}
      cancelLabel={current.cancelText}
      destructive={current.destructive}
      onConfirm={() => finish(true)}
      onCancel={() => finish(false)}
      altLabel={current.altText}
      onAlt={() => finish("alt")}
    />
  );
}
