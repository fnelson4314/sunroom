import ConversationList from "@/components/chat/ConversationList";
import ConversationThread from "@/components/chat/ConversationThread";
import FloatPanel from "@/components/ui/FloatPanel";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useAuth } from "@/contexts/Auth";
import { useKeyboardHeight } from "@/hooks/useKeyboardHeight";
import { type Conversation, getConversations } from "@/services/api";
import { onLivePing } from "@/services/livePing";
import { openedState, type OpenState, pickOnOpen } from "@/utils/chat";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * THE CHAT PANEL between reps and their managers (user, 2026-10-15). It opens
 * only when someone taps the bell, so a message never appears over a screen
 * the customer is looking at.
 *
 * One conversation per rep (user, 2026-12-15, "like iMessage"): a rep goes
 * straight into theirs; a manager gets the list of reps, newest first, and
 * opens one, or the full Messages screen. WHICH conversation is open is chosen
 * once, when the panel opens (utils/chat pickOnOpen), and after that only by
 * the user: reading a message used to empty the panel to "No messages".
 */
export default function ChatPanel({
  visible,
  onClose,
  rep,
  aboutId,
  seed,
  onRead,
  draft,
}: {
  visible: boolean;
  onClose: () => void;
  /** Open this rep's conversation (the watch screen: the rep being watched). */
  rep?: string | null;
  /** The design the user is on; a message sent from here says it is about it. */
  aboutId?: string | null;
  /** The list the bell already has, so the panel opens without a spinner. */
  seed?: Conversation[];
  /** Called after a conversation is marked read, so the bell can refresh. */
  onRead?: () => void;
  /** Text to start the message with (the watch screen's "what I changed"). */
  draft?: string;
}) {
  const { isAdmin, userId } = useAuth();
  const [convos, setConvos] = useState<Conversation[] | null>(null);
  const [state, setState] = useState<OpenState>(() => openedState(rep));
  const [name, setName] = useState("");
  const wasVisible = useRef(false);
  // The panel floats from the top; its body takes what is left above the
  // keyboard (or the bottom edge), so the reply box is never under either.
  const { height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardHeight();
  const room = winH - Math.max(64, insets.top + 48) - Math.max(kb, insets.bottom) - 16 - 56;
  const bodyH = Math.max(200, Math.min(460, room));

  // Opening (not every render, not every refresh) decides where it starts.
  useEffect(() => {
    if (visible && !wasVisible.current) {
      const start = seed?.length ? seed : null;
      setConvos(start);
      setName("");
      setState(pickOnOpen(openedState(rep), start, isAdmin));
    }
    wasVisible.current = visible;
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    const load = async () => {
      try {
        const list = await getConversations();
        if (!alive) return;
        setConvos(list);
        setState((s) => pickOnOpen(s, list, isAdmin));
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
  }, [visible, isAdmin]);

  const open = state.open;
  const row = convos?.find((c) => c.rep_id === open);
  const title = open ? row?.name || name || (isAdmin ? "Rep" : "Your manager") : "Messages";
  const own = !isAdmin || (!!open && open === userId);

  return (
    <FloatPanel visible={visible} onClose={onClose} anchor="top-right" width={400}>
      <View style={styles.head}>
        {open && isAdmin ? (
          <Pressable
            onPress={() => setState({ open: null, picked: true })}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="All conversations"
          >
            <Icon name="chevron-left" size="md" color={Colors.text.secondary} />
          </Pressable>
        ) : null}
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        {isAdmin ? (
          <Pressable
            onPress={() => {
              onClose();
              router.navigate({ pathname: "/messages", params: open ? { rep: open } : {} });
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Open all messages"
          >
            <Icon name="maximize-2" size="sm" color={Colors.text.secondary} />
          </Pressable>
        ) : null}
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close messages">
          <Icon name="x" size="md" color={Colors.text.secondary} />
        </Pressable>
      </View>

      {/* A plain box of a set height: the panel floats, so nothing else gives
          the list or the thread a size ("flex: 0" with a height collapsed
          to nothing on the web). */}
      <View style={{ height: bodyH }}>
        {open ? (
          <ConversationThread
            key={open}
            repId={open}
            own={own}
            aboutId={aboutId}
            draft={draft}
            onRead={onRead}
            onName={setName}
          />
        ) : (
          <ConversationList
            convos={isAdmin ? convos : null}
            onPick={(id) => setState({ open: id, picked: true })}
          />
        )}
      </View>
    </FloatPanel>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  title: { flex: 1, fontSize: FontSize.body, fontWeight: "700", color: Colors.text.primary },
});
