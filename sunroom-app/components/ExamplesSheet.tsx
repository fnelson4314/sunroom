// EXAMPLES: past jobs like the one on screen ("houses like yours").
//
// Three pieces, one file:
//   publishExampleDesign(localId, state)  the configurator calls this as the
//     rep edits. A module store, NOT a prop through FlowNav: FlowNav is set in
//     the navigation HEADER once per step, so anything it closes over is the
//     FIRST render's state -- the stale-closure trap that destroyed two saved
//     sessions (CLAUDE.md, "An auto-save must never be able to overwrite").
//   <ExamplesButton />  in the flow header, on every flow screen.
//   <ExamplesSheet />   the results: filter chips, a grid, a full-size viewer.
//
// The matching rules live in utils/exampleMatch.ts, which is tested on its own.
import Button, { IconButton } from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Shadow, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import type { ConfigureState } from "@/hooks/useConfigureState";
import {
  GalleryEntry,
  getGalleryIndex,
  getGalleryUrls,
} from "@/services/api";
import {
  ANY,
  Choice,
  FILTERS,
  FilterDef,
  MAX_RESULTS,
  defaultChoice,
  featuresFromChoice,
  isShown,
  rankExamples,
} from "@/utils/exampleMatch";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// ── The live design ────────────────────────────────────────────────────────
let published: { localId: string; state: ConfigureState } | null = null;
const listeners = new Set<() => void>();

/** The configurator's live state. Keyed by the design's localId, so a design
 * opened afterwards can never be filtered by the previous one's choices. */
export function publishExampleDesign(localId: string, state: ConfigureState) {
  published = { localId, state };
  listeners.forEach((l) => l());
}

function useDesignState(): ConfigureState | null {
  const { localId, draftState } = useDesignSession();
  const live = useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => published,
    () => published,
  );
  if (live && live.localId === localId) return live.state;
  // Not on the configurator: the last serialized config of THIS design.
  return (draftState as unknown as ConfigureState | null) ?? null;
}

function useGalleryIndex() {
  const [rows, setRows] = useState<GalleryEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    getGalleryIndex()
      .then((r) => live && setRows(r))
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [nonce]);
  return { rows, failed, retry: () => setNonce((n) => n + 1) };
}

// ── Header button ──────────────────────────────────────────────────────────
/** What the Examples button and the phone menu both show: the design's own
 *  filter and how many photos match it. */
export function useExamples() {
  const design = useDesignState();
  const { rows } = useGalleryIndex();
  const defaults = useMemo(() => defaultChoice(design), [design]);
  // Every photo that fits the design, not one page of it: a badge that always
  // reads 20 tells the rep nothing. Built from the same choice the sheet opens
  // with, so the badge and the sheet's own count cannot disagree.
  const count = useMemo(
    () => (rows ? rankExamples(rows, featuresFromChoice(defaults)).total : null),
    [rows, defaults],
  );
  return { defaults, count };
}

export function ExamplesButton() {
  const [open, setOpen] = useState(false);
  const { defaults, count } = useExamples();
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Example photos${count != null ? `, ${count} matching` : ""}`}
        style={({ pressed }) => [styles.headerBtn, pressed && styles.headerBtnPressed]}
        hitSlop={6}
      >
        <Icon name="image" size="sm" color={Colors.text.onPrimary} />
        <Text style={styles.headerBtnText}>Examples</Text>
        {count != null && count > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{count}</Text>
          </View>
        )}
      </Pressable>
      {open && <ExamplesSheet defaults={defaults} onClose={() => setOpen(false)} />}
    </>
  );
}

// ── Results ────────────────────────────────────────────────────────────────
export function ExamplesSheet({ defaults, onClose }: { defaults: Choice; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const { rows, failed, retry } = useGalleryIndex();

  // Every category opens on the design's own answer; the rep can pick any
  // other value in it, or Any.
  const [choice, setChoice] = useState<Choice>(defaults);
  const [menu, setMenu] = useState<FilterDef | null>(null);
  // Starred categories rank first (rankExamples). None until the rep marks one.
  const [important, setImportant] = useState<Record<string, boolean>>({});
  const active = useMemo(() => featuresFromChoice(choice, important), [choice, important]);
  const changed =
    FILTERS.some((f) => choice[f.key] !== defaults[f.key]) || Object.values(important).some(Boolean);
  // "Show more" adds a page at a time. A filter change starts over at one
  // page: the old count belongs to a different list.
  const [limit, setLimit] = useState(MAX_RESULTS);
  useEffect(() => setLimit(MAX_RESULTS), [active]);
  const ranked = useMemo(
    () => (rows ? rankExamples(rows, active, limit) : null),
    [rows, active, limit],
  );
  const more = ranked ? Math.min(MAX_RESULTS, ranked.total - ranked.photos.length) : 0;
  const ids = ranked?.photos.map((p) => p.id) ?? [];
  const idKey = ids.join(",");

  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!ids.length) return;
    let live = true;
    getGalleryUrls(ids, "thumb").then((u) => live && setThumbs((t) => ({ ...t, ...u }))).catch(() => {});
    return () => { live = false; };
  }, [idKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const [viewing, setViewing] = useState<number | null>(null);
  // Full screen, over the app bar: it clears the status bar and the home bar
  // itself. The title and Done sat under an iPhone's Dynamic Island (2026-12-11).
  const insets = useSafeAreaInsets();

  const cols = width >= 1000 ? 4 : width >= 640 ? 3 : 2;
  const gutter = Space.lg;
  const tileW = (Math.min(width, 1200) - gutter * 2 - Space.sm * (cols - 1)) / cols;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <View style={[styles.sheet, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
        <View style={styles.top}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Example projects</Text>
            <Text style={styles.sub}>
              {ranked
                ? ranked.photos.length === 0
                  ? "No photos match these filters"
                  : `Showing ${ranked.photos.length} of ${ranked.total} matching photos`
                : " "}
            </Text>
          </View>
          <Button label="Done" variant="secondary" onPress={onClose} />
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: Space.xxl + insets.bottom }}>
          <View style={styles.chips}>
            {FILTERS.filter((f) => isShown(f, choice)).map((f) => (
              <FilterPill
                key={f.key}
                def={f}
                value={choice[f.key]}
                important={!!important[f.key]}
                onPress={() => setMenu(f)}
              />
            ))}
            {changed && (
              <Pressable
                onPress={() => {
                  setChoice(defaults);
                  setImportant({});
                }}
                accessibilityRole="button"
                style={({ pressed }) => [styles.reset, pressed && { opacity: 0.6 }]}
              >
                <Icon name="rotate-ccw" size="sm" color={Colors.primary} />
                <Text style={styles.resetText}>Reset to this design</Text>
              </Pressable>
            )}
          </View>

          {ranked && ranked.photos.length > 0 && ranked.exactCount < ranked.photos.length && (
            <Text style={styles.note}>
              {ranked.exactCount === 0
                ? "No photo matches every choice, so these are the closest. Remove a filter to see more."
                : `${ranked.exactCount} match every choice. After those come the closest.`}
            </Text>
          )}

          {failed ? (
            <View style={styles.center}>
              <Text style={styles.sub}>Could not load the example photos.</Text>
              <Button label="Retry" variant="secondary" onPress={retry} style={{ marginTop: Space.md }} />
            </View>
          ) : !rows ? (
            <View style={styles.center}><ActivityIndicator color={Colors.primary} /></View>
          ) : ranked && ranked.photos.length === 0 ? (
            <View style={styles.center}>
              <Text style={styles.sub}>Try removing a filter.</Text>
            </View>
          ) : (
            <View style={[styles.grid, { gap: Space.sm }]}>
              {ranked!.photos.map((p, i) => (
                <Pressable
                  key={p.id}
                  onPress={() => setViewing(i)}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`Example photo ${i + 1}`}
                  style={({ pressed }) => [styles.tile, { width: tileW, height: tileW * 0.75 }, pressed && { opacity: 0.8 }]}
                >
                  {thumbs[p.id] ? (
                    <Image source={{ uri: thumbs[p.id] }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  ) : (
                    <View style={[StyleSheet.absoluteFill, styles.tileEmpty]} />
                  )}
                </Pressable>
              ))}
            </View>
          )}
          {more > 0 && (
            <Button
              label={`Show ${more} more`}
              variant="secondary"
              icon="chevron-down"
              onPress={() => setLimit((l) => l + MAX_RESULTS)}
              style={{ alignSelf: "center", marginTop: Space.xl }}
            />
          )}
        </ScrollView>

        {menu && (
          <OptionMenu
            def={menu}
            value={choice[menu.key]}
            designValue={defaults[menu.key]}
            important={!!important[menu.key]}
            onImportant={(on) => setImportant((m) => ({ ...m, [menu.key]: on }))}
            onPick={(v) => { setChoice((c) => ({ ...c, [menu.key]: v })); setMenu(null); }}
            onClose={() => setMenu(null)}
          />
        )}

        {viewing != null && ranked && (
          <Viewer
            ids={ids}
            index={viewing}
            onIndex={setViewing}
            onClose={() => setViewing(null)}
            thumbs={thumbs}
          />
        )}
      </View>
    </Modal>
  );
}

/** One category: its name, the value it is set to, and a caret. Filled when it
 * is filtering, plain when it is Any. */
function FilterPill({ def, value, important, onPress }: {
  def: FilterDef; value: string; important: boolean; onPress: () => void;
}) {
  const on = value !== ANY;
  const shown = on ? def.options.find((o) => o.value === value)?.label ?? value : "Any";
  const star = on && important;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${def.label}: ${shown}${star ? ", important" : ""}. Change`}
      style={({ pressed }) => [styles.chip, on ? styles.chipOn : styles.chipOff, pressed && { opacity: 0.75 }]}
    >
      {star && <Icon name="star" size="md" color={Colors.text.onPrimary} />}
      <Text style={[styles.chipKey, on && styles.chipKeyOn]}>{def.label}</Text>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{shown}</Text>
      <Icon name="chevron-down" size="md" color={on ? Colors.text.onPrimary : Colors.text.primary} />
    </Pressable>
  );
}

/** Every value in one category, with the design's own marked. A list in a
 * Modal rather than an OS picker: it shows the whole category at once, which is
 * what the rep asked to see, and it is styled like the rest of the app. */
function OptionMenu({ def, value, designValue, important, onImportant, onPick, onClose }: {
  def: FilterDef; value: string; designValue: string; important: boolean;
  onImportant: (on: boolean) => void; onPick: (v: string) => void; onClose: () => void;
}) {
  const rows = [{ value: ANY, label: "Any" }, ...def.options];
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.menuBackdrop} onPress={onClose} accessibilityLabel="Close">
        {/* An inner Pressable so a tap on the card does not close it. */}
        <Pressable style={styles.menu} onPress={() => {}}>
          <Text style={styles.menuTitle}>{def.label}</Text>
          {/* A hard category (roof style, room type) already shows nothing
              else, so "first" means nothing there. */}
          {!def.hard && (
            <Pressable
              onPress={() => onImportant(!important)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: important }}
              style={({ pressed }) => [styles.importantRow, important && styles.menuRowOn, pressed && { opacity: 0.7 }]}
            >
              <Icon name="star" size="md" color={important ? Colors.primary : Colors.text.primary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.menuText, important && styles.menuTextOn]}>Important</Text>
                <Text style={styles.importantHint}>Show these photos first, closest designs first</Text>
              </View>
              {important && <Icon name="check" size="sm" color={Colors.primary} />}
            </Pressable>
          )}
          {rows.map((o) => {
            const sel = o.value === value;
            return (
              <Pressable
                key={o.value}
                onPress={() => onPick(o.value)}
                accessibilityRole="radio"
                accessibilityState={{ selected: sel }}
                style={({ pressed }) => [styles.menuRow, sel && styles.menuRowOn, pressed && { opacity: 0.7 }]}
              >
                <Text style={[styles.menuText, sel && styles.menuTextOn]}>{o.label}</Text>
                {o.value === designValue && o.value !== ANY && (
                  <Text style={styles.menuTag}>this design</Text>
                )}
                <View style={{ flex: 1 }} />
                {sel && <Icon name="check" size="sm" color={Colors.primary} />}
              </Pressable>
            );
          })}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// No Hide button here (user, 2026-10-25): reps must not be able to pull a
// photo for everyone. An admin hides one through PATCH /gallery/{id}.
function Viewer({ ids, index, onIndex, onClose, thumbs }: {
  ids: string[]; index: number; onIndex: (i: number) => void; onClose: () => void;
  thumbs: Record<string, string>;
}) {
  const id = ids[index];
  const [urls, setUrls] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  useEffect(() => {
    // Sign and DOWNLOAD the next few each way, so stepping through shows a
    // photo already in the browser's cache instead of a black wait (user,
    // 2026-10-25). Each id is asked for once.
    const near = ids.slice(Math.max(0, index - 2), index + 4).filter((x) => !asked.current.has(x));
    if (!near.length) return;
    near.forEach((x) => asked.current.add(x));
    getGalleryUrls(near, "full")
      .then((u) => {
        Object.values(u).forEach((url) => Image.prefetch(url).catch(() => {}));
        setUrls((x) => ({ ...x, ...u }));
      })
      .catch(() => near.forEach((x) => asked.current.delete(x)));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={styles.viewer}>
      {/* The grid's thumbnail is already loaded: it shows at once, and the
          full photo lands over it. Keyed so a new photo never shows the last. */}
      {thumbs[id] && (
        <Image key={`t${id}`} source={{ uri: thumbs[id] }} style={StyleSheet.absoluteFill} resizeMode="contain" />
      )}
      {urls[id] ? (
        <Image key={`f${id}`} source={{ uri: urls[id] }} style={StyleSheet.absoluteFill} resizeMode="contain" />
      ) : (
        !thumbs[id] && <ActivityIndicator color={Colors.white} />
      )}
      <View style={styles.viewerTop}>
        <Text style={styles.viewerCount}>{index + 1} / {ids.length}</Text>
        <View style={{ flexDirection: "row", gap: Space.sm }}>
          <IconButton name="x" tone="onImage" accessibilityLabel="Close photo" onPress={onClose} />
        </View>
      </View>
      {index > 0 && (
        <View style={[styles.arrow, { left: Space.lg }]}>
          <IconButton name="chevron-left" tone="onImage" accessibilityLabel="Previous photo" onPress={() => onIndex(index - 1)} />
        </View>
      )}
      {index < ids.length - 1 && (
        <View style={[styles.arrow, { right: Space.lg }]}>
          <IconButton name="chevron-right" tone="onImage" accessibilityLabel="Next photo" onPress={() => onIndex(index + 1)} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // On the dark app bar (2026-10 redesign). It used to be a red pill, the same
  // shape as the nav pill beside it in the other brand colour, because the
  // first white version vanished on the old LIGHT header (user, 2026-10-05).
  // The bar is dark now, so white reads, and a translucent fill keeps it a
  // button rather than a second title. The count stays loud: it is the reason
  // to press it.
  headerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    backgroundColor: "rgba(255,255,255,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    height: 40,
  },
  headerBtnPressed: { backgroundColor: "rgba(255,255,255,0.20)" },
  // LEGIBILITY PASS (user, 2026-10-05: "easier to see for people that have
  // trouble seeing"). Every text on this screen is one or two steps up the
  // type scale from where it started, hint text is PRIMARY rather than the
  // grey secondary, and nothing is set below FontSize.small. Keep it that
  // way: this screen is turned toward a customer across a table.
  headerBtnText: { color: Colors.text.onPrimary, fontSize: FontSize.body, fontWeight: "600" },
  badge: {
    minWidth: 24,
    paddingHorizontal: 6,
    height: 22,
    borderRadius: Radius.sm,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: Colors.white, fontSize: FontSize.caption, fontWeight: "700" },
  sheet: { flex: 1, backgroundColor: Colors.background },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingTop: Space.xl,
    paddingBottom: Space.md,
  },
  title: { fontSize: FontSize.sectionTitle, fontWeight: "700", color: Colors.text.primary, letterSpacing: -0.4 },
  sub: { fontSize: FontSize.callout, fontWeight: "600", color: Colors.text.primary, marginTop: Space.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm, marginBottom: Space.lg },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm + 2,
    minHeight: 44,
    // Square-ish like every other control (2026-10 redesign); a full pill
    // made a dozen filters read as a row of tags rather than as menus.
    borderRadius: Radius.md,
    borderWidth: 1.5,
    // A long value wraps inside its chip: "Roof style Under existing" ran to
    // the edge of a 320-wide phone at the largest standard text (2026-12-14).
    maxWidth: "100%",
  },
  chipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  // A real outline, not the near-invisible hairline the rest of the app uses
  // for resting cards: an Any pill is still a control the rep has to find.
  chipOff: { backgroundColor: Colors.surface, borderColor: Colors.text.tertiary },
  // The CATEGORY is the bold one, the value is regular (user, 2026-10-05:
  // "the labels are more important to see"). A rep scans for which control is
  // Frame colour or Transom; the value is read once he has found it.
  chipKey: { fontSize: FontSize.callout, fontWeight: "700", color: Colors.text.primary },
  chipKeyOn: { color: Colors.text.onPrimary },
  chipText: { flexShrink: 1, fontSize: FontSize.callout, fontWeight: "500", color: Colors.text.secondary },
  chipTextOn: { color: Colors.text.onPrimary, opacity: 0.9 },
  reset: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.xs,
    paddingHorizontal: Space.md,
    minHeight: 44,
  },
  resetText: {
    fontSize: FontSize.body,
    fontWeight: "700",
    color: Colors.primary,
    textDecorationLine: "underline",
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: "rgba(16,24,40,0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: Space.lg,
  },
  menu: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    paddingVertical: Space.sm,
    ...Shadow.modal,
  },
  menuTitle: {
    fontSize: FontSize.heading,
    fontWeight: "700",
    color: Colors.text.primary,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingHorizontal: Space.lg,
    minHeight: 56,
  },
  menuRowOn: { backgroundColor: Colors.primaryTint },
  importantRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    minHeight: 56,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderWidth: 1,
    borderColor: Colors.text.tertiary,
    borderRadius: 10,
    marginBottom: Space.sm,
  },
  importantHint: { fontSize: FontSize.small, color: Colors.text.primary },
  menuText: { fontSize: FontSize.label, fontWeight: "500", color: Colors.text.primary },
  menuTextOn: { color: Colors.primary, fontWeight: "700" },
  menuTag: {
    fontSize: FontSize.small,
    fontWeight: "700",
    color: Colors.text.primary,
    backgroundColor: Colors.surfaceAlt,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    paddingHorizontal: Space.sm,
    paddingVertical: 3,
    borderRadius: Radius.sm - 2,
    overflow: "hidden",
  },
  // A message, so it is set apart as one: tinted box, primary text.
  note: {
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.primary,
    backgroundColor: Colors.primaryTint,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm + 2,
    marginBottom: Space.lg,
    overflow: "hidden",
  },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  tile: { borderRadius: Radius.md, overflow: "hidden", backgroundColor: Colors.surfaceAlt },
  tileEmpty: { backgroundColor: Colors.surfaceAlt },
  center: { paddingVertical: Space.xxxl, alignItems: "center" },
  viewer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#000",
    alignItems: "center",
    justifyContent: "center",
  },
  viewerTop: {
    position: "absolute",
    top: Space.lg,
    left: Space.lg,
    right: Space.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  // On a dark backing: a white number straight on a photo vanishes against sky.
  viewerCount: {
    color: Colors.white,
    fontSize: FontSize.label,
    fontWeight: "800",
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs + 2,
    borderRadius: Radius.sm,
    overflow: "hidden",
    userSelect: "none",
  } as any,
  arrow: { position: "absolute", top: "50%", marginTop: -22 },
});
