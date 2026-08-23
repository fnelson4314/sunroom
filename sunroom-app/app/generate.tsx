import FlowNav from "@/components/FlowNav";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column } from "@/components/ui/Layout";
import StepDots, { StepDotItem, StepDotState } from "@/components/ui/StepDots";
import { Colors } from "@/constants/Colors";
import { Hairline, Motion, Radius, Space } from "@/constants/Theme";
import {
  FontSize,
  LineHeight,
  Numeric,
  leading,
} from "@/constants/Typography";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useDesignSession } from "@/contexts/DesignSession";
import {
  cancelGeneration,
  createSession,
  getGenerationStatus,
  startGeneration,
  updateSession,
  uploadHousePhoto,
} from "@/services/api";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  BackHandler,
  Easing,
  Image,
  StyleSheet,
  Text,
  View,
} from "react-native";

// How often to poll for generation status in ms
const POLL_INTERVAL = 4000;

type GenerateStatus =
  | "uploading"
  | "creating_session"
  | "queued"
  | "generating"
  | "complete"
  | "failed";

const STATUS_MESSAGES: Record<GenerateStatus, string> = {
  uploading: "Uploading house photo...",
  creating_session: "Saving your configuration...",
  queued: "Your design is queued...",
  generating: "AI is generating your sunroom...",
  complete: "Your design is ready!",
  failed: "Generation failed",
};

const STATUS_HINTS: Record<GenerateStatus, string> = {
  uploading: "This only takes a moment",
  creating_session: "Almost there",
  queued: "Usually starts within 10 seconds",
  generating: "This typically takes 2-3 minutes",
  complete: "Tap below to view your design",
  failed: "Something went wrong. You can try again.",
};

// The 5 job-progress steps shown as dots below the status message — distinct
// from FLOW_STEPS (the 5-SCREEN flow position shown in the header pill above).
const PROGRESS_STEPS: { key: GenerateStatus; label: string }[] = [
  { key: "uploading", label: "Upload photo" },
  { key: "creating_session", label: "Save config" },
  { key: "queued", label: "Queue job" },
  { key: "generating", label: "Generate" },
  { key: "complete", label: "Done" },
];

export default function GenerateScreen() {
  const params = useLocalSearchParams<{
    box_x1: string;
    box_y1: string;
    box_x2: string;
    box_y2: string;
    draftId: string;
    productLineId: string;
    selectedOptions: string;
    wallData: string;
    lineItems: string;
    wallAddOns: string;
    roofAddOns: string;
    roofStyle: string;
    wallSystem: string;
    roofColorNote: string;
    wallColor: string;
    wall_corners: string;
    mountHeight: string;
    projectionDistance: string;
    roofOnlySubStyle: string;
    underExistingShape: string;
    includeGableWings: string;
    wallCombo: string;
    screenOptions: string;
    customerName: string;
    customerEmail: string;
    notes: string;
    widthFt: string;
    depthFt: string;
    heightFt: string;
    totalPrice: string;
    priceBreakdown: string;
    renderKey: string;
    // Set by the preview screen so the photo isn't uploaded twice.
    uploadedPhotoUrl: string;
  }>();

  const { setLastRender, setDraftId, photoUri } = useDesignSession();
  const navigation = useNavigation();

  // Same flow-position chrome every other screen in the wizard gets. Generate
  // is a nonNavigable step in FLOW_STEPS, so the jump menu shows it locked.
  useLayoutEffect(() => {
    navigation.setOptions({ headerTitle: () => <FlowNav current={2} /> });
  }, [navigation]);

  // Keep the shared session pointed at this design's row.
  useEffect(() => {
    if (params.draftId) setDraftId(params.draftId);
  }, [params.draftId]);

  const [status, setStatus] = useState<GenerateStatus>("uploading");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [renderUrl, setRenderUrl] = useState<string | null>(null);
  const [renderUrls, setRenderUrls] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // High-water mark into PROGRESS_STEPS. "failed" isn't itself a progress
  // step, so this remembers which step was active when it failed instead of
  // losing that position (the previous inline indexOf(status) reset to -1 on
  // failure, silently un-marking every dot as done).
  const [progressIndex, setProgressIndex] = useState(0);
  useEffect(() => {
    const idx = PROGRESS_STEPS.findIndex((s) => s.key === status);
    if (idx >= 0) setProgressIndex(idx);
  }, [status]);

  const progressItems: StepDotItem[] = PROGRESS_STEPS.map((step, i) => {
    let state: StepDotState;
    if (status === "failed" && i === progressIndex) state = "failed";
    else if (i < progressIndex || status === "complete") state = "done";
    else if (i === progressIndex) state = "current";
    else state = "future";
    return { key: step.key, label: step.label, state };
  });

  // Ref to hold poll interval so we can clear it
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const handleCancel = useCallback(async () => {
    if (!sessionId) {
      router.back();
      return;
    }
    try {
      await cancelGeneration(sessionId);
    } catch (e) {
      console.warn("Cancel request failed:", e);
    } finally {
      router.back();
    }
  }, [sessionId]);

  // Intercept Android hardware back button
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      handleCancel();
      return true; // prevent default back behavior
    });
    return () => sub.remove();
  }, [handleCancel]);

  // Cancel if component unmounts (covers web/iPad swipe back)
  useEffect(() => {
    return () => {
      if (sessionId && status !== "complete" && status !== "failed") {
        cancelGeneration(sessionId).catch(() => {});
      }
    };
  }, []);

  // ─── Cleanup polling on unmount ───────────────────────────

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // ─── Start the pipeline on mount ─────────────────────────

  useEffect(() => {
    startPipeline();
  }, []);

  // ─── Main pipeline ────────────────────────────────────────

  const startPipeline = async () => {
    try {
      // Parse the wall data to get dimensions
      const wallData = JSON.parse(params.wallData || "[]");
      const wallB = wallData.find((w: any) => w.id === "B");
      const sideWall = wallData.find((w: any) => w.id === "A" || w.id === "C");

      // Step 1 — Upload the house photo. The preview screen already uploaded it
      // (same local file) and passes the URL through, so skip the duplicate.
      setStatus("uploading");
      const photoUrl =
        params.uploadedPhotoUrl ||
        (await uploadHousePhoto(photoUri, `temp-${Date.now()}`));

      // Step 2 — Persist onto the DB row.
      // configure.tsx already saved a draft row (params.draftId) holding the
      // FULL config + the before-photo/box (draft_state._meta). Update THAT row
      // into the session instead of inserting a bare new one, so a single
      // configurations row carries config + before-photo + render + pricing —
      // otherwise reopening a completed session showed no photo and no config
      // (they lived only on the orphaned draft row). Falls back to a fresh row
      // if somehow there's no draft.
      setStatus("creating_session");
      const sharedFields = {
        house_photo_url: photoUrl,
        width_ft: parseFloat(wallB?.widthFt || "0") || undefined,
        depth_ft:
          parseFloat(sideWall?.widthFt || params.projectionDistance || "0") ||
          undefined,
        height_ft: parseFloat(wallB?.heightFt || "0") || undefined,
        total_price: parseFloat(params.totalPrice || "0") || undefined,
        notes: params.notes || undefined,
      };
      let newSessionId: string;
      if (params.draftId) {
        await updateSession(params.draftId, sharedFields);
        newSessionId = params.draftId;
      } else {
        const session = await createSession({
          product_line_id: params.productLineId,
          selected_options: JSON.parse(params.selectedOptions || "[]"),
          customer_name: params.customerName || undefined,
          customer_email: params.customerEmail || undefined,
          salesperson_id: "dev-salesperson-1",
          ...sharedFields,
        });
        newSessionId = session.id;
      }
      setSessionId(newSessionId);

      // Step 3 — Fire the AI generation
      setStatus("queued");
      console.log(
        "startGeneration payload:",
        JSON.stringify(
          {
            session_id: newSessionId,
            house_photo_url: photoUrl,
            selected_options: JSON.parse(params.selectedOptions || "[]"),
            box_x1: parseFloat(params.box_x1),
            box_y1: parseFloat(params.box_y1),
            box_x2: parseFloat(params.box_x2),
            box_y2: parseFloat(params.box_y2),
            wall_data: params.wallData || "",
            wall_system: params.wallSystem || "",
            roof_style: params.roofStyle || "",
            wall_color: params.wallColor || "white",
            mount_height: params.mountHeight || "",
            projection_distance: params.projectionDistance || "",
            roof_only_sub_style: params.roofOnlySubStyle || null,
            under_existing_shape: params.underExistingShape || null,
            include_gable_wings: params.includeGableWings !== "false",
            wall_combo: params.wallCombo || null,
            wall_corners: params.wall_corners || "",
            screen_options: params.screenOptions || "",
          },
          null,
          2,
        ),
      );
      await startGeneration({
        session_id: newSessionId,
        house_photo_url: photoUrl,
        selected_options: JSON.parse(params.selectedOptions || "[]"),
        box_x1: parseFloat(params.box_x1),
        box_y1: parseFloat(params.box_y1),
        box_x2: parseFloat(params.box_x2),
        box_y2: parseFloat(params.box_y2),
        wall_data: params.wallData || "",
        wall_system: params.wallSystem || "",
        roof_style: params.roofStyle || "",
        wall_color: params.wallColor || "white",
        mount_height: params.mountHeight || "",
        projection_distance: params.projectionDistance || "",
        roof_only_sub_style: params.roofOnlySubStyle || null,
        under_existing_shape: params.underExistingShape || null,
        include_gable_wings: params.includeGableWings !== "false",
        // Was MISSING here while the debug log above printed it — the renderer
        // logged `wallCombo: MISSING` and fell back to geometric auto-detect.
        wall_combo: params.wallCombo || null,
        wall_corners: params.wall_corners || "",
        screen_options: params.screenOptions || "",
      });

      // Step 4 — Start polling for status
      startPolling(newSessionId);
    } catch (e: any) {
      setStatus("failed");
      setErrorMessage(e?.message || "Something went wrong");
    }
  };

  // ─── Polling ──────────────────────────────────────────────

  const startPolling = (id: string) => {
    pollRef.current = setInterval(async () => {
      try {
        const result = await getGenerationStatus(id);

        if (result.status === "complete") {
          clearInterval(pollRef.current!);
          // Backend returns render_urls (parallel variations). Fall back to the
          // single render_url for older responses.
          const urls: string[] =
            Array.isArray(result.render_urls) && result.render_urls.length
              ? result.render_urls
              : result.render_url
                ? [result.render_url]
                : [];
          setRenderUrls(urls);
          setRenderUrl(urls[0] ?? result.render_url ?? null);
          setStatus("complete");
          // Cache this render against its input key so going back to the
          // configurator and returning without visual changes reuses it instead
          // of regenerating (see contexts/DesignSession).
          if (urls.length > 0 && params.renderKey) {
            setLastRender({
              key: params.renderKey,
              sessionId: id,
              renderUrls: urls,
            });
          }
        } else if (result.status === "failed") {
          clearInterval(pollRef.current!);
          setStatus("failed");
          setErrorMessage("The AI generation failed. Please try again.");
        } else if (result.status === "generating") {
          setStatus("generating");
        } else if (result.status === "queued") {
          setStatus("queued");
        }
      } catch (e) {
        // Don't fail on a single poll error — keep trying
        console.warn("Poll error:", e);
      }
    }, POLL_INTERVAL);
  };

  // ─── Navigate to editor ───────────────────────────────────

  const handleViewDesign = () => {
    router.replace({
      pathname: "/editor",
      params: {
        sessionId,
        renderUrl,
        renderUrls: JSON.stringify(renderUrls),
        draftId: params.draftId as string,
        box_x1: params.box_x1 as string,
        box_y1: params.box_y1 as string,
        box_x2: params.box_x2 as string,
        box_y2: params.box_y2 as string,
        totalPrice: params.totalPrice as string, // add
        priceBreakdown: params.priceBreakdown as string, // add
      },
    });
  };

  // ─── Retry ────────────────────────────────────────────────

  const handleRetry = () => {
    setStatus("uploading");
    setErrorMessage(null);
    setSessionId(null);
    setRenderUrl(null);
    setRenderUrls([]);
    startPipeline();
  };

  // ─── Render ───────────────────────────────────────────────

  const isLoading = status !== "complete" && status !== "failed";

  return (
    <View style={styles.container}>
      {/* The customer's own house, blurred, as the backdrop. The wait is the
          one moment in the flow with nothing to do, so it shows the thing
          being worked on rather than an empty screen. */}
      {photoUri && (
        <Image
          source={{ uri: photoUri }}
          style={styles.backgroundPhoto}
          blurRadius={14}
        />
      )}
      <View style={styles.overlay} />

      {isLoading && (
        <View style={styles.cancelWrap}>
          <Button
            label="Cancel"
            icon="x"
            variant="secondary"
            size="sm"
            onDark
            onPress={handleCancel}
          />
        </View>
      )}

      <Column style={styles.content}>
        <StatusMark
          phase={
            status === "complete"
              ? "done"
              : status === "failed"
                ? "failed"
                : "busy"
          }
        />

        <Text style={styles.statusMessage}>{STATUS_MESSAGES[status]}</Text>
        <Text style={styles.statusHint}>
          {errorMessage || STATUS_HINTS[status]}
        </Text>

        {/* Elapsed time. A two-to-three minute wait in front of a customer
            needs to look accounted for, not hung: a counter that is visibly
            moving is the difference between "working" and "frozen". */}
        {isLoading && <ElapsedTime />}

        {/* Progress steps, the same shared dot component the configurator's
            StepIndicator uses, in its dark/status-semantic variant. */}
        <View style={styles.progressSteps}>
          <StepDots
            items={progressItems}
            variant="dark"
            layout="fixed"
            showNumbers={false}
          />
        </View>

        {status === "complete" && (
          <Button
            label="View your design"
            iconRight="arrow-right"
            size="lg"
            onPress={handleViewDesign}
            style={styles.wideButton}
          />
        )}

        {status === "failed" && (
          <View style={styles.buttonRow}>
            <Button
              label="Go back"
              icon="arrow-left"
              variant="secondary"
              size="lg"
              onDark
              onPress={() => router.back()}
            />
            <Button
              label="Try again"
              icon="refresh-cw"
              size="lg"
              onPress={handleRetry}
            />
          </View>
        )}
      </Column>
    </View>
  );
}

/**
 * The status mark at the top of the screen.
 *
 * While the job runs it is a ring that sweeps, so the screen is visibly alive
 * during a wait that can reach three minutes. On completion the ring is
 * replaced by a mark that springs in once: the render arriving is the payoff
 * of the whole flow and it should land, not just appear. Both collapse to a
 * static mark under reduced motion.
 */
type MarkPhase = "busy" | "done" | "failed";

const StatusMark = memo(function StatusMark({ phase }: { phase: MarkPhase }) {
  const reduced = useReducedMotion();
  const spin = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  const settled = phase !== "busy";

  // The interpolations are built ONCE and reused. Creating them inline in the
  // render body looked harmless but froze the spinner: every status change
  // (uploading -> saving -> queued -> generating) re-rendered this component and
  // built a NEW animated node, while the already-running native-driver loop kept
  // driving the OLD one. The ring stopped moving the moment the job reached the
  // queue and never started again.
  //
  // `phase` is deliberately narrower than the job status for the same reason:
  // the four in-flight statuses all map to "busy", so with the memo() wrapper
  // this component does not re-render at all while the ring is spinning.
  const rotate = useMemo(
    () => spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }),
    [spin],
  );
  const scale = useMemo(
    () => pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }),
    [pop],
  );

  useEffect(() => {
    if (settled || reduced) return;
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1100,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [settled, reduced, spin]);

  useEffect(() => {
    if (!settled) return;
    if (reduced) {
      pop.setValue(1);
      return;
    }
    pop.setValue(0);
    const anim = Animated.spring(pop, {
      toValue: 1,
      stiffness: 190,
      damping: 13,
      mass: 0.9,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [settled, reduced, pop]);

  if (settled) {
    const done = phase === "done";
    return (
      <Animated.View
        style={[
          styles.mark,
          done ? styles.markDone : styles.markFailed,
          { transform: [{ scale }] },
        ]}
      >
        <Icon
          name={done ? "check" : "alert-triangle"}
          size="hero"
          color={Colors.white}
        />
      </Animated.View>
    );
  }

  return (
    <View style={styles.mark}>
      <Animated.View style={[styles.ring, { transform: [{ rotate }] }]} />
      <Icon name="home" size="xl" color="rgba(255,255,255,0.9)" />
    </View>
  );
});

/** Counts up from mount. One tick per second, so it costs nothing. */
function ElapsedTime() {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const mm = Math.floor(seconds / 60);
  const ss = String(seconds % 60).padStart(2, "0");

  return (
    <Text style={styles.elapsed}>
      {mm}:{ss} elapsed
    </Text>
  );
}

const styles = StyleSheet.create({
  // The one screen in the app that is dark, and deliberately so: it is a
  // full-screen job state whose content IS the customer's photo. It is a
  // single, complete moment rather than an inverted section inside a light
  // page, so the app never reads as two different products.
  container: {
    flex: 1,
    backgroundColor: "#0B1220",
  },
  backgroundPhoto: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.45,
  },
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(11,18,32,0.66)",
  },
  content: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Space.xxl,
    gap: Space.md,
  },
  cancelWrap: {
    position: "absolute",
    top: 52,
    left: Space.lg,
    zIndex: 10,
  },
  mark: {
    width: 108,
    height: 108,
    borderRadius: Radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: Hairline.base,
    borderColor: "rgba(255,255,255,0.16)",
    marginBottom: Space.sm,
  },
  markDone: {
    backgroundColor: Colors.status.complete,
    borderColor: Colors.status.complete,
  },
  markFailed: {
    backgroundColor: Colors.status.failed,
    borderColor: Colors.status.failed,
  },
  // A single arc, rotating. Reads as "working" without claiming a percentage
  // the backend never gives us.
  ring: {
    position: "absolute",
    width: 108,
    height: 108,
    borderRadius: Radius.pill,
    borderWidth: 3,
    borderColor: "transparent",
    borderTopColor: Colors.white,
    borderRightColor: "rgba(255,255,255,0.35)",
  },
  statusMessage: {
    fontSize: FontSize.largeTitle,
    fontWeight: "700",
    color: Colors.white,
    textAlign: "center",
    lineHeight: leading(FontSize.largeTitle, LineHeight.heading),
  },
  statusHint: {
    fontSize: FontSize.callout,
    color: "rgba(255,255,255,0.72)",
    textAlign: "center",
    maxWidth: 420,
    lineHeight: leading(FontSize.callout, LineHeight.body),
  },
  elapsed: {
    ...Numeric,
    fontSize: FontSize.small,
    fontWeight: "600",
    color: "rgba(255,255,255,0.5)",
    letterSpacing: 0.4,
  },
  progressSteps: {
    width: "100%",
    maxWidth: 480,
    marginTop: Space.xl,
    marginBottom: Space.xxl,
  },
  wideButton: { minWidth: 240 },
  buttonRow: {
    flexDirection: "row",
    gap: Space.md,
    flexWrap: "wrap",
    justifyContent: "center",
  },
});
