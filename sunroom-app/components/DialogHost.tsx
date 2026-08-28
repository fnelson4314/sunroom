import ConfirmModal from "@/components/ui/ConfirmModal";
import { _setDialogPresenter, type DialogRequest } from "@/utils/confirm";
import { useEffect, useState } from "react";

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

  useEffect(() => {
    _setDialogPresenter((next) => {
      setCurrent((prev) => {
        // Two dialogs at once is a bug, but a dropped promise is a hang: settle
        // the one being replaced instead of leaving its caller waiting forever.
        prev?.resolve(false);
        return next;
      });
    });
    return () => _setDialogPresenter(null);
  }, []);

  if (!current) return null;

  const finish = (confirmed: boolean) => {
    current.resolve(confirmed);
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
    />
  );
}
