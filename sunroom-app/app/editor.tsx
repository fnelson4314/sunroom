import CheckpointStrip from "@/components/CheckpointStrip";
import FlowNav from "@/components/FlowNav";
import Button, { IconButton } from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column } from "@/components/ui/Layout";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import {
  FontSize,
  LineHeight,
  Numeric,
  leading,
} from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import { getRefineStatus, refineRender } from "@/services/api";
import { confirmLeave } from "@/utils/confirm";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  PanResponder,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

export default function EditorScreen() {
  const {
    sessionId,
    renderUrl,
    renderUrls,
    draftId,
    box_x1,
    box_y1,
    box_x2,
    box_y2,
    totalPrice,
    priceBreakdown,
  } = useLocalSearchParams<{
    sessionId: string;
    renderUrl: string;
    renderUrls: string;
    draftId: string;
    box_x1: string;
    box_y1: string;
    box_x2: string;
    box_y2: string;
    totalPrice: string;
    priceBreakdown: string;
  }>();

  const navigation = useNavigation();
  const { reachStep, setDraftId, setLastRender, lastRender, photoUri } =
    useDesignSession();

  useLayoutEffect(() => {
    navigation.setOptions({ headerTitle: () => <FlowNav current={3} /> });
  }, [navigation]);

  // The set of renders to choose from. Prefer the variations array; fall back to
  // the single render_url so older flows keep working.
  const initialUrls = useMemo<string[]>(() => {
    let list: string[] = [];
    try {
      const parsed = JSON.parse(renderUrls || "[]");
      if (Array.isArray(parsed)) list = parsed.filter(Boolean);
    } catch {
      // ignore — fall through to single
    }
    if (list.length === 0 && renderUrl) list = [renderUrl];
    return list;
  }, [renderUrls, renderUrl]);

  // Held in state, not derived: a change request APPENDS a new version, and the
  // gallery has to show it without leaving the screen.
  const [urls, setUrls] = useState<string[]>(initialUrls);
  // Set once a checkpoint switch has replaced the live config — see
  // handleGoToQuote, which must then stop forwarding the price it arrived with.
  const [restored, setRestored] = useState(false);

  // Mark Design reached and keep the shared session pointed at this render so the
  // back-nav menu can return here / go to Quote. Don't clobber a real render key
  // set by the generator (only fill in when the context has nothing yet).
  // The session row IS the draft row: generate.tsx updates the draft in place,
  // or — the normal path now that previewing no longer creates one — INSERTS a
  // row whose id arrives here only as sessionId. Without the fallback, Tweak
  // opened the configurator with draftId "" and a later Save draft minted a
  // SECOND row beside the completed session.
  const rowId = draftId || sessionId || "";

  useEffect(() => {
    // Design is FLOW_STEPS index 3, not 2. Reaching only 2 (Generate) left the
    // jump menu's Design step locked, so Tweak was a one-way trip off the
    // render.
    reachStep(3);
    if (rowId) setDraftId(rowId);
    if (!lastRender && sessionId && urls.length > 0) {
      setLastRender({ key: "", sessionId, renderUrls: urls });
    }
  }, []);

  const isGallery = urls.length > 1;

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const [containerWidth, setContainerWidth] = useState(0);

  // ─── Before / after ───────────────────────────────────────────────────────
  // Drag a divider between the customer's own photo and the render. This is the
  // moment the whole app exists for, and it only works if the two line up: they
  // do, because a render comes back at the source photo's aspect ratio and both
  // sit in the same box under resizeMode="contain".
  const [compare, setCompare] = useState(false);
  const [dividerX, setDividerX] = useState(0);
  const widthRef = useRef(0);
  // Reads the live width off the ref, so the responder below - created once -
  // never freezes the first (zero) layout.
  const clampX = (x: number) => Math.max(0, Math.min(x, widthRef.current || 0));
  const comparePan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => setDividerX(clampX(e.nativeEvent.locationX)),
      onPanResponderMove: (e) => setDividerX(clampX(e.nativeEvent.locationX)),
    }),
  ).current;
  const scrollRef = useRef<ScrollView>(null);
  // A page we owe the pager a jump to, once that page actually exists. When a
  // refine lands we append a URL and select it in the same tick, but the new
  // page has not been laid out yet, so scrolling right here would target a page
  // that is not there. The effect below does it after the commit.
  const pendingScrollRef = useRef<number | null>(null);

  const selectedUrl = urls[selectedIndex] ?? renderUrl ?? null;
  // The customer's own photo, for the before/after slider below.
  const beforeUri = photoUri || "";

  // ─── Follow-up change request ─────────────────────────────────────────────
  // The salesperson describes a small change in their own words and the current
  // render is edited in place ("make the kneewall match the house"). Feeding the
  // RENDER back in — rather than re-generating from the composite — keeps
  // everything already correct and moves only what was asked.
  const [changeText, setChangeText] = useState("");
  const [refining, setRefining] = useState(false);
  // Shown INLINE, not via Alert.alert — react-native-web ignores it (see
  // utils/confirm.ts), so a failed request looked like nothing happening at all.
  const [changeError, setChangeError] = useState<string | null>(null);

  // Poll handle so leaving the screen mid-change doesn't leave a timer running.
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
  }, []);

  const requestChange = async () => {
    const text = changeText.trim();
    if (!text || refining || !sessionId || !selectedUrl) return;
    setRefining(true);
    setChangeError(null);
    try {
      // Queue it, then poll — the edit is a full image-model call (~2 min) and a
      // held-open request that long is lost to a phone locking or a tab sleeping.
      await refineRender({
        session_id: sessionId,
        request: text,
        // Chain from whichever version is on screen, so changes stack.
        source_render_url: selectedUrl,
      });
      setChangeText("");

      const before = urls.length;
      const started = Date.now();
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try {
          const st = await getRefineStatus(sessionId);
          const done =
            st.refine_status === "complete" ||
            (st.render_urls?.length ?? 0) > before;
          if (done) {
            if (pollRef.current) clearInterval(pollRef.current);
            const next = st.render_urls?.length ? st.render_urls : urls;
            setUrls(next);
            setSelectedIndex(next.length - 1);
            // Without this the counter and dots moved to the new version while
            // the pager stayed on page 0, so the OLD render sat on screen until
            // you tapped a thumbnail (which does scroll). User report 2026-08-23.
            pendingScrollRef.current = next.length - 1;
            setLastRender({ key: "", sessionId, renderUrls: next });
            setRefining(false);
          } else if (st.refine_status === "failed") {
            if (pollRef.current) clearInterval(pollRef.current);
            setChangeError(st.error || "Could not apply that change");
            setRefining(false);
          } else if (Date.now() - started > 6 * 60 * 1000) {
            // Safety valve — never spin forever.
            if (pollRef.current) clearInterval(pollRef.current);
            setChangeError(
              "This is taking unusually long. Reopen the design shortly to see if it applied.",
            );
            setRefining(false);
          }
        } catch {
          // A dropped poll is not a failure — the job keeps running.
        }
      }, 4000);
    } catch (e: any) {
      setChangeError(
        e?.response?.data?.detail ?? e?.message ?? "Could not start that change",
      );
      setRefining(false);
    }
  };

  // Perform a deferred jump once the new page is in the tree and we know how
  // wide a page is. Not animated: sliding across several versions to reach the
  // newest one reads as a glitch, not as motion.
  useEffect(() => {
    const target = pendingScrollRef.current;
    if (target == null || containerWidth <= 0 || target >= urls.length) return;
    pendingScrollRef.current = null;
    scrollRef.current?.scrollTo({ x: target * containerWidth, animated: false });
  }, [urls, containerWidth]);

  const markFailed = (i: number) =>
    setFailed((prev) => (prev[i] ? prev : { ...prev, [i]: true }));

  const selectIndex = (i: number) => {
    setSelectedIndex(i);
    if (containerWidth > 0) {
      scrollRef.current?.scrollTo({ x: i * containerWidth, animated: true });
    }
  };

  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (containerWidth <= 0) return;
    const idx = Math.round(e.nativeEvent.contentOffset.x / containerWidth);
    if (idx !== selectedIndex) setSelectedIndex(idx);
  };

  const handleShare = async () => {
    try {
      await Share.share({
        message: `Check out this sunroom design! View it here: ${selectedUrl}`,
        url: selectedUrl ?? undefined,
      });
    } catch (e) {
      // Share sheet dismissed or failed — no alert needed
    }
  };

  const handleGoToQuote = () => {
    router.push({
      pathname: "/quote",
      params: {
        sessionId,
        renderUrl: selectedUrl ?? "",
        // Dropped once a checkpoint has been restored: these params are the
        // price of whichever design we ARRIVED with, and forwarding them would
        // put V2's total on V1's picture. Empty makes the quote rebuild both
        // the total and the line items from the row's now-restored config.
        totalPrice: restored ? "" : totalPrice,
        priceBreakdown: restored ? "" : priceBreakdown,
      },
    });
  };

  const handleReconfigure = () => {
    router.replace({
      pathname: "/configure",
      params: {
        box_x1: box_x1 ?? "0",
        box_y1: box_y1 ?? "0",
        box_x2: box_x2 ?? "1",
        box_y2: box_y2 ?? "1",
        draftId: rowId,
      },
    });
  };

  const handleNewDesign = () => {
    confirmLeave(
      "Start a new design? This design is saved in your sessions, so you can reopen it from the home screen anytime.",
      () => router.dismissAll(),
      { title: "Start a new design?", confirmText: "New Design" },
    );
  };

  // A single render filling the available area, with graceful fallback.
  const renderImageAt = (i: number, width?: number) => {
    const url = urls[i];
    if (url && !failed[i]) {
      return (
        <Image
          source={{ uri: url }}
          style={width != null ? { width, height: "100%" } : styles.renderImage}
          resizeMode="contain"
          onError={() => markFailed(i)}
        />
      );
    }
    return (
      <View style={[styles.imageFallback, width != null ? { width } : null]}>
        {photoUri ? (
          <Image
            source={{ uri: photoUri }}
            style={styles.renderImage}
            resizeMode="contain"
          />
        ) : (
          <Text style={styles.fallbackText}>Render not available</Text>
        )}
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>
            This render could not be loaded.
          </Text>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View
        style={styles.imageContainer}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          setContainerWidth(w);
          widthRef.current = w;
          if (dividerX === 0) setDividerX(w / 2);
        }}
      >
        {compare && beforeUri && selectedUrl ? (
          <View style={styles.compareWrap} {...comparePan.panHandlers}>
            <Image
              source={{ uri: beforeUri }}
              style={styles.renderImage}
              resizeMode="contain"
            />
            {/* The render, revealed from the left edge to the divider. Its own
                width is the FULL container width so it stays aligned with the
                photo underneath instead of squashing into the visible slice. */}
            <View style={[styles.compareTop, { width: dividerX }]}>
              <Image
                source={{ uri: selectedUrl }}
                style={{ width: containerWidth || undefined, height: "100%" }}
                resizeMode="contain"
              />
            </View>
            <View style={[styles.compareDivider, { left: dividerX - 1 }]} />
            <View
              style={[styles.compareHandle, { left: dividerX - 18 }]}
              pointerEvents="none"
            >
              <Icon name="move" size="sm" color={Colors.text.primary} />
            </View>
            <View style={[styles.compareTag, styles.compareTagLeft]}>
              <Text style={styles.compareTagText}>After</Text>
            </View>
            <View style={[styles.compareTag, styles.compareTagRight]}>
              <Text style={styles.compareTagText}>Before</Text>
            </View>
          </View>
        ) : isGallery ? (
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onMomentumEnd}
            style={styles.swiper}
          >
            {urls.map((_, i) => (
              <View
                key={i}
                style={{ width: containerWidth || undefined, height: "100%" }}
              >
                {renderImageAt(i, containerWidth || undefined)}
              </View>
            ))}
          </ScrollView>
        ) : (
          renderImageAt(0)
        )}

        <IconButton
          name="arrow-left"
          tone="onImage"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={styles.backButton}
        />

        {/* Hidden while comparing: the tags say which half is which, and the
            badge sits exactly where the "Before" one goes. */}
        {!compare && (
          <View style={styles.renderBadge}>
            <Icon name="zap" size="xs" color={Colors.white} />
            <Text style={styles.renderBadgeText}>AI generated</Text>
          </View>
        )}

        {/* LABELLED, not an icon in a corner: this is the move a rep makes in
            front of a customer, and it was not findable as a bare glyph among
            the other overlay controls. */}
        {beforeUri && selectedUrl ? (
          <View style={styles.compareToggle}>
            <Button
              label={compare ? "Hide compare" : "Before / After"}
              icon={compare ? "x" : "columns"}
              variant={compare ? "primary" : "secondary"}
              size="sm"
              onDark
              onPress={() => setCompare((v) => !v)}
            />
          </View>
        ) : null}

        {isGallery && !compare && (
          <>
            <View style={styles.counter}>
              <Text style={styles.counterText}>
                {selectedIndex + 1} of {urls.length}
              </Text>
            </View>
            <View style={styles.dots}>
              {urls.map((_, i) => (
                <View
                  key={i}
                  style={[styles.dot, i === selectedIndex && styles.dotActive]}
                />
              ))}
            </View>
          </>
        )}
      </View>

      {/* Restore points across CONFIGS. The filmstrip below is the other axis —
          variations and text edits WITHIN one config. Hidden until there are two
          designs to switch between. */}
      <CheckpointStrip
        sessionId={sessionId}
        onActivated={(next, renderKey) => {
          setUrls(next);
          setSelectedIndex(0);
          setFailed({});
          pendingScrollRef.current = 0;
          setRestored(true);
          if (sessionId && next.length > 0) {
            // Keyed with the restored design's own fingerprint, so pressing
            // Generate on it unchanged reuses this render instead of paying
            // for the same picture a second time.
            setLastRender({ key: renderKey, sessionId, renderUrls: next });
          }
        }}
      />

      {isGallery && (
        <View style={styles.filmstrip}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filmstripContent}
          >
            {urls.map((url, i) => (
              <Pressable
                key={i}
                onPress={() => selectIndex(i)}
                style={[
                  styles.thumb,
                  i === selectedIndex && styles.thumbSelected,
                ]}
              >
                {url && !failed[i] ? (
                  <Image
                    source={{ uri: url }}
                    style={styles.thumbImage}
                    resizeMode="cover"
                    onError={() => markFailed(i)}
                  />
                ) : (
                  <View style={styles.thumbFallback}>
                    <Icon name="image" size="md" color={Colors.text.tertiary} />
                  </View>
                )}
                <View style={styles.thumbIndexBadge}>
                  <Text style={styles.thumbIndexText}>{i + 1}</Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      <View style={styles.panel}>
        <Column style={styles.panelInner}>
        <Text style={styles.panelTitle}>Your sunroom design</Text>
        <Text style={styles.panelSubtitle}>
          {isGallery
            ? "Swipe or tap a thumbnail to compare the AI variations. The one you're viewing is used for the quote and share."
            : "Review the design below. You can tweak the configuration, generate a quote, or share with the customer."}
        </Text>

        {/* Follow-up change request, edits the render on screen in place. */}
        <View style={styles.changeBox}>
          <View style={styles.changeHead}>
            <Icon name="edit-2" size="sm" color={Colors.primary} />
            <Text style={styles.changeLabel}>Request a change</Text>
          </View>
          <Text style={styles.changeHint}>
            Best for lighting, surroundings and small touch-ups. For materials,
            colours or layout use Tweak below: regenerating from the
            configuration is cleaner than editing the image.
          </Text>
          <View style={styles.changeRow}>
            <TextInput
              style={styles.changeInput}
              value={changeText}
              onChangeText={setChangeText}
              placeholder="e.g. make the kneewall siding match the house"
              placeholderTextColor={Colors.text.tertiary}
              editable={!refining}
              maxLength={300}
              multiline
            />
            <Button
              label="Apply"
              onPress={requestChange}
              disabled={!changeText.trim()}
              loading={refining}
              style={styles.changeButton}
            />
          </View>
          {refining && (
            <Text style={styles.changeHint}>
              Applying your change. This can take a minute or two.
            </Text>
          )}
          {!!changeError && (
            <Text style={styles.changeError}>{changeError}</Text>
          )}
        </View>

        <View style={styles.primaryActions}>
          <Button
            label="Generate quote"
            iconRight="arrow-right"
            size="lg"
            onPress={handleGoToQuote}
            fill
          />
        </View>

        <View style={styles.secondaryActions}>
          <Button label="Share" icon="share-2" variant="secondary" onPress={handleShare} fill />
          <Button label="Tweak" icon="sliders" variant="secondary" onPress={handleReconfigure} fill />
          <Button label="New" icon="plus" variant="secondary" onPress={handleNewDesign} fill />
        </View>

        <View style={styles.disclaimerRow}>
          <Icon name="info" size="xs" color={Colors.text.tertiary} />
          <Text style={styles.disclaimer}>
            AI renders are approximate visualizations. Final product may vary
            slightly in color and material appearance.
          </Text>
        </View>
        </Column>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Dark surround so the render reads as a photograph on a mount, not a form
  // field. This screen and the generate screen share the one dark treatment in
  // the app, and for the same reason: the customer's image is the content.
  container: { flex: 1, backgroundColor: "#0B1220" },
  imageContainer: { flex: 1, position: "relative" },
  swiper: { flex: 1 },
  renderImage: { width: "100%", height: "100%" },
  imageFallback: {
    flex: 1,
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  fallbackText: {
    color: "rgba(255,255,255,0.6)",
    fontSize: FontSize.callout,
    textAlign: "center",
    marginTop: 40,
  },
  errorBanner: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(225,37,27,0.85)",
    padding: Space.md,
  },
  errorBannerText: {
    color: Colors.white,
    fontSize: FontSize.small,
    fontWeight: "600",
    textAlign: "center",
  },
  backButton: { position: "absolute", top: Space.lg, left: Space.lg },
  compareWrap: { flex: 1, position: "relative", overflow: "hidden" },
  compareTop: { position: "absolute", left: 0, top: 0, bottom: 0, overflow: "hidden" },
  compareDivider: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: Colors.white,
  },
  compareHandle: {
    position: "absolute",
    top: "50%",
    marginTop: -18,
    width: 36,
    height: 36,
    borderRadius: Radius.pill,
    backgroundColor: Colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  compareToggle: { position: "absolute", bottom: Space.lg, left: Space.lg },
  compareTag: {
    position: "absolute",
    top: Space.lg,
    backgroundColor: "rgba(11,18,32,0.6)",
    paddingHorizontal: Space.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  // Clear of the back button, which owns the top-left corner.
  compareTagLeft: { left: Space.lg + 48 },
  compareTagRight: { right: Space.lg },
  compareTagText: {
    fontSize: FontSize.tiny,
    fontWeight: "700",
    color: Colors.white,
  },
  renderBadge: {
    position: "absolute",
    top: Space.lg,
    right: Space.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(10,74,159,0.9)",
    paddingHorizontal: Space.md,
    paddingVertical: 7,
    borderRadius: Radius.pill,
  },
  renderBadgeText: {
    color: Colors.white,
    fontSize: FontSize.caption,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  counter: {
    position: "absolute",
    bottom: Space.lg,
    right: Space.lg,
    backgroundColor: "rgba(11,18,32,0.6)",
    paddingHorizontal: Space.md,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  counterText: {
    ...Numeric,
    color: Colors.white,
    fontSize: FontSize.caption,
    fontWeight: "700",
  },
  dots: {
    position: "absolute",
    bottom: Space.xl,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: Radius.pill,
    backgroundColor: "rgba(255,255,255,0.4)",
  },
  dotActive: {
    backgroundColor: Colors.white,
    width: 22,
    height: 7,
    borderRadius: Radius.pill,
  },
  filmstrip: {
    backgroundColor: "#070D18",
    borderTopWidth: Hairline.thin,
    borderTopColor: "rgba(255,255,255,0.1)",
  },
  filmstripContent: { padding: Space.md, gap: Space.md },
  thumb: {
    width: 76,
    height: 76,
    borderRadius: Radius.sm,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  thumbSelected: { borderColor: Colors.primary },
  thumbImage: { width: "100%", height: "100%" },
  thumbFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  thumbIndexBadge: {
    position: "absolute",
    top: 4,
    left: 4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: Radius.pill,
    backgroundColor: "rgba(11,18,32,0.7)",
    alignItems: "center",
    justifyContent: "center",
  },
  thumbIndexText: {
    ...Numeric,
    color: Colors.white,
    fontSize: FontSize.tiny,
    fontWeight: "700",
  },
  panel: {
    backgroundColor: Colors.surface,
    paddingHorizontal: Space.lg,
    paddingTop: Space.xl,
    paddingBottom: Space.xxl + Space.sm,
    borderTopWidth: Hairline.thin,
    borderTopColor: Colors.border,
  },
  panelInner: { gap: Space.md },
  panelTitle: {
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  panelSubtitle: {
    fontSize: FontSize.small,
    color: Colors.text.secondary,
    lineHeight: leading(FontSize.small, LineHeight.body),
    marginTop: -Space.sm,
  },
  changeBox: {
    marginTop: Space.xs,
    marginBottom: Space.sm,
    padding: Space.lg,
    borderRadius: Radius.md,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
    gap: Space.sm,
  },
  changeHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  changeLabel: {
    fontSize: FontSize.callout,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  changeHint: {
    fontSize: FontSize.small,
    color: Colors.text.secondary,
    lineHeight: leading(FontSize.small, LineHeight.body),
  },
  changeRow: { flexDirection: "row", gap: Space.sm, alignItems: "flex-start" },
  changeInput: {
    flex: 1,
    minHeight: 48,
    maxHeight: 96,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderRadius: Radius.sm,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    color: Colors.text.primary,
    fontSize: FontSize.callout,
  },
  changeButton: { minWidth: 96 },
  buttonDisabled: { opacity: 0.4 },
  changeError: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.status.failed,
  },
  primaryActions: { marginTop: Space.xs },
  secondaryActions: { flexDirection: "row", gap: Space.sm },
  disclaimerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "center",
    gap: 6,
    marginTop: Space.sm,
    paddingHorizontal: Space.sm,
  },
  disclaimer: {
    flexShrink: 1,
    fontSize: FontSize.tiny,
    color: Colors.text.tertiary,
    lineHeight: leading(FontSize.tiny, LineHeight.body),
  },
});
