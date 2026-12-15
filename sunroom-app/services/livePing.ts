// INSTANT UPDATES (user, 2026-10-15: "things need to refresh basically on
// every state change ANYWHERE"). Polling alone left a manager 1-2s behind and
// Home 3s behind. Now any device that WRITES something a watcher cares about
// sends a tiny ping on a private Supabase Realtime broadcast channel, and every
// screen that shows it refetches through the API the moment it hears one.
//
// The ping carries a session id and a word, never data: every row still comes
// through the backend and its ownership checks. Sent only AFTER the write has
// landed, so the refetch it triggers sees the change. The polling stays as a
// slower fallback for when the socket is down (no signal, auth off in dev).
//
// Access: migration live_ping_channel lets any SIGNED-IN user listen and send
// on topic "live". Public signup is still on (CLAUDE.md), so a stranger could
// see that some session id changed; nothing more.
import { supabase } from "@/services/auth";
import type { RealtimeChannel } from "@supabase/supabase-js";

// "override": a MANAGER wrote this design's config from the watch screen, so
// the rep's open configurator reloads it (see configure.tsx).
export type PingKind = "new" | "live" | "design" | "message" | "photos" | "override";
export type Ping = { id: string; kind: PingKind };

let channel: RealtimeChannel | null = null;
const listeners = new Set<(p: Ping) => void>();

function ensure(): RealtimeChannel | null {
  if (channel) return channel;
  try {
    channel = supabase.channel("live", {
      config: { private: true, broadcast: { self: false } },
    });
    channel.on("broadcast", { event: "ping" }, ({ payload }) => {
      if (payload?.id) listeners.forEach((l) => l(payload as Ping));
    });
    // Realtime needs the signed-in token for a private channel.
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) supabase.realtime.setAuth(data.session.access_token);
      channel?.subscribe();
    });
  } catch {
    channel = null;
  }
  return channel;
}

/** Tell watchers that session `id` changed. Never throws, never awaits. */
export function pingLive(id: string | null | undefined, kind: PingKind) {
  if (!id) return;
  // The socket never echoes to the sender (self:false), so this device's own
  // screens hear it here. Without it a rep's Home kept a discarded live row
  // until a refresh: Home refetched on focus BEFORE the delete landed.
  listeners.forEach((l) => l({ id, kind }));
  try {
    void ensure()?.send({ type: "broadcast", event: "ping", payload: { id, kind } });
  } catch {
    // The poll will catch it.
  }
}

/** Tell only THIS device's screens (a thread was read here, so the bell's
 *  count drops at once). Nothing goes over the socket. */
export function pingLocal(id: string | null | undefined, kind: PingKind) {
  if (id) listeners.forEach((l) => l({ id, kind }));
}

export function onLivePing(fn: (p: Ping) => void): () => void {
  ensure();
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
