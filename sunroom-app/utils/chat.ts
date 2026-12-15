/**
 * The rules of the messages screens, kept out of the components so
 * `node tests/messages_inbox.test.mjs` can drive them.
 *
 * THE BUG THIS EXISTS FOR (user, 2026-12-15): a manager opened Dad's message,
 * and the moment it was marked read the panel emptied to "No messages". The
 * panel recomputed which conversation to show from the UNREAD list on every
 * refresh, and reading it took it off that list. Now the conversation is
 * chosen ONCE, when the panel opens (`pickOnOpen`); a refresh changes the
 * counts and nothing else.
 */
import type { ChatMessage, Conversation } from "@/services/api";

export const totalUnread = (convos: Conversation[] | null | undefined): number =>
  (convos ?? []).reduce((n, c) => n + (c.unread > 0 ? c.unread : 0), 0);

/**
 * Which conversation the panel opens on: the one asked for, else a rep's own
 * (they have only one), else, for a manager, the only conversation with
 * something unread. Otherwise the list (null).
 */
export function firstOpen(
  convos: Conversation[],
  isAdmin: boolean,
  want?: string | null,
): string | null {
  if (want) return want;
  if (!isAdmin) return convos[0]?.rep_id ?? null;
  const unread = convos.filter((c) => c.unread > 0);
  return unread.length === 1 ? unread[0].rep_id : null;
}

export type OpenState = { open: string | null; picked: boolean };

/** The panel just opened: nothing is picked until a list (or a wanted
 *  conversation) arrives. */
export const openedState = (want?: string | null): OpenState =>
  want ? { open: want, picked: true } : { open: null, picked: false };

/** A list arrived. Picks once; after that, never moves the user. */
export function pickOnOpen(
  state: OpenState,
  convos: Conversation[] | null,
  isAdmin: boolean,
): OpenState {
  if (state.picked || !convos) return state;
  if (!isAdmin && convos.length === 0) return state; // a rep's row is still coming
  return { open: firstOpen(convos, isAdmin), picked: true };
}

/** Addressed to me and not read yet: what opening a thread marks read. A
 *  manager reads what the rep sent; a rep reads what the managers sent. */
export const unreadForMe = (m: ChatMessage, ownConversation: boolean): boolean =>
  !m.mine && !m.read_at && (ownConversation ? m.to_rep : !m.to_rep);

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const clock = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** "Today", "Yesterday", a weekday this week, else "Mon, Dec 1" (with the
 *  year when it is not this year). */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (sameDay(d, now)) return "Today";
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return "Yesterday";
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days > 0 && days < 6) return d.toLocaleDateString("en-US", { weekday: "long" });
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** The inbox's time column: the time today, else the day. */
export function listTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (sameDay(d, now)) return clock(d);
  const label = dayLabel(iso, now);
  if (label === "Yesterday" || !/\d/.test(label)) return label;
  return d.toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "2-digit" });
}

export type Line =
  | { kind: "day"; key: string; label: string }
  | {
      kind: "msg";
      key: string;
      msg: ChatMessage;
      /** "About: Smith", when this message is about a different design than the one before. */
      about: string | null;
      /** First of a run by one sender: carries their name. */
      first: boolean;
      /** Last of a run: carries the time. */
      last: boolean;
    };

const RUN_GAP_MS = 5 * 60_000;

/** Messages, oldest first, as the lines a thread draws: a day header where
 *  the day changes, runs of one sender grouped like iMessage. */
export function threadLines(msgs: ChatMessage[], now: Date = new Date()): Line[] {
  const out: Line[] = [];
  let day = "";
  let label: string | null = null;
  msgs.forEach((m, i) => {
    const d = new Date(m.created_at);
    const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const prev = msgs[i - 1];
    const next = msgs[i + 1];
    const newDay = k !== day;
    if (newDay) {
      day = k;
      out.push({ kind: "day", key: `day-${k}`, label: `${dayLabel(m.created_at, now)} · ${clock(d)}` });
    }
    const about = m.session_label && m.session_label !== label ? m.session_label : null;
    if (m.session_label) label = m.session_label;
    const joins = (a?: ChatMessage, b?: ChatMessage) =>
      !!a && !!b && a.sender_id === b.sender_id &&
      Math.abs(new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) < RUN_GAP_MS &&
      sameDay(new Date(a.created_at), new Date(b.created_at));
    out.push({
      kind: "msg",
      key: m.id,
      msg: m,
      about,
      first: newDay || !!about || !joins(prev, m),
      last: !joins(m, next) || !!(next?.session_label && next.session_label !== label),
    });
  });
  return out;
}

/** Two letters for the inbox's avatar. */
export const initials = (name: string): string => {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0]).toUpperCase();
};
