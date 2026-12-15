// MESSAGES: ONE CONVERSATION PER REP, AND IT NEVER EMPTIES ITSELF
// (user, 2026-12-15).
//   node tests/messages_inbox.test.mjs
//
// The bug: a manager opened Dad's message, and the moment it was marked read
// the panel showed "No messages". It picked the open thread from the UNREAD
// list on every refresh, and reading it took it off that list. Now the open
// conversation is picked once, when the panel opens (utils/chat pickOnOpen).
//
// Also: a manager's inbox lists reps like iMessage; a rep's message pushes a
// notification to managers only (backend tests/test_conversations.py), and a
// tapped notification opens the conversation.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const ts = (await import("typescript")).default;
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const load = (p) => {
  const mod = { exports: {} };
  new Function("require", "module", "exports",
    ts.transpileModule(read(p), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText,
  )(() => ({}), mod, mod.exports);
  return mod.exports;
};
const chat = load("./utils/chat.ts");
const { firstOpen, openedState, pickOnOpen, totalUnread, unreadForMe, threadLines, dayLabel, listTime, initials } = chat;

const DAD = "dad-id";
const JOE = "joe-id";
const convo = (rep_id, unread, last_at = "2026-12-15T15:00:00Z") =>
  ({ rep_id, name: rep_id, last_body: "hi", last_at, last_mine: false, last_sender: "", unread });

// ── The bug, replayed: open on Dad's unread message, read it, refresh. ──────
{
  let s = openedState(null);
  s = pickOnOpen(s, [convo(DAD, 1), convo(JOE, 0)], true);
  assert.deepEqual(s, { open: DAD, picked: true }, "the only unread conversation opens straight away");
  // Marked read: the next refresh has no unread at all.
  s = pickOnOpen(s, [convo(DAD, 0), convo(JOE, 0)], true);
  assert.equal(s.open, DAD, "reading Dad's message must not close his conversation");
  s = pickOnOpen(s, [], true);
  assert.equal(s.open, DAD, "nor an empty or failed refresh");
  s = pickOnOpen(s, null, true);
  assert.equal(s.open, DAD);
}
// The list (back arrow) is a choice the user made; a refresh keeps it.
{
  let s = { open: null, picked: true };
  s = pickOnOpen(s, [convo(DAD, 3)], true);
  assert.equal(s.open, null, "a new message does not yank the manager out of the list");
}
// Two reps waiting: the manager picks.
assert.equal(firstOpen([convo(DAD, 1), convo(JOE, 2)], true), null);
assert.equal(firstOpen([convo(DAD, 0), convo(JOE, 0)], true), null);
// Asked for one (the watch screen's rep, a tapped notification): that one.
assert.deepEqual(openedState(JOE), { open: JOE, picked: true });
assert.equal(pickOnOpen(openedState(JOE), [convo(DAD, 1)], true).open, JOE);
// A rep has one conversation and goes straight into it, read or not.
assert.equal(pickOnOpen(openedState(null), [convo(DAD, 0)], false).open, DAD);
assert.deepEqual(pickOnOpen(openedState(null), [], false), { open: null, picked: false },
  "a rep's row is still loading: wait for it rather than settle on nothing");
assert.equal(pickOnOpen(pickOnOpen(openedState(null), [], false), [convo(DAD, 0)], false).open, DAD);

// ── The bell's number ───────────────────────────────────────────────────────
assert.equal(totalUnread([convo(DAD, 2), convo(JOE, 3), convo("x", 0)]), 5);
assert.equal(totalUnread(null), 0);

// ── What opening a thread marks read ───────────────────────────────────────
const msg = (o) => ({ id: o.id ?? "m", created_at: o.at ?? "2026-12-15T15:00:00Z", session_id: null,
  sender_id: o.from ?? DAD, sender_name: o.name ?? "Dad", to_rep: !!o.to_rep, body: o.body ?? "x",
  read_at: o.read_at ?? null, mine: !!o.mine, session_label: o.label ?? null });
// Manager reading Dad's conversation: Dad's messages to the managers.
assert.equal(unreadForMe(msg({ to_rep: false }), false), true);
assert.equal(unreadForMe(msg({ to_rep: false, read_at: "t" }), false), false);
assert.equal(unreadForMe(msg({ to_rep: true, from: "mom" }), false), false,
  "another manager's reply to Dad is Dad's to read, not mine");
assert.equal(unreadForMe(msg({ to_rep: false, mine: true }), false), false, "my own message");
// Dad reading his own: what the managers sent him.
assert.equal(unreadForMe(msg({ to_rep: true, from: "boss" }), true), true);
assert.equal(unreadForMe(msg({ to_rep: false, mine: true }), true), false);

// ── The thread's lines: day headers, runs, "About:" ────────────────────────
{
  const now = new Date("2026-12-15T20:00:00");
  const lines = threadLines([
    msg({ id: "a", at: "2026-12-14T09:00:00", from: DAD }),
    msg({ id: "b", at: "2026-12-15T09:00:00", from: DAD, label: "Smith" }),
    msg({ id: "c", at: "2026-12-15T09:01:00", from: DAD, label: "Smith" }),
    msg({ id: "d", at: "2026-12-15T09:02:00", from: DAD, label: "Jones" }),
    msg({ id: "e", at: "2026-12-15T09:03:00", from: "boss", mine: true, to_rep: true }),
    msg({ id: "f", at: "2026-12-15T09:30:00", from: "boss", mine: true, to_rep: true }),
  ], now);
  const kinds = lines.map((l) => (l.kind === "day" ? `[${l.label.split(" · ")[0]}]` : l.key));
  assert.deepEqual(kinds, ["[Yesterday]", "a", "[Today]", "b", "c", "d", "e", "f"]);
  const by = Object.fromEntries(lines.filter((l) => l.kind === "msg").map((l) => [l.key, l]));
  assert.equal(by.b.about, "Smith", "the first message about a design says which");
  assert.equal(by.c.about, null, "the next one about the same design does not repeat it");
  assert.equal(by.d.about, "Jones", "a different design says so again");
  assert.equal(by.e.about, null, "a reply from the inbox is about no design");
  assert.ok(by.b.first && !by.c.first, "one sender's run shares a name");
  assert.ok(!by.b.last && by.c.last, "a new design ends the run before it");
  assert.ok(by.e.first && by.e.last && by.f.first, "half an hour apart is a new run");
}
assert.equal(dayLabel("2026-12-15T08:00:00", new Date("2026-12-15T20:00:00")), "Today");
assert.equal(dayLabel("2026-12-12T08:00:00", new Date("2026-12-15T20:00:00")), "Saturday");
assert.match(dayLabel("2025-11-02T08:00:00", new Date("2026-12-15T20:00:00")), /2025/);
assert.match(listTime("2026-12-15T08:05:00", new Date("2026-12-15T20:00:00")), /^8:05\sAM$/);
assert.equal(listTime(null), "");
assert.equal(initials("Joe Rep"), "JR");
assert.equal(initials("dad"), "DA");
assert.equal(initials(""), "?");

// ── The components keep to it ──────────────────────────────────────────────
const panel = read("./components/ChatPanel.tsx");
assert.ok(/if \(visible && !wasVisible\.current\)/.test(panel), "the panel picks where to start only as it opens");
assert.ok(!/setState\(\{ open: (?!null|id)/.test(panel), "nothing but the user moves the open conversation");
assert.ok(/setState\(\(s\) => pickOnOpen\(s, list, isAdmin\)\)/.test(panel), "a refresh goes through pickOnOpen");
const thread = read("./components/chat/ConversationThread.tsx");
assert.ok(/if \(alive\) setMsgs\(\(prev\) => prev \?\? \[\]\)/.test(thread), "a failed refresh keeps the messages on screen");
assert.ok(/sendToConversation\(repId, body, aboutId\);\s*pingLive\(repId, "message"\)/.test(thread), "a sent message pings");
assert.ok(/markConversationRead\(repId\)[\s\S]{0,80}pingLocal\(repId, "message"\)/.test(thread),
  "reading tells this device's bell at once, without a broadcast");
const bell = read("./components/NotificationBell.tsx");
assert.ok(/getConversations\(\)/.test(bell) && /totalUnread\(convos\)/.test(bell), "the bell counts every conversation");
assert.ok(!/expo-av|new Audio|\.play\(|scheduleNotification|notify\(/.test(bell), "the bell stays silent (user, 2026-10-15)");
assert.ok(/rep=\{row\?\.salesperson_id \?\? null\}/.test(read("./components/WatchBar.tsx")),
  "the watch screen's chat is with the rep being watched");

// ── Notifications: managers only, tap opens the conversation ───────────────
const screen = read("./app/messages.tsx");
assert.ok(/useLocalSearchParams<\{ rep\?: string \}>/.test(screen) && /openedState\(want\)/.test(screen));
assert.ok(/<Stack\.Screen name="messages"/.test(read("./app/_layout.tsx")) && /<MessagePush \/>/.test(read("./app/_layout.tsx")));
const pushC = read("./components/MessagePush.tsx");
assert.ok(/onMessageTap\(setRep\)/.test(pushC) && /if \(!ready \|\| !rep\) return;/.test(pushC),
  "a tap that launched the app waits for the navigator");
assert.ok(/pathname: "\/messages", params: \{ rep \}/.test(pushC));
const reg = read("./services/pushRegistration.ts");
assert.ok(/pushToken\(isAdmin\)/.test(reg), "only a manager's device is asked for permission");
const native = read("./services/notify.ts");
assert.ok(/data\.kind === "message" && typeof data\.rep_id === "string"/.test(native));
assert.ok(/getLastNotificationResponseAsync\(\)/.test(native), "the tap that launched the app counts");
assert.ok(/handledTaps\.has\(id\)/.test(native), "and is followed once");
assert.ok(!/setNotificationHandler/.test(native), "no banner over an open app: the bell has it");
assert.ok(/export function onMessageTap/.test(read("./services/notify.web.ts")), "the web twin has the same exports");
assert.ok(/await unregisterDevice\(\);\s*await doSignOut\(\);/.test(read("./contexts/Auth.tsx")),
  "signing out unregisters while the session can still say whose device it was");
const api = read("./services/api.ts");
assert.ok(!/getUnread|markThreadRead/.test(api), "the per-design chat calls are gone from the app");
assert.ok(/status !== 400 && status !== 404 && status !== 422\) throw e;/.test(api),
  "a design the server does not have yet does not lose the message");

console.log("messages inbox: picked once, never emptied, rows per rep, about labels, push for managers");
