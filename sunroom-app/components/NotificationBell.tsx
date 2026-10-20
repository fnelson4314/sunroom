import ChatPanel from "@/components/ChatPanel";
import { headerBtn } from "@/components/PhotosSheet";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { useDesignSession } from "@/contexts/DesignSession";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { getUnread, type UnreadThread } from "@/services/api";
import { onLivePing } from "@/services/livePing";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View } from "react-native";

/**
 * THE BELL (user, 2026-10-15). A manager's message to a rep mid-appointment
 * must never pop up on the screen the customer is looking at, so all it does
 * is put a count on the bell and give it a small SILENT shake (user: no
 * sound). The rep opens the chat when they choose to.
 *
 * Polls every 10s, skipped while the tab is hidden. `sessionId` forces which
 * thread "this design" means (the manager's watch screen); otherwise it is the
 * design the rep is on.
 */
export default function NotificationBell({
  sessionId,
  onDark = true,
}: {
  sessionId?: string | null;
  onDark?: boolean;
}) {
  const { draftId } = useDesignSession();
  const current = sessionId !== undefined ? sessionId : draftId;
  const [threads, setThreads] = useState<UnreadThread[]>([]);
  const [open, setOpen] = useState(false);
  const total = threads.reduce((n, t) => n + t.count, 0);
  const prev = useRef(0);
  const shake = useRef(new Animated.Value(0)).current;
  const rotate = useMemo(
    () => shake.interpolate({ inputRange: [-1, 1], outputRange: ["-14deg", "14deg"] }),
    [shake],
  );
  const reduced = useReducedMotion();

  const refresh = useCallback(async () => {
    if (Platform.OS === "web" && typeof document !== "undefined" && document.hidden) return;
    try {
      setThreads(await getUnread());
    } catch {
      // Offline: keep the last count.
    }
  }, []);

  useEffect(() => {
    void refresh();
    const off = onLivePing((p) => p.kind === "message" && void refresh());
    const t = setInterval(refresh, 15_000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [refresh]);

  useEffect(() => {
    if (total > prev.current && !reduced) {
      shake.setValue(0);
      Animated.sequence(
        [1, -1, 0.7, -0.7, 0.3, 0].map((v) =>
          Animated.timing(shake, { toValue: v, duration: 90, useNativeDriver: false }),
        ),
      ).start();
    }
    prev.current = total;
  }, [total]);

  const initial =
    threads.length === 1 && (!current || threads[0].session_id === current)
      ? threads[0].session_id
      : threads.length === 0 && current
        ? current
        : null;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={total ? `Messages, ${total} unread` : "Messages"}
        style={({ pressed }) => [
          onDark ? headerBtn.button : styles.light,
          pressed && (onDark ? headerBtn.pressed : styles.lightPressed),
        ]}
      >
        <Animated.View style={{ transform: [{ rotate }] }}>
          <Icon name="bell" size="md" color={onDark ? Colors.white : Colors.text.primary} />
        </Animated.View>
        {total > 0 ? (
          <View style={styles.badge} pointerEvents="none">
            <Text style={styles.badgeText}>{total > 9 ? "9+" : total}</Text>
          </View>
        ) : null}
      </Pressable>
      <ChatPanel
        visible={open}
        onClose={() => {
          setOpen(false);
          void refresh();
        }}
        initial={initial}
        threads={threads}
        currentId={current}
        onRead={refresh}
      />
    </>
  );
}

const styles = StyleSheet.create({
  light: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  lightPressed: { backgroundColor: Colors.surfaceAlt },
  badge: {
    position: "absolute",
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.accent,
    borderWidth: 2,
    borderColor: Colors.chrome,
  },
  badgeText: { color: Colors.white, fontSize: 10, fontWeight: "800" },
});
