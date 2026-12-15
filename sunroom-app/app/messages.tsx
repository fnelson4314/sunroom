import ConversationList from "@/components/chat/ConversationList";
import ConversationThread from "@/components/chat/ConversationThread";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useAuth } from "@/contexts/Auth";
import { useUsableWidth } from "@/hooks/useIsPhone";
import { useKeyboardHeight } from "@/hooks/useKeyboardHeight";
import { type Conversation, getConversations } from "@/services/api";
import { onLivePing } from "@/services/livePing";
import { openedState, type OpenState, pickOnOpen } from "@/utils/chat";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * MESSAGES (user, 2026-12-15: "a way to pick through all the salesmen that are
 * messaging you. Just like how iMessage is"). A manager's inbox: the reps on
 * the left and the open conversation on the right on an iPad; the list, then
 * the conversation, on a phone. A rep sees only their conversation with the
 * managers.
 *
 * `?rep=` opens that rep's conversation: a manager's phone notification lands
 * here (components/MessagePush).
 */
export default function MessagesScreen() {
  const { isAdmin, userId } = useAuth();
  const params = useLocalSearchParams<{ rep?: string }>();
  const want = typeof params.rep === "string" && params.rep ? params.rep : null;
  const [convos, setConvos] = useState<Conversation[] | null>(null);
  const [state, setState] = useState<OpenState>(() => openedState(want));
  const [name, setName] = useState("");
  const wide = useUsableWidth() >= 700;
  const insets = useSafeAreaInsets();
  const kb = useKeyboardHeight();

  // A notification tapped while this screen is already open.
  useEffect(() => {
    if (want) setState({ open: want, picked: true });
  }, [want]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const list = await getConversations();
        if (!alive) return;
        setConvos(list);
        // On an iPad the right side is never blank: the newest conversation.
        setState((s) => {
          const next = pickOnOpen(s, list, isAdmin);
          return wide && isAdmin && !next.open && !s.picked && list[0]?.last_at
            ? { open: list[0].rep_id, picked: true }
            : next;
        });
      } catch {
        if (alive) setConvos((prev) => prev ?? []);
      }
    };
    void load();
    const off = onLivePing((p) => p.kind === "message" && void load());
    const t = setInterval(load, 10_000);
    return () => {
      alive = false;
      off();
      clearInterval(t);
    };
  }, [isAdmin]);

  const open = state.open;
  const row = convos?.find((c) => c.rep_id === open);
  const title = row?.name || name || (isAdmin ? "Rep" : "Your manager");
  const own = !isAdmin || (!!open && open === userId);
  const lift = { paddingBottom: Math.max(0, kb - insets.bottom) };

  const thread = open ? (
    <View style={styles.threadCol}>
      <View style={styles.threadHead}>
        {isAdmin && !wide ? (
          <Pressable
            onPress={() => setState({ open: null, picked: true })}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="All conversations"
            style={styles.back}
          >
            <Icon name="chevron-left" size="md" color={Colors.primary} />
            <Text style={styles.backText}>All</Text>
          </Pressable>
        ) : null}
        <Text style={styles.threadTitle} numberOfLines={1}>{title}</Text>
      </View>
      <ConversationThread key={open} repId={open} own={own} onName={setName} />
    </View>
  ) : null;

  if (!isAdmin) {
    return <View style={[styles.page, lift]}>{thread ?? <ConversationList convos={null} onPick={() => {}} />}</View>;
  }
  if (wide) {
    return (
      <View style={[styles.page, styles.split, lift]}>
        <View style={styles.listCol}>
          <ConversationList
            convos={convos}
            selected={open}
            onPick={(id) => setState({ open: id, picked: true })}
          />
        </View>
        {thread ?? (
          <View style={[styles.threadCol, styles.pickOne]}>
            <Icon name="message-circle" size="lg" color={Colors.text.tertiary} />
            <Text style={styles.pickText}>Pick a rep to see your conversation.</Text>
          </View>
        )}
      </View>
    );
  }
  return (
    <View style={[styles.page, lift]}>
      {thread ?? <ConversationList convos={convos} onPick={(id) => setState({ open: id, picked: true })} />}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.surface },
  split: { flexDirection: "row" },
  listCol: { width: 340, flexGrow: 0, flexShrink: 0, borderRightWidth: Hairline.base, borderRightColor: Colors.border },
  threadCol: { flex: 1, minWidth: 0 },
  threadHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    minHeight: 48,
    paddingHorizontal: Space.md,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  back: { flexDirection: "row", alignItems: "center" },
  backText: { fontSize: FontSize.body, color: Colors.primary, fontWeight: "600" },
  threadTitle: { flex: 1, fontSize: FontSize.body, fontWeight: "700", color: Colors.text.primary },
  pickOne: { alignItems: "center", justifyContent: "center", gap: Space.sm, backgroundColor: Colors.background },
  pickText: { fontSize: FontSize.small, color: Colors.text.secondary },
});
