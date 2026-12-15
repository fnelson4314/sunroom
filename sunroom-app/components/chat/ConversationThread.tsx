import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import {
  type ChatMessage,
  getConversation,
  markConversationRead,
  sendToConversation,
} from "@/services/api";
import { onLivePing, pingLive, pingLocal } from "@/services/livePing";
import { threadLines, unreadForMe } from "@/utils/chat";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewStyle,
} from "react-native";

/**
 * One conversation with one rep: bubbles, day headers, "About: <customer>"
 * where a message was sent from a design, and the reply box. Used by the bell's
 * panel and by the Messages screen.
 *
 * Never empties itself: a refresh that fails keeps what is on screen, and
 * marking read changes nothing here (the 2026-12-15 "No messages" bug).
 */
export default function ConversationThread({
  repId,
  own,
  aboutId,
  draft,
  onRead,
  onName,
  style,
}: {
  repId: string;
  /** This is MY conversation (I am the rep), not one I manage. */
  own: boolean;
  /** The design the user is on: messages sent from here are tagged with it. */
  aboutId?: string | null;
  /** Text to start the reply with (the watch screen's "I changed your design"). */
  draft?: string;
  onRead?: () => void;
  /** The conversation's name, once loaded, for a header. */
  onName?: (name: string) => void;
  style?: ViewStyle;
}) {
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState(draft ?? "");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    if (draft) setText((t) => t || draft);
  }, [draft]);

  useEffect(() => {
    let alive = true;
    setMsgs(null);
    let lastUnseen = "";
    const load = async () => {
      try {
        const c = await getConversation(repId);
        if (!alive) return;
        setMsgs(c.messages ?? []);
        if (c.name) onName?.(c.name);
        // Mark read only when something addressed to me is still unread.
        const unseen = (c.messages ?? []).filter((m) => unreadForMe(m, own)).map((m) => m.id).join();
        if (unseen && unseen !== lastUnseen) {
          lastUnseen = unseen;
          await markConversationRead(repId).catch(() => {});
          pingLocal(repId, "message");
          onRead?.();
        }
      } catch {
        // Offline or a blip: keep what is on screen.
        if (alive) setMsgs((prev) => prev ?? []);
      }
    };
    void load();
    // Any message ping: an app on the older version pings the design's id.
    const off = onLivePing((p) => p.kind === "message" && void load());
    const t = setInterval(load, 6000);
    return () => {
      alive = false;
      off();
      clearInterval(t);
    };
  }, [repId, own]);

  useEffect(() => {
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 30);
  }, [msgs?.length]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setFailed(false);
    try {
      const m = await sendToConversation(repId, body, aboutId);
      pingLive(repId, "message");
      if (m.session_id) pingLive(m.session_id, "message");
      setMsgs((prev) => [...(prev ?? []), { ...m, mine: true }]);
      setText("");
    } catch {
      // Keep the text so nothing typed is lost.
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  const lines = useMemo(() => threadLines(msgs ?? []), [msgs]);

  return (
    <View style={[styles.wrap, style]}>
      <ScrollView ref={scroll} style={styles.msgs} contentContainerStyle={styles.msgsBody}>
        {msgs === null ? <ActivityIndicator color={Colors.primary} style={{ marginTop: Space.lg }} /> : null}
        {msgs?.length === 0 ? (
          <Text style={styles.empty}>No messages yet. Say hello.</Text>
        ) : null}
        {lines.map((l) =>
          l.kind === "day" ? (
            <Text key={l.key} style={styles.day}>{l.label}</Text>
          ) : (
            <View
              key={l.key}
              style={[styles.row, l.msg.mine && styles.rowMine, l.first ? styles.runStart : null]}
            >
              {l.about ? (
                <Text style={styles.about} numberOfLines={1}>About: {l.about}</Text>
              ) : null}
              {l.first && !l.msg.mine ? (
                <Text style={styles.from}>{l.msg.sender_name || (own ? "Manager" : "Rep")}</Text>
              ) : null}
              <View
                style={[
                  styles.bubble,
                  l.msg.mine ? styles.mine : styles.theirs,
                  l.last ? (l.msg.mine ? styles.tailMine : styles.tailTheirs) : null,
                ]}
              >
                <Text style={[styles.body, l.msg.mine && { color: Colors.text.onPrimary }]} selectable>
                  {l.msg.body}
                </Text>
              </View>
              {l.last ? (
                <Text style={styles.at}>
                  {new Date(l.msg.created_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                  {l.msg.mine && l.msg.read_at ? " · Read" : ""}
                </Text>
              ) : null}
            </View>
          ),
        )}
      </ScrollView>
      {failed ? <Text style={styles.failed}>Not sent. Check the connection and try again.</Text> : null}
      <View style={styles.compose}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={own ? "Message your manager" : "Write a message"}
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
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, minHeight: 0 },
  msgs: { flex: 1, backgroundColor: Colors.background },
  msgsBody: { padding: Space.md, paddingBottom: Space.lg },
  empty: { padding: Space.lg, fontSize: FontSize.small, color: Colors.text.secondary, textAlign: "center" },
  day: {
    alignSelf: "center",
    marginTop: Space.md,
    marginBottom: Space.xs,
    fontSize: FontSize.micro,
    fontWeight: "600",
    color: Colors.text.tertiary,
  },
  row: { alignItems: "flex-start", maxWidth: "86%", marginTop: 2 },
  rowMine: { alignSelf: "flex-end", alignItems: "flex-end" },
  runStart: { marginTop: Space.sm },
  about: {
    fontSize: FontSize.micro,
    fontWeight: "600",
    color: Colors.primary,
    marginBottom: 2,
    marginHorizontal: 4,
  },
  from: { fontSize: FontSize.micro, color: Colors.text.tertiary, marginBottom: 2, marginLeft: 4 },
  bubble: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16 },
  theirs: { backgroundColor: Colors.surface, borderWidth: Hairline.base, borderColor: Colors.border },
  mine: { backgroundColor: Colors.primary },
  tailTheirs: { borderBottomLeftRadius: 4 },
  tailMine: { borderBottomRightRadius: 4 },
  body: { fontSize: FontSize.small, color: Colors.text.primary, lineHeight: 20 },
  at: { fontSize: FontSize.micro, color: Colors.text.tertiary, marginTop: 2, marginHorizontal: 4 },
  failed: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    fontSize: FontSize.tiny,
    color: Colors.status.failed,
    backgroundColor: Colors.surface,
  },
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
