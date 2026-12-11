import FlowNav from "@/components/FlowNav";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column } from "@/components/ui/Layout";
type StepDotState = "done" | "current" | "future" | "failed";
type StepDotItem = { key: string; label?: string; state: StepDotState };
import { Colors } from "@/constants/Colors";
import { Hairline, Motion, Radius, Space } from "@/constants/Theme";
import { FontSize, LineHeight, Numeric, leading } from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import {
  cancelGeneration,
  createSession,
  isRowGone,
  getGenerationStatus,
  startGeneration,
  updateSession,
  photoUploadName,
  uploadHousePhoto,
} from "@/services/api";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { notify, pushToken } from "@/services/notify";
import { isNetworkError, queueGeneration } from "@/services/offlineQueue";
import {
  ActivityIndicator,
  BackHandler,
  Image,
  StyleSheet,
  ScrollView,
  Text,
  View,
} from "react-native";

// How often to poll for generation status in ms
const POLL_INTERVAL = 4000;
// How long a job may sit at "queued" before it is re-sent, and before the
// screen gives up on it. See startPolling.
const QUEUE_RESEND_MS = 45_000;
const QUEUE_GIVE_UP_MS = 180_000;

type GenerateStatus =
  | "uploading"
  | "creating_session"
  | "queued"
  | "generating"
  | "complete"
  | "failed"
  // No signal. Not a failure: the design is safe on the phone and the render
  // happens by itself later, so this state offers the quote instead of a retry.
  | "offline";

const STATUS_MESSAGES: Record<GenerateStatus, string> = {
  uploading: "Uploading house photo...",
  creating_session: "Saving your configuration...",
  queued: "Your design is queued...",
  generating: "Generating your sunroom...",
  complete: "Your design is ready!",
  failed: "Generation failed",
  offline: "Saved - no signal here",
};

const STATUS_HINTS: Record<GenerateStatus, string> = {
  uploading: "This only takes a moment",
  creating_session: "Almost there",
  queued: "Usually starts within 10 seconds",
  generating: "This typically takes 2-3 minutes",
  complete: "Tap below to view your design",
  failed: "Something went wrong. You can try again.",
  offline:
    "Your photo and configuration are on this phone. The design renders by " +
    "itself the moment you have service, and you'll get a notification. " +
    "Carry on with the quote now.",
};

// The 5 job-progress steps shown as dots below the status message — distinct
// from FLOW_STEPS (the 5-SCREEN flow position shown in the header pill above).
// Said the way a customer at the table would follow it (2026-10 redesign):
// the rep reads these aloud as much as anyone reads them.
const PROGRESS_STEPS: { key: GenerateStatus; label: string }[] = [
  { key: "uploading", label: "Uploading the photo" },
  { key: "creating_session", label: "Saving the design" },
  { key: "queued", label: "Waiting for the renderer" },
  { key: "generating", label: "Drawing the sunroom on the house" },
  { key: "complete", label: "Ready" },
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
    roofOnlyWidthIn: string;
    roofOnlyDepthIn: string;
    roofOnlyWallHeightIn: string;
    roofOnlyOpts: string;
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

  const {
    setLastRender,
    setDraftId,
    photoUri,
    localId,
    draftState,
    quoteDraft,
  } = useDesignSession();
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
  // The exact startGeneration payload, for the one re-send below.
  const payloadRef = useRef<Parameters<typeof startGeneration>[0] | null>(null);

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

  // NO cancel on unmount, on purpose. A cleanup used to sit here, but it read
  // sessionId from the first render (still null) and so never fired; leaving
  // this screen (Home, a swipe) lets the paid render finish into the design's
  // saved versions, and Cancel is the explicit way to stop it.

  // ─── Cleanup polling on unmount ───────────────────────────

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // ─── Start the pipeline on mount ─────────────────────────

  // The row this design hangs on, the moment it exists. `sessionId` is state
  // and cannot be read back inside the async run that set it, and parkForLater
  // used params.draftId — which is EMPTY on the preview route, where this
  // screen is the thing that inserts the row. A parked generation with no id
  // makes the flusher insert a SECOND one.
  const rowIdRef = useRef<string | null>(params.draftId || null);

  // Exactly once per mount. An effect with an empty dep array still runs twice
  // under StrictMode, and each run inserts a row on the no-draft path.
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    startPipeline();
  }, []);

  // ─── Main pipeline ────────────────────────────────────────

  // The size columns Home, session detail, the quote and the CUSTOMER'S share
  // page all read. A patio cover has NO walls, so wall_data cannot answer this:
  // its footprint travels separately, in inches, and is the only record of it.
  // Deriving these from wallB/sideWall alone left every roof-only session with
  // null width_ft/depth_ft while draft_state held the real numbers.
  const sizeFields = (wallData: any[]) => {
    const wallB = wallData.find((w: any) => w.id === "B");
    // The two side walls may be different lengths (user, 2026-09-15) and the
    // renderer draws one rectangle at the DEEPER of them, so the stored depth
    // follows the same rule rather than whichever wall happens to come first in
    // the array. dimensions_of() in checkpoints.py is the other writer of these
    // columns and carries the identical rule — change one, change both.
    const sides = wallData.filter((w: any) => w.id === "A" || w.id === "C");
    const sideWall = sides.reduce(
      (deep: any, w: any) =>
        parseFloat(w?.widthFt || "0") > parseFloat(deep?.widthFt || "0")
          ? w
          : deep,
      sides[0],
    );
    // CEILED feet — the same inToCeilFt rule the wall payload uses, so a cover's
    // stored size follows the same convention as a walled room's and matches
    // what checkpoints.dimensions_of() writes back on a version switch.
    const ft = (inches: string) =>
      Math.ceil((parseFloat(inches || "0") || 0) / 12);
    return {
      width_ft:
        parseFloat(wallB?.widthFt || "0") ||
        ft(params.roofOnlyWidthIn) ||
        undefined,
      depth_ft:
        parseFloat(sideWall?.widthFt || params.projectionDistance || "0") ||
        ft(params.roofOnlyDepthIn) ||
        undefined,
      height_ft:
        parseFloat(wallB?.heightFt || "0") ||
        ft(params.roofOnlyWallHeightIn) ||
        undefined,
    };
  };

  const startPipeline = async () => {
    try {
      // Parse the wall data to get dimensions
      const wallData = JSON.parse(params.wallData || "[]");

      // Step 1 — Upload the house photo. The preview screen already uploaded it
      // (same local file) and passes the URL through, so skip the duplicate.
      setStatus("uploading");
      const photoUrl =
        params.uploadedPhotoUrl ||
        (await uploadHousePhoto(photoUri, photoUploadName("temp")));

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
        ...sizeFields(wallData),
        total_price: parseFloat(params.totalPrice || "0") || undefined,
        notes: params.notes || undefined,
      };
      let newSessionId: string;
      // rowIdRef, not params.draftId: after a failure past this point the rep
      // taps Retry, which re-runs the whole pipeline. Reading the param again
      // there would insert a second row for a design that already has one.
      // A row deleted under the rep (a discarded live row the configurator
      // still named, 2026-10-28) answers 404 here for ever: insert instead.
      let existingRow = rowIdRef.current;
      if (existingRow) {
        try {
          await updateSession(existingRow, sharedFields);
        } catch (e) {
          if (!isRowGone(e)) throw e;
          existingRow = null;
        }
      }
      if (existingRow) {
        newSessionId = existingRow;
      } else {
        // Arriving here with no draft row is now the NORMAL path (previewing
        // and the flow menu no longer create one), so this insert has to carry
        // the configuration. Without it the finished session reopens blank —
        // see the note above.
        const session = await createSession({
          product_line_id: params.productLineId,
          selected_options: JSON.parse(params.selectedOptions || "[]"),
          customer_name: params.customerName || undefined,
          customer_email: params.customerEmail || undefined,
          draft_state: draftState ?? undefined,
          ...sharedFields,
        });
        newSessionId = session.id;
      }
      rowIdRef.current = newSessionId;
      setSessionId(newSessionId);
      // Point the shared session at the row we just created/updated. On the
      // no-draft path this id exists NOWHERE else, so without it the editor's
      // Tweak and the flow menu carry draftId "" and a later Save draft mints a
      // second row beside this completed session.
      setDraftId(newSessionId);

      // Step 3 — Fire the AI generation
      setStatus("queued");
      const payload = {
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
        roof_only_width_in: params.roofOnlyWidthIn || "",
        roof_only_depth_in: params.roofOnlyDepthIn || "",
        roof_only_wall_height_in: params.roofOnlyWallHeightIn || "",
        roof_only_opts: (params.roofOnlyOpts as string) || "",
        under_existing_shape: params.underExistingShape || null,
        include_gable_wings: params.includeGableWings !== "false",
        // Was MISSING here while the debug log above printed it — the renderer
        // logged `wallCombo: MISSING` and fell back to geometric auto-detect.
        wall_combo: params.wallCombo || null,
        wall_corners: params.wall_corners || "",
        screen_options: params.screenOptions || "",
        // Rides along so the checkpoint this generation creates knows which
        // inputs produced it — switching back to it later then reuses the
        // render instead of paying for the same picture twice.
        render_key: (params.renderKey as string) || "",
        // null until this app has an EAS project id. The backend treats a
        // missing token as "no remote push" rather than an error, so the
        // remote half switches on by itself once `eas init` has been run.
        push_token: (await pushToken()) || undefined,
      };
      // Kept for the one re-send startPolling may make (see QUEUE_RESEND_MS).
      payloadRef.current = payload;
      console.log("startGeneration payload:", JSON.stringify(payload, null, 2));
      await startGeneration(payload);

      // Step 4 — Start polling for status
      startPolling(newSessionId);
    } catch (e: any) {
      // No signal is not a failure - it is the normal condition at a good
      // appointment. Park the whole run (photo, config, render request) and
      // send the rep on to the quote; the flusher in _layout replays it the
      // moment there is service, and the push notification closes the loop.
      if (isNetworkError(e)) {
        const parked = await parkForLater();
        if (parked) {
          setStatus("offline");
          return;
        }
      }
      setStatus("failed");
      // The server's own sentence when it has one (409: this design's last
      // render is still running), not axios's "status code 409".
      setErrorMessage(e?.response?.data?.detail || e?.message || "Something went wrong");
    }
  };

  /** Everything startPipeline would have sent, saved for the flusher. */
  const parkForLater = async (): Promise<boolean> => {
    try {
      const wallData = JSON.parse(params.wallData || "[]");
      if (!draftState) {
        // Nothing to rebuild the row from. Refusing here is deliberate: a
        // render with no configuration behind it is a picture nobody can price.
        console.warn("Offline generate: no draft state to park");
        return false;
      }
      await queueGeneration({
        draftId: rowIdRef.current,
        localId,
        sessionName: params.customerName
          ? `${params.customerName} draft`
          : "Untitled Configuration",
        draftState,
        photoUri,
        sessionFields: {
          ...sizeFields(wallData),
          total_price: parseFloat(params.totalPrice || "0") || undefined,
          notes: params.notes || undefined,
        },
        // The same payload startGeneration takes, minus the two fields that do
        // not exist yet: the session id and the uploaded photo's URL.
        generation: {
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
          roof_only_width_in: params.roofOnlyWidthIn || "",
          roof_only_depth_in: params.roofOnlyDepthIn || "",
          roof_only_wall_height_in: params.roofOnlyWallHeightIn || "",
          roof_only_opts: (params.roofOnlyOpts as string) || "",
          under_existing_shape: params.underExistingShape || null,
          include_gable_wings: params.includeGableWings !== "false",
          wall_combo: params.wallCombo || null,
          wall_corners: params.wall_corners || "",
          screen_options: params.screenOptions || "",
          render_key: (params.renderKey as string) || "",
          push_token: (await pushToken()) || undefined,
        },
      });
      return true;
    } catch (e) {
      console.warn("Could not park the generation:", e);
      return false;
    }
  };

  const handleGoToQuote = () => {
    router.replace({
      pathname: "/quote",
      params: {
        // No sessionId: the row does not exist on the server yet. The quote
        // prices itself from these two params and shows the customer's own
        // photo, which is everything the PDF needs.
        totalPrice: quoteDraft?.totalPrice ?? params.totalPrice ?? "",
        priceBreakdown:
          quoteDraft?.priceBreakdown ?? params.priceBreakdown ?? "",
        draftId: sessionId ?? params.draftId ?? "",
      },
    });
  };

  // ─── Polling ──────────────────────────────────────────────

  const startPolling = (id: string) => {
    const queuedSince = Date.now();
    let resent = false;
    pollRef.current = setInterval(async () => {
      try {
        const result = await getGenerationStatus(id);

        // A JOB CAN VANISH BETWEEN REDIS AND THE WORKER (2026-09-29, session
        // 5bb85c0e): a broker blip dropped it in transit, nothing put it back,
        // and the rep watched "queued" for 7 minutes. The worker picks a job up
        // in about a second, so a long "queued" means lost. Re-send it ONCE;
        // the worker's queued->generating claim makes a duplicate harmless.
        // Past QUEUE_GIVE_UP_MS, say so rather than spin.
        if (result.status === "queued" && payloadRef.current) {
          const waited = Date.now() - queuedSince;
          if (!resent && waited >= QUEUE_RESEND_MS) {
            resent = true;
            console.warn("Job still queued; re-sending it once");
            startGeneration(payloadRef.current).catch((e) =>
              console.warn("Re-send failed:", e),
            );
          } else if (waited >= QUEUE_GIVE_UP_MS) {
            clearInterval(pollRef.current!);
            // Release the row: it would sit at "queued" with this run's price
            // and sizes on it. Cancel puts them back (QA 2026-10-29).
            cancelGeneration(id).catch(() => {});
            setStatus("failed");
            setErrorMessage(
              "The render server never picked up this job. Please try again.",
            );
            return;
          }
        }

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
          // The rep is usually talking to the customer by now, not watching
          // this screen. Fire-and-forget - see services/notify.ts for what this
          // covers and what still needs an EAS project id.
          notify(
            "Your design is ready",
            "The sunroom render finished. Tap to view it.",
          );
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
          notify("Generation failed", "The sunroom render did not finish.");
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
        draftId: sessionId ?? (params.draftId as string) ?? "",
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

  const isLoading =
    status !== "complete" && status !== "failed" && status !== "offline";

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

      {/* Scrolls when it has to: a failed render's message and checklist put
          Go back under the home bar of a 320 wide iPhone (2026-12-11). */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody} bounces={false}>
      <Column style={styles.content}>
        <StatusMark
          phase={
            status === "complete"
              ? "done"
              : status === "offline"
                ? "saved"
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

        {/* Progress, as a checklist: done, the one in progress, still to come.
            It used to be a row of five dots, which says "step 3 of 5" and
            nothing about what step 3 is. */}
        <View style={styles.progressSteps} accessibilityRole="list">
          {progressItems.map((item) => (
            <ProgressRow
              key={item.key}
              label={item.label ?? ""}
              state={item.state}
            />
          ))}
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

        {status === "offline" && (
          <View style={styles.buttonRow}>
            <Button
              label="Try again"
              icon="refresh-cw"
              variant="secondary"
              size="lg"
              onDark
              onPress={handleRetry}
            />
            <Button
              label="Go to quote"
              iconRight="arrow-right"
              size="lg"
              onPress={handleGoToQuote}
            />
          </View>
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
      </ScrollView>
    </View>
  );
}

/** One line of the progress checklist. */
function ProgressRow({ label, state }: { label: string; state: StepDotState }) {
  return (
    <View style={styles.progressRow}>
      <View
        style={[
          styles.progressMark,
          state === "done" && styles.progressMarkDone,
          state === "failed" && styles.progressMarkFailed,
          state === "current" && styles.progressMarkCurrent,
        ]}
      >
        {state === "done" ? (
          <Icon name="check" size={13} color={Colors.white} />
        ) : state === "failed" ? (
          <Icon name="x" size={13} color={Colors.white} />
        ) : state === "current" ? (
          <ActivityIndicator size="small" color={Colors.white} />
        ) : null}
      </View>
      <Text
        style={[
          styles.progressLabel,
          state === "current" && styles.progressLabelCurrent,
          state === "future" && styles.progressLabelFuture,
        ]}
      >
        {label}
      </Text>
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
type MarkPhase = "busy" | "done" | "failed" | "saved";

/**
 * The status mark at the top of the screen.
 *
 * The busy state uses ActivityIndicator, NOT a hand-rolled Animated ring.
 *
 * That is a deliberate step back from the fancier version, and the reason is
 * measured rather than assumed. On web, react-native-web renders
 * ActivityIndicator as an SVG driven by a CSS @keyframes animation (verified in
 * the running app: `playState: "running"`, a compositor-driven animation). RN's
 * `Animated` on web is driven by requestAnimationFrame on the JS thread, so it
 * stops whenever rAF does — and this screen is exactly where that hurts, since
 * it holds a rep in front of a customer for two to three minutes while a poll
 * fires every four seconds.
 *
 * Two attempts to keep the Animated ring alive (memoizing the interpolation,
 * then memo()-ing the component so status ticks could not re-render it) both
 * failed against the real app. A spinner that has to keep moving for minutes
 * should not depend on the JS thread when the platform will do it in CSS for
 * free.
 *
 * The settled mark is static for the same reason: a one-shot spring that never
 * runs would leave the mark stuck at 60% scale. The completion moment still
 * reads through the green fill, the check, and the status copy.
 */
function StatusMark({ phase }: { phase: MarkPhase }) {
  if (phase === "busy") {
    return (
      <View style={styles.mark}>
        <ActivityIndicator size="large" color={Colors.white} />
      </View>
    );
  }
  // "saved" is its own mark, neither the green tick nor the warning triangle:
  // nothing has gone wrong and nothing is finished. A spinner here would be the
  // worst of the three - it would say "still working" for something that has
  // stopped and is waiting on a cell tower.
  if (phase === "saved") {
    return (
      <View style={[styles.mark, styles.markSaved]}>
        <Icon name="cloud-off" size="hero" color={Colors.white} />
      </View>
    );
  }
  const done = phase === "done";
  return (
    <View style={[styles.mark, done ? styles.markDone : styles.markFailed]}>
      <Icon
        name={done ? "check" : "alert-triangle"}
        size="hero"
        color={Colors.white}
      />
    </View>
  );
}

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
    backgroundColor: Colors.stage,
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
    backgroundColor: "rgba(8,20,42,0.7)",
  },
  scroll: { flex: 1 },
  scrollBody: { flexGrow: 1 },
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
  // Neither success nor failure: the work is safe, the network is not there.
  markSaved: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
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
    maxWidth: 360,
    marginTop: Space.xl,
    marginBottom: Space.xxl,
    gap: Space.md,
  },
  progressRow: { flexDirection: "row", alignItems: "center", gap: Space.md },
  progressMark: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.3)",
    alignItems: "center",
    justifyContent: "center",
  },
  progressMarkCurrent: { borderColor: "transparent" },
  progressMarkDone: {
    backgroundColor: Colors.status.complete,
    borderColor: Colors.status.complete,
  },
  progressMarkFailed: {
    backgroundColor: Colors.status.failed,
    borderColor: Colors.status.failed,
  },
  progressLabel: {
    fontSize: FontSize.body,
    color: "rgba(255,255,255,0.78)",
  },
  progressLabelCurrent: { color: Colors.white, fontWeight: "600" },
  progressLabelFuture: { color: "rgba(255,255,255,0.4)" },
  wideButton: { minWidth: 240 },
  buttonRow: {
    flexDirection: "row",
    gap: Space.md,
    flexWrap: "wrap",
    justifyContent: "center",
  },
});
