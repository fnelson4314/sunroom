import { finishOverride, getWatch, stopWatch } from "@/services/watchMode";
import Money from "@/components/ui/Money";
import Button, { IconButton } from "@/components/ui/Button";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Icon from "@/components/ui/Icon";
import { Column, StickyFooter } from "@/components/ui/Layout";
import Segmented from "@/components/ui/Segmented";
import { SkeletonList } from "@/components/ui/Skeleton";
import StatusBadge from "@/components/ui/StatusBadge";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Shadow, Space } from "@/constants/Theme";
import {
  FontSize,
  LineHeight,
  Numeric,
  leading,
} from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import {
  flushQueue,
  pendingCount,
  pendingGenerations,
} from "@/services/offlineQueue";
import FeedbackSheet from "@/components/FeedbackSheet";
import RepFilterSheet, {
  loadRepScope,
  repLabel,
  saveRepScope,
  type RepScope,
} from "@/components/RepFilterSheet";
import {
  deleteSession,
  getAllSessions,
  getFullCatalog,
  getMySessions,
  getRepEmails,
  updateSession,
} from "@/services/api";
import { useAuth } from "@/contexts/Auth";
import { notice } from "@/utils/confirm";
import NotificationBell from "@/components/NotificationBell";
import { headerBtn } from "@/components/PhotosSheet";
import { isDiscarded, isLiveNow } from "@/services/livePresence";
import { onLivePing } from "@/services/livePing";
import { promptDemoToggle } from "@/utils/demoMode";
import { router, useFocusEffect, useNavigation } from "expo-router";
import * as Updates from "expo-updates";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { menuEdges } from "@/components/ScreenFrame";
import { useFontScale, useTextWidth } from "@/hooks/useIsPhone";
import { useUpdateReady } from "@/hooks/useAppUpdate";


type Session = {
  id: string;
  customer_name: string | null;
  session_name: string | null;
  total_price: number | null;
  status: string;
  width_ft: number | null;
  depth_ft: number | null;
  created_at: string;
  render_url: string | null;
  // The house photo a draft was captured on. Shown in place of a render.
  house_photo_url?: string | null;
  archived?: boolean | null;
  deal_status?: string | null;
  // Only present on /sessions/all (admin). The rep picker filters on it; a
  // /sessions/mine row has no need to name an owner it already implies.
  salesperson_id?: string | null;
  // Whether a customer share link is LIVE. A boolean, never the token — the
  // server strips that before the list leaves. Archiving does not revoke a
  // link, so without this an archived deal kept a public page with a stale
  // price and nothing on screen said so.
  // LIVE SESSIONS (2026-10-15). auto_created: the camera made this row from
  // the first photo. live: the rep's last heartbeat ({screen, furthest, at}).
  auto_created?: boolean | null;
  live?: { screen?: string; furthest?: number; at?: string } | null;
  salesperson_name?: string | null;
};

// Where a live rep is, in words a manager reads at a glance.
const LIVE_SCREEN: Record<string, string> = {
  camera: "Photo",
  configure: "Configuring",
  preview: "Preview",
  generate: "Generating",
  editor: "Design",
  quote: "Quote",
};

const GRID_PAD = "__grid_pad__";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "drafts", label: "Drafts" },
  { key: "complete", label: "Complete" },
  { key: "archived", label: "Archived" },
] as const;

export default function HomeScreen() {
  const { enterSavedSession, resetSession, clearBaseline } = useDesignSession();
  const { required: authRequired, isAdmin, email, signOut, userId } = useAuth();
  const navigation = useNavigation();
  const { width: screenW } = useWindowDimensions();
  const textW = useTextWidth();
  const update = useUpdateReady();
  // Two columns of pictures from a portrait iPad up; a list below that.
  const grid = screenW >= 760;
  const wideList = screenW >= 560;
  // A phone row gives the name and price what the 92 pt picture, its 12 pt gap
  // and the 16 pt gutters leave. Under 160 pt of default-size text the price
  // goes under the name: side by side, "Maria Delgado" and "$64,980" need 204
  // pt in Apple's font on a 320 pt screen at the largest text size, which has
  // 184 (measured 2026-12-14).
  const fontScale = useFontScale();
  const priceUnder = !grid && textW - 136 / fontScale < 160;
  const listMax = grid ? 1180 : 820;
  // Admins can widen the list to everyone. OFF by default and per-session only:
  // an admin whose normal list quietly contained everybody's work would break
  // the separation between the two accounts for exactly one of them.
  // Whose sessions are on screen: "mine" (the default and the only option for
  // a non-admin), "all", or one salesperson's id filtered out of /sessions/all.
  const [repScope, setRepScope] = useState<RepScope>("mine");
  const loadedScope = useRef<RepScope | null>(null);
  const listRequest = useRef(0);
  const [repPickerOpen, setRepPickerOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [reps, setReps] = useState<Record<string, string>>({});
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [thumbFailed, setThumbFailed] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  // Work written with no signal. Counted on every focus, because the sync that
  // clears it runs on its own schedule in the root layout. `pendingRenders` is
  // tracked separately so the wording can promise the right thing: a parked
  // draft just syncs, a parked GENERATION also produces a design.
  const [pending, setPending] = useState(0);
  const [pendingRenders, setPendingRenders] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const syncRef = useRef(false);
  const [filter, setFilter] = useState<
    "all" | "drafts" | "complete" | "archived"
  >("all");
  const [sort, setSort] = useState<"newest" | "price">("newest");
  const [pendingDeleteItem, setPendingDeleteItem] = useState<Session | null>(
    null,
  );
  // Delete all: the ARCHIVED rows on screen when the rep confirmed. Snapshot,
  // not a live filter, so a refresh landing mid-delete cannot widen what goes.
  const [pendingDeleteAll, setPendingDeleteAll] = useState<Session[] | null>(
    null,
  );
  const [deletingAll, setDeletingAll] = useState(false);

  // The chosen scope SURVIVES A RELOAD (user, 2026-09-18: "every time I reload
  // it goes back to my sessions"). An admin reviewing one rep's work was put
  // back on their own list by every refresh, and a PWA reloads on its own
  // whenever a deploy lands mid-session.
  //
  // Restored rather than seeded, because useState cannot take an async
  // initialiser: the list fetches once as "mine" and again when this lands. The
  // cost is one request on a screen that already refetches on every focus, and
  // `listRequest` makes an out-of-order answer safe. The alternative -- holding
  // the first fetch until storage answers -- puts a gate in front of the whole
  // home screen, and CLAUDE.md is explicit about what a gate that fails to
  // clear does to this app.
  //
  // ADMINS ONLY, the same test the picker itself is behind. A non-admin has no
  // scope but their own, and restoring one would send them at /sessions/all.
  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    loadRepScope(email).then((saved) => {
      if (live && saved) setRepScope(saved);
    });
    return () => {
      live = false;
    };
  }, [isAdmin, email]);

  // Every change goes through here so the stored value cannot drift from what
  // is on screen. "mine" is stored too: going back to your own list is a choice
  // as much as leaving it, and it has to stick the same way.
  const chooseRepScope = useCallback(
    (next: RepScope) => {
      setRepScope(next);
      saveRepScope(email, next);
    },
    [email],
  );

  // The bar carries the brand and, when there are accounts, who is signed in.
  useLayoutEffect(() => {
    navigation.setOptions({
      headerBrand: true,
      headerTitle: () => null,
      // ALWAYS drawn, signed in or not: with sign-in off (local development,
      // the test link) the bar used to come up empty, with no bell and no way
      // to Feedback (user, 2026-10-15). Sign out only exists with an account.
      headerRight: () => (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <NotificationBell sessionId={null} />
            <AccountMenu
              email={email}
              isAdmin={isAdmin}
              onFeedback={() => setFeedbackOpen(true)}
              signOut={authRequired ? signOut : undefined}
            />
            </View>
          ),
    } as any);
  }, [navigation, authRequired, email, isAdmin, signOut]);

  const fetchSessions = useCallback(async (sync = true) => {
    const request = ++listRequest.current;
    if (loadedScope.current !== repScope) setLoading(true);
    try {
      setError(null);
      // Refresh the on-disk catalog while there is signal to do it with. The
      // configurator's first act is to ask for it, and with no cached copy a
      // rep who opens the app for the first time in a dead zone cannot start.
      getFullCatalog().catch(() => {});
      // "mine" keeps using /sessions/mine, which takes no id and derives the
      // owner from the verified identity. Anything else needs everyone's rows;
      // a single rep is filtered out of them at render time.
      const data =
        isAdmin && repScope !== "mine"
          ? await getAllSessions()
          : await getMySessions();
      if (request !== listRequest.current) return;
      setSessions(data);
      loadedScope.current = repScope;
      // A successful list means the network is back, so this is the cheapest
      // honest moment to retry whatever is parked.
      if (sync) flushQueue()
        .then(async (left) => {
          setPending(left);
          setPendingRenders(await pendingGenerations());
        })
        .catch(() => {});
    } catch (e: any) {
      if (request !== listRequest.current) return;
      // Show what actually went wrong. The old hardcoded "Is the backend
      // running?" was wrong in the case that matters most: a backend that IS
      // running and answering, but failing to verify sign-ins (503), where the
      // rep needs to wait and retry rather than go hunting for a dead server.
      setError(
        e?.message?.startsWith("Request failed") || !e?.message
          ? "Could not load sessions. Is the backend running?"
          : e.message,
      );
    } finally {
      if (request === listRequest.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [repScope, isAdmin]);

  const handleSync = async () => {
    if (syncRef.current) return;
    syncRef.current = true;
    setSyncing(true);
    setSyncMessage(null);
    try {
      const left = await flushQueue();
      setPending(left);
      setPendingRenders(await pendingGenerations());
      setSyncMessage(left > 0
        ? `${left} ${left === 1 ? "item is" : "items are"} still waiting to sync. Check your connection and sign-in, then retry.`
        : "No items remain in the sync queue.");
      await fetchSessions(false);
    } catch {
      setSyncMessage("Could not finish checking the sync queue. Please retry.");
    } finally {
      syncRef.current = false;
      setSyncing(false);
    }
  };

  // Refetch every time this screen comes into FOCUS, not just on mount.
  //
  // Home is a tab, so it stays mounted for the whole app session - a mount-only
  // effect fetched once at launch and then never again, and a generation that
  // finished while the rep was on another screen never appeared until they
  // pulled to refresh or restarted the app.
  //
  // The callback MUST be memoised: useFocusEffect re-runs whenever its argument
  // changes identity, so an inline arrow would refetch on every render.
  //
  // Deliberately silent - it does not set `loading`. That flag drives the
  // skeleton, which is right on a cold start but would flash the whole list away
  // every time the rep came back from a session. The existing list stays on
  // screen and is replaced when the new data lands; pull-to-refresh still has
  // its own spinner via `refreshing`.
  useFocusEffect(
    useCallback(() => {
      // Back on Home by ANY route ends the visit, so the copy of the design as
      // it was opened goes (DesignSession's baseline). Kept, the next visit to
      // the same design -- which enterSavedSession leaves alone when it is
      // still the active one -- would offer to discard back past changes the
      // rep already chose to save.
      clearBaseline();
      // ...and ends a manager's watch, however they got here (browser back):
      // left on, its follow would pull them straight back to the rep.
      if (getWatch()) void finishOverride().then(stopWatch);
      fetchSessions();
      pendingCount().then(setPending).catch(() => {});
      pendingGenerations().then(setPendingRenders).catch(() => {});
      // A manager watching the team sees a new appointment appear, and the
      // Live badges stay current, without pulling to refresh.
      // Any device's write refreshes this list at once (services/livePing),
      // coalesced so a burst of pings is one fetch; the timer is the fallback.
      let soon: ReturnType<typeof setTimeout> | null = null;
      const off = onLivePing(() => {
        if (soon) return;
        soon = setTimeout(() => {
          soon = null;
          fetchSessions(false);
        }, 250);
      });
      const t = setInterval(() => fetchSessions(false), isAdmin ? 10_000 : 20_000);
      return () => {
        off();
        if (soon) clearTimeout(soon);
        clearInterval(t);
      };
    }, [fetchSessions, isAdmin]),
  );

  // Names only. A rep looking for "the Hendersons" types a name; matching on
  // status or price would surface rows they can't see the reason for.
  const q = query.trim().toLowerCase();
  const visible = sessions
    // Whose sessions. "mine" and "all" are already decided by WHICH endpoint
    // was called, so only a specific rep filters here — out of the /sessions/all
    // response that admin.tsx groups by this same field.
    .filter(
      (s) =>
        repScope === "mine" ||
        repScope === "all" ||
        (s.salesperson_id ?? "") === repScope,
    )
    // A live row the camera made that never got past the photo is not work
    // the rep chose to keep: hidden from their own list (a manager still sees
    // it, which is the point of making it).
    .filter(
      (s) =>
        !(repScope === "mine" && s.auto_created && (s.live?.furthest ?? 0) < 1) &&
        !isDiscarded(s.id),
    )
    .filter(
      (s) =>
        !q ||
        `${s.customer_name ?? ""} ${s.session_name ?? ""}`
          .toLowerCase()
          .includes(q),
    )
    // Archived rows are hidden from EVERY other view, including "All" — "all"
    // means all the work in front of the rep, not everything ever filed away.
    .filter((s) =>
      filter === "archived"
        ? !!s.archived
        : !!s.archived
          ? false
          : filter === "all"
            ? true
            : filter === "drafts"
              ? s.status === "saved_draft" || s.status === "draft"
              : s.status === "complete",
    )
    // Newest is the backend's own ordering, so that branch sorts nothing.
    // Price puts the biggest deal on top; rows with no price yet sink.
    .sort((a, b) =>
      sort === "price"
        ? (b.total_price ?? 0) - (a.total_price ?? 0)
        : 0,
    );
  const filtered = q !== "" || filter !== "all";

  // The salespeople to offer in the picker. Admin-only and fetched once — it is
  // the roster, not the sessions, so it does not change when the scope does.
  useEffect(() => {
    if (!isAdmin) return;
    getRepEmails()
      .then(setReps)
      .catch(() => {});
  }, [isAdmin]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchSessions();
  };

  const handleDelete = (item: Session) => setPendingDeleteItem(item);

  // Archive, not delete. Reversible, so no confirmation — the row goes to the
  // Archived chip and comes back from it. Optimistic: the list re-filters at
  // once and reverts if the write fails, since the only thing at stake is which
  // tab a row sits in.
  const handleArchive = async (item: Session, archived: boolean) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === item.id ? { ...s, archived } : s)),
    );
    try {
      await updateSession(item.id, { archived });
    } catch (e: any) {
      setSessions((prev) =>
        prev.map((s) => (s.id === item.id ? { ...s, archived: !archived } : s)),
      );
      notice(
        `Could not ${archived ? "archive" : "restore"} this session. If this ` +
          `keeps happening the database may be missing the \`archived\` column ` +
          `— see the migration in docs/TODO.md.`,
        "Could not save",
      );
    }
  };

  const confirmDelete = async () => {
    if (!pendingDeleteItem) return;
    const sessionId = pendingDeleteItem.id;
    setPendingDeleteItem(null);
    setDeletingId(sessionId);
    try {
      await deleteSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (e: any) {
      console.error("Delete failed:", e);
      notice(
        `Could not delete session: ${e?.message ?? "Unknown error"}`,
        "Delete failed",
      );
    } finally {
      setDeletingId(null);
    }
  };

  // DELETE ALL (user, 2026-10-01). Only ever offered on the Archived view, and
  // only for what that view is SHOWING: the search box and the rep picker both
  // narrow it, and "all" meaning anything the rep cannot see would be a
  // permanent delete of rows nobody looked at. One at a time, so one failure
  // costs one row rather than the batch, and each row leaves the list as soon
  // as it is really gone.
  const confirmDeleteAll = async () => {
    const targets = (pendingDeleteAll ?? []).filter((s) => s.archived);
    setPendingDeleteAll(null);
    setDeletingAll(true);
    let failed = 0;
    for (const s of targets) {
      setDeletingId(s.id);
      try {
        await deleteSession(s.id);
        setSessions((prev) => prev.filter((x) => x.id !== s.id));
      } catch (e) {
        console.error("Delete failed:", s.id, e);
        failed++;
      }
    }
    setDeletingId(null);
    setDeletingAll(false);
    if (failed)
      notice(
        `${failed} of ${targets.length} archived session${targets.length === 1 ? "" : "s"} could not be deleted. They are still in Archived; try again.`,
        "Delete failed",
      );
  };

  const handleContinueDraft = (item: Session) => {
    // Point the shared design session at THIS row before navigating. It clears
    // the photo so configure falls back to the draft's stored one (the photo is
    // never a route param, see DesignSession), and — the part that used to be
    // missing — drops any previous design's render, which the flow menu would
    // otherwise still offer as this draft's "Design".
    enterSavedSession(item);
    // Navigate back to configure, passing the draftId so it can reload state
    router.push({
      pathname: "/configure",
      params: {
        box_x1: "0",
        box_y1: "0",
        box_x2: "1",
        box_y2: "1",
        draftId: item.id,
      },
    });
  };

  // What "New design" does, from either of the two places it lives (the page
  // header on a tablet, the bottom bar on a phone).
  const startNewDesign = () => {
    // "New design" is the ONE place that means "forget the design in
    // flight", so it is the place that says so. The camera cannot infer
    // it any more: after a draft save the session still holds that
    // design's row id, photo and points on purpose — that is what lets
    // the flow menu walk back to Photo without losing the capture — so
    // from there a fresh capture and a re-entry look identical, and the
    // previous house photo and its points came up under a new design.
    resetSession(null);
    router.push("/camera");
  };

  const openSession = (item: Session) => {
    if (deletingId === item.id) return;
    // A manager tapping someone else's LIVE design watches it rather than
    // opening it for editing (user, 2026-10-15).
    if (isAdmin && isLiveNow(item.live) && item.salesperson_id && item.salesperson_id !== userId) {
      router.push({ pathname: "/watch/[id]", params: { id: item.id } } as any);
      return;
    }
    if (item.status === "saved_draft") {
      handleContinueDraft(item);
    } else {
      router.push({
        pathname: "/session/[id]",
        params: { id: item.id },
      });
    }
  };

  // Photo-first (2026-10 redesign). The render is the most recognisable thing
  // about a session, so on a tablet the list becomes a grid of pictures with
  // the facts underneath; on a phone it is a list with a real thumbnail rather
  // than a 64px icon tile. A draft with no render shows the house PHOTO when
  // the row has one: a picture of the customer's house identifies a draft
  // far faster than its name does.
  const renderSession = ({ item }: { item: Session }) => {
    // The filler that keeps an odd last card at the width of the rest.
    if (item.id === GRID_PAD) return <View style={styles.cardCell} />;
    const isDeleting = deletingId === item.id;
    const isSavedDraft = item.status === "saved_draft";
    const displayName = isSavedDraft
      ? item.session_name || "Untitled Draft"
      : item.customer_name || "Unnamed Customer";
    const picture = item.render_url || item.house_photo_url || null;
    const thumb = picture && !thumbFailed[item.id] ? picture : null;
    const when = new Date(item.created_at).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });

    const media = thumb ? (
      <Image
        source={{ uri: thumb }}
        style={[grid ? styles.cardMedia : styles.rowThumb, !item.render_url && styles.photoOnly]}
        resizeMode="cover"
        onError={() => setThumbFailed((prev) => ({ ...prev, [item.id]: true }))}
      />
    ) : (
      <View style={[grid ? styles.cardMedia : styles.rowThumb, styles.mediaEmpty]}>
        <Icon
          name={isSavedDraft ? "edit-3" : "home"}
          size={grid ? "xl" : "lg"}
          color={Colors.text.tertiary}
        />
      </View>
    );

    const watchesIt =
      isAdmin && isLiveNow(item.live) && !!item.salesperson_id && item.salesperson_id !== userId;
    const actions = (
      <View style={styles.cardActions}>
        {/* Watch shows on a LIVE completed design too: a rep reopening a
            finished session is still an appointment (user, 2026-10-20). */}
        {(isSavedDraft || watchesIt) && !item.archived && (
          <Button
            label={watchesIt ? "Watch" : "Continue"}
            iconRight="arrow-right"
            variant="ghost"
            size="sm"
            // A manager never opens a rep's LIVE design for editing: their
            // auto-save would fight the rep's on the same row.
            onPress={() => (watchesIt ? openSession(item) : handleContinueDraft(item))}
          />
        )}
        {isDeleting ? (
          <ActivityIndicator size="small" color={Colors.status.failed} />
        ) : item.archived ? (
          <>
            <Button
              label="Restore"
              icon="rotate-ccw"
              variant="ghost"
              size="sm"
              onPress={() => handleArchive(item, false)}
            />
            {/* Destroy lives ONLY here, behind archiving. Two sessions have
                already been lost to a bad write in this app; a one-tap
                permanent delete on a five-figure quote is not worth the
                convenience. */}
            <Button
              label="Delete"
              icon="trash-2"
              variant="ghost"
              size="sm"
              onPress={() => handleDelete(item)}
              style={styles.deleteBtn}
            />
          </>
        ) : (
          // Icon-only on a phone: with two tags and "Link live" beside it, the
          // word pushed the button onto a line of its own under the row.
          <Button
            label={wideList ? "Archive" : ""}
            icon="archive"
            variant="ghost"
            size="sm"
            onPress={() => handleArchive(item, true)}
            accessibilityLabel="Archive"
            style={styles.quietBtn}
          />
        )}
      </View>
    );

    return (
      <View style={[grid ? styles.cardCell : null, isDeleting && styles.cardDeleting]}>
        <Pressable
          onPress={() => openSession(item)}
          accessibilityRole="button"
          accessibilityLabel={displayName}
          style={({ hovered }: any) => [
            grid ? styles.card : styles.row,
            hovered && styles.cardHover,
          ]}
        >
          {media}
          <View style={grid ? styles.cardBody : styles.rowBody}>
            <View style={priceUnder ? styles.titleStack : styles.titleLine}>
              {/* Two lines in a phone's list: at 320 wide one line left
                  "Maria Delga…" (2026-12-11). */}
              <Text style={styles.customerName} numberOfLines={grid ? 1 : 2}>
                {displayName}
              </Text>
              {item.total_price ? (
                <Money
                  hideKey="total"
                  style={styles.price}
                  text={`$${item.total_price.toLocaleString()}`}
                />
              ) : null}
            </View>
            {/* Coerce to real booleans: a bare `item.customer_name && …` leaks
                the empty string "" (and `width_ft && …` leaks 0) as a text-node
                child of this View, which RN rejects. On web it spams
                "text node cannot be a child of a <View>" and on native it throws. */}
            {/* The customer line only when it ADDS something. A completed
                session's title is already customer_name, so this printed every
                named session's name twice. It earns its line on a saved draft,
                where the title is the draft's own name. */}
            {!!item.customer_name && item.customer_name !== displayName && (
              <Text style={styles.subName} numberOfLines={1}>
                {item.customer_name}
              </Text>
            )}
            {/* Time as well as date. One appointment can produce several
                sessions minutes apart, and the clock was the only thing
                telling them apart. */}
            <Text style={styles.meta} numberOfLines={grid ? 1 : 2}>
              {!!item.width_ft && !!item.depth_ft ? (
                <Text style={Numeric}>
                  {`${item.width_ft} × ${item.depth_ft} ft  ·  `}
                </Text>
              ) : null}
              {when}
            </Text>
            <View style={styles.tagLine}>
              {/* Two tags, two different facts: how the render went, and
                  where the deal stands. */}
              {isLiveNow(item.live) ? (
                <View style={styles.livePill}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveText}>
                    {`Live${item.live?.screen && LIVE_SCREEN[item.live.screen] ? ` · ${LIVE_SCREEN[item.live.screen]}` : ""}`}
                  </Text>
                </View>
              ) : null}
              {isLiveNow(item.live) ? null : item.auto_created ? (
                <Text style={styles.unsaved}>Not saved</Text>
              ) : (
                <StatusBadge status={item.status} />
              )}
              {item.deal_status ? <StatusBadge status={item.deal_status} /> : null}
              <View style={styles.flexSpacer} />
              {actions}
            </View>
          </View>
        </Pressable>
      </View>
    );
  };

  const renderEmpty = () =>
    filtered ? (
      <View style={styles.emptyContainer}>
        <Icon name="search" size="xl" color={Colors.text.tertiary} />
        <Text style={styles.emptyTitle}>No matches</Text>
        <Text style={styles.emptySubtitle}>
          {q
            ? `Nothing here matches "${query.trim()}".`
            : "No sessions in this view."}
        </Text>
      </View>
    ) : (
    <View style={styles.emptyContainer}>
      <Icon name="camera" size="xl" color={Colors.primary} />
      <Text style={styles.emptyTitle}>No designs yet</Text>
      <Text style={styles.emptySubtitle}>
        Start with New design: photograph the house, configure the room, and
        price it before you leave.
      </Text>
    </View>
    );

  if (loading) {
    return (
      <View style={styles.container}>
        <Column style={styles.loadingCol}>
          <SkeletonList />
        </Column>
      </View>
    );
  }

  if (error && (sessions.length === 0 || loadedScope.current !== repScope)) {
    return (
      <View style={styles.centered}>
        <Icon name="wifi-off" size="xl" color={Colors.status.failed} />
        <Text style={styles.errorTitle}>Can't reach the server</Text>
        <Text style={styles.errorText}>{error}</Text>
        <Button label="Try again" icon="refresh-cw" onPress={() => { setLoading(true); fetchSessions(); }} />
      </View>
    );
  }

  const counts = {
    all: sessions.filter((s) => !s.archived).length,
    drafts: sessions.filter((s) => !s.archived && (s.status === "saved_draft" || s.status === "draft")).length,
    complete: sessions.filter((s) => !s.archived && s.status === "complete").length,
    archived: sessions.filter((s) => !!s.archived).length,
  };

  const sortButton = (
    <Button
      label={sort === "price" ? "Price" : "Newest"}
      icon={sort === "price" ? "dollar-sign" : "clock"}
      variant="ghost"
      size="sm"
      onPress={() => setSort((v) => (v === "price" ? "newest" : "price"))}
      accessibilityLabel={
        sort === "price"
          ? "Sorted by price. Switch to newest first"
          : "Sorted newest first. Switch to price"
      }
    />
  );

  return (
    <View style={styles.container}>
      {/* A downloaded update, offered here and only here: the home screen is
          the one place a restart interrupts nothing (hooks/useAppUpdate). */}
      {update.ready ? (
        <View style={styles.syncBar}>
          <Icon name="download" size="xs" color={Colors.text.secondary} />
          <Text style={styles.syncText} accessibilityLiveRegion="polite">
            An app update is ready. Restart to use it.
          </Text>
          <Button label="Restart" variant="secondary" size="sm" onPress={update.restart} />
        </View>
      ) : null}
      {error ? (
        <View style={styles.syncBar}>
          <Icon name="wifi-off" size="xs" color={Colors.text.secondary} />
          <Text style={styles.syncText} accessibilityLiveRegion="polite">
            Could not refresh designs. Showing the previously loaded list; recent changes may be missing.
          </Text>
          <Button label="Retry" variant="secondary" size="sm" onPress={() => fetchSessions()} />
        </View>
      ) : null}

      {pending > 0 || syncing || syncMessage ? (
        <View style={styles.syncBar}>
          <Icon name="cloud-off" size="xs" color={Colors.text.secondary} />
          <Text accessibilityLiveRegion="polite" style={styles.syncText}>
            {syncing ? "Syncing saved work…" : syncMessage || (pendingRenders > 0
              ? `${pending} ${pending === 1 ? "design is" : "designs are"} saved on this device. ` +
                `${pendingRenders === 1 ? "One will render" : `${pendingRenders} will render`} automatically once you have signal.`
              : `${pending} ${pending === 1 ? "draft is" : "drafts are"} saved on this device and will sync when you have signal.`)}
          </Text>
          <Button label="Sync now" variant="secondary" size="sm" loading={syncing} onPress={handleSync} />
          {pending === 0 && !syncing && <Button label="Dismiss" variant="ghost" size="sm" onPress={() => setSyncMessage(null)} />}
        </View>
      ) : null}

      <View style={[styles.toolbar, { maxWidth: listMax }]}>
        <View style={styles.titleRow}>
          <View style={styles.titleBlock}>
            {/* For an admin the TITLE is the rep picker: it already names whose
                sessions are on screen, and it is the list it filters, so it
                belongs here rather than in the app bar (user, 2026-10-17). */}
            <Pressable
              disabled={!isAdmin}
              onPress={() => setRepPickerOpen(true)}
              accessibilityRole={isAdmin ? "button" : "header"}
              accessibilityLabel={isAdmin ? `Showing ${repLabel(repScope, reps)}. Choose whose sessions to view.` : undefined}
              style={({ pressed }) => [styles.titlePick, pressed && { opacity: 0.6 }]}
            >
              <Text style={styles.pageTitle}>
                {repScope === "mine" ? "Your designs" : repLabel(repScope, reps)}
              </Text>
              {isAdmin ? <Icon name="chevron-down" size="md" color={Colors.text.secondary} /> : null}
            </Pressable>
            <Text style={styles.pageSub}>
              {counts.all} active{counts.drafts ? `, ${counts.drafts} in draft` : ""}
            </Text>
          </View>
          {wideList ? (
            <Button label="New design" icon="plus" size="lg" onPress={startNewDesign} />
          ) : sessions.length > 0 ? (
            sortButton
          ) : null}
        </View>

        {sessions.length > 0 ? (
          <View style={styles.searchRow}>
            <View style={styles.searchBox}>
              <Icon name="search" size="sm" color={Colors.text.tertiary} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder={wideList ? "Search by customer or draft name" : textW < 300 ? "Search designs" : "Search customers or drafts"}
                placeholderTextColor={Colors.text.tertiary}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                clearButtonMode="while-editing"
                accessibilityLabel="Search designs"
              />
              {query ? (
                <IconButton
                  name="x"
                  size="sm"
                  onPress={() => setQuery("")}
                  accessibilityLabel="Clear search"
                />
              ) : null}
            </View>

            <View style={styles.filterLine}>
              {/* One switch with four positions, not four buttons. On a phone
                  it runs the full width and the sort moves up beside the title
                  (where New design is on a tablet): side by side they ran off
                  a small phone or one with larger text (user, 2026-12-11). */}
              <Segmented
                options={FILTERS.map((f) => ({ ...f, count: counts[f.key] }))}
                value={filter}
                onChange={setFilter}
                accessibilityLabel="Which designs to show"
                fill={!wideList}
                counts={wideList || textW >= 380}
              />
              {wideList ? (
                <>
                  <View style={styles.flexSpacer} />
                  {sortButton}
                </>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>

      <FlatList
        key={grid ? "grid" : "list"}
        data={
          grid && visible.length % 2 === 1
            ? [...visible, { id: GRID_PAD } as Session]
            : visible
        }
        keyExtractor={(item) => item.id}
        renderItem={renderSession}
        numColumns={grid ? 2 : 1}
        columnWrapperStyle={grid ? styles.gridRow : undefined}
        ListHeaderComponent={
          filter === "archived" && visible.length > 0 ? (
            <View style={styles.deleteAllRow}>
              <Button
                label={
                  deletingAll ? "Deleting..." : `Delete all (${visible.length})`
                }
                icon="trash-2"
                variant="ghost"
                size="sm"
                loading={deletingAll}
                disabled={deletingAll}
                onPress={() => setPendingDeleteAll(visible)}
                style={styles.deleteBtn}
              />
            </View>
          ) : null
        }
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={[styles.list, { maxWidth: listMax }, !grid && styles.listRows]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
          />
        }
      />
      {!wideList ? (
        <StickyFooter>
          <Button
            label="New design"
            icon="plus"
            size="lg"
            onPress={startNewDesign}
            fill
          />
        </StickyFooter>
      ) : null}

      <FeedbackSheet
        visible={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        isAdmin={isAdmin}
        recent={[...sessions]
          .filter((x) => !x.archived)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 6)
          .map((x) => ({
            id: x.id,
            label: x.customer_name || x.session_name || "Untitled design",
          }))}
      />

      <RepFilterSheet
        visible={repPickerOpen}
        value={repScope}
        reps={reps}
        onSelect={chooseRepScope}
        onClose={() => setRepPickerOpen(false)}
      />

      <ConfirmModal
        visible={!!pendingDeleteItem}
        title="Delete session"
        body={
          <Text style={styles.modalBody}>
            Delete{" "}
            <Text style={styles.modalBodyStrong}>
              {pendingDeleteItem?.session_name ||
                pendingDeleteItem?.customer_name ||
                "this session"}
            </Text>
            ? This cannot be undone.
          </Text>
        }
        confirmLabel="Delete"
        destructive
        onConfirm={confirmDelete}
        onCancel={() => setPendingDeleteItem(null)}
      />

      <ConfirmModal
        visible={!!pendingDeleteAll}
        title="Delete all archived"
        body={
          <Text style={styles.modalBody}>
            Permanently delete{" "}
            <Text style={styles.modalBodyStrong}>
              {pendingDeleteAll?.length ?? 0} archived session
              {pendingDeleteAll?.length === 1 ? "" : "s"}
            </Text>
            {q ? " matching this search" : ""}? Their renders, quotes and saved
            versions go with them. This cannot be undone.
          </Text>
        }
        confirmLabel="Delete all"
        destructive
        onConfirm={confirmDeleteAll}
        onCancel={() => setPendingDeleteAll(null)}
      />
    </View>
  );
}

/**
 * The account menu, on the app bar: one button at every width (user,
 * 2026-10-17: "everything else just kind of crammed on the right side"). What
 * a rep needs mid-appointment stays out (the bell); what they reach for once a
 * day goes in here. Whose sessions are showing is the page title's picker.
 */
function AccountMenu({
  email,
  isAdmin,
  onFeedback,
  signOut,
}: {
  email: string | null;
  isAdmin: boolean;
  onFeedback: () => void;
  /** Absent with sign-in off: there is no account to sign out of. */
  signOut?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const pick = (fn: () => void) => () => {
    setMenuOpen(false);
    fn();
  };
  const rows: { icon: any; label: string; onPress: () => void }[] = [
    ...(isAdmin ? [{ icon: "bar-chart-2", label: "Team stats", onPress: () => router.push("/admin") }] : []),
    { icon: "message-square", label: "Feedback", onPress: onFeedback },
    ...(signOut ? [{ icon: "log-out", label: "Sign out", onPress: signOut }] : []),
  ];
  return (
    <>
      <Pressable
        onPress={() => setMenuOpen(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Menu"
        style={({ pressed }) => [headerBtn.button, pressed && headerBtn.pressed]}
      >
        <Icon name="menu" size="md" color={Colors.white} />
      </Pressable>
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={[styles.menuBackdrop, menuEdges(insets)]} onPress={() => setMenuOpen(false)}>
          <View style={styles.menu}>
            <ScrollView bounces={false}>
            {/* Press and hold the email: the hidden demo switch (utils/demoMode). */}
            <Pressable
              style={[styles.menuWho, { userSelect: "none" } as any]}
              onLongPress={pick(promptDemoToggle)}
              delayLongPress={1500}
            >
              <Text style={styles.menuEmail} numberOfLines={1}>{email ?? (signOut ? "Signed in" : "Not signed in")}</Text>
              {/* Which update this phone is running: the one way to tell from
                  the device that `npm run update` landed. */}
              {appVersion ? <Text style={styles.menuVersion} numberOfLines={1}>{appVersion}</Text> : null}
            </Pressable>
            {rows.map((r) => (
              <Pressable
                key={r.label}
                style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: Colors.surfaceAlt }]}
                onPress={pick(r.onPress)}
                accessibilityRole="button"
              >
                <Icon name={r.icon} size="sm" color={Colors.text.secondary} />
                <Text style={styles.menuItemText} numberOfLines={1}>{r.label}</Text>
              </Pressable>
            ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}


// "Update Dec 10, 4:12 PM" when running a published update, "Built-in
// version" when running what came with the build; nothing on a browser.
const appVersion = (() => {
  if (Platform.OS === "web") return "";
  try {
    if (Updates.isEmbeddedLaunch || !Updates.createdAt) return "Built-in version";
    const d = Updates.createdAt;
    const date = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    return `Update ${date}, ${time}`;
  } catch {
    return "";
  }
})();

const styles = StyleSheet.create({
  menuBackdrop: {
    flex: 1,
    backgroundColor: "rgba(11,26,48,0.45)",
    paddingTop: 64,
    paddingHorizontal: Space.md,
    alignItems: "flex-end",
  },
  menu: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    paddingVertical: Space.xs,
    minWidth: 240,
    maxWidth: "100%",
    flexShrink: 1,
    ...Shadow.lift,
  },
  menuWho: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  menuEmail: { fontSize: FontSize.small, color: Colors.text.secondary },
  menuVersion: { fontSize: FontSize.small, color: Colors.text.tertiary, marginTop: 2 },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: 14,
  },
  menuItemText: { flex: 1, fontSize: FontSize.callout, fontWeight: "500", color: Colors.text.primary },
  syncBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm,
    backgroundColor: Colors.surface,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  syncText: { flex: 1, fontSize: FontSize.tiny, color: Colors.text.secondary },

  container: { flex: 1, backgroundColor: Colors.background },
  loadingCol: { padding: Space.lg },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.background,
    padding: Space.xl,
    gap: Space.md,
  },

  toolbar: {
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: Space.lg,
    paddingTop: Space.xl,
    gap: Space.lg,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: Space.lg,
  },
  titleBlock: { flexShrink: 1, gap: 2 },
  titlePick: { flexDirection: "row", alignItems: "center", gap: Space.xs, alignSelf: "flex-start" },
  pageTitle: {
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.3,
  },
  pageSub: { fontSize: FontSize.small, color: Colors.text.secondary },
  searchRow: { gap: Space.md },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
    paddingHorizontal: Space.md,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 11,
    fontSize: FontSize.callout,
    color: Colors.text.primary,
    // RNW draws a focus ring on the wrapper we already border.
    outlineStyle: "none" as any,
  },
  filterLine: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: Space.sm,
  },
  flexSpacer: { flex: 1 },
  deleteAllRow: { flexDirection: "row", justifyContent: "flex-end", marginBottom: Space.xs },

  list: {
    padding: Space.lg,
    paddingBottom: Space.xxxl,
    gap: Space.lg,
    flexGrow: 1,
    width: "100%",
    alignSelf: "center",
  },
  listRows: { gap: 0 },
  gridRow: { gap: Space.lg },

  // ── grid card ──
  cardCell: { flex: 1 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  cardHover: { borderColor: Colors.borderStrong },
  cardMedia: {
    width: "100%",
    aspectRatio: 16 / 10,
    backgroundColor: Colors.surfaceAlt,
  },
  // No render yet (a draft, a render in progress, a failed one): the house as
  // photographed, BEFORE anything is built. Muted so a grid of those and of
  // finished designs can be told apart at a glance.
  photoOnly: { opacity: 0.7 },
  mediaEmpty: { alignItems: "center", justifyContent: "center" },
  cardBody: { paddingHorizontal: Space.lg, paddingTop: 14, paddingBottom: Space.md, gap: 4 },
  cardDeleting: { opacity: 0.5 },

  // ── phone row ──
  row: {
    flexDirection: "row",
    gap: Space.md,
    paddingVertical: Space.md,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  rowThumb: {
    width: 92,
    height: 69,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceAlt,
  },
  rowBody: { flex: 1, gap: 3, minWidth: 0 },

  titleLine: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: Space.md,
  },
  titleStack: { alignItems: "flex-start" },
  customerName: {
    flexShrink: 1,
    fontSize: FontSize.label,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  subName: { fontSize: FontSize.small, color: Colors.text.secondary },
  price: {
    ...Numeric,
    fontSize: FontSize.label,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  meta: { fontSize: FontSize.small, color: Colors.text.tertiary },
  tagLine: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
    marginRight: -Space.sm,
    minHeight: 36,
  },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "#E3F4EC",
  },
  unsaved: { fontSize: FontSize.caption, fontWeight: "600", color: Colors.text.tertiary },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.status.complete },
  liveText: { fontSize: FontSize.caption, fontWeight: "700", color: Colors.status.complete },
  // Wraps rather than pushing Delete off a small phone at a larger text size.
  // flexShrink + maxWidth: on its own line (a 320 phone at a larger text
  // size) the row is held to the card, so Delete wraps under Restore.
  cardActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 2, flexShrink: 1, maxWidth: "100%" },
  quietBtn: { opacity: 0.85 },
  // Destructive, but secondary: it reads as an accent only once pressed, which
  // keeps the Reserved Red rule intact on a screen full of rows.
  deleteBtn: { opacity: 0.8 },

  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: Space.xxxl,
    gap: Space.md,
  },
  emptyTitle: {
    fontSize: FontSize.heading,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  emptySubtitle: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
    textAlign: "center",
    maxWidth: 360,
    lineHeight: leading(FontSize.callout, LineHeight.body),
  },
  errorTitle: {
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  errorText: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
    textAlign: "center",
    maxWidth: 320,
    marginBottom: Space.sm,
    lineHeight: leading(FontSize.callout, LineHeight.body),
  },
  modalBody: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
    lineHeight: leading(FontSize.callout, LineHeight.body),
  },
  modalBodyStrong: { fontWeight: "700", color: Colors.text.primary },
});
