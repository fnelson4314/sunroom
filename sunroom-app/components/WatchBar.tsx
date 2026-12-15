import ChatPanel from "@/components/ChatPanel";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useIsPhone } from "@/hooks/useIsPhone";
import { type WatchRow, watchSession } from "@/services/api";
import { isLiveNow } from "@/services/livePresence";
import { onLivePing } from "@/services/livePing";
import {
  finishOverride,
  setFollow,
  setOverride,
  setWatchRow,
  stopWatch,
  useWatch,
} from "@/services/watchMode";
import { goHome } from "@/utils/goHome";
import { router, usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const STEP_NAMES: Record<number, string> = {
  1: "Setup", 2: "Demo", 3: "Concrete", 4: "Deck", 5: "Walls",
  6: "Roof", 7: "Electrical", 8: "Misc", 9: "Summary",
};
const SCREEN_NAMES: Record<string, string> = {
  camera: "Photo & points", configure: "Configure", preview: "Preview",
  generate: "Generating", editor: "Design", quote: "Quote",
};

/** The flow screen a manager should be on to see what the rep sees. */
export function watchTarget(row: WatchRow): { pathname: string; params: Record<string, string> } {
  const screen = row.live?.screen ?? "";
  const render = row.render_url || row.render_urls?.[0] || "";
  const urls = row.render_urls?.length ? row.render_urls : render ? [render] : [];
  if (screen === "camera") return { pathname: "/camera", params: { draftId: row.id } };
  if (screen === "editor" && render)
    return {
      pathname: "/editor",
      params: { sessionId: row.id, renderUrl: render, renderUrls: JSON.stringify(urls), draftId: row.id },
    };
  if (screen === "quote" && render)
    return { pathname: "/quote", params: { sessionId: row.id, renderUrl: render, draftId: row.id } };
  // Configure, and the screens a watcher cannot share (preview, generating).
  return { pathname: "/configure", params: { draftId: row.id } };
}

/**
 * THE WATCH BAR: the only thing a watching manager has that the rep does not
 * (user, 2026-10-17). Above the real flow screens: whether the rep is live and
 * where, Follow rep, Override / Done, Message and Stop watching. It keeps the
 * row fresh for the screens (setWatchRow) and, while following, moves the
 * manager to the rep's screen; configure follows the step and wall itself.
 */
export default function WatchBar() {
  const watch = useWatch();
  const pathname = usePathname();
  const phone = useIsPhone();
  const insets = useSafeAreaInsets();
  const [chat, setChat] = useState<{ open: boolean; draft?: string }>({ open: false });
  const [, setTick] = useState(0);
  const etag = useRef<string | undefined>(undefined);
  const id = watch?.id;

  useEffect(() => {
    if (!id) return;
    etag.current = undefined;
    let alive = true;
    const poll = async () => {
      try {
        const r = await watchSession(id, etag.current);
        if (!alive) return;
        etag.current = r.etag;
        if (r.row) setWatchRow(r.row);
      } catch {
        // The next tick tries again.
      }
      if (alive) setTick((t) => t + 1); // re-reads "live"
    };
    void poll();
    const off = onLivePing((p) => p.id === id && void poll());
    const t = setInterval(poll, 3000);
    return () => {
      alive = false;
      off();
      clearInterval(t);
    };
  }, [id]);

  // Following: be on the rep's screen. Configure moves to their step itself.
  // A manager who navigates AWAY themselves (the flow menu, a footer button)
  // stops following, rather than being yanked back to the rep's screen on the
  // spot: on a completed design that pinned them to Design/Quote (user,
  // 2026-10-20). Follow rep picks it back up.
  const row = watch?.row;
  const target = row ? watchTarget(row) : null;
  const prevPath = useRef<string | null>(null);
  useEffect(() => {
    // Left the rep's screen = was ON it a moment ago. The first hop from
    // /watch/<id> and a rep moving (target changes, path does not) are not.
    const moved = !!target && prevPath.current === target.pathname && pathname !== target.pathname;
    prevPath.current = pathname;
    if (!watch?.follow || !target || pathname === target.pathname) return;
    if (moved) {
      setFollow(false);
      return;
    }
    router.replace(target as any);
  }, [watch?.follow, target?.pathname, pathname]);

  if (!watch) return null;
  const live = row?.live;
  const on = isLiveNow(live);
  const screen = live?.screen ?? "";
  const where =
    (SCREEN_NAMES[screen] ?? "Not in a design") +
    (screen === "configure" && live?.step ? ` · ${STEP_NAMES[live.step] ?? ""}` : "");

  const done = async () => {
    const changed = await finishOverride();
    if (changed) setChat({ open: true, draft: "I changed your design: " });
  };
  const stop = async () => {
    await finishOverride();
    stopWatch();
    goHome();
  };

  const pill = (
    <View style={[styles.pill, on ? styles.pillOn : styles.pillOff]}>
      <View style={[styles.dot, { backgroundColor: on ? Colors.status.complete : Colors.text.tertiary }]} />
      <Text style={[styles.pillText, { color: on ? Colors.status.complete : Colors.text.secondary }]} maxFontSizeMultiplier={1.3}>
        {on ? "Live" : "Not live"}
      </Text>
    </View>
  );
  const text = (
    <Text style={styles.where} numberOfLines={2} maxFontSizeMultiplier={1.3}>
      {watch.override
        ? phone
          ? "Overriding: the rep sees your changes"
          : "Overriding: your changes show on the rep's screen"
        : `${row?.salesperson_name ?? "Rep"}: ${where}`}
    </Text>
  );
  const close = (
    <Pressable onPress={stop} hitSlop={10} accessibilityRole="button" accessibilityLabel="Stop watching">
      <Icon name="x" size="md" color={Colors.text.secondary} />
    </Pressable>
  );
  const actions = (
    <>
      {!watch.follow && !watch.override ? (
        <Button label={phone ? "Follow" : "Follow rep"} icon="eye" size="sm" variant="secondary" fill={phone} onPress={() => setFollow(true)} />
      ) : null}
      {watch.override ? (
        <Button label="Done" icon="check" size="sm" fill={phone} onPress={done} />
      ) : (
        <Button
          label="Override"
          icon="edit-2"
          size="sm"
          fill={phone}
          onPress={() => setOverride(true)}
          accessibilityLabel="Override: edit the rep's design"
        />
      )}
      <Button label="Message" icon="message-circle" size="sm" variant="secondary" fill={phone} onPress={() => setChat({ open: true })} />
    </>
  );

  // The bar is the top of the screen while watching, so it clears the status
  // bar and the Dynamic Island itself, and the app bar below it does not
  // (AppHeader). It sat under the island on an iPhone, the buttons cut off
  // (user, 2026-12-11). On a phone it is two lines: who and where, then the
  // buttons. In one line the rep's name and screen had no room left at all.
  const edges = { paddingTop: 6 + insets.top, paddingLeft: Space.md + insets.left, paddingRight: Space.md + insets.right };
  return (
    <View style={[styles.bar, phone && styles.barPhone, edges, watch.override && styles.barOverride]}>
      {phone ? (
        <>
          <View style={styles.line}>
            {pill}
            {text}
            {close}
          </View>
          <View style={styles.line}>{actions}</View>
        </>
      ) : (
        <>
          {pill}
          {text}
          {actions}
          {close}
        </>
      )}
      <ChatPanel
        visible={chat.open}
        onClose={() => setChat({ open: false })}
        rep={row?.salesperson_id ?? null}
        aboutId={watch.id}
        draft={chat.draft}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: 6,
    backgroundColor: "#E8F1FB",
    borderBottomWidth: 2,
    borderBottomColor: Colors.primary,
  },
  barPhone: { flexDirection: "column", alignItems: "stretch", gap: 6 },
  line: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  barOverride: { backgroundColor: "#FFF4E5", borderBottomColor: Colors.status.generating },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillOn: { backgroundColor: "#E3F4EC" },
  pillOff: { backgroundColor: Colors.surfaceAlt },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { fontSize: FontSize.small, fontWeight: "700" },
  where: { flex: 1, minWidth: 0, fontSize: FontSize.small, fontWeight: "600", color: Colors.text.primary },
});
