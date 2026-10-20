// What the Home button runs BEFORE it leaves the configurator, so "your changes
// are saved" is true when it says so (user, 2026-10-08).
//
// The configurator saves on a flow-menu jump and on Generate, and nowhere else,
// so an edit made and then followed straight by Home used to be lost even on a
// design that already had a row. configure.tsx registers its own autoSaveDraft
// here; ExitToHome calls it ONLY on the configure screen. Never from another
// screen: the configurator stays mounted underneath the editor and the quote,
// and a restored checkpoint there would be overwritten by its older state.
let saver: (() => Promise<unknown>) | null = null;

/** Register; returns the unregister for a useEffect cleanup. */
export function setLeaveSaver(fn: () => Promise<unknown>): () => void {
  saver = fn;
  return () => {
    if (saver === fn) saver = null;
  };
}

// The configurator's "Save & exit" (its SaveDraftModal: name it, save it, go
// home), for the Home dialog's Save button on a design with no row yet. The
// SAME flow as the footer button of that name, so the two cannot differ.
let saveDraftOpener: (() => void) | null = null;

export function setSaveDraftOpener(fn: () => void): () => void {
  saveDraftOpener = fn;
  return () => {
    if (saveDraftOpener === fn) saveDraftOpener = null;
  };
}

/** Opens it; false when no configurator is mounted to save from. */
export function openSaveDraft(): boolean {
  if (!saveDraftOpener) return false;
  saveDraftOpener();
  return true;
}

/** Run it if one is registered. Never throws: a failed save is parked by the
 *  saver itself (offline queue), and leaving must not be blocked by it. */
export async function saveBeforeLeaving(): Promise<void> {
  try {
    await saver?.();
  } catch {
    // autoSaveDraft already parks a failed write; nothing to add here.
  }
}

// The configurator's design AS IT IS ON SCREEN, for the Home button's "has
// anything changed since it was opened?" check (ExitToHome). Same rule as the
// saver: read only when the configure screen is the one showing.
export type DesignNow = { stateJson: string; corners: string };
let designNowFn: (() => DesignNow) | null = null;

export function setDesignNow(fn: () => DesignNow): () => void {
  designNowFn = fn;
  return () => {
    if (designNowFn === fn) designNowFn = null;
  };
}

export function designNow(): DesignNow | null {
  return designNowFn ? designNowFn() : null;
}

// HELD while "Discard changes" writes the opened copy back. The configurator
// saves 3s after an edit, and a save landing after the restore would put the
// discarded changes straight back on the row. Released by the next configure
// mount, or by the discard itself when it fails and the rep stays.
let held = false;
export const holdAutoSave = (on: boolean) => {
  held = on;
};
export const autoSaveHeld = () => held;
