/**
 * THE CONTRACT KEEPS WHAT THE REP TYPED, ACROSS A CANCEL AND A RELOAD
 * (user, 2026-09-20: "fill out a few fields and hit cancel ... it should save
 * what you've already wrote out and selected in the contract").
 *
 * Three ways that work was being lost, and all three are ordinary:
 *   - Cancel, then Export again. Each press runs `fillContract` afresh, so the
 *     review screen's seed effect sees a NEW object and re-seeds over the top.
 *   - Leaving the quote screen to check a selection. That unmounts everything.
 *   - A web deploy landing mid-appointment, which reloads the PWA.
 *
 * WHAT IS STORED IS THE OVERRIDE, NOT THE ANSWER. That is the whole design
 * decision in this file. A full snapshot of every mark would be a stored copy
 * of a DERIVED value, which CLAUDE.md records going stale three separate times
 * (the gable pane count, the door add-on counts, the checkpoint dimensions) --
 * here it would mean a rep who edits a wall and comes back to the contract
 * sees the PREVIOUS design's derived answers, presented as his own choices,
 * with nothing on screen to say so.
 *
 * So the rules re-run on every open and this only carries the difference:
 * boxes the rep crossed that the rules did not, boxes he cleared that they
 * did, and lines whose text he changed. A design edit flows straight through;
 * his corrections survive it.
 *
 * ON THE DEVICE, not on the row. The contract is filled at the table in one
 * sitting, and that table has no signal -- the same reason the quote prices
 * itself offline. A column would also need a migration, and this feature has
 * to work on the next appointment, not after the next SQL prompt.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

import type { FillResult } from "./contractFill";
import type { CheckboxId, TextFieldId } from "./contractMap";

/** What the rep changed, relative to what the rules derived. */
export type ContractOverrides = {
  /** Boxes he crossed that the rules left alone. */
  crossed: string[];
  /** Boxes the rules crossed that he cleared. */
  cleared: string[];
  /** Lines he typed in, INCLUDING ones he emptied (stored as ""). */
  texts: Record<string, string>;
};

const EMPTY: ContractOverrides = { crossed: [], cleared: [], texts: {} };

/**
 * ONE KEY PER SESSION. A rep works one contract at a time and the blob is a
 * kilobyte or two.
 *
 * ponytail: no eviction — a device that ran hundreds of appointments keeps a
 * dead entry for each. Add an LRU cap if localStorage ever complains; today
 * this is well inside the ~5MB budget it shares with the catalog cache.
 */
const key = (sessionId: string) => `sunroom.contract.draft.${sessionId}`;

/** What the rep changed, given the rules' output and what is on screen now. */
export function diffMarks(
  fill: FillResult,
  checks: Set<string>,
  texts: Record<string, string>,
): ContractOverrides {
  const derived = new Set(fill.checks as string[]);
  const crossed = [...checks].filter((id) => !derived.has(id)).sort();
  const cleared = [...derived].filter((id) => !checks.has(id)).sort();
  const base = fill.texts as Record<string, string>;
  const out: Record<string, string> = {};
  // Every id EITHER side knows about, so clearing a derived value is recorded
  // as the "" it is rather than looking like nothing happened.
  for (const id of new Set([...Object.keys(base), ...Object.keys(texts)])) {
    const now = texts[id] ?? "";
    if (now !== (base[id] ?? "")) out[id] = now;
  }
  return { crossed, cleared, texts: out };
}

/** The rules' output with the rep's corrections laid back over it. */
export function applyMarks(
  fill: FillResult,
  ov: ContractOverrides | null,
): { checks: Set<string>; texts: Record<string, string> } {
  const checks = new Set(fill.checks as string[]);
  const texts = { ...(fill.texts as Record<string, string>) };
  if (!ov) return { checks, texts };
  for (const id of ov.cleared) checks.delete(id);
  // CROSSED AFTER CLEARED, so a box in both ends up crossed. They cannot both
  // hold the same id today, but the order is the difference between "the rep
  // ticked it" and "the rep ticked it and it vanished", and a reader should
  // not have to work that out.
  for (const id of ov.crossed) checks.add(id);
  for (const [id, v] of Object.entries(ov.texts)) {
    if (v) texts[id] = v;
    else delete texts[id];
  }
  return { checks, texts };
}

/** Nothing to write? Then do not keep a key alive for it. */
export const isEmpty = (ov: ContractOverrides) =>
  !ov.crossed.length && !ov.cleared.length && !Object.keys(ov.texts).length;

export async function loadContractDraft(
  sessionId: string | null | undefined,
): Promise<ContractOverrides | null> {
  if (!sessionId) return null;
  try {
    const raw = await AsyncStorage.getItem(key(sessionId));
    if (!raw) return null;
    const v = JSON.parse(raw);
    // Shape-checked rather than trusted: this is the one input here that can
    // be a half-written blob from a tab the OS killed mid-write.
    return {
      crossed: Array.isArray(v?.crossed) ? v.crossed.filter((x: unknown) => typeof x === "string") : [],
      cleared: Array.isArray(v?.cleared) ? v.cleared.filter((x: unknown) => typeof x === "string") : [],
      texts: v?.texts && typeof v.texts === "object" ? v.texts : {},
    };
  } catch {
    // AsyncStorage is localStorage on web and throws outright in a private
    // window with site data blocked. A contract that cannot be remembered
    // still has to open.
    return null;
  }
}

export function saveContractDraft(
  sessionId: string | null | undefined,
  ov: ContractOverrides,
): void {
  if (!sessionId) return;
  const write = isEmpty(ov)
    ? AsyncStorage.removeItem(key(sessionId))
    : AsyncStorage.setItem(key(sessionId), JSON.stringify(ov));
  // Fire and forget, like saveRepScope: a failed write costs the rep a re-type
  // and must never interrupt what he is doing at the table.
  void write.catch(() => {});
}

/**
 * Remove every contract draft on this device. Called on SIGN-OUT.
 *
 * A draft holds the customer's name, address, phone, email, price and GreenSky
 * application id, in plain browser storage, on an iPad reps may share. Leaving
 * them for the next person to sign in on that device is a privacy leak
 * (security audit, 2026-10-05). Only this file's own keys: the offline queue
 * must NOT go, because it can hold a render the rep was promised and has not
 * uploaded yet. Never throws -- signing out must always work.
 */
export async function clearContractDrafts(): Promise<void> {
  try {
    const all = await AsyncStorage.getAllKeys();
    const mine = all.filter((k) => k.startsWith("sunroom.contract.draft."));
    if (mine.length) await AsyncStorage.multiRemove(mine);
  } catch {
    // Storage blocked or unavailable: nothing could have been stored either.
  }
}

export { EMPTY as EMPTY_OVERRIDES };
export type { CheckboxId, TextFieldId };
