import { selectAll } from "@/utils/selectAll";
import ZoomPhoto from "@/components/ZoomPhoto";
import Icon from "@/components/ui/Icon";
import Money, { PRICE_MASK, useHidePrices } from "@/components/ui/Money";
import { comparisonPrice, savedPrice, designHighlights } from "@/utils/designComparison";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import {
  activateCheckpoint,
  createCheckpoint,
  deleteCheckpoint,
  getSession,
  renameCheckpoint,
  type Checkpoint,
} from "@/services/api";
import { confirmLeave, notice } from "@/utils/confirm";
import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import {
  ActivityIndicator,
  useWindowDimensions,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

/**
 * Restore points inside one session.
 *
 * Regenerating after a tweak used to overwrite the row's renders AND its config,
 * so a design the customer liked was gone the moment you tried an alternative.
 * Every completed generation is now a checkpoint; this strip switches between
 * them, and switching restores the config and price along with the picture —
 * otherwise the quote would price a configuration that is not the one on screen.
 *
 * The list is server-owned. This component never rebuilds a design locally: it
 * asks the backend to activate one and takes back whatever URLs it says are
 * live, so "what a switch restores" has exactly one implementation.
 *
 * Even the first checkpoint is visible so the rep can name it before making
 * alternatives. Comparing requires two saved designs.
 */
export default function CheckpointStrip({
  sessionId,
  onActivated,
  reloadKey = "",
}: {
  sessionId: string;
  /** Reload the list when this changes (a watching manager: the rep made a new version). */
  reloadKey?: string;
  // The activated checkpoint's render list, the fingerprint of the inputs that
  // produced it, and WHICH of those renders is now live on the row. The editor
  // needs all three: the gallery, Generate's "already rendered" test, and the
  // page to open on. A version can hold several renders (variations plus every
  // touch-up), so landing on the first one would show a different picture from
  // the home card and the customer's page.
  onActivated: (urls: string[], renderKey: string, activeUrl: string | null, photo?: string | null) => void;
}) {
  const [items, setItems] = useState<Checkpoint[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [draftLabel, setDraftLabel] = useState("");
  const [loading, setLoading] = useState(!!sessionId);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // A rename commits on blur AND on submit; without this the two fire back to
  // back on web and the second one PATCHes a label that is already saved.
  const committedRef = useRef(false);

  useEffect(() => {
    setItems([]);
    setActiveId(null);
    setComparing(false);
    setEditingId(null);
    setLoadError(false);
    setLoading(!!sessionId);
    if (!sessionId) return;
    let alive = true;
    (async () => {
      try {
        const row = await getSession(sessionId);
        if (!alive) return;
        let list: Checkpoint[] = Array.isArray(row?.checkpoints)
          ? row.checkpoints
          : [];
        let active: string | null = row?.active_checkpoint ?? null;

        // Sessions that predate the feature hold a render and the config that
        // produced it but no checkpoint, so the next regeneration would destroy
        // the pair one last time. Seed here: this is the last moment the two are
        // still known to belong together — one tweak in the configurator breaks
        // the pairing with nothing to detect it by. Idempotent server-side.
        const hasRenders =
          !!row?.render_url ||
          (Array.isArray(row?.render_urls) && row.render_urls.length > 0);
        if (list.length === 0 && hasRenders) {
          const seeded = await createCheckpoint(sessionId);
          list = seeded.checkpoints ?? [];
          active = seeded.active_checkpoint ?? null;
        }
        if (!alive) return;
        setItems(list);
        setActiveId(active ?? list[list.length - 1]?.id ?? null);
      } catch (e) {
        // History failure must not hide the render or look like an empty history.
        console.warn("Could not load checkpoints:", e);
        if (alive) setLoadError(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [sessionId, loadAttempt, reloadKey]);

  const switchTo = (cp: Checkpoint) => {
    if (cp.id === activeId || busyId) return;
    confirmLeave(
      `Switch to ${cp.label}? This brings back its design, its configuration and its price. Any configuration changes you've made since the current render and haven't generated will be replaced.`,
      async () => {
        setBusyId(cp.id);
        try {
          const res = await activateCheckpoint(sessionId, cp.id);
          setActiveId(res.active_checkpoint);
          if (Array.isArray(res.checkpoints) && res.checkpoints.length) {
            setItems(res.checkpoints);
          }
          onActivated(res.render_urls ?? [], cp.render_key ?? "", res.render_url ?? null, res.house_photo_url);
        } catch (e: any) {
          console.warn("Could not switch checkpoint:", e);
          notice(
            `Could not switch to ${cp.label}: ${e?.message ?? "Unknown error"}`,
            "Could not switch",
          );
        } finally {
          setBusyId(null);
        }
      },
      { title: "Switch design?", confirmText: "Switch" },
    );
  };

  /**
   * Remove one saved version. The strip only offers this while more than one
   * exists, because the server refuses the last one: the editor re-seeds a
   * render-bearing session that has no checkpoints, so it would come straight
   * back and read as a broken button.
   *
   * Deleting the version that is CURRENT re-points the whole row at the newest
   * survivor — its render, config, price and dimensions — so the warning has to
   * say so, and the gallery has to follow through `onActivated` exactly as a
   * switch does. Deleting any other one changes nothing on screen.
   */
  const remove = (cp: Checkpoint) => {
    if (busyId || items.length < 2) return;
    const isActive = cp.id === activeId;
    confirmLeave(
      isActive
        ? `Delete ${cp.label}? It is your current design, so the one before it becomes current — its render, its configuration and its price. This can't be undone.`
        : `Delete ${cp.label}? Your current design is not affected. This can't be undone.`,
      async () => {
        setBusyId(cp.id);
        try {
          const res = await deleteCheckpoint(sessionId, cp.id);
          const list = res.checkpoints ?? [];
          setItems(list);
          setActiveId(res.active_checkpoint);
          if (isActive) {
            const now = list.find((c) => c.id === res.active_checkpoint);
            onActivated(res.render_urls ?? [], now?.render_key ?? "", res.render_url ?? null);
          }
        } catch (e: any) {
          console.warn("Could not delete checkpoint:", e);
          notice(
            `Could not delete ${cp.label}: ${e?.message ?? "Unknown error"}`,
            "Could not delete",
          );
        } finally {
          setBusyId(null);
        }
      },
      { title: `Delete ${cp.label}?`, confirmText: "Delete" },
    );
  };

  const startRename = (cp: Checkpoint) => {
    committedRef.current = false;
    setDraftLabel(cp.label);
    setEditingId(cp.id);
  };

  const commitRename = async (cp: Checkpoint) => {
    if (committedRef.current) return;
    committedRef.current = true;
    const label = draftLabel.trim();
    setEditingId(null);
    if (!label || label === cp.label) return;
    // Optimistic: a rename is cosmetic, and a failed one that silently reverts
    // reads as the app ignoring you.
    setItems((prev) =>
      prev.map((c) => (c.id === cp.id ? { ...c, label } : c)),
    );
    try {
      await renameCheckpoint(sessionId, cp.id, label);
    } catch (e) {
      console.warn("Could not rename checkpoint:", e);
      setItems((prev) =>
        prev.map((c) => (c.id === cp.id ? { ...c, label: cp.label } : c)),
      );
      notice("The name could not be saved. The previous name has been restored. Please try again.", "Could not rename design");
    }
  };

  if (loading || loadError) return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        {loading && <ActivityIndicator size="small" color={Colors.primary} />}
        <Text accessibilityLiveRegion="polite" style={[styles.chipMeta, { flex: 1 }]}>
          {loading ? "Loading saved designs…" : "Saved designs could not be loaded. Your render is still available."}
        </Text>
        {loadError && <Button label="Retry" variant="secondary" size="sm" onPress={() => setLoadAttempt((attempt) => attempt + 1)} />}
      </View>
    </View>
  );
  if (items.length === 0) return null;

  const timeOf = (iso: string) => {
    // Formatted in the VIEWER's timezone — the stored timestamp is UTC and the
    // server's clock is not the rep's.
    const d = new Date(iso);
    return isNaN(d.getTime())
      ? ""
      : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Icon name="layers" size="xs" color={Colors.text.tertiary} />
        <Text style={styles.headText}>Saved designs</Text>
        <View style={styles.headSpacer} />
        {items.length > 1 && <Button
          label="Compare"
          icon="git-commit"
          variant="ghost"
          size="sm"
          onPress={() => setComparing(true)}
        />}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {items.map((cp) => {
          const isActive = cp.id === activeId;
          const isEditing = cp.id === editingId;
          return (
            <View
              key={cp.id}
              style={[styles.chip, isActive && styles.chipActive]}
            >
              <Pressable
                onPress={() => switchTo(cp)}
                disabled={isActive || !!busyId || isEditing}
                accessibilityRole="button"
                accessibilityLabel={`Switch to ${cp.label}`}
                accessibilityState={{ selected: isActive, disabled: isActive || !!busyId || isEditing }}
                style={styles.chipMain}
              >
                {isEditing ? (
                  <TextInput
                    style={[styles.chipLabel, styles.chipInput]}
                    value={draftLabel}
                    onChangeText={setDraftLabel}
                    onBlur={() => commitRename(cp)}
                    onSubmitEditing={() => commitRename(cp)}
                    autoFocus
                    {...selectAll}
                    maxLength={60}
                    returnKeyType="done"
                  />
                ) : (
                  <Text
                    style={[
                      styles.chipLabel,
                      isActive && styles.chipLabelActive,
                    ]}
                    numberOfLines={1}
                  >
                    {isActive ? `Current · ${cp.label}` : cp.label}
                  </Text>
                )}
                <Text style={styles.chipMeta} numberOfLines={1}>
                  <Money hideKey="total" text={savedPrice(cp.total_price)} />
                  {cp.created_at ? ` · ${timeOf(cp.created_at)}` : ""}
                </Text>
              </Pressable>
              {busyId === cp.id ? (
                <ActivityIndicator size="small" color={Colors.primary} />
              ) : isEditing ? null : (
                <View style={styles.chipActions}>
                  <Pressable
                    onPress={() => startRename(cp)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Rename ${cp.label}`}
                  >
                    <Icon
                      name="edit-2"
                      size="xs"
                      color={isActive ? Colors.primary : Colors.text.tertiary}
                    />
                  </Pressable>
                  {/* Hidden on the last one rather than shown disabled: the
                      server refuses it, and a greyed control with no
                      explanation is worse than no control. */}
                  {items.length > 1 && (
                    <Pressable
                      onPress={() => remove(cp)}
                      hitSlop={8}
                      disabled={!!busyId}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${cp.label}`}
                    >
                      <Icon name="trash-2" size="xs" color={Colors.accent} />
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      <CompareModal
        visible={comparing}
        items={items}
        activeId={activeId}
        onClose={() => setComparing(false)}
      />
    </View>
  );
}

/**
 * Two checkpoints, side by side, with the money between them.
 *
 * Read-only on purpose: it changes nothing on the row, so a rep can put the
 * gable next to the studio in front of a customer without risking the design
 * that is currently live. Switching stays one deliberate action in the strip.
 */
function CompareModal({
  visible,
  items,
  activeId,
  onClose,
}: {
  visible: boolean;
  items: Checkpoint[];
  activeId: string | null;
  onClose: () => void;
}) {
  // Default to the live design against the one before it - the comparison a rep
  // almost always wants, and the reason this exists at all.
  const activeIdx = Math.max(
    0,
    items.findIndex((c) => c.id === activeId),
  );
  const [leftId, setLeftId] = useState<string | null>(null);
  const [rightId, setRightId] = useState<string | null>(null);
  const left =
    items.find((c) => c.id === leftId) ??
    items[activeIdx === 0 ? Math.min(1, items.length - 1) : activeIdx - 1];
  const right = items.find((c) => c.id === rightId) ?? items[activeIdx];
  // Which of a version's renders each side shows (user, 2026-11-09): a
  // touch-up is appended to the version it started on, so one version can hold
  // several pictures at the same price. Keyed "<version>|<url>" so picking
  // another version drops back to that version's own pick, never a url from
  // the version it replaced.
  // THE TWO SIDES ARE NEVER THE SAME VERSION (user, 2026-11-09). Picking the
  // version the other side shows SWAPS them: that side takes this side's old
  // version. With two versions this is "pick one, the other goes opposite";
  // with more, nothing else on screen moves.
  const pickLeft = (id: string) => {
    if (right && id === right.id && left) setRightId(left.id);
    setLeftId(id);
  };
  const pickRight = (id: string) => {
    if (left && id === left.id && right) setLeftId(right.id);
    setRightId(id);
  };
  const [leftImg, setLeftImg] = useState<string | null>(null);
  const [rightImg, setRightImg] = useState<string | null>(null);

  // Side by side is the whole point, but two halves of a phone screen are worse
  // than one design at a time. Below tablet width they stack.
  const { width } = useWindowDimensions();
  const narrow = width < 700;

  // The difference IS a price, inside a sentence, so it masks with the total.
  const totalHidden = useHidePrices("total");
  const deltaText = totalHidden
    ? `Price difference: ${PRICE_MASK}`
    : comparisonPrice(left, right);

  const side = (
    cp: Checkpoint | undefined,
    onPick: (id: string) => void,
    img: string | null,
    onImg: (key: string) => void,
  ) => {
    const urls = (cp?.render_urls?.length ? cp.render_urls : cp?.render_url ? [cp.render_url] : []) as string[];
    const picked = img && cp && img.startsWith(cp.id + "|") ? img.slice(cp.id.length + 1) : null;
    const shown = picked && urls.includes(picked) ? picked : cp?.render_url ?? urls[0];
    return (
    <View style={styles.cmpCol}>
      {shown ? (
        <ZoomPhoto uri={shown} style={styles.cmpImage}>
          <Image
            source={{ uri: shown }}
            style={{ width: "100%", height: "100%" }}
            resizeMode="contain"
          />
        </ZoomPhoto>
      ) : (
        <View style={[styles.cmpImage, styles.cmpImageEmpty]}>
          <Icon name="image" size="lg" color={Colors.text.tertiary} />
        </View>
      )}
      {urls.length > 1 && cp ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.cmpPickerScroll}
        >
          <View style={styles.cmpPicker}>
            {urls.map((u, i) => (
              <Pressable
                key={u}
                onPress={() => onImg(cp.id + "|" + u)}
                accessibilityRole="button"
                accessibilityLabel={`Show render ${i + 1} of ${urls.length}`}
                accessibilityState={{ selected: u === shown }}
                style={[styles.cmpThumb, u === shown && styles.cmpThumbActive]}
              >
                <Image source={{ uri: u }} style={styles.cmpThumbImg} resizeMode="cover" />
              </Pressable>
            ))}
          </View>
        </ScrollView>
      ) : null}
      <Text style={styles.cmpLabel} numberOfLines={1}>
        {cp?.id === activeId ? `Current · ${cp.label}` : cp?.label ?? "-"}
      </Text>
      <Text style={styles.cmpPrice}>
        <Money hideKey="total" text={savedPrice(cp?.total_price)} />
      </Text>
      {/* flexGrow 0, or the ScrollView competes with the image for the column's
          spare height and the picture ends up smaller than the chips under it. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.cmpPickerScroll}
      >
        <View style={styles.cmpPicker}>
          {items.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => onPick(c.id)}
              accessibilityRole="button"
              accessibilityLabel={"Show " + c.label}
              accessibilityState={{ selected: c.id === cp?.id }}
              style={[styles.cmpPick, c.id === cp?.id && styles.cmpPickActive]}
            >
              <Text
                style={[
                  styles.cmpPickText,
                  c.id === cp?.id && styles.cmpPickTextActive,
                ]}
                numberOfLines={1}
              >
                {c.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable
        style={styles.cmpBackdrop}
        onPress={onClose}
        accessibilityLabel="Dismiss"
      />
      <View style={styles.cmpWrap} pointerEvents="box-none">
        <View style={styles.cmpCard}>
          <View style={styles.cmpHead}>
            <Text style={styles.cmpTitle}>Compare designs</Text>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Icon name="x" size="md" color={Colors.text.secondary} />
            </Pressable>
          </View>
          <Text style={styles.chipMeta}>Compare saved versions here. Your current design stays unchanged.</Text>
          <View style={[styles.cmpRow, narrow && styles.cmpRowStacked]}>
            {side(left, pickLeft, leftImg, setLeftImg)}
            {side(right, pickRight, rightImg, setRightImg)}
          </View>
          {/* The whole point of putting two designs next to each other. */}
          <Text style={styles.cmpDelta}>{deltaText}</Text>
          <ScrollView style={{ maxHeight: 120, flexGrow: 0 }}>
            <Text style={styles.cmpLabel}>Changes: {left?.label} → {right?.label}</Text>
            {designHighlights(left?.draft_state, right?.draft_state).map((line) => (
              <Text key={line} style={styles.chipMeta}>{line}</Text>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  headSpacer: { flex: 1 },
  cmpBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(11,27,51,0.55)",
  },
  cmpWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    // A thin margin rather than a centred dialog: the renders ARE the content,
    // and at dialog size a rep could not actually tell the two designs apart.
    padding: Space.md,
  },
  cmpCard: {
    flex: 1,
    width: "100%",
    // Wide enough to use a laptop or iPad in landscape, capped so the two
    // images do not drift so far apart that they stop reading as a pair.
    maxWidth: 1500,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: Space.lg,
    gap: Space.md,
  },
  cmpHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cmpTitle: {
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  // flex: 1 so the images take every pixel the card is not using for its title,
  // labels and the price delta.
  cmpRow: { flex: 1, flexDirection: "row", gap: Space.md },
  cmpRowStacked: { flexDirection: "column" },
  cmpCol: { flex: 1, gap: Space.xs, minHeight: 0 },
  // The image FLEXES to fill its column and is drawn with resizeMode="contain".
  // Not a fixed aspect ratio: a render comes back at the source photo's ratio,
  // which is 16:9 as often as 4:3, so a 4/3 box wasted a band of the card on
  // every wide render. Not a fixed height either, and never "cover" - that
  // crops, and the whole job here is showing two designs in full.
  cmpImage: {
    flex: 1,
    width: "100%",
    minHeight: 160,
    borderRadius: Radius.sm,
    backgroundColor: Colors.background,
  },
  cmpThumb: {
    width: 72,
    height: 48,
    borderRadius: Radius.sm,
    borderWidth: 2,
    borderColor: "transparent",
    overflow: "hidden",
  },
  cmpThumbActive: { borderColor: Colors.primary },
  cmpThumbImg: { width: "100%", height: "100%" },
  cmpImageEmpty: { alignItems: "center", justifyContent: "center" },
  cmpLabel: {
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  cmpPrice: { ...Numeric, fontSize: FontSize.subhead, color: Colors.primary },
  cmpPickerScroll: { flexGrow: 0 },
  cmpPicker: { flexDirection: "row", gap: Space.xs, paddingVertical: Space.xs },
  cmpPick: {
    paddingHorizontal: Space.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    maxWidth: 120,
  },
  cmpPickActive: {
    backgroundColor: Colors.primary + "18",
    borderColor: Colors.primary,
  },
  cmpPickText: { fontSize: FontSize.tiny, color: Colors.text.secondary },
  cmpPickTextActive: { color: Colors.primary, fontWeight: "700" },
  cmpDelta: {
    ...Numeric,
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
    textAlign: "center",
  },
  wrap: {
    backgroundColor: Colors.surface,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
    paddingTop: Space.md,
    paddingBottom: Space.sm,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: Space.lg,
    paddingBottom: Space.sm,
  },
  headText: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  row: { paddingHorizontal: Space.lg, gap: Space.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    minWidth: 132,
  },
  chipActive: {
    borderWidth: Hairline.thick,
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryWash,
  },
  chipMain: { flex: 1, gap: 1 },
  chipActions: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  chipLabel: {
    fontSize: FontSize.body,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  chipLabelActive: { color: Colors.primary },
  chipInput: {
    borderBottomWidth: Hairline.thick,
    borderBottomColor: Colors.primary,
    paddingVertical: 0,
    minWidth: 96,
  },
  chipMeta: {
    ...Numeric,
    fontSize: FontSize.tiny,
    color: Colors.text.secondary,
  },
});
