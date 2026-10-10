import Money from "@/components/ui/Money";
import Button, { IconButton } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Icon from "@/components/ui/Icon";
import { Column, StickyFooter } from "@/components/ui/Layout";
import { SkeletonList } from "@/components/ui/Skeleton";
import StatusBadge from "@/components/ui/StatusBadge";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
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
import { promptDemoToggle } from "@/utils/demoMode";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";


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
  archived?: boolean | null;
  deal_status?: string | null;
  // Only present on /sessions/all (admin). The rep picker filters on it; a
  // /sessions/mine row has no need to name an owner it already implies.
  salesperson_id?: string | null;
  // Whether a customer share link is LIVE. A boolean, never the token — the
  // server strips that before the list leaves. Archiving does not revoke a
  // link, so without this an archived deal kept a public page with a stale
  // price and nothing on screen said so.
  shared?: boolean | null;
};

const FILTERS = [
  { key: "all", label: "All" },
  { key: "drafts", label: "Drafts" },
  { key: "complete", label: "Complete" },
  { key: "archived", label: "Archived" },
] as const;

export default function HomeScreen() {
  const { enterSavedSession, resetSession } = useDesignSession();
  const { required: authRequired, isAdmin, email, signOut } = useAuth();
  // Admins can widen the list to everyone. OFF by default and per-session only:
  // an admin whose normal list quietly contained everybody's work would break
  // the separation between the two accounts for exactly one of them.
  // Whose sessions are on screen: "mine" (the default and the only option for
  // a non-admin), "all", or one salesperson's id filtered out of /sessions/all.
  const [repScope, setRepScope] = useState<RepScope>("mine");
  const loadedScope = useRef<RepScope | null>(null);
  const listRequest = useRef(0);
  const [repPickerOpen, setRepPickerOpen] = useState(false);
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
      fetchSessions();
      pendingCount().then(setPending).catch(() => {});
      pendingGenerations().then(setPendingRenders).catch(() => {});
    }, [fetchSessions]),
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

  const renderSession = ({ item }: { item: Session }) => {
    const isDeleting = deletingId === item.id;
    const isSavedDraft = item.status === "saved_draft";
    const displayName = isSavedDraft
      ? item.session_name || "Untitled Draft"
      : item.customer_name || "Unnamed Customer";
    // The finished render is the most recognisable thing about a session, and
    // it is already on the row. Showing it turns a list of near-identical text
    // cards into a list a rep can pick from at a glance.
    const thumb = item.render_url && !thumbFailed[item.id] ? item.render_url : null;

    return (
      <Card active={isSavedDraft} style={isDeleting && styles.cardDeleting}>
        <Pressable
          onPress={() => {
            if (isDeleting) return;
            if (isSavedDraft) {
              handleContinueDraft(item);
            } else {
              router.push({
                pathname: "/session/[id]",
                params: { id: item.id },
              });
            }
          }}
          accessibilityRole="button"
          accessibilityLabel={displayName}
        >
          <View style={styles.cardTop}>
            {thumb ? (
              <Image
                source={{ uri: thumb }}
                style={styles.thumb}
                resizeMode="cover"
                onError={() =>
                  setThumbFailed((prev) => ({ ...prev, [item.id]: true }))
                }
              />
            ) : (
              <View style={[styles.thumb, styles.thumbEmpty]}>
                <Icon
                  name={isSavedDraft ? "edit-3" : "home"}
                  size="lg"
                  color={Colors.text.tertiary}
                />
              </View>
            )}

            <View style={styles.cardLeft}>
              <Text style={styles.customerName} numberOfLines={1}>
                {displayName}
              </Text>
              {/* Coerce to real booleans: a bare `item.customer_name && …` leaks
                  the empty string "" (and `width_ft && …` leaks 0) as a text-node
                  child of this View, which RN rejects. On web it spams
                  "text node cannot be a child of a <View>" and on native it throws. */}
              {/* Only when it ADDS something. A completed session's title is
                  already customer_name, so this printed every named session's
                  name twice — 58 of 77 rows on this account. It earns its line
                  on a saved draft, where the title is the draft's own name. */}
              {!!item.customer_name && item.customer_name !== displayName && (
                <Text style={styles.productName} numberOfLines={1}>
                  {item.customer_name}
                </Text>
              )}
              {!!item.width_ft && !!item.depth_ft && (
                <View style={styles.metaRow}>
                  <Icon name="maximize-2" size="xs" color={Colors.text.tertiary} />
                  <Text style={styles.dimensions}>
                    {item.width_ft} x {item.depth_ft} ft
                  </Text>
                </View>
              )}
              {/* A live customer link. Deliberately shown on EVERY card, not
                  only archived ones: archiving does not revoke a link, and a
                  lost deal quietly serving a public price is the case worth
                  seeing. Revoking stays a manual, explicit act on the quote
                  screen — a link the rep already sent must never disappear as
                  a side effect of tidying the list. */}
              {!!item.shared && (
                <View style={styles.metaRow}>
                  <Icon name="link" size="xs" color={Colors.text.tertiary} />
                  <Text style={styles.dimensions}>Customer link live</Text>
                </View>
              )}
            </View>

            <View style={styles.cardRight}>
              {/* Two pills, two different facts: how the render went, and where
                  the deal stands. Same badge component — the deal keys live in
                  the same status vocabulary. */}
              <StatusBadge status={item.status} />
              {item.deal_status ? (
                <StatusBadge status={item.deal_status} />
              ) : null}
              {item.total_price ? (
                <Money
                  style={styles.price}
                  text={`$${item.total_price.toLocaleString()}`}
                />
              ) : null}
            </View>
          </View>
        </Pressable>

        <View style={styles.cardBottom}>
          <View style={styles.metaRow}>
            <Icon name="calendar" size="xs" color={Colors.text.tertiary} />
            {/* Time as well as date. One appointment can produce several
                sessions minutes apart — this account has five for one customer
                on one afternoon, four of them identical in name, size, status
                AND price. The clock was the only thing telling them apart and
                the card did not show it, so the list offered four
                indistinguishable rows. (Alternatives within one appointment now
                live on ONE row as checkpoints; those five predate that.) */}
            <Text style={styles.date}>
              {new Date(item.created_at).toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
            </Text>
          </View>
          <View style={styles.cardActions}>
            {isSavedDraft && (
              <Button
                label="Continue"
                iconRight="arrow-right"
                variant="tinted"
                size="sm"
                onPress={() => handleContinueDraft(item)}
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
              <Button
                label="Archive"
                icon="archive"
                variant="ghost"
                size="sm"
                onPress={() => handleArchive(item, true)}
              />
            )}
          </View>
        </View>
      </Card>
    );
  };

  const renderEmpty = () =>
    filtered ? (
      <View style={styles.emptyContainer}>
        <View style={styles.emptyBadge}>
          <Icon name="search" size="xl" color={Colors.text.tertiary} />
        </View>
        <Text style={styles.emptyTitle}>No matches</Text>
        <Text style={styles.emptySubtitle}>
          {q
            ? `Nothing here matches "${query.trim()}".`
            : "No sessions in this view."}
        </Text>
      </View>
    ) : (
    <View style={styles.emptyContainer}>
      <View style={styles.emptyBadge}>
        <Icon name="camera" size="xl" color={Colors.primary} />
      </View>
      <Text style={styles.emptyTitle}>No designs yet</Text>
      <Text style={styles.emptySubtitle}>
        Tap New design below to photograph the customer's house, configure the
        sunroom, and price it before you leave.
      </Text>
    </View>
    );

  if (loading) {
    return (
      <View style={styles.container}>
        <Column>
          <SkeletonList />
        </Column>
      </View>
    );
  }

  if (error && (sessions.length === 0 || loadedScope.current !== repScope)) {
    return (
      <View style={styles.centered}>
        <View style={styles.errorBadge}>
          <Icon name="wifi-off" size="xl" color={Colors.status.failed} />
        </View>
        <Text style={styles.errorTitle}>Can't reach the server</Text>
        <Text style={styles.errorText}>{error}</Text>
        <Button label="Try again" icon="refresh-cw" onPress={() => { setLoading(true); fetchSessions(); }} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {error ? (
        <View style={styles.syncBar}>
          <Icon name="wifi-off" size="xs" color={Colors.text.secondary} />
          <Text style={styles.syncText} accessibilityLiveRegion="polite">
            Could not refresh designs. Showing the previously loaded list; recent changes may be missing.
          </Text>
          <Button label="Retry" variant="secondary" size="sm" onPress={() => fetchSessions()} />
        </View>
      ) : null}
      {authRequired ? (
        <View style={styles.accountBar}>
          {/* Press and hold the email: the hidden demo switch (utils/demoMode). */}
          <Pressable
            style={[styles.accountWho, { userSelect: "none" } as any]}
            onLongPress={promptDemoToggle}
            delayLongPress={1500}
          >
            <Icon name="user" size="xs" color={Colors.text.tertiary} />
            <Text style={styles.accountEmail} numberOfLines={1}>
              {email ?? "Signed in"}
            </Text>
          </Pressable>
          <View style={styles.accountActions}>
            {isAdmin ? (
              <Button
                label="Stats"
                icon="bar-chart-2"
                variant="ghost"
                size="sm"
                onPress={() => router.push("/admin")}
              />
            ) : null}
            {isAdmin ? (
              <Button
                // Reads as STATE, not as the action. Labelling it with the
                // destination ("All sessions" while showing only yours) made
                // people believe they were already looking at everyone's work.
                // The chip names whose sessions are on screen; the tint marks
                // any view wider than your own.
                //
                // It OPENS A PICKER rather than toggling. A two-state switch
                // could only ever say "mine" or "everyone", so getting to one
                // person's work meant reading every row — and it changed the
                // list the instant it was pressed, which is the wrong thing for
                // a control an admin uses to go looking.
                label={repLabel(repScope, reps)}
                icon={repScope === "mine" ? "user" : "users"}
                iconRight="chevron-down"
                variant={repScope === "mine" ? "ghost" : "tinted"}
                accessibilityLabel={`Showing ${repLabel(repScope, reps)}. Choose whose sessions to view.`}
                size="sm"
                onPress={() => setRepPickerOpen(true)}
              />
            ) : null}
            <Button
              label="Sign out"
              icon="log-out"
              variant="ghost"
              size="sm"
              onPress={signOut}
            />
          </View>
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

      {sessions.length > 0 ? (
        <View style={styles.searchWrap}>
          <View style={styles.searchBox}>
            <Icon name="search" size="sm" color={Colors.text.tertiary} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search designs"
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

          {/* Chips, not a picker: three states worth one tap each. Selected is
              the same tinted/ghost pair the admin toggle above already uses. */}
          <View style={styles.chipRow}>
            {FILTERS.map((f) => (
              <Button
                key={f.key}
                label={f.label}
                variant={filter === f.key ? "tinted" : "ghost"}
                size="sm"
                onPress={() => setFilter(f.key)}
              />
            ))}
            <View style={styles.chipSpacer} />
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
          </View>
        </View>
      ) : null}

      <FlatList
        data={visible}
        keyExtractor={(item) => item.id}
        renderItem={renderSession}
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
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
          />
        }
      />
      <StickyFooter>
        <Button
          label="New design"
          icon="plus"
          size="lg"
          onPress={() => {
            // "New design" is the ONE place that means "forget the design in
            // flight", so it is the place that says so. The camera cannot infer
            // it any more: after a draft save the session still holds that
            // design's row id, photo and points on purpose — that is what lets
            // the flow menu walk back to Photo without losing the capture — so
            // from there a fresh capture and a re-entry look identical, and the
            // previous house photo and its points came up under a new design.
            resetSession(null);
            router.push("/camera");
          }}
          fill
        />
      </StickyFooter>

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

const styles = StyleSheet.create({
  // Only rendered when the server asks for a login — with auth off there is no
  // account to show and nothing to sign out of.
  accountBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm,
    backgroundColor: Colors.surface,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  accountWho: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flexShrink: 1,
  },
  accountEmail: {
    flexShrink: 1,
    fontSize: FontSize.tiny,
    color: Colors.text.secondary,
  },
  accountActions: { flexDirection: "row", alignItems: "center", gap: Space.xs },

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
  chipRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: Space.xs,
    paddingTop: Space.sm,
  },
  chipSpacer: { flex: 1, minWidth: Space.md },
  deleteAllRow: { flexDirection: "row", justifyContent: "flex-end", marginBottom: Space.xs },
  searchWrap: {
    width: "100%",
    maxWidth: 820,
    alignSelf: "center",
    paddingHorizontal: Space.lg,
    paddingTop: Space.lg,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    borderWidth: Hairline.thick,
    borderColor: Colors.border,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surface,
    paddingHorizontal: Space.md,
  },
  searchInput: {
    flex: 1,
    paddingVertical: Space.md,
    fontSize: FontSize.callout,
    color: Colors.text.primary,
    // RNW draws a focus ring on the wrapper we already border.
    outlineStyle: "none" as any,
  },

  container: { flex: 1, backgroundColor: Colors.background },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.background,
    padding: Space.xl,
    gap: Space.md,
  },
  list: {
    padding: Space.lg,
    gap: Space.md,
    flexGrow: 1,
    width: "100%",
    maxWidth: 820,
    alignSelf: "center",
  },
  cardDeleting: { opacity: 0.5 },
  cardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Space.md,
  },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceAlt,
  },
  thumbEmpty: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: Hairline.thin,
    borderColor: Colors.border,
  },
  cardBottom: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: Space.xs,
  },
  cardLeft: { flex: 1, gap: Space.xs },
  cardRight: { alignItems: "flex-end", gap: Space.sm, minWidth: 88 },
  cardActions: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  customerName: {
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  productName: { fontSize: FontSize.small, color: Colors.text.secondary },
  dimensions: { ...Numeric, fontSize: FontSize.small, color: Colors.text.tertiary },
  price: {
    ...Numeric,
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  date: { fontSize: FontSize.small, color: Colors.text.tertiary },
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
  emptyBadge: {
    width: 72,
    height: 72,
    borderRadius: Radius.pill,
    backgroundColor: Colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Space.xs,
  },
  emptyTitle: {
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  emptySubtitle: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
    textAlign: "center",
    maxWidth: 320,
    lineHeight: leading(FontSize.callout, LineHeight.body),
  },
  errorBadge: {
    width: 72,
    height: 72,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accentTint,
    alignItems: "center",
    justifyContent: "center",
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
