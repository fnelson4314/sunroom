import Money from "@/components/ui/Money";
import StatusBadge from "@/components/ui/StatusBadge";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column, StickyFooter } from "@/components/ui/Layout";
import Segmented from "@/components/ui/Segmented";
import RatioImage from "@/components/ui/RatioImage";
import ZoomPhoto from "@/components/ZoomPhoto";
import { SkeletonBlock } from "@/components/ui/Skeleton";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { useDesignSession } from "@/contexts/DesignSession";
import { FontSize, Numeric, Overline } from "@/constants/Typography";
import { DEAL_STATUSES } from "@/constants/Status";
import { createCheckpoint, getSession, updateSession } from "@/services/api";
import { router, useLocalSearchParams } from "expo-router";
import PhotosSheet from "@/components/PhotosSheet";
import { useAuth } from "@/contexts/Auth";
import { PHONE_MAX, useTextWidth } from "@/hooks/useIsPhone";
import { isLiveNow } from "@/services/livePresence";
import { notice } from "@/utils/confirm";
import { openProposalWindow, setPendingPrint } from "@/utils/printWindow";
import { useEffect, useRef, useState } from "react";
import { actualSizeIn, sizeLabel } from "@/utils/designSize";
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

export default function SessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { enterSavedSession } = useDesignSession();
  const { isAdmin, userId } = useAuth();
  const [photosOpen, setPhotosOpen] = useState(false);

  const [session, setSession] = useState<any>(null);
  const { width: screenW } = useWindowDimensions();
  const textW = useTextWidth();
  const wide = screenW >= 980;
  // Two lg buttons share a phone's footer, ~170px each: the long labels cut off.
  const phone = screenW < PHONE_MAX;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ─── Sales pipeline ───────────────────────────────────────
  // Where the deal stands, and the rep's own note about it. The note is private
  // working memory, deliberately NOT `notes` — that one prints on the customer's
  // quote PDF.
  const [dealStatus, setDealStatus] = useState<string | null>(null);
  const [dealNote, setDealNote] = useState("");
  // What the server already holds. null until the row loads, so the debounce
  // below cannot write an empty note over a real one in the gap.
  const savedNote = useRef<string | null>(null);

  const chooseDeal = (key: string) => {
    // Tapping the current one clears it — the only way back to "no status set".
    const next = dealStatus === key ? null : key;
    setDealStatus(next);
    if (id)
      updateSession(id, { deal_status: next ?? "" }).catch((e) =>
        console.warn("Could not save deal status:", e),
      );
  };

  useEffect(() => {
    if (!id || savedNote.current === null || dealNote === savedNote.current)
      return;
    const t = setTimeout(() => {
      updateSession(id, { deal_note: dealNote })
        .then(() => {
          savedNote.current = dealNote;
        })
        .catch((e) => console.warn("Could not save note:", e));
    }, 800);
    return () => clearTimeout(t);
  }, [id, dealNote]);

  useEffect(() => {
    const fetchSession = async () => {
      try {
        const data = await getSession(id);
        setSession(data);
        setDealStatus(data?.deal_status || null);
        setDealNote(data?.deal_note || "");
        savedNote.current = data?.deal_note || "";

        // Preserve this design as a checkpoint before anything can overwrite
        // it. "Edit configuration" below reaches the configurator WITHOUT
        // passing through the editor, so the editor's own seeding never runs on
        // this path and the next generation would destroy the render one last
        // time. Now is the last moment the render and the config that produced
        // it are still known to belong together — one tweak in the configurator
        // breaks that pairing with nothing to detect it by. Idempotent
        // server-side, and fire-and-forget: a session's history is never worth
        // blocking the screen that shows it.
        const hasRenders =
          !!data?.render_url ||
          (Array.isArray(data?.render_urls) && data.render_urls.length > 0);
        if (hasRenders && !(data?.checkpoints?.length > 0)) {
          createCheckpoint(id).catch((e) =>
            console.warn("Could not seed checkpoint:", e),
          );
        }
      } catch (e) {
        setError("Could not load this session.");
      } finally {
        setLoading(false);
      }
    };
    if (id) fetchSession();
  }, [id]);

  // ─── Loading ──────────────────────────────────────────────

  if (loading) {
    return (
      <View style={styles.container}>
        <Column style={styles.loadingWrap}>
          <SkeletonBlock width="100%" height={220} radius={Radius.md} />
          <SkeletonBlock width="100%" height={96} radius={Radius.md} />
          <SkeletonBlock width="100%" height={72} radius={Radius.md} />
          <Text style={styles.loadingText}>Loading session...</Text>
        </Column>
      </View>
    );
  }

  // ─── Error ────────────────────────────────────────────────

  if (error || !session) {
    return (
      <View style={styles.centered}>
        <Icon name="alert-circle" size="xl" color={Colors.status.failed} />
        <Text style={styles.errorText}>{error || "Session not found"}</Text>
        <Button
          label="Go back"
          icon="arrow-left"
          variant="secondary"
          onPress={() => router.back()}
        />
      </View>
    );
  }

  // ─── Helpers ──────────────────────────────────────────────

  const createdAt = new Date(session.created_at).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const customerPhone = (
    (session.draft_state as { customerPhone?: string } | undefined)
      ?.customerPhone || ""
  ).trim();

  // ─── Main render ─────────────────────────────────────────
  //
  // 2026-10 redesign. The page was a stack of five white cards (photos, price,
  // deal, dimensions, notes) under the name, plus four full-width buttons in
  // the footer, two of which (Back, New design) the app bar already offers. It
  // is now ONE visual (before and after side by side, as large as the screen
  // allows), and ONE panel of facts beside it on a tablet in landscape
  // or under it on anything narrower. The order inside the panel is the order
  // a rep asks in: who, how much, did we win it, what was it.

  const hasPair = !!session.render_url && !!session.house_photo_url;
  const shown = session.render_url || session.house_photo_url;
  const renderPending = session.status === "generating" || session.status === "queued";

  const openQuote = () => {
    enterSavedSession(session);
    router.push({
      pathname: "/quote",
      params: {
        sessionId: session.id,
        renderUrl: session.render_url,
      },
    });
  };

  // Reopen the full configuration in the wizard. The session row carries the
  // whole draft_state (config + before-photo/box), so hydrateFromDraft restores
  // every selection. enterSavedSession seeds the shared design session: the
  // persistent Supabase photo URL (so the photo survives a stale local file),
  // the draft row id and the existing render — without which the flow menu on
  // the configurator locks Design and Quote and strands the user there.
  const editConfig = () => {
    enterSavedSession(session);
    router.push({
      pathname: "/configure",
      params: {
        draftId: session.id,
        box_x1: "0",
        box_y1: "0",
        box_x2: "1",
        box_y2: "1",
      },
    });
  };

  // PRINT ALL (user, 2026-10-15): the quote, the house photo with its final
  // points, and every extra photo. The print window is opened HERE, inside the
  // tap, or the browser blocks it; the quote screen builds the pages and
  // prints into it (utils/printWindow).
  const printAll = () => {
    try {
      setPendingPrint(openProposalWindow());
    } catch (e: any) {
      notice(e?.message ?? "The print window was blocked.", "Could not print");
      return;
    }
    openQuote();
  };

  const watchable = isAdmin && !!session.salesperson_id && session.salesperson_id !== userId;
  const extraCount = (session.extra_photos ?? []).length;

  // Secondary tools under the picture rather than in the footer, which has
  // no room for five buttons on a phone.
  const tools = (
    <View style={styles.tools}>
      {watchable && (
        <Button
          label={isLiveNow(session.live) ? "Watch live" : "Watch"}
          icon="eye"
          variant="tinted"
          size="sm"
          onPress={() => router.push({ pathname: "/watch/[id]", params: { id: session.id } } as any)}
        />
      )}
      <Button
        label={`Photos${extraCount ? ` (${extraCount + (session.house_photo_url ? 1 : 0)})` : ""}`}
        icon="image"
        variant="secondary"
        size="sm"
        onPress={() => setPhotosOpen(true)}
      />
      {session.draft_state && (
        <Button
          label="Print all info & photos"
          icon="printer"
          variant="secondary"
          size="sm"
          onPress={printAll}
        />
      )}
    </View>
  );

  const actions = (
    // One above the other on a 320 phone or with larger text: side by side
    // they read "View …" and "Edit d…" (2026-12-11). Side by side each needs
    // about 170 pt (Apple's "View quote" is 94 of it, the padding, icon and
    // border the rest), so even a 375 phone at the default text size cut them
    // short; from 384 they fit (sweep, 2026-12-14).
    <View style={[styles.actions, wide ? styles.actionsWide : textW < 384 && styles.actionsStack]}>
      {/* Only show quote button if complete */}
      {session.status === "complete" && (
        <Button label="View quote" iconRight="arrow-right" size="lg" fill onPress={openQuote} />
      )}
      {/* Show retry if failed */}
      {session.status === "failed" && (
        <Button
          label={phone ? "Reconfigure" : "Go back to reconfigure"}
          icon="refresh-cw"
          variant="tinted"
          size="lg"
          onPress={() => router.back()}
          fill
        />
      )}
      {session.draft_state && (
        <Button
          label={phone ? "Edit design" : "Edit configuration"}
          icon="sliders"
          variant="secondary"
          size="lg"
          fill
          onPress={editConfig}
        />
      )}
    </View>
  );

  const visual = (
    <View style={styles.visual}>
      {/* Before and after SIDE BY SIDE (user, 2026-10-22: back from the
          2026-10 redesign's Before/After switch). */}
      {hasPair ? (
        <View style={styles.photoRow}>
          <View style={styles.photoCard}>
            <Text style={styles.photoLabel}>Before</Text>
            <ZoomPhoto uri={session.house_photo_url}><RatioImage uri={session.house_photo_url!} style={styles.renderImage} /></ZoomPhoto>
          </View>
          <View style={styles.photoCard}>
            <Text style={[styles.photoLabel, styles.photoLabelAfter]}>With the sunroom</Text>
            <ZoomPhoto uri={session.render_url}><RatioImage uri={session.render_url!} style={styles.renderImage} /></ZoomPhoto>
          </View>
        </View>
      ) : shown ? (
        <View style={styles.photoContainer}>
          <ZoomPhoto uri={shown}><RatioImage uri={shown} style={styles.renderImage} /></ZoomPhoto>
          {!session.render_url ? (
            <View style={styles.noRenderBanner}>
              <Text style={styles.noRenderBannerText}>
                {renderPending ? "Rendering. This updates when it finishes." : "No render yet"}
              </Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.noImagePlaceholder}>
          <Icon name="image" size="xl" color={Colors.text.tertiary} />
          <Text style={styles.noImageText}>No image available</Text>
        </View>
      )}
      {tools}
    </View>
  );

  // The ACTUAL size off the design, not the ceiled feet pricing bills
  // (user, 2026-10-20: an 8 ft 4 in room read "9 ft").
  const exact = actualSizeIn(session.draft_state);
  const widthLbl = sizeLabel(exact.width, session.width_ft);
  const depthLbl = sizeLabel(exact.depth, session.depth_ft);
  const heightLbl = sizeLabel(exact.height, session.height_ft);
  const area =
    exact.width && exact.depth
      ? String(Math.round((exact.width * exact.depth) / 144))
      : session.width_ft && session.depth_ft
        ? (session.width_ft * session.depth_ft).toFixed(0)
        : null;

  const panel = (
    <View style={[styles.panel, wide && styles.panelWide]}>
      {/* WHO, first. Opening a saved session, the very first question is
          "is this the right customer". */}
      <View style={styles.section}>
        <View style={styles.tagRow}>
          <StatusBadge status={session.status} />
          <Text style={styles.dateText}>{createdAt}</Text>
        </View>
        <Text style={styles.customerName}>
          {session.customer_name || "Unnamed Customer"}
        </Text>
        {session.customer_email ? (
          <Text style={styles.customerEmail}>{session.customer_email}</Text>
        ) : null}
        {/* The phone rides in draft_state rather than a column of its own —
            see the note on ConfigureState.customerPhone. This screen already
            loads the whole row, draft_state included. */}
        {customerPhone ? (
          <Text style={styles.customerEmail}>{customerPhone}</Text>
        ) : null}
      </View>

      {/* THE NUMBER. Above the specs: it is what the rep is looking for. */}
      {session.total_price ? (
        <View style={[styles.section, styles.sectionRule]}>
          <Text style={styles.label}>Estimated total</Text>
          <Money
            hideKey="total"
            style={styles.priceValue}
            text={`$${Number(session.total_price).toLocaleString()}`}
          />
        </View>
      ) : null}

      {/* Specs */}
      {(widthLbl || depthLbl) && (
        <View style={[styles.section, styles.sectionRule, styles.specRow]}>
          {widthLbl ? <Spec label="Width" value={widthLbl} /> : null}
          {depthLbl ? <Spec label="Depth" value={depthLbl} /> : null}
          {heightLbl ? <Spec label="Height" value={heightLbl} /> : null}
          {area ? <Spec label="Area" value={`${area} sq ft`} /> : null}
        </View>
      )}

      {/* WHERE THE DEAL STANDS. After "who" and "how much", the next question
          a rep opens a session to answer is "did we win it". Tapping the
          current one clears it. */}
      <View style={[styles.section, styles.sectionRule]}>
        <Text style={styles.label}>Deal</Text>
        <Segmented
          options={DEAL_STATUSES}
          // A phone: the four share the card's width. Sized to their words
          // they ran past it at a 320 width at the largest text size (iPad
          // Slide Over, sweep 2026-12-14).
          fill={phone}
          value={(dealStatus ?? "") as any}
          onChange={(k) => chooseDeal(k)}
          accessibilityLabel="Where the deal stands"
        />
        <TextInput
          style={styles.dealNote}
          value={dealNote}
          onChangeText={setDealNote}
          placeholder="Follow-up note (only you see this)"
          placeholderTextColor={Colors.text.tertiary}
          multiline
        />
      </View>

      {/* Notes */}
      {session.notes ? (
        <View style={[styles.section, styles.sectionRule]}>
          <Text style={styles.label}>Notes on the quote</Text>
          <Text style={styles.notesText}>{session.notes}</Text>
        </View>
      ) : null}

      {wide ? actions : null}

      {/* Reference, last and quiet. */}
      <Text style={styles.sessionId}>
        Session {session.id.slice(0, 8).toUpperCase()}
      </Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, wide && styles.scrollContentWide]}
      >
        {wide ? (
          <View style={styles.split}>
            <View style={styles.splitMain}>{visual}</View>
            {panel}
          </View>
        ) : (
          <Column style={styles.column}>
            {visual}
            {panel}
          </Column>
        )}
      </ScrollView>

      {!wide ? <StickyFooter>{actions}</StickyFooter> : null}
      <PhotosSheet
        visible={photosOpen}
        onClose={() => setPhotosOpen(false)}
        sessionId={session.id}
        mainPhoto={session.house_photo_url}
        readOnly={session.salesperson_id !== userId && isAdmin}
      />
    </View>
  );
}

function Spec({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.spec}>
      <Text style={styles.specValue}>{value}</Text>
      <Text style={styles.specLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  loadingWrap: { padding: Space.lg, gap: Space.md },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.background,
    padding: 24,
    gap: 16,
  },
  loadingText: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
  },
  errorText: {
    fontSize: FontSize.label,
    color: Colors.status.failed,
    textAlign: "center",
  },
  scroll: { flex: 1 },
  scrollContent: {
    padding: Space.lg,
    paddingBottom: Space.xxl,
  },
  scrollContentWide: { padding: Space.xl },
  column: { gap: Space.lg },
  split: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Space.xl,
    width: "100%",
    maxWidth: 1360,
    alignSelf: "center",
  },
  splitMain: { flex: 1, minWidth: 0 },

  visual: { gap: Space.md },
  // Sized by ASPECT RATIO, not a fixed height. A fixed height with "cover"
  // threw away most of the picture in a wide window (user, 2026-08-23); a
  // ratio box plus "contain" shows the whole render at any width, and
  // letterboxes rather than crops if a render comes back at a different ratio.
  renderImage: {
    width: "100%",
    borderRadius: Radius.lg,
    backgroundColor: Colors.surfaceAlt,
  },
  photoContainer: { position: "relative" },
  photoRow: { flexDirection: "row", gap: Space.md },
  photoCard: { flex: 1, gap: Space.xs },
  photoLabel: { ...Overline, color: Colors.text.tertiary },
  photoLabelAfter: { color: Colors.accent },
  noRenderBanner: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(11,26,48,0.72)",
    padding: Space.md,
    borderBottomLeftRadius: Radius.lg,
    borderBottomRightRadius: Radius.lg,
  },
  noRenderBannerText: {
    color: Colors.white,
    fontSize: FontSize.body,
    textAlign: "center",
    fontWeight: "500",
  },
  noImagePlaceholder: {
    width: "100%",
    aspectRatio: 4 / 3,
    gap: Space.sm,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.border,
  },
  noImageText: {
    fontSize: FontSize.callout,
    color: Colors.text.tertiary,
  },

  // ONE panel, sections split by hairlines: not a card per fact.
  panel: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    paddingHorizontal: Space.lg,
    paddingBottom: Space.md,
  },
  panelWide: { width: 380, flexShrink: 0 },
  section: { paddingVertical: Space.lg, gap: Space.sm },
  sectionRule: {
    borderTopWidth: Hairline.base,
    borderTopColor: Colors.border,
  },
  tagRow: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  customerName: {
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.3,
  },
  customerEmail: { fontSize: FontSize.callout, color: Colors.text.secondary },
  dateText: { fontSize: FontSize.small, color: Colors.text.tertiary },
  label: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  priceValue: {
    ...Numeric,
    fontSize: FontSize.largeTitle,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.5,
  },
  // Wraps: four specs at the largest text size are wider than a 320 card
  // ("192 sq ft" ran off it in iPad Slide Over, sweep 2026-12-14).
  specRow: { flexDirection: "row", flexWrap: "wrap", columnGap: Space.lg, rowGap: Space.sm },
  spec: { gap: 2 },
  specValue: {
    ...Numeric,
    fontSize: FontSize.label,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  specLabel: { fontSize: FontSize.small, color: Colors.text.tertiary },
  dealNote: {
    marginTop: Space.xs,
    minHeight: 72,
    borderRadius: Radius.sm,
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
    padding: Space.md,
    fontSize: FontSize.callout,
    color: Colors.text.primary,
    textAlignVertical: "top",
    outlineStyle: "none" as any,
  },
  notesText: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
    lineHeight: 24,
  },
  actions: { flexDirection: "row", gap: Space.sm },
  actionsStack: { flexDirection: "column" },
  tools: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm, marginTop: Space.sm },
  actionsWide: { flexDirection: "column", paddingTop: Space.sm, paddingBottom: Space.md },
  sessionId: {
    ...Numeric,
    fontSize: FontSize.tiny,
    color: Colors.text.tertiary,
    paddingTop: Space.sm,
  },
});
