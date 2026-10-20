import { pingLive } from "@/services/livePing";
import FloatPanel from "@/components/ui/FloatPanel";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import {
  type ChatMessage,
  getThread,
  markThreadRead,
  sendMessage,
  type UnreadThread,
} from "@/services/api";
import { onLivePing } from "@/services/livePing";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/**
 * THE CHAT BUBBLE between a rep at an appointment and the manager watching
 * (user, 2026-10-15). It opens only when the rep taps the bell, so a message
 * never appears over a screen the customer is looking at. One thread per
 * design. Polled every 3s while open; the bell does the polling otherwise.
 *
 * `threads` is the list to pick from (the bell's unread threads, plus "this
 * design" when the rep is in one); `initial` opens a thread straight away.
 */
export default function ChatPanel({
  visible,
  onClose,
  initial,
  threads = [],
  currentId,
  onRead,
  draft,
}: {
  visible: boolean;
  onClose: () => void;
  initial: string | null;
  threads?: UnreadThread[];
  /** The design the user is on now, offered first in the list. */
  currentId?: string | null;
  /** Called after a thread is marked read, so the bell can refresh. */
  onRead?: () => void;
  /** Text to start the message with (the watch screen's "what I changed"). */
  draft?: string;
}) {
  const [open, setOpen] = useState<string | null>(initial);
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    if (!visible) return;
    setOpen(initial);
    if (draft) setText((t) => t || draft);
  }, [visible, initial]);

  useEffect(() => {
    if (!visible || !open) return;
    let alive = true;
    setMsgs(null);
    let lastUnseen = "";
    const load = async () => {
      try {
        const m = await getThread(open);
        if (!alive) return;
        setMsgs(m);
        // Mark read only when something addressed to me is still unread.
        const unseen = m.filter((x) => !x.mine && !x.read_at).map((x) => x.id).join();
        if (unseen && unseen !== lastUnseen) {
          lastUnseen = unseen;
          await markThreadRead(open).catch(() => {});
          onRead?.();
        }
      } catch {
        if (alive) setMsgs((prev) => prev ?? []);
      }
    };
    void load();
    const off = onLivePing((p) => p.kind === "message" && p.id === open && void load());
    const t = setInterval(load, 6000);
    return () => {
      alive = false;
      off();
      clearInterval(t);
    };
  }, [visible, open]);

  useEffect(() => {
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 30);
  }, [msgs?.length]);

  const send = async () => {
    const body = text.trim();
    if (!body || !open || sending) return;
    setSending(true);
    try {
      const m = await sendMessage(open, body);
      pingLive(open, "message");
      setMsgs((prev) => [...(prev ?? []), { ...m, mine: true }]);
      setText("");
    } catch {
      // Keep the text so nothing typed is lost; the field stays as it was.
    } finally {
      setSending(false);
    }
  };

  const list: { id: string; title: string; sub: string; count: number }[] = [];
  if (currentId)
    list.push({ id: currentId, title: "This design", sub: "Message about the design you're on", count: threads.find((t) => t.session_id === currentId)?.count ?? 0 });
  for (const t of threads)
    if (t.session_id !== currentId)
      list.push({
        id: t.session_id,
        title: t.customer_name || t.session_name || "Design",
        sub: `${t.last_sender ? `${t.last_sender}: ` : ""}${t.last_body}`,
        count: t.count,
      });
  const openTitle = list.find((l) => l.id === open)?.title ?? "Messages";

  return (
    <FloatPanel visible={visible} onClose={onClose} anchor="top-right" width={380}>
      <View style={styles.head}>
        {open && list.length > 1 ? (
          <Pressable onPress={() => setOpen(null)} hitSlop={10} accessibilityLabel="All conversations">
            <Icon name="chevron-left" size="md" color={Colors.text.secondary} />
          </Pressable>
        ) : null}
        <Text style={styles.title} numberOfLines={1}>{open ? openTitle : "Messages"}</Text>
        <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close messages">
          <Icon name="x" size="md" color={Colors.text.secondary} />
        </Pressable>
      </View>

      {!open ? (
        <ScrollView style={styles.listWrap}>
          {list.length === 0 ? (
            <Text style={styles.empty}>No messages. You're all caught up.</Text>
          ) : (
            list.map((l) => (
              <Pressable
                key={l.id}
                onPress={() => setOpen(l.id)}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: Colors.surfaceAlt }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{l.title}</Text>
                  <Text style={styles.rowSub} numberOfLines={1}>{l.sub}</Text>
                </View>
                {l.count > 0 ? (
                  <View style={styles.count}>
                    <Text style={styles.countText}>{l.count}</Text>
                  </View>
                ) : null}
              </Pressable>
            ))
          )}
        </ScrollView>
      ) : (
        <>
          <ScrollView ref={scroll} style={styles.msgs} contentContainerStyle={styles.msgsBody}>
            {msgs === null ? <ActivityIndicator color={Colors.primary} /> : null}
            {msgs?.length === 0 ? (
              <Text style={styles.empty}>No messages yet. Say hello.</Text>
            ) : null}
            {msgs?.map((m) => (
              <View key={m.id} style={[styles.bubbleRow, m.mine && styles.bubbleRowMine]}>
                {!m.mine ? <Text style={styles.from}>{m.sender_name || "Manager"}</Text> : null}
                <View style={[styles.bubble, m.mine ? styles.mine : styles.theirs]}>
                  <Text style={[styles.body, m.mine && { color: Colors.text.onPrimary }]}>{m.body}</Text>
                </View>
                <Text style={styles.at}>{time(m.created_at)}</Text>
              </View>
            ))}
          </ScrollView>
          <View style={styles.compose}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Write a message"
              placeholderTextColor={Colors.text.tertiary}
              style={styles.input}
              onSubmitEditing={send}
              returnKeyType="send"
              maxLength={2000}
              accessibilityLabel="Message"
            />
            <Pressable
              onPress={send}
              disabled={!text.trim() || sending}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              style={({ pressed }) => [
                styles.send,
                (!text.trim() || sending) && { opacity: 0.4 },
                pressed && { backgroundColor: Colors.primaryDark },
              ]}
            >
              {sending ? (
                <ActivityIndicator size="small" color={Colors.white} />
              ) : (
                <Icon name="send" size="sm" color={Colors.white} />
              )}
            </Pressable>
          </View>
        </>
      )}
    </FloatPanel>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  title: { flex: 1, fontSize: FontSize.body, fontWeight: "700", color: Colors.text.primary },
  listWrap: { maxHeight: 420 },
  empty: { padding: Space.lg, fontSize: FontSize.small, color: Colors.text.secondary, textAlign: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  rowTitle: { fontSize: FontSize.small, fontWeight: "700", color: Colors.text.primary },
  rowSub: { fontSize: FontSize.small, color: Colors.text.secondary, marginTop: 2 },
  count: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.accent,
  },
  countText: { color: Colors.white, fontSize: FontSize.tiny, fontWeight: "700" },
  msgs: { height: 340, backgroundColor: Colors.background },
  msgsBody: { padding: Space.md, gap: Space.sm },
  bubbleRow: { alignItems: "flex-start", maxWidth: "86%" },
  bubbleRowMine: { alignSelf: "flex-end", alignItems: "flex-end" },
  from: { fontSize: FontSize.tiny, color: Colors.text.tertiary, marginBottom: 2, marginLeft: 4 },
  bubble: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16 },
  theirs: { backgroundColor: Colors.surface, borderBottomLeftRadius: 4, borderWidth: Hairline.base, borderColor: Colors.border },
  mine: { backgroundColor: Colors.primary, borderBottomRightRadius: 4 },
  body: { fontSize: FontSize.small, color: Colors.text.primary, lineHeight: 20 },
  at: { fontSize: FontSize.micro, color: Colors.text.tertiary, marginTop: 2, marginHorizontal: 4 },
  compose: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    padding: Space.sm,
    borderTopWidth: Hairline.base,
    borderTopColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  input: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: Space.md,
    borderRadius: 20,
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
    fontSize: FontSize.small,
    color: Colors.text.primary,
  },
  send: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.primary,
  },
});
