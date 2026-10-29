import { Platform } from "react-native";

/**
 * SELECT THE WHOLE NUMBER ON A CLICK, WITHOUT FIGHTING A DRAG (user,
 * 2026-10-20: dragging across a unit width "just moves the cursor, it doesn't
 * highlight"). React Native's `selectTextOnFocus` calls `select()` a tick
 * after focus, which on a mouse press lands in the middle of the drag the rep
 * is making. Here a MOUSE press waits for its own release: a plain click
 * (nothing selected) then selects everything, and a drag keeps exactly what
 * was dragged over. Tab and touch focus select everything at once, as before.
 *
 * Native keeps `selectTextOnFocus`, which has no mouse to fight.
 */
let mouseDown = false;
let pending: HTMLInputElement | null = null;
if (Platform.OS === "web" && typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    (e) => {
      mouseDown = e.pointerType === "mouse";
    },
    true,
  );
  document.addEventListener(
    "pointerup",
    () => {
      mouseDown = false;
      const el = pending;
      pending = null;
      if (el && document.activeElement === el && el.selectionStart === el.selectionEnd) el.select();
    },
    true,
  );
}

export function selectAllOnFocus(e: any) {
  if (Platform.OS !== "web") return;
  const el = (e?.currentTarget ?? e?.target) as HTMLInputElement | undefined;
  if (!el?.select) return;
  if (mouseDown) pending = el;
  else setTimeout(() => document.activeElement === el && el.select(), 0);
}

/** Spread onto a TextInput that has no onFocus of its own. */
export const selectAll =
  Platform.OS === "web" ? { onFocus: selectAllOnFocus } : { selectTextOnFocus: true };
