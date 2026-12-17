import DesignPresentation from "@/components/DesignPresentation";
import CheckpointStrip from "@/components/CheckpointStrip";
import FlowNav from "@/components/FlowNav";
import Button, { IconButton } from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import ZoomPhoto from "@/components/ZoomPhoto";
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
import { getRefineStatus, getSession, refineRender, updateSession } from "@/services/api";
import { useWatch } from "@/services/watchMode";
import { confirmLeave } from "@/utils/confirm";
import { goHome } from "@/utils/goHome";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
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
  const { reachStep, setDraftId, setLastRender, lastRender, photoUri, draftState, enterSavedSession, setPhotoUri, setCapture } =
    useDesignSession();
  // Landscape iPad and up: the picture keeps the whole height and the actions
  // sit in a column beside it, instead of a panel eating the bottom half.
  const { width: screenW, height: screenH } = useWindowDimensions();
  // Picture beside the panel only on a wide screen held sideways: an iPad Pro
  // 13" in portrait is 1032 wide, and side by side there squeezed the render
  // into a tall dark column.
  const wide = screenW >= 1000 && screenW > screenH;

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

  // Seeded from the render the ROW says is current, not from 0. A version can
  // hold several renders (the variations of one generation, plus every
  // touch-up), so reopening a design used to show the first one while the home
  // card, the quote and the customer's page all showed the picked one.
  const [selectedIndex, setSelectedIndex] = useState(() => {
    const at = urls.indexOf(renderUrl ?? "");
    return at >= 0 ? at : 0;
  });
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const [containerWidth, setContainerWidth] = useState(0);

  const [presenting, setPresenting] = useState(false);
  const [showChange, setShowChange] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  // A page we owe the pager a jump to, once that page actually exists. When a
  // refine lands we append a URL and select it in the same tick, but the new
  // page has not been laid out yet, so scrolling right here would target a page
  // that is not there. The effect below does it after the commit.
  const pendingScrollRef = useRef<number | null>(null);

  const selectedUrl = urls[selectedIndex] ?? renderUrl ?? null;
  // The customer's own photo, for the before/after slider below.
  //
  // Falls back to the ROW when the session context has none. photoUri is only
  // populated on the way through the flow, so a reload or a deep link onto this
  // screen left it empty — and Present then silently dropped the before/after
  // comparison and showed the render alone, with nothing to say the comparison
  // exists. That comparison is the whole point of Present. quote.tsx has always
  // fallen back this way (`photoUri || session?.house_photo_url`); this screen
  // never did.
  const [rowPhoto, setRowPhoto] = useState("");
  useEffect(() => {
    // Also when the design's config is missing (a refresh straight onto this
    // screen), so the Examples filter knows the design (user, 2026-10-25).
    if ((photoUri && draftState) || !sessionId) return;
    let cancelled = false;
    getSession(sessionId)
      .then((s) => {
        if (cancelled || !s) return;
        if (s.house_photo_url) setRowPhoto(s.house_photo_url);
        if (!draftState) enterSavedSession(s);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [photoUri, sessionId, !!draftState]);
  const beforeUri = photoUri || rowPhoto;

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
            // The refine already made its output the row's live render, so this
            // is recording what the server did, not asking it to do it again.
            savedPickRef.current = next[next.length - 1] ?? savedPickRef.current;
            wantPickRef.current = savedPickRef.current;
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

  // ─── The picked render is a FACT, not a navigation parameter ──────────────
  // The gallery hint says the render you are viewing is the one used for the
  // quote and the share link. It was only ever passed to /quote as a param, so
  // the home card, session detail, the PDF and the customer's public page all
  // kept showing whichever render the pipeline wrote last. A touch-up made on
  // 2e71aae7 was live on the row and the home screen still showed the original
  // it replaced.
  //
  // Serialized rather than fired per swipe: while one write is in flight the
  // newest pick queues, and intermediate ones are skipped, so a swipe through
  // four variations is one or two writes and a slow response can never land an
  // older pick after a newer one. Failure is warned, never blocking -- a rep
  // mid-appointment must not be stopped by a thumbnail write.
  const wantPickRef = useRef<string | null>(null);
  const savedPickRef = useRef<string | null>(renderUrl ?? null);
  const savingPickRef = useRef(false);
  const persistPick = useCallback(async () => {
    if (savingPickRef.current || !sessionId) return;
    savingPickRef.current = true;
    try {
      while (wantPickRef.current && wantPickRef.current !== savedPickRef.current) {
        const url = wantPickRef.current;
        await updateSession(sessionId, { render_url: url });
        savedPickRef.current = url;
      }
    } catch (e) {
      console.warn("Could not save which render is selected:", e);
    } finally {
      savingPickRef.current = false;
    }
  }, [sessionId]);
  const pickRender = (url: string | null) => {
    if (!url) return;
    wantPickRef.current = url;
    void persistPick();
  };

  // ─── A watching manager sees the rep's LATEST renders ─────────────────────
  // This screen takes its renders from the link it was opened with, which on
  // a manager's device is whatever the rep had when the watch began. The
  // watch poll carries the live row, so follow it: a new generation or a
  // touch-up by the rep shows here, not only on Home and the quote (user,
  // 2026-10-29). Keyed on the row's render list, which also reloads the
  // saved-versions strip below.
  const watch = useWatch();
  const watchRow = watch && watch.id === rowId ? watch.row : null;
  const watchKey = watchRow
    ? JSON.stringify([watchRow.render_urls ?? [], watchRow.render_url ?? ""])
    : "";
  useEffect(() => {
    if (!watchRow) return;
    const next = (watchRow.render_urls ?? []).filter(Boolean);
    if (next.length === 0 && watchRow.render_url) next.push(watchRow.render_url);
    if (next.length === 0) return;
    const live = watchRow.render_url ?? "";
    if (JSON.stringify(next) === JSON.stringify(urls) && urls[selectedIndex] === live) return;
    const at = next.indexOf(live);
    const idx = at >= 0 ? at : next.length - 1;
    setUrls(next);
    setSelectedIndex(idx);
    // The rep's pick, already on the row: nothing to write back.
    savedPickRef.current = next[idx] ?? null;
    wantPickRef.current = savedPickRef.current;
    setFailed({});
    pendingScrollRef.current = idx;
    if (sessionId) setLastRender({ key: "", sessionId, renderUrls: next });
  }, [watchKey]);

  // Opened without a render named (the flow menu's Design step): open on the
  // one the ROW says is current. Index 0 is the oldest, and Generate quote
  // from there carried it into the quote and proposal (QA 2026-10-29,
  // finding 11).
  useEffect(() => {
    if (renderUrl || !sessionId) return;
    let cancelled = false;
    getSession(sessionId)
      .then((s) => {
        if (cancelled || !s?.render_url || wantPickRef.current) return;
        const at = urls.indexOf(s.render_url);
        if (at < 0) return;
        setSelectedIndex(at);
        savedPickRef.current = s.render_url;
        pendingScrollRef.current = at;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const markFailed = (i: number) =>
    setFailed((prev) => (prev[i] ? prev : { ...prev, [i]: true }));

  const selectIndex = (i: number) => {
    setSelectedIndex(i);
    pickRender(urls[i] ?? null);
    if (containerWidth > 0) {
      scrollRef.current?.scrollTo({ x: i * containerWidth, animated: true });
    }
  };

  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (containerWidth <= 0) return;
    const idx = Math.round(e.nativeEvent.contentOffset.x / containerWidth);
    if (idx !== selectedIndex) {
      setSelectedIndex(idx);
      pickRender(urls[idx] ?? null);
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
      goHome,
      { title: "Start a new design?", confirmText: "New Design" },
    );
  };

  // A single render filling the available area, with graceful fallback.
  const renderImageAt = (i: number, width?: number) => {
    const url = urls[i];
    if (url && !failed[i]) {
      return (
        <ZoomPhoto uri={url} style={width != null ? { width, height: "100%" } : styles.renderImage}>
          <Image
            source={{ uri: url }}
            style={{ width: "100%", height: "100%" }}
            resizeMode="contain"
            onError={() => markFailed(i)}
          />
        </ZoomPhoto>
      );
    }
    return (
      <View style={[styles.imageFallback, width != null ? { width } : null]}>
        {beforeUri ? (
          <Image
            source={{ uri: beforeUri }}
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
    <View style={[styles.container, wide && styles.containerWide]}>
      {presenting && <DesignPresentation renderUrls={urls} initialIndex={selectedIndex} beforeUri={beforeUri} onClose={() => setPresenting(false)} />}
      <View style={styles.stage}>
      <View
        style={styles.imageContainer}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          setContainerWidth(w);
        }}
      >
        {isGallery ? (
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onMomentumEnd}
            onContentSizeChange={() => {
              // Keep the selected page aligned when the gallery width changes.
              scrollRef.current?.scrollTo({ x: selectedIndex * containerWidth, animated: false });
            }}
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

        {/* Said plainly, once: the customer is looking at a visualization. */}
        <View style={styles.renderBadge}>
          <Text style={styles.renderBadgeText}>AI visualization</Text>
        </View>

        {isGallery && (
          <>
            <View style={styles.counter}>
              <Text style={styles.counterText}>
                {selectedIndex + 1} of {urls.length}
              </Text>
            </View>
          </>
        )}
      </View>

      {/* Restore points across CONFIGS. The filmstrip below is the other axis —
          variations and text edits WITHIN one config. Hidden until there are two
          designs to switch between. */}
      <CheckpointStrip
        sessionId={sessionId}
        reloadKey={watchKey}
        onActivated={(next, renderKey, activeUrl, photo) => {
          // The restored version's own photo and points (QA 2026-10-29,
          // finding 13): the session still held the newer ones, so Present's
          // "before" and the camera showed the photo V2 was drawn on.
          if (photo && photo !== photoUri) {
            setPhotoUri(photo);
            setCapture(null);
          }
          setUrls(next);
          // Open on the render the restored version actually has live, not on
          // its first: the two differ as soon as that version carries a
          // touch-up or a picked variation, and the row, the quote and the
          // customer's page all follow the live one.
          const at = activeUrl ? next.indexOf(activeUrl) : -1;
          const idx = at >= 0 ? at : 0;
          setSelectedIndex(idx);
          savedPickRef.current = next[idx] ?? null;
          wantPickRef.current = savedPickRef.current;
          setFailed({});
          pendingScrollRef.current = idx;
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
                accessibilityRole="button"
                accessibilityLabel={`Select design image ${i + 1}`}
                accessibilityState={{ selected: i === selectedIndex }}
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
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
      </View>

      <ScrollView
        style={[styles.panelScroll, wide && styles.panelScrollWide]}
        contentContainerStyle={[styles.panel, wide && styles.panelWide]}
        keyboardShouldPersistTaps="handled"
      >
        <Column style={styles.panelInner}>
        <View style={styles.presentationHeading}>
          <Text style={styles.panelTitle}>Your design</Text>
          <Button label="Present" icon="maximize" variant="secondary" onPress={() => setPresenting(true)} disabled={!selectedUrl} />
        </View>
        <Text style={styles.panelSubtitle}>
          {isGallery
            ? "Swipe or tap a thumbnail to compare the AI variations. The one you're viewing is used for the quote."
            : "Review the design above. You can tweak the configuration, or generate a quote."}
        </Text>

        <Button
          label={showChange ? "Hide image touch-ups" : "Image touch-ups"}
          icon="edit-2"
          variant="ghost"
          onPress={() => setShowChange((value) => !value)}
        />
        {/* Closing the section preserves the draft text and any running request. */}
        {(showChange || refining || !!changeError) && <View style={styles.changeBox}>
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
              placeholder="e.g. brighten the sky"
              accessibilityLabel="Describe an image touch-up"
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
        </View>}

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
          <Button label="Tweak" icon="sliders" variant="secondary" onPress={handleReconfigure} fill />
          <Button label="New" icon="plus" variant="ghost" onPress={handleNewDesign} fill />
        </View>

        <View style={styles.disclaimerRow}>
          <Icon name="info" size="xs" color={Colors.text.tertiary} />
          <Text style={styles.disclaimer}>
            AI renders are approximate visualizations. Final product may vary
            slightly in color and material appearance.
          </Text>
        </View>
        </Column>
      </ScrollView>
    </View>
  );
}

// The stage: the app's one neutral near-black (Colors.stage), shared with the
// camera and the generating screen, so the render is judged against no colour.
const STAGE = Colors.stage;
const STAGE_DEEP = Colors.stageDeep;

const styles = StyleSheet.create({
  // Dark surround so the render reads as a photograph on a mount, not a form
  // field. This screen and the generate screen share the one dark treatment in
  // the app, and for the same reason: the customer's image is the content.
  container: { flex: 1, backgroundColor: STAGE },
  containerWide: { flexDirection: "row" },
  stage: { flex: 1, minWidth: 0 },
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
  renderBadge: {
    position: "absolute",
    top: Space.lg,
    right: Space.lg,
    backgroundColor: "rgba(6,14,28,0.55)",
    paddingHorizontal: Space.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  renderBadgeText: {
    color: "rgba(255,255,255,0.88)",
    fontSize: FontSize.caption,
    fontWeight: "500",
  },
  counter: {
    position: "absolute",
    bottom: Space.lg,
    right: Space.lg,
    backgroundColor: "rgba(6,14,28,0.55)",
    paddingHorizontal: Space.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  counterText: {
    ...Numeric,
    color: Colors.white,
    fontSize: FontSize.caption,
    fontWeight: "700",
  },
  filmstrip: {
    flexShrink: 0,
    backgroundColor: STAGE_DEEP,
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
  thumbSelected: { borderColor: Colors.white },
  thumbImage: { width: "100%", height: "100%" },
  thumbFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  panelScroll: { flexGrow: 0, maxHeight: "55%", backgroundColor: Colors.surface },
  panelScrollWide: { maxHeight: "100%", width: 400, flexGrow: 0 },
  panel: {
    backgroundColor: Colors.surface,
    paddingHorizontal: Space.lg,
    paddingTop: Space.xl,
    paddingBottom: Space.xxl + Space.sm,
    borderTopWidth: Hairline.thin,
    borderTopColor: Colors.border,
  },
  panelWide: { borderTopWidth: 0, paddingHorizontal: Space.xl, flexGrow: 1 },
  presentationHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: Space.md },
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
    // A web text input will not shrink below its intrinsic width without
    // this, so in the narrow sidebar it pushed Apply out of the box.
    minWidth: 0,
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
  changeButton: { minWidth: 96, flexShrink: 0 },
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
