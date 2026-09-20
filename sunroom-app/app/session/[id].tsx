import Money from "@/components/ui/Money";
import Card from "@/components/ui/Card";
import StatusBadge from "@/components/ui/StatusBadge";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column, StickyFooter } from "@/components/ui/Layout";
import { SkeletonBlock } from "@/components/ui/Skeleton";
import { Colors } from "@/constants/Colors";
import { goHome } from "@/utils/goHome";
import { Radius, Space } from "@/constants/Theme";
import { useDesignSession } from "@/contexts/DesignSession";
import { FontSize, Numeric, Overline } from "@/constants/Typography";
import { DEAL_STATUSES } from "@/constants/Status";
import { createCheckpoint, getSession, updateSession } from "@/services/api";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Image,
  ImageStyle,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

/**
 * An image that adopts the aspect ratio of whatever it actually loaded.
 *
 * A hardcoded ratio is wrong here: the render comes back at the SOURCE PHOTO's
 * ratio (gpt-image-2 preserves it), so it is 16:9 for one customer and 4:3 for
 * the next. Measured on a real session: both the house photo and its render
 * were 1.778, so a fixed 4:3 box letterboxed away a quarter of the height. And
 * the previous fixed-HEIGHT box cropped ~80% of the picture, which is what made
 * the images unreadable in the first place.
 *
 * 4:3 is only the placeholder until the real size arrives, so the layout does
 * not jump far on load.
 */
function RatioImage({
  uri,
  style,
  onError,
}: {
  uri: string;
  style?: StyleProp<ImageStyle>;
  onError?: () => void;
}) {
  const [ratio, setRatio] = useState(4 / 3);

  // Image.getSize, not the onLoad event: react-native-web's onLoad payload does
  // not carry source.width/height (verified against the running app — the box
  // stayed at the 4:3 placeholder), while getSize is implemented on both web
  // and native. Failure just leaves the placeholder ratio in place.
  useEffect(() => {
    if (!uri) return;
    let alive = true;
    Image.getSize(
      uri,
      (w, h) => {
        if (alive && w && h) setRatio(w / h);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [uri]);

  return (
    <Image
      source={{ uri }}
      style={[style, { aspectRatio: ratio }]}
      resizeMode="contain"
      onError={onError}
    />
  );
}

export default function SessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { enterSavedSession } = useDesignSession();

  const [session, setSession] = useState<any>(null);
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

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        <Column style={styles.column}>
        {/* WHO, first. Opening a saved session, the very first question is
            "is this the right customer" — that used to be answered by a card
            halfway down the page, under a render and a status row. */}
        <View style={styles.header}>
          <View style={styles.headerTop}>
            <Text style={styles.customerName}>
              {session.customer_name || "Unnamed Customer"}
            </Text>
            <StatusBadge status={session.status} />
          </View>
          {session.customer_email ? (
            <Text style={styles.customerEmail}>{session.customer_email}</Text>
          ) : null}
          {/* The phone rides in draft_state rather than a column of its own —
              see the note on ConfigureState.customerPhone. This screen already
              loads the whole row, draft_state included. */}
          {customerPhone ? (
            <Text style={styles.customerEmail}>{customerPhone}</Text>
          ) : null}
          <View style={styles.metaRow}>
            <Icon name="calendar" size="xs" color={Colors.text.tertiary} />
            <Text style={styles.dateText}>{createdAt}</Text>
          </View>
        </View>

        {/* THE VISUAL. Before and after sit side by side, the same way the
            quote does it, instead of the render at the top and the "before"
            card buried below the dimensions. */}
        {session.render_url && session.house_photo_url ? (
          <View style={styles.photoRow}>
            <View style={styles.photoCard}>
              <Text style={styles.photoLabel}>Before</Text>
              <RatioImage uri={session.house_photo_url} style={styles.pairImage} />
            </View>
            <View style={styles.photoCard}>
              <Text style={[styles.photoLabel, styles.photoLabelAfter]}>
                After
              </Text>
              <View style={styles.photoContainer}>
                <RatioImage uri={session.render_url} style={styles.pairImage} />
                <View style={styles.renderBadge}>
                  <Icon name="zap" size="xs" color={Colors.white} />
                  <Text style={styles.renderBadgeText}>AI render</Text>
                </View>
              </View>
            </View>
          </View>
        ) : session.render_url ? (
          <View style={styles.photoContainer}>
            <RatioImage uri={session.render_url} style={styles.renderImage} />
            <View style={styles.renderBadge}>
              <Icon name="zap" size="xs" color={Colors.white} />
              <Text style={styles.renderBadgeText}>AI render</Text>
            </View>
          </View>
        ) : session.house_photo_url ? (
          <View style={styles.photoContainer}>
            <RatioImage uri={session.house_photo_url} style={styles.renderImage} />
            <View style={styles.noRenderBanner}>
              <Text style={styles.noRenderBannerText}>
                {session.status === "generating" || session.status === "queued"
                  ? "Generation in progress..."
                  : "No render available"}
              </Text>
            </View>
          </View>
        ) : (
          <View style={styles.noImagePlaceholder}>
            <Icon name="image" size="xl" color={Colors.text.tertiary} />
            <Text style={styles.noImageText}>No image available</Text>
          </View>
        )}

        {/* THE NUMBER. Above the specs: it is what the rep is looking for. */}
        {session.total_price ? (
          <Card style={styles.priceCard}>
            <Text style={styles.priceLabel}>Estimated total</Text>
            <Money
              style={styles.priceValue}
              text={`$${Number(session.total_price).toLocaleString()}`}
            />
          </Card>
        ) : null}

        {/* WHERE THE DEAL STANDS. Under the number, above the specs: after
            "who" and "how much", the next question a rep opens a session to
            answer is "did we win it". */}
        <Card>
          <Text style={styles.cardLabel}>Deal</Text>
          <View style={styles.dealRow}>
            {DEAL_STATUSES.map((d) => (
              <Button
                key={d.key}
                label={d.label}
                variant={dealStatus === d.key ? "tinted" : "ghost"}
                size="sm"
                onPress={() => chooseDeal(d.key)}
              />
            ))}
          </View>
          <TextInput
            style={styles.dealNote}
            value={dealNote}
            onChangeText={setDealNote}
            placeholder="Follow-up note (only you see this)"
            placeholderTextColor={Colors.text.tertiary}
            multiline
          />
        </Card>

        {/* Specs */}
        {(session.width_ft || session.depth_ft) && (
          <Card>
            <Text style={styles.cardLabel}>Dimensions</Text>
            <View style={styles.dimensionRow}>
              {session.width_ft && (
                <View style={styles.dimensionItem}>
                  <Text style={styles.dimensionValue}>
                    {session.width_ft} ft
                  </Text>
                  <Text style={styles.dimensionLabel}>Width</Text>
                </View>
              )}
              {session.depth_ft && (
                <View style={styles.dimensionItem}>
                  <Text style={styles.dimensionValue}>
                    {session.depth_ft} ft
                  </Text>
                  <Text style={styles.dimensionLabel}>Depth</Text>
                </View>
              )}
              {session.height_ft && (
                <View style={styles.dimensionItem}>
                  <Text style={styles.dimensionValue}>
                    {session.height_ft} ft
                  </Text>
                  <Text style={styles.dimensionLabel}>Height</Text>
                </View>
              )}
              {session.width_ft && session.depth_ft && (
                <View style={styles.dimensionItem}>
                  <Text style={styles.dimensionValue}>
                    {(session.width_ft * session.depth_ft).toFixed(0)} sq ft
                  </Text>
                  <Text style={styles.dimensionLabel}>Area</Text>
                </View>
              )}
            </View>
          </Card>
        )}

        {/* Notes */}
        {session.notes && (
          <Card>
            <Text style={styles.cardLabel}>Notes</Text>
            <Text style={styles.notesText}>{session.notes}</Text>
          </Card>
        )}

        {/* Reference, last and quiet. */}
        <Text style={styles.sessionId}>
          Session ID: {session.id.slice(0, 8).toUpperCase()}
        </Text>
        </Column>
      </ScrollView>

      {/* Footer actions */}
      <StickyFooter>
        {/* Only show quote button if complete */}
        {session.status === "complete" && (
          <Button
            label="View quote"
            iconRight="arrow-right"
            size="lg"
            fill
            onPress={() => {
              enterSavedSession(session);
              router.push({
                pathname: "/quote",
                params: {
                  sessionId: session.id,
                  renderUrl: session.render_url,
                },
              });
            }}
          />
        )}

        {/* Show retry if failed */}
        {session.status === "failed" && (
          <Button
            label="Go back to reconfigure"
            icon="refresh-cw"
            variant="tinted"
            onPress={() => router.back()}
            fill
          />
        )}

        {/* Reopen the full configuration in the wizard. The session row carries
            the whole draft_state (config + before-photo/box), so hydrateFromDraft
            restores every selection. Pass the persistent house_photo_url so the
            photo survives even if the original local file is gone. */}
        {session.draft_state && (
          <Button
            label="Edit configuration"
            icon="sliders"
            variant="tinted"
            fill
            onPress={() => {
              // Seeds the shared design session: the persistent Supabase photo
              // URL (so the photo survives a stale local file), the draft row id
              // and the existing render — without which the flow menu on the
              // configurator locks Design and Quote and strands the user there.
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
            }}
          />
        )}

        <View style={styles.secondaryButtons}>
          <Button
            label="Back"
            icon="arrow-left"
            variant="secondary"
            onPress={() => router.back()}
            fill
          />
          <Button
            label="New design"
            icon="plus"
            variant="secondary"
            onPress={goHome}
            fill
          />
        </View>
      </StickyFooter>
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
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: Space.lg,
    paddingBottom: Space.xxl,
  },
  column: { gap: Space.md },

  // Page header: who this session is for. Not a Card — a card would make the
  // customer's name look like one more equal item in a stack of cards, which
  // is exactly how it read before.
  header: { gap: Space.xs, paddingBottom: Space.xs },
  headerTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Space.md,
  },
  customerName: {
    flexShrink: 1,
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.3,
  },
  customerEmail: { fontSize: FontSize.callout, color: Colors.text.secondary },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5 },

  // Before and after, side by side, the same arrangement the quote uses.
  photoRow: { flexDirection: "row", gap: Space.md },
  photoCard: { flex: 1, gap: Space.xs },
  photoLabel: { ...Overline, color: Colors.text.tertiary },
  // "After" is the rendered result, one of the two moments Champion red is
  // spent on (the other is the quote header's stripe).
  photoLabelAfter: { color: Colors.accent },
  pairImage: {
    width: "100%",
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  // Sized by ASPECT RATIO, not a fixed height. These were `height: 260` with
  // resizeMode "cover": in a wide browser window that is a 7:1 letterbox holding
  // a 4:3 render, so cover threw away about 85% of the picture and left a
  // horizontal sliver of the sunroom (user, 2026-08-23). A ratio box plus
  // "contain" shows the whole render at any window width, and letterboxes
  // rather than crops if a render comes back at a different ratio — gpt-image-2
  // emits the source photo's ratio, which is not always 4:3.
  renderImage: {
    width: "100%",
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  photoContainer: { position: "relative" },
  renderBadge: {
    position: "absolute",
    top: Space.md,
    right: Space.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(10,74,159,0.9)",
    paddingHorizontal: Space.md,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  renderBadgeText: {
    color: Colors.white,
    fontSize: FontSize.caption,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  noRenderBanner: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(0,0,0,0.6)",
    padding: 10,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 14,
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
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 4,
  },
  noImageText: {
    fontSize: FontSize.callout,
    color: Colors.text.tertiary,
  },
  dateText: {
    fontSize: FontSize.body,
    color: Colors.text.tertiary,
  },
  cardLabel: { ...Overline, color: Colors.text.tertiary },
  dimensionRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 4,
  },
  dimensionItem: {
    flex: 1,
    alignItems: "center",
    backgroundColor: Colors.background,
    borderRadius: 8,
    padding: 10,
    gap: 2,
  },
  dimensionValue: {
    ...Numeric,
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  dimensionLabel: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
  },
  priceCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  priceLabel: {
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  priceValue: {
    ...Numeric,
    fontSize: FontSize.largeTitle,
    fontWeight: "800",
    color: Colors.text.primary,
    letterSpacing: -0.5,
  },
  dealRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Space.xs,
    marginTop: Space.sm,
  },
  dealNote: {
    marginTop: Space.md,
    minHeight: 64,
    borderRadius: Radius.sm,
    backgroundColor: Colors.background,
    padding: Space.md,
    fontSize: FontSize.callout,
    color: Colors.text.primary,
    textAlignVertical: "top",
    outlineStyle: "none" as any,
  },
  notesText: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
    lineHeight: 22,
  },
  sessionId: {
    ...Numeric,
    fontSize: FontSize.tiny,
    color: Colors.text.tertiary,
    textAlign: "center",
    fontFamily: "monospace",
    marginTop: 4,
  },
  secondaryButtons: {
    flexDirection: "row",
    gap: 8,
  },
});
