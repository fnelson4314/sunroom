import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  StyleSheet,
  Text,
  type GestureResponderHandlers,
  type TextProps,
} from "react-native";

/**
 * Every price the CUSTOMER can see, and the one switch that hides them.
 *
 * A running total that climbs while the rep is still configuring scares people
 * before there is anything to explain (user, 2026-09-19), so the rep needs to
 * be able to blank it mid-appointment and bring it back at the moment they
 * present. Two rules follow from that:
 *
 * - THE GESTURE IS A LONG-PRESS ON A PRICE ITSELF, and there is no button.
 *   A button is a thing the customer sees and asks about, and it would need a
 *   home on every screen. A long-press has no affordance at all, and it is
 *   reachable wherever the number the rep wants gone is already on screen.
 *   When hidden the mask stays in the same spot, so it is still the target.
 * - THE MASK IS NOT A ZERO AND NOT AN EMPTY STRING. `$ - - -` reads to a
 *   customer as "not worked out yet", which is what the rep wants it to say,
 *   and it keeps the row's shape so nothing re-flows on the way back.
 *
 * ONE PRICE AT A TIME, on the quote and the summary (user, 2026-10-14: "press
 * just on the total ... and have that go away but leave everything else", or
 * press any added option and hide ALL the options, total kept). A price given
 * a `hideKey` hides by that key alone: "total" is shared by every place the SUM
 * TOTAL shows (the configurator footer, the summary, the quote, session
 * detail), and "lines" by every option's price on the summary and the quote.
 * A price with no key is the old whole-screen switch. A press always flips what
 * is under the finger: on a price masked by the whole-screen switch it turns
 * that switch off, since that is how the rep brings prices back.
 *
 * ONE GLOBAL KEY, deliberately not per-account like the rep scope. That one is
 * keyed by email because showing the wrong rep's SESSIONS is a data-visibility
 * problem; this is a display preference, and its worst case on a shared iPad is
 * inheriting HIDDEN from the last rep, which errs in the safe direction.
 *
 * The PDF, the proposal HTML and the customer's share page are untouched on
 * purpose -- those are deliverables the rep hands over knowingly, and a blanked
 * price on a printed quote is a bug, not a feature.
 */
const KEY = "sunroom.hidePrices";
const KEYS_KEY = "sunroom.hiddenPrices";

let hidden = false;
let keys = new Set<string>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

// Restored, not seeded: useSyncExternalStore takes no async initialiser, so the
// first paint is "showing" and storage corrects it a tick later. That flash is
// acceptable here and a gate in front of every price is not -- this file
// already records what a gate that fails to clear does to a screen.
// A read that throws (private window, site data blocked) simply leaves it off.
AsyncStorage.getItem(KEY)
  .then((v) => {
    if (v === "1") {
      hidden = true;
      emit();
    }
  })
  .catch(() => {});
AsyncStorage.getItem(KEYS_KEY)
  .then((v) => {
    const list = v ? JSON.parse(v) : null;
    if (Array.isArray(list) && list.length) {
      keys = new Set(list.filter((k) => typeof k === "string"));
      emit();
    }
  })
  .catch(() => {});

export function toggleHidePrices(): void {
  hidden = !hidden;
  emit();
  AsyncStorage.setItem(KEY, hidden ? "1" : "0").catch(() => {});
}

/** Flip ONE price. Masked by the whole-screen switch -> that switch goes off. */
export function toggleHidePrice(key: string): void {
  if (hidden) return toggleHidePrices();
  keys = new Set(keys);
  if (!keys.delete(key)) keys.add(key);
  emit();
  AsyncStorage.setItem(KEYS_KEY, JSON.stringify([...keys])).catch(() => {});
}

export function useHidePrices(hideKey?: string): boolean {
  const snap = () => hidden || (!!hideKey && keys.has(hideKey));
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    snap,
    snap,
  );
}

export const PRICE_MASK = "$ - - -";

/** Long enough that a tap or a scroll-drag never trips it. */
export const HOLD_MS = 500;

/**
 * `text` is the ALREADY-FORMATTED price, so this component owns no formatting.
 * Each call site keeps whatever rounding and separators it had, and a minus
 * sign or a "/mo" suffix rides along in the same string -- which is the whole
 * reason it takes a string and not a number.
 */
export default function Money({
  text,
  style,
  hideKey,
  ...rest
}: { text: string; hideKey?: string } & TextProps) {
  const isHidden = useHidePrices(hideKey);
  const toggle = () => (hideKey ? toggleHidePrice(hideKey) : toggleHidePrices());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  // NOT onLongPress. react-native-web's Text does not implement it -- it wires
  // onPress and the RESPONDER props and drops everything else, so an
  // onLongPress here would be silently dead on the web app, which is the only
  // place reps actually run this. These are supported on both platforms, and a
  // scroll that starts on a price TERMINATES the responder, so dragging the
  // page never toggles. Spread from a typed object because RN's TextProps omits
  // them from the types while Text passes them through at runtime.
  const hold: Partial<GestureResponderHandlers> = {
    onStartShouldSetResponder: () => true,
    onResponderGrant: () => {
      clear();
      timer.current = setTimeout(toggle, HOLD_MS);
    },
    onResponderRelease: clear,
    onResponderTerminate: clear,
  };

  return (
    <Text
      {...rest}
      {...hold}
      // iOS Safari reads a long-press over text as "select this" and pops its
      // own callout -- the same collision that was just taken off the camera
      // overlay. Without this the rep gets a selection menu instead of a toggle.
      style={[styles.noSelect, style]}
      suppressHighlighting
    >
      {isHidden ? PRICE_MASK : text}
    </Text>
  );
}

const styles = StyleSheet.create({ noSelect: { userSelect: "none" } });
