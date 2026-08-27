import Button from "@/components/ui/Button";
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
import { deleteSession, getSessionsBySalesperson } from "@/services/api";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";

const SALESPERSON_ID = "dev-salesperson-1";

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
};

export default function HomeScreen() {
  const { enterSavedSession } = useDesignSession();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [thumbFailed, setThumbFailed] = useState<Record<string, boolean>>({});
  const [pendingDeleteItem, setPendingDeleteItem] = useState<Session | null>(
    null,
  );

  const fetchSessions = useCallback(async () => {
    try {
      setError(null);
      const data = await getSessionsBySalesperson(SALESPERSON_ID);
      setSessions(data);
    } catch (e) {
      setError("Could not load sessions. Is the backend running?");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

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
    }, [fetchSessions]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchSessions();
  };

  const handleDelete = (item: Session) => setPendingDeleteItem(item);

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
      alert(`Could not delete session: ${e?.message ?? "Unknown error"}`);
    } finally {
      setDeletingId(null);
    }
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
              {!!item.customer_name && !isSavedDraft && (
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
            </View>

            <View style={styles.cardRight}>
              <StatusBadge status={item.status} />
              {item.total_price ? (
                <Text style={styles.price}>
                  ${item.total_price.toLocaleString()}
                </Text>
              ) : null}
            </View>
          </View>
        </Pressable>

        <View style={styles.cardBottom}>
          <View style={styles.metaRow}>
            <Icon name="calendar" size="xs" color={Colors.text.tertiary} />
            <Text style={styles.date}>
              {new Date(item.created_at).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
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
            ) : (
              <Button
                label="Delete"
                icon="trash-2"
                variant="ghost"
                size="sm"
                onPress={() => handleDelete(item)}
                style={styles.deleteBtn}
              />
            )}
          </View>
        </View>
      </Card>
    );
  };

  const renderEmpty = () => (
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

  if (error) {
    return (
      <View style={styles.centered}>
        <View style={styles.errorBadge}>
          <Icon name="wifi-off" size="xl" color={Colors.status.failed} />
        </View>
        <Text style={styles.errorTitle}>Can't reach the server</Text>
        <Text style={styles.errorText}>{error}</Text>
        <Button label="Try again" icon="refresh-cw" onPress={fetchSessions} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={sessions}
        keyExtractor={(item) => item.id}
        renderItem={renderSession}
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
          onPress={() => router.push("/camera")}
          fill
        />
      </StickyFooter>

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
    </View>
  );
}

const styles = StyleSheet.create({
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
