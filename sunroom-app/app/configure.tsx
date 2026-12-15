import { onLivePing, pingLive } from "@/services/livePing";
import { lookConfig, warmLooks } from "@/services/previewWarm";
import {
  getWatch,
  markOverrideChange,
  onOverrideFlush,
  useWatch,
  watchOverriding,
  watchReadOnly,
  WATCH_ALLOW,
} from "@/services/watchMode";
import Money from "@/components/ui/Money";
import SaveDraftModal from "@/components/configure/SaveDraftModal";
import { renderStatus } from "@/utils/renderStatus";
import StepRail, { type RailStep } from "@/components/configure/StepRail";
import Step1Setup from "@/components/configure/steps/Step1Setup";
import Step5Walls from "@/components/configure/steps/Step5Walls";
import Step6Roof from "@/components/configure/steps/Step6Roof";
import Step9Summary from "@/components/configure/steps/Step9Summary";
import StepDeck from "@/components/configure/steps/StepDeck";
import StepLineItems from "@/components/configure/steps/StepLineItems";
import BlockedNote from "@/components/ui/BlockedNote";
import Button from "@/components/ui/Button";
import { Column, StickyFooter } from "@/components/ui/Layout";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import FlowNav from "@/components/FlowNav";
import { HeaderBack } from "@/components/AppHeader";
import { publishExampleDesign } from "@/components/ExamplesSheet";
import { publishLive } from "@/services/livePresence";
import { FLOW_STEPS, renderKey, useDesignSession } from "@/contexts/DesignSession";
import { confirmLeave, notice } from "@/utils/confirm";
import {
  autoSaveHeld,
  holdAutoSave,
  setDesignNow,
  setLeaveSaver,
  setSaveDraftOpener,
} from "@/utils/leaveSaver";
import { deckForBackend, engineeringFlags, type Option } from "@/hooks/useConfigureState";
import { footerRowNeed, footerWideNeed, useFontScale, useTextWidth } from "@/hooks/useIsPhone";
import {
  blockerTarget,
  hasKeepRegions,
  isScreenRoomLine,
  useConfigureState,
} from "@/hooks/useConfigureState";
import {
  getFullCatalog,
  getOverrideMark,
  isRowGone,
  loadDraft,
  saveDraft,
  updateDraft,
  uploadHousePhoto,
} from "@/services/api";
import { dropParkedDraft, queueDraft } from "@/services/offlineQueue";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { arDesignFrom, readArDims, wallSizesFromAr } from "@/utils/arCapture";
import { isArSupported } from "@/modules/sightline-ar";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

// Human-readable label for each absolute step number.
// configure.tsx maps visible steps → labels and passes them to StepRail.
const STEP_LABELS_MAP: Record<number, string> = {
  1: "Setup",
  2: "Demo",
  3: "Concrete",
  4: "Deck",
  5: "Walls",
  6: "Roof",
  7: "Electrical",
  8: "Misc",
  9: "Summary",
};

export default function ConfigureScreen() {
  const params = useLocalSearchParams<{
    box_x1: string;
    box_y1: string;
    box_x2: string;
    box_y2: string;
    draftId?: string;
    mountHeight?: string;
    wall_corners?: string;
    preset_wall_count?: string;
    preset_wall_combo?: string;
    preset_roof_style?: string;
    ar_dims?: string;
  }>();

  const [currentStep, setCurrentStep] = useState(1);
  // Wide enough for the steps to sit down the side with what is chosen on each
  // (landscape iPad, a laptop). Narrower gets the tab rail along the top.
  const { width: screenW, height: screenH } = useWindowDimensions();
  const textW = useTextWidth();
  const fontScale = useFontScale();
  const wide = screenW >= 1080;
  const [allOptions, setAllOptions] = useState<Option[]>([]);
  const [productLines, setProductLines] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadedDraftId, setLoadedDraftId] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const configure = useConfigureState();
  const navigation = useNavigation();
  const {
    lastRender,
    setLastRender,
    reachStep,
    setDraftId: setSessionDraftId,
    draftId: sessionDraftId,
    liveAuto,
    setLiveAuto,
    photoUri,
    setPhotoUri,
    localId,
    draftState: sessionDraftState,
    setDraftState,
    setQuoteDraft,
    rememberBaseline,
    setCapture: setSessionCapture,
    capture: sessionCapture,
    enterSavedSession,
  } = useDesignSession();
  const captureRef = useRef(sessionCapture);
  captureRef.current = sessionCapture;
  const watch = useWatch();

  // Persists the active wall tab across step navigation so returning to step 5
  // always lands on the last wall the user was editing.
  const [activeWallId, setActiveWallId] = useState<"A" | "B" | "C">("B");

  // Whenever the set of designed walls changes (wall count or AB/BC combo),
  // land on the left-most wall: A for 3-wall or 2-wall AB, B for 2-wall BC/1-wall.
  const wallIdSignature = configure.state.walls.map((w) => w.id).join("");
  useEffect(() => {
    const first = configure.state.walls[0]?.id;
    if (first) setActiveWallId(first);
  }, [wallIdSignature]);

  // The header back button on the first step goes back to the PHOTO, and it
  // loses nothing, so it no longer asks (user, 2026-10-08). It used to warn
  // that going back threw the configuration away, which was false:
  // autoSaveDraft publishes the work to the shared session (and updates the
  // row when there is one), and the memory-hydrate effect above puts it back
  // when the rep comes forward from the camera. Saving first is what makes
  // that true on every path, so Back is the same call the flow menu makes.
  const saveAndBack = async () => {
    await autoSaveRef.current();
    router.back();
  };

  // FlowNav lives in the NAVIGATION HEADER, set once per [navigation, currentStep]
  // — so whatever `autoSaveDraft` it captured is frozen until the step changes.
  // On mount that is the FIRST render's closure, whose `configure.state` is the
  // empty default because the draft has not hydrated yet. Opening a saved session
  // and jumping via the flow menu therefore serialized an EMPTY config over the
  // row: two completed sessions were wiped that way (see autoSaveDraft).
  //
  // Adding autoSaveDraft to the deps would re-run setOptions on every render, so
  // keep the handler stable and read the LATEST function out of a ref instead.
  // Seeded with a no-op rather than autoSaveDraft itself: that is declared far
  // below this point, so using it as the initial value is a temporal-dead-zone
  // error. The effect fills it in after the first render, which is before any
  // navigation can fire.
  const autoSaveRef = useRef<() => Promise<string | null>>(async () => null);
  // WHAT THE ROW HOLDS, as far as this screen knows: the draft it loaded or
  // adopted, or the last one it wrote. An auto-save sends only the top-level
  // keys that differ from it (draft_patch), so a second editor -- another tab,
  // a manager on Override -- no longer rolls back a field it never touched
  // (QA 2026-10-29, finding 14).
  const rowSavedRef = useRef<{ id: string; state: Record<string, unknown> } | null>(null);
  // The Examples button in the header filters by THIS design as it is edited.
  // Published to a store rather than passed through FlowNav, which is the
  // header and would freeze the first render's state (see the note above).
  useEffect(() => {
    publishExampleDesign(localId, configure.state);
  }, [localId, configure.state]);
  useEffect(() => {
    autoSaveRef.current = autoSaveDraft;
    designNowRef.current = () => ({
      stateJson: JSON.stringify(configure.serializeForDraft()),
      corners: wallCorners,
    });
  });
  // The Home button saves through this before it leaves, so "your changes are
  // saved" is true there -- see utils/leaveSaver.ts.
  useEffect(() => setLeaveSaver(() => autoSaveRef.current()), []);
  // ...and reads what is on screen through this, to tell whether anything
  // changed since the design was opened (ExitToHome's Discard).
  const designNowRef = useRef(() => ({ stateJson: "", corners: "" }));
  useEffect(() => setDesignNow(() => designNowRef.current()), []);
  // And the Home dialog's "Save & exit" on a design with no row yet opens the
  // same save box the footer's "Save & exit" does.
  useEffect(() => setSaveDraftOpener(() => setShowSaveModal(true)), []);
  // A discard that held auto-save on its way out is over once a configurator
  // mounts again (see holdAutoSave).
  useEffect(() => holdAutoSave(false), []);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => (
        <FlowNav current={1} onBeforeNavigate={() => autoSaveRef.current()} />
      ),
      // The FIRST visible step.
      headerLeft: () =>
        currentStep === getVisibleSteps()[0] ? (
          <HeaderBack onPress={saveAndBack} label="Back to the photo" />
        ) : undefined,
    });
  }, [navigation, currentStep, configure.state.roofStyle]);

  // Mark the configurator reached so the back-nav menu enables it.
  useEffect(() => {
    reachStep(1);
  }, []);

  // Draft state
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(params.draftId ?? null);
  const [sessionName, setSessionName] = useState("");
  const [boxCoords, setBoxCoords] = useState({
    box_x1: params.box_x1 ?? "0",
    box_y1: params.box_y1 ?? "0",
    box_x2: params.box_x2 ?? "1",
    box_y2: params.box_y2 ?? "1",
  });
  const [wallCorners, setWallCorners] = useState<string>(
    params.wall_corners ?? "",
  );

  // SEE IT IN THE YARD (app/ar-capture.tsx, live mode) can retake the photo
  // where the design stands, and comes back here with a new capture in the
  // params of THIS screen rather than mounting a new one. Pick it up like a
  // re-plot: the points, the box and the measured sizes, then save the row.
  const arOk = useState(isArSupported)[0];
  const seenCorners = useRef(params.wall_corners);
  const saveCornersNext = useRef(false);
  useEffect(() => {
    if (!params.wall_corners || params.wall_corners === seenCorners.current) return;
    seenCorners.current = params.wall_corners;
    setWallCorners(params.wall_corners);
    setBoxCoords({
      box_x1: params.box_x1 ?? "0",
      box_y1: params.box_y1 ?? "0",
      box_x2: params.box_x2 ?? "1",
      box_y2: params.box_y2 ?? "1",
    });
    applyArSize();
    saveCornersNext.current = true;
  }, [params.wall_corners]);
  useEffect(() => {
    if (!saveCornersNext.current) return;
    saveCornersNext.current = false;
    if (draftId) void autoSaveRef.current();
  }, [wallCorners]);
  const openArLive = () => {
    // A new room deck lifts the room: the rep marks the ground, the room stands on the deck.
    const deckIn = deckForBackend(configure.state, allOptions)?.elevIn ?? 0;
    const d = arDesignFrom(configure.state, deckIn / 12);
    if ("issue" in d) {
      notice(d.issue);
      return;
    }
    router.push({ pathname: "/ar-capture", params: { mode: "live", design: JSON.stringify(d), draftId: draftId ?? "" } });
  };

  // Keep the shared session's draftId in sync so the back-nav menu can route to
  // any screen with the right row.
  useEffect(() => {
    if (draftId) setSessionDraftId(draftId);
  }, [draftId]);
  // ...and the other way: the camera's live row can land AFTER the rep has
  // already confirmed their points and arrived here (a slow upload). Adopt it,
  // so the auto-save starts writing to it.
  useEffect(() => {
    if (!draftId && sessionDraftId) setDraftId(sessionDraftId);
  }, [sessionDraftId]);

  // THE ROW IS GONE (2026-10-28, Kevin's Surface, 27b12e8c). The Home
  // dialog's Discard deleted the live row, the rep came back to the design
  // (browser back carries ?draftId=), and every save after that 404'd:
  // auto-saves parked a dead id, Generate died at "Saving the design", and
  // Save draft queued it and sent him Home with the design missing. A 404
  // is final, so drop the id: the work stays on screen and in the session,
  // and the next Save or Generate makes a new row (create, as for a new one).
  const forgetDeadRow = () => {
    setDraftId(null);
    setSessionDraftId(null);
    setLiveAuto(false);
  };

  // Where the rep is, for a watching manager (services/livePresence).
  useEffect(() => {
    publishLive({ step: currentStep, wall: activeWallId });
  }, [currentStep, activeWallId]);

  // ─── Visible step logic ────────────────────────────────────────────────────
  // Step 5 (wall config) is skipped for roof_only (no walls to configure).
  // Step 6 (roof config) is skipped for under_existing (no new roof).
  // Step 1 STAYS for roof_only (user, 2026-10-08), showing only the product
  // line picker so the rep can still change it; the roof SHAPE is asked on
  // the Roof step.

  const getVisibleSteps = (): number[] => {
    const roofStyle = configure.state.roofStyle;
    return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((s) => {
      if (s === 5 && roofStyle === "roof_only") return false;
      if (s === 6 && roofStyle === "under_existing") return false;
      return true;
    });
  };

  // Snap away from hidden steps when roofStyle changes
  useEffect(() => {
    const visible = getVisibleSteps();
    if (!visible.includes(currentStep)) {
      const nearestPrev = [...visible].reverse().find((s) => s < currentStep);
      setCurrentStep(nearestPrev ?? visible[0]);
    }
  }, [configure.state.roofStyle]);

  // ─── Load catalog ──────────────────────────────────────────────────────────
  // Pre-set wall count and combo from camera screen selection
  // What the camera screen just told us. ONE definition, because it has to run
  // in three places — on mount, and again after EITHER hydration path, since a
  // hydrate restores the row's older answer over the top of it.
  const applyCapturePresets = () => {
    const count = parseInt(params.preset_wall_count ?? "");
    if (count === 1 || count === 2 || count === 3) {
      configure.setNumberOfWalls(count);
      // The combo picks which two walls render — applies to 2- AND 3-wall rooms.
      if (
        (count === 2 || count === 3) &&
        (params.preset_wall_combo === "AB" || params.preset_wall_combo === "BC")
      ) {
        configure.setWallCombo(params.preset_wall_combo);
      }
    }
    // Pre-select the roof style from the camera build-type. Roof-only clears
    // the walls (setRoofStyle does it), which is exactly right: a patio cover
    // has none, and Step 5 hides itself.
    if (params.preset_roof_style === "roof_only") {
      configure.setRoofStyle("roof_only");
    }
    // Pre-select the roof style from the camera build-type (under-existing).
    // The existing roof's SHAPE is not a camera preset any more: the walls
    // step asks it (user, 2026-10-28). Reading the param here would put a
    // re-plot's stale value back over the rep's Step 5 answer.
    if (params.preset_roof_style === "under_existing") {
      configure.setRoofStyle("under_existing");
    }
    applyArSize();
  };

  // AR CAPTURE (app/ar-capture.tsx): ARKit measured the room, and the capture's
  // points are a box of exactly that size, so the walls start there. Only on
  // the navigation that carries it, and re-applied after a hydrate like the
  // presets above, because the measurement is newer than the row's last save.
  const applyArSize = () => {
    const dims = readArDims(params.ar_dims);
    if (!dims) return;
    const combo =
      params.preset_wall_combo === "AB" || params.preset_wall_combo === "BC" ? params.preset_wall_combo : null;
    const sizes = wallSizesFromAr(dims, { roofOnly: params.preset_roof_style === "roof_only", combo });
    if (sizes.roofOnly) {
      configure.setRoofOnlyWidthIn(sizes.roofOnly.widthIn);
      configure.setRoofOnlyDepthIn(sizes.roofOnly.depthIn);
      configure.setRoofOnlyWallHeightIn(sizes.roofOnly.heightIn);
    }
    for (const w of sizes.walls) {
      configure.setWallDimension(w.id, "widthIn", w.widthIn);
      configure.setWallDimension(w.id, "heightIn", w.heightIn, allOptions);
    }
    // Wall height and mount height are told apart in AR (user, 2026-12-13):
    // the walls are H, the roof at the house (or a gable's peak) is mount.
    if (dims.mount) configure.setMountHeight(String(Math.round(dims.mount * 12)));
    // Under an existing roof the trace says whether there is a gable or wings
    // above the walls, and the rep left them filled or not. Applied after
    // setRoofStyle("under_existing"), which starts every design walls-only.
    if (params.preset_roof_style === "under_existing" && dims.shape) {
      configure.setUnderExistingShape(dims.shape);
      if (dims.fill !== false) configure.setIncludeGableWings(true, allOptions);
    }
  };

  useEffect(() => {
    applyCapturePresets();
  }, []);

  useEffect(() => {
    const fetchCatalog = async () => {
      try {
        const data = await getFullCatalog();
        setAllOptions(data.options);
        setProductLines(data.product_lines);
      } catch (e) {
        setError("Could not load catalog. Is the backend running?");
      } finally {
        setLoading(false);
      }
    };
    fetchCatalog();
  }, []);

  // ─── Resume from memory (no row) ──────────────────────────────────────────
  // The flow menu no longer writes a draft row, so on a design that has never
  // been saved the shared session holds the ONLY copy of the configuration.
  // Without this, stepping Configure -> Photo -> Configure came back to an
  // empty configurator. Runs once: after that the live state is the truth.
  const hydratedFromMemory = useRef(false);
  // NOTHING AUTO-SAVES UNTIL THE STARTING STATE IS IN (user, 2026-10-08: a
  // refresh on the Setup step lost everything). On mount the camera presets
  // apply AT ONCE -- they give the config walls, so it stops looking empty --
  // while this restore waits for the catalog. The save-as-you-go effect saw
  // that preset-only state as an edit and, 0.6s later, published it over the
  // copy this effect was about to restore. Set here once the memory copy is
  // in (or there is none), and by the row load once IT lands; a row that
  // FAILED to load never sets it, because saving the presets over a row that
  // could not be read would blank a real design.
  const [startReady, setStartReady] = useState(false);
  useEffect(() => {
    if (params.draftId || loading || hydratedFromMemory.current) return;
    hydratedFromMemory.current = true;
    if (!sessionDraftState) {
      setStartReady(true);
      return;
    }
    const meta = sessionDraftState._meta as Record<string, string> | undefined;
    if (meta?.photoUri && !photoUri) setPhotoUri(meta.photoUri);
    if (meta?.box_x1)
      setBoxCoords({
        box_x1: meta.box_x1,
        box_y1: meta.box_y1,
        box_x2: meta.box_x2,
        box_y2: meta.box_y2,
      });
    if (meta?.wall_corners && !params.wall_corners)
      setWallCorners(meta.wall_corners);
    configure.hydrateFromDraft(sessionDraftState, allOptions);
    // Back to the step they were on (a refresh, or a hop back from Photo).
    const step = Number(meta?.step);
    if (step >= 1) setCurrentStep(step);
    // Re-apply the camera's presets AFTER hydrating: the rep may have just
    // changed the wall count on the photo screen, and that is newer than the
    // config this memory copy was serialized from.
    applyCapturePresets();
    setStartReady(true);
  }, [params.draftId, loading, sessionDraftState]);

  // ─── Load draft state when resuming ───────────────────────────────────────

  useEffect(() => {
    if (!params.draftId || loading) return;
    const fetchDraft = async () => {
      try {
        const draft = await loadDraft(params.draftId!);
        loadedRowRef.current = draft;
        seenOverrideRef.current =
          ((draft.draft_state?._meta as Record<string, string> | undefined)?.overrideAt) ?? null;
        if (draft.draft_state) rowSavedRef.current = { id: draft.id, state: draft.draft_state };
        // THE SESSION HOLDS ANOTHER DESIGN (user, 2026-10-20: a session kept
        // its points and showed another session's house). A refresh restored
        // a different design's copy, and this screen kept that design's photo
        // because it only fills the photo in when there is none -- then the
        // auto-save wrote it onto THIS row. A context naming a different row
        // is a design switch: re-seed it from the row, photo and all.
        const otherDesign = !!sessionDraftId && sessionDraftId !== draft.id;
        if (otherDesign) enterSavedSession(draft);
        if (draft.draft_state) {
          const meta = draft.draft_state._meta as
            | Record<string, string>
            | undefined;
          // Prefer a photo already set on the session (the persistent Supabase
          // house_photo_url when reopening a completed session) over the draft's
          // stored _meta.photoUri, which is a local file URI that may be stale.
          if (meta?.photoUri && (otherDesign ? !draft.house_photo_url : !photoUri))
            setPhotoUri(meta.photoUri);
          if (meta?.box_x1)
            setBoxCoords({
              box_x1: meta.box_x1,
              box_y1: meta.box_y1,
              box_x2: meta.box_x2,
              box_y2: meta.box_y2,
            });
          // Restore the plotted points (used for generation) unless fresh ones
          // came in as params (e.g. the user just re-plotted on the camera).
          if (meta?.wall_corners && !params.wall_corners)
            setWallCorners(meta.wall_corners);
          // A live row made by the camera carries _meta and nothing else.
          // Hydrating it would overwrite this new design's defaults with
          // "missing = an old draft" fallbacks (pier footings OFF, etc.).
          if (Object.keys(draft.draft_state).some((k) => k !== "_meta"))
            configure.hydrateFromDraft(draft.draft_state, allOptions);
          if (draft.auto_created) setLiveAuto(true);
          // ...then re-apply the CAMERA's presets, for the same reason the
          // points above are skipped when fresh ones arrive: the rep may have
          // just changed the wall count on the photo screen, and the row still
          // holds the old one.
          //
          // The mount effect above already applied them, but this fetch is
          // ASYNC and lands after it, so hydrateFromDraft silently won the race
          // and put the stored count back. A 3-wall capture then reached the
          // renderer alongside a 2-wall wallData, where scene.html's index
          // fallback (`pick(id, idx)`) resolved BOTH the left side wall and the
          // front wall to the same spec — one wall drawn twice, meeting itself
          // at a corner, with no front wall between them.
          applyCapturePresets();
          setStartReady(true);
          setSessionName(draft.session_name ?? "");
          setDraftId(draft.id);
          setLoadedDraftId(params.draftId!);
          // ── Re-seed the flow context after a BROWSER REFRESH ──────────────
          //
          // DesignSession is in-memory only, so a refresh on /configure wipes
          // it: draftId, lastRender and furthestStep all come back empty. The
          // config above re-hydrates from the row, but nothing ever told the
          // context a render EXISTS — and FlowNav gates Design on `lastRender`
          // and Quote on `lastRender || quoteDraft`. So both greyed out and the
          // rep was stranded on the configurator with no way back to work they
          // were looking at seconds earlier (user, 2026-09-13: "I refreshed and
          // then design and quote were suddenly greyed out").
          //
          // This is the same gap enterSavedSession was written for — the flow
          // context is filled going FORWARD, so every re-entry has to fill it
          // too — but a refresh is a re-entry path that never went through
          // Home, session detail or quote, which are the three places that call
          // it.
          //
          // ADDITIVE ON PURPOSE, and it does NOT call enterSavedSession.
          // That function ASSIGNS: it clears photoUri, capture, draftState and
          // quoteDraft and mints a new localId. Right for switching designs,
          // destructive here — the forward path (camera -> configure) can also
          // arrive with a params.draftId while the context holds a capture the
          // rep just plotted, and clearing it would throw those points away.
          // So only fill what is genuinely MISSING, and only when there is a
          // render to point at.
          const urls = (
            draft.render_urls?.length
              ? draft.render_urls
              : draft.render_url
                ? [draft.render_url]
                : []
          ).filter(Boolean) as string[];
          if (!lastRender && urls.length > 0) {
            // The key the active checkpoint's render was drawn under, derived
            // server-side. Seeding "" instead would make the design compare as
            // CHANGED for ever — "the design changed even though it really
            // didn't" — and that is the misread the two Regenerate wordings
            // exist to prevent.
            const activeKey = draft.active_render_key ?? "";
            setSessionDraftId(draft.id);
            setLastRender({
              key: activeKey,
              sessionId: draft.id,
              renderUrls: urls,
            });
            reachStep(FLOW_STEPS.length - 1);
            if (!photoUri && draft.house_photo_url)
              setPhotoUri(draft.house_photo_url);
          }
        }
      } catch (e) {
        console.warn("Could not load draft:", e);
        // The gate stays shut, as for any failed load; Save and Generate
        // still work and make a new row.
        if (isRowGone(e)) forgetDeadRow();
      }
    };
    fetchDraft();
  }, [params.draftId, loading]);

  // ─── Draft save handler ────────────────────────────────────────────────────

  // Everything the CAMERA screen owns, persisted alongside the config so
  // reopening restores the photo, the box, the plotted points and the capture
  // presets — and so re-plotting points can update the draft without disturbing
  // the wall config (which lives in draft_state, not here).
  // The house photo, uploaded to Storage so the DRAFT carries it.
  //
  // `_meta.photoUri` alone was never enough: it is the capturing device's local
  // uri (file:// in Paths.cache on a phone, data:/blob: on web), so a draft
  // opened by a second rep showed no photo at all, and the OS can empty that
  // cache under the first rep too. Only house_photo_url survives either.
  //
  // Uploaded at most ONCE per photo. autoSaveDraft fires on every flow-menu
  // jump, and re-PUTting several megabytes each time would make the whole
  // wizard feel broken on a driveway connection.
  const uploadedPhoto = useRef<{ src: string; url: string } | null>(null);
  const ensurePhotoUploaded = async (): Promise<string> => {
    if (!photoUri) return "";
    if (/^https?:/i.test(photoUri)) return photoUri; // already durable
    if (uploadedPhoto.current?.src === photoUri) return uploadedPhoto.current.url;
    // Keyed by localId, not a timestamp: one stable object per design, so
    // re-plotting points overwrites it instead of littering the bucket.
    const url = await uploadHousePhoto(photoUri, `draft-${localId}`);
    uploadedPhoto.current = { src: photoUri, url };
    return url;
  };

  // Never let a failed upload block a save. With no signal the draft still has
  // to be written; it keeps today's behaviour (local uri in _meta) and the next
  // save with signal fills house_photo_url in.
  const photoUrlForSave = async (): Promise<string> => {
    try {
      return await ensurePhotoUploaded();
    } catch (e) {
      console.warn("House photo upload failed; saving draft without it:", e);
      return "";
    }
  };

  const buildMeta = () => ({
    photoUri,
    ...boxCoords,
    wall_corners: wallCorners,
    preset_wall_count: String(configure.state.numberOfWalls ?? ""),
    preset_wall_combo: configure.state.wallCombo ?? "",
    preset_roof_style:
      configure.state.roofStyle === "under_existing" ? "under_existing" : "",
    preset_existing_roof: configure.state.underExistingShape ?? "",
    // Which step the rep was on, so a refresh puts them back there.
    step: String(currentStep),
    // A watching manager's override: what the rep's screen polls for.
    ...(watchOverriding(draftId) ? { overrideAt: new Date().toISOString() } : {}),
  });

  // Silently persists the current configuration to the draft row, inferring a
  // name the same way Generate's auto-save does. Used before generating and
  // before jumping away via the flow-nav menu, so in-progress edits (line
  // items, customer info, wall config) are never silently lost just because
  // the user hopped to Design/Quote instead of pressing Generate/Save.

  // The emptiness rule, in one place: both the save and the offline queue have
  // to refuse the same thing. An auto-save is a convenience and must never be
  // able to replace a real configuration with a blank one - that destroyed two
  // completed sessions (8b59c26f, 89f67fd9).
  // A PATIO COVER has no product line and no walls BY DESIGN, so it used to
  // read as empty and was never auto-saved at all (user, 2026-10-15). Choosing
  // Roof Only is itself a configuration. The camera's preset applies it before
  // the row loads, which is what startReady is for.
  const looksEmptyConfig = (state: any) =>
    state.roofStyle !== "roof_only" &&
    !state.selectedProductLine &&
    ((state.walls as unknown[]) || []).length === 0 &&
    (((state.screenRoom as { walls?: unknown[] }) || {}).walls || []).length === 0;

  const draftNameNow = () =>
    configure.state.customerName
      ? `${configure.state.customerName} draft`
      : sessionName || "Untitled Configuration";

  // `create` is what separates "keep my work" from "put a row in my sessions
  // list". Only Generate passes it (it needs a row to hang the render on) and
  // Save draft has its own path; the flow menu does not, so stepping back to
  // the photo no longer mints an "Untitled Configuration" nobody asked for.
  const autoSaveDraft = async (
    { create = false }: { create?: boolean } = {},
  ): Promise<string | null> => {
    let activeDraftId = draftId;
    // A WATCHING manager only looks until they press Override.
    if (watchReadOnly(activeDraftId)) return activeDraftId;
    try {
      const state = configure.serializeForDraft();

      // NEVER overwrite an existing row with an empty configuration.
      //
      // This destroyed two real completed sessions (8b59c26f, 89f67fd9): both
      // came back with only `_meta` and the three defaulted objects, no product
      // line and no walls, while still holding their renders and a five-figure
      // total. Reopening them showed a blank configurator, which is what the
      // user reported as "nothing populates" on a partner's session.
      //
      // The stale-closure cause is fixed below, but the guard stays: an
      // auto-save is a CONVENIENCE, and there is no version of it that should be
      // able to delete a config the user actually built. If the state really is
      // empty, the row already has the better copy.
      const looksEmpty = looksEmptyConfig(state);
      if (activeDraftId && looksEmpty) {
        console.warn(
          "[configure] auto-save skipped: refusing to overwrite draft " +
            `${activeDraftId} with an empty configuration`,
        );
        return activeDraftId;
      }

      const draftState = { ...state, _meta: buildMeta() };
      const name = draftNameNow();
      // Publish it: with no signal the generate screen has to park this whole
      // configuration itself, and it is far too big to pass through navigation
      // params (expo-router serializes those into the URL). It is ALSO how the
      // configurator gets its state back after a flow-menu hop when no row
      // exists — see the memory-hydrate effect above.
      setDraftState(draftState);

      // No row yet and nobody asked for one: the work is safe in the shared
      // session above, so stop here. Writing a row on every flow-menu jump is
      // what put unasked-for drafts in the rep's session list.
      if (!activeDraftId && !create) return null;

      const house_photo_url = await photoUrlForSave();
      if (activeDraftId) {
        try {
          const base = rowSavedRef.current?.id === activeDraftId ? rowSavedRef.current.state : null;
          const patch = base ? changedKeys(base, draftState) : null;
          // A manager on Override who only LOOKS (steps through, opens a
          // wall tab) moves nothing but `_meta.step`. That is not a change:
          // no save, no override ping to the rep, and Done opens no "I
          // changed your design" chat (user, 2026-10-30).
          if (patch && watchOverriding(activeDraftId) && !designChanged(base!, draftState, patch)) {
            return activeDraftId;
          }
          await updateDraft(activeDraftId, {
            session_name: name,
            ...(patch ? { draft_patch: patch } : { draft_state: draftState }),
            ...(house_photo_url ? { house_photo_url } : {}),
          });
          rowSavedRef.current = { id: activeDraftId, state: draftState };
          // Anything parked for this design is OLDER than what just landed;
          // replaying it later rolled the row back (QA 2026-10-29, finding 3).
          void dropParkedDraft({ draftId: activeDraftId, localId });
        } catch (e) {
          if (!isRowGone(e)) throw e;
          forgetDeadRow();
          if (!create) return null;
          const result = await saveDraft({
            session_name: name,
            draft_state: draftState,
            ...(house_photo_url ? { house_photo_url } : {}),
          });
          setDraftId(result.id);
          rowSavedRef.current = { id: result.id, state: draftState };
          void dropParkedDraft({ draftId: null, localId });
          return result.id;
        }
        // A manager's override tells the rep's screen to reload it.
        if (watchOverriding(activeDraftId)) {
          pingLive(activeDraftId, "override");
          markOverrideChange();
        } else pingLive(activeDraftId, "design");
      } else {
        const result = await saveDraft({
          session_name: name,
          draft_state: draftState,
          ...(house_photo_url ? { house_photo_url } : {}),
        });
        activeDraftId = result.id;
        setDraftId(activeDraftId);
        rowSavedRef.current = { id: result.id, state: draftState };
        void dropParkedDraft({ draftId: null, localId });
      }
    } catch (e) {
      console.warn("Auto-save failed:", e);
      // Park it. A rep in a driveway with one bar would otherwise lose the
      // configuration they just built, silently.
      try {
        const state = configure.serializeForDraft();
        if (!looksEmptyConfig(state) && (activeDraftId || create)) {
          setDraftState({ ...state, _meta: buildMeta() });
          await queueDraft({
            draftId: activeDraftId,
            localId: localId,
            sessionName: draftNameNow(),
            draftState: { ...state, _meta: buildMeta() },
          });
        }
      } catch (qe) {
        console.warn("Could not queue draft:", qe);
      }
    }
    return activeDraftId;
  };

  // SAVED AS THE REP WORKS, not only on a flow jump or Generate (user,
  // 2026-10-08: a refresh lost everything). The same autoSaveDraft, so the
  // same rules: with no row it only publishes to the shared session -- which
  // DesignSession keeps on the device -- and never mints an unasked-for row;
  // with a row it updates the row, empty-config guard and offline park
  // included.
  //
  // Debounced: 0.6s to the device, 3s to the server, so typing a number is
  // one write, not one per keystroke. ONLY WHILE THIS SCREEN IS FOCUSED: the
  // configurator stays mounted under the editor and quote, and a checkpoint
  // restored there must never be overwritten by this screen's older state.
  // A row design's first non-empty state is the one it was LOADED with, so
  // that one is the baseline rather than a save -- otherwise every open
  // would rewrite the row it just read.
  const savedJsonRef = useRef<string | null>(null);
  // A MANAGER'S OVERRIDE (watch screen, 2026-10-17): they wrote this row and
  // pinged "override", so reload it in place. The state change that follows
  // is theirs, already on the row: the window below keeps it from being
  // saved straight back as if the rep had made it. Silent on purpose, like
  // the bell: the manager's chat message says what changed.
  const adoptUntilRef = useRef(0);
  // The last override this screen has (the loaded row's, or one it adopted).
  const seenOverrideRef = useRef<string | null>(null);
  useEffect(() => {
    if (!draftId) return;
    let busy = false;
    const adopt = async () => {
      // The manager's own device: the watch row feed below does this job.
      if (busy || getWatch()) return;
      busy = true;
      try {
        // The rep's own edit still waiting on its debounce lands FIRST, or the
        // hydrate below would silently replace it (QA 2026-10-29, finding 14).
        const p = pendingSaveRef.current;
        if (p) {
          clearTimeout(p.t);
          pendingSaveRef.current = null;
          savedJsonRef.current = p.json;
          await autoSaveRef.current();
        }
        const draft = await loadDraft(draftId);
        if (!draft.draft_state) return;
        rowSavedRef.current = { id: draftId, state: draft.draft_state };
        seenOverrideRef.current =
          ((draft.draft_state._meta as Record<string, string> | undefined)?.overrideAt) ?? seenOverrideRef.current;
        adoptUntilRef.current = Date.now() + 500;
        configure.hydrateFromDraft(draft.draft_state, allOptions);
        setDraftState(draft.draft_state);
        // The manager may have moved the points: this screen generates from
        // wallCorners, and the camera restores from the session's capture.
        const corners = (draft.draft_state._meta as Record<string, string> | undefined)?.wall_corners;
        if (corners) {
          setWallCorners(corners);
          const c = captureRef.current;
          if (c) setSessionCapture({ ...c, wallCorners: corners });
        }
      } catch (e) {
        console.warn("Could not load the manager's change:", e);
      } finally {
        busy = false;
      }
    };
    const off = onLivePing((p) => p.id === draftId && p.kind === "override" && void adopt());
    // THE FALLBACK, and it is not optional (user, 2026-10-17: the rep only
    // saw an override after a refresh). The ping rides a socket that can be
    // down; every other live view also polls. One jsonb path every 3s.
    const t = setInterval(async () => {
      try {
        const mark = await getOverrideMark(draftId);
        if (mark && mark !== seenOverrideRef.current) void adopt();
      } catch {
        // No signal: the next tick tries again.
      }
    }, 3000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [draftId, allOptions]);

  // BACK ON THIS SCREEN, THE ROW MAY HAVE MOVED UNDER IT. This screen stays
  // mounted under the editor and the quote, where the rep can restore a saved
  // version. Coming back (the editor's Back arrow, browser back) left the OLD
  // configuration on screen, and since auto-save sends only the keys that
  // changed, the next edit made the row a mix of two versions (2026-10-29).
  // So on focus, a row that differs from what this screen last saw is
  // reloaded, exactly as an override is adopted.
  useEffect(() => {
    if (!draftId) return;
    return navigation.addListener("focus", async () => {
      const seen = rowSavedRef.current;
      if (getWatch() || !seen || seen.id !== draftId) return;
      try {
        const draft = await loadDraft(draftId);
        if (!draft.draft_state || sameJson(draft.draft_state, seen.state)) return;
        rowSavedRef.current = { id: draftId, state: draft.draft_state };
        adoptUntilRef.current = Date.now() + 500;
        configure.hydrateFromDraft(draft.draft_state, allOptions);
        setDraftState(draft.draft_state);
        const corners = (draft.draft_state._meta as Record<string, string> | undefined)?.wall_corners;
        if (corners) setWallCorners(corners);
      } catch (e) {
        console.warn("Could not check the design for changes:", e);
      }
    });
  }, [navigation, draftId, allOptions]);
  // The row exactly as loadDraft returned it, for the Home button's Discard.
  const loadedRowRef = useRef<Awaited<ReturnType<typeof loadDraft>> | null>(null);
  useEffect(() => {
    if (!startReady || !navigation.isFocused()) return;
    const state = configure.serializeForDraft();
    if (looksEmptyConfig(state)) return;
    const json = JSON.stringify([state, currentStep]);
    // A live auto row has no "as opened" state worth keeping: Discard deletes
    // it rather than writing a baseline back, and the first change must SAVE.
    if (draftId && savedJsonRef.current === null && !liveAuto) {
      savedJsonRef.current = json;
      // THE DESIGN AS THE REP OPENED IT, so Home can offer to discard what
      // changed since. Here and not in fetchDraft because the comparison needs
      // the HYDRATED serialization: an older draft gains default keys on
      // hydrate, and those are not the rep's changes. rememberBaseline keeps
      // the first copy per row, so re-entering this screen mid-visit (Tweak and
      // the flow menu both mount it fresh) never moves it.
      const row = loadedRowRef.current;
      if (row && row.id === draftId && row.draft_state) {
        const meta = (row.draft_state._meta ?? {}) as Record<string, string>;
        rememberBaseline({
          id: row.id,
          draftState: row.draft_state,
          sessionName: row.session_name ?? "",
          housePhotoUrl: row.house_photo_url ?? null,
          activeCheckpoint: row.active_checkpoint ?? null,
          renders: [
            ...(row.render_urls ?? []),
            ...(row.render_url ? [row.render_url] : []),
            ...(lastRender?.renderUrls ?? []),
          ],
          totalPrice: row.total_price,
          captureImageUrl: row.capture_image_url,
          stateJson: JSON.stringify(state),
          corners: meta.wall_corners ?? "",
        });
        // The other screens compare against DesignSession.draftState, which
        // until now held the RAW row (enterSavedSession). Hydrating adds
        // default keys to 54 of 60 real drafts, so quote -> Edit -> back ->
        // Home said "Save your changes?" with nothing touched (user,
        // 2026-10-28). Publish the hydrated copy, the same form as the baseline.
        setDraftState({ ...state, _meta: buildMeta() });
      }
      return;
    }
    if (Date.now() < adoptUntilRef.current) {
      savedJsonRef.current = json;
      return;
    }
    if (json === savedJsonRef.current) return;
    if (watchReadOnly(draftId)) {
      savedJsonRef.current = json;
      return;
    }
    const t = setTimeout(
      () => {
        pendingSaveRef.current = null;
        if (!navigation.isFocused() || autoSaveHeld()) return;
        savedJsonRef.current = json;
        void autoSaveRef.current();
      },
      // 1.5s to the row: a manager may be watching live (2026-10-15).
      draftId ? 800 : 600,
    );
    pendingSaveRef.current = { t, json };
    return () => clearTimeout(t);
  }, [configure.state, currentStep, draftId, startReady]);

  // RE-PLOTTED POINTS SAVE AT ONCE (2026-10-17). Confirm on the camera lands
  // here with params.wall_corners and an unchanged config, so the change-driven
  // save above never fired: the row kept the old points until the next edit,
  // and a watching manager (or the rep, after a manager's Override) never saw
  // the move.
  const savedCornersRef = useRef(false);
  useEffect(() => {
    if (!startReady || !draftId || !params.wall_corners || savedCornersRef.current) return;
    const row = loadedRowRef.current;
    if (!row || (row.draft_state?._meta as Record<string, string> | undefined)?.wall_corners === params.wall_corners) return;
    savedCornersRef.current = true;
    void autoSaveRef.current();
  }, [startReady, draftId]);

  // Done under Override must land the last edit before going read-only.
  const pendingSaveRef = useRef<{ t: ReturnType<typeof setTimeout>; json: string } | null>(null);
  useEffect(
    () =>
      onOverrideFlush(async () => {
        const p = pendingSaveRef.current;
        if (!p) return;
        clearTimeout(p.t);
        pendingSaveRef.current = null;
        savedJsonRef.current = p.json;
        await autoSaveRef.current();
      }),
    [],
  );

  // WATCHING (2026-10-17): the rep's row, live. The WatchBar polls it; adopt
  // each new copy unless the manager has an edit of their own on its way.
  // Following moves this screen to the rep's step and wall.
  const adoptedRef = useRef("");
  const watchRow = watch && watch.id === draftId ? watch.row : null;
  useEffect(() => {
    const ds = watchRow?.draft_state;
    if (!ds || !Object.keys(ds).some((k) => k !== "_meta")) return;
    if (pendingSaveRef.current) return;
    const json = JSON.stringify(ds);
    if (json === adoptedRef.current) return;
    adoptedRef.current = json;
    adoptUntilRef.current = Date.now() + 500;
    configure.hydrateFromDraft(ds, allOptions);
    if (draftId) rowSavedRef.current = { id: draftId, state: ds };
    // Not under Override: then the points here may be ones the manager just
    // confirmed on the camera, newer than the row (they would save the old).
    const corners = (ds._meta as Record<string, string> | undefined)?.wall_corners;
    if (corners && !watch?.override) setWallCorners(corners);
  }, [watchRow?.draft_state, allOptions]);
  useEffect(() => {
    const live = watchRow?.live;
    if (!watch?.follow || live?.screen !== "configure") return;
    if (live.step) setCurrentStep(live.step);
    if (live.wall === "A" || live.wall === "B" || live.wall === "C") setActiveWallId(live.wall);
  }, [watch?.follow, watchRow?.live?.step, watchRow?.live?.wall, watchRow?.live?.screen]);

  const savingDraftRef = useRef(false);
  const handleSaveDraft = async (name: string) => {
    // State updates are asynchronous; the ref also guards same-tick submissions.
    if (savingDraftRef.current) return;
    savingDraftRef.current = true;
    try {
    setIsSavingDraft(true);
    try {
      const state = configure.serializeForDraft();
      const draftState = {
        ...state,
        _meta: buildMeta(),
      };
      const house_photo_url = await photoUrlForSave();

      // A row deleted under the rep (forgetDeadRow) is saved as a new one.
      const saved = draftId
        ? await updateDraft(draftId, {
            session_name: name,
            draft_state: draftState,
            ...(house_photo_url ? { house_photo_url } : {}),
            // The rep pressed Save: a live auto row becomes a real session.
            confirm: true,
          }).catch((e) => {
            if (isRowGone(e)) return null;
            throw e;
          })
        : null;
      if (!saved) {
        const result = await saveDraft({
          session_name: name,
          draft_state: draftState,
          ...(house_photo_url ? { house_photo_url } : {}),
        });
        setDraftId(result.id);
      }
      setLiveAuto(false);
      pingLive(draftId, "design");

      setSessionName(name);
      setShowSaveModal(false);
      router.replace("/");
    } catch (e: any) {
      console.error("Save draft failed:", e);
      // Explicit saves queue too, and SAY so - the rep has to know whether the
      // thing they just pressed Save on actually exists anywhere yet.
      try {
        await queueDraft({
          draftId,
          localId: localId,
          sessionName: name,
          draftState: {
            ...configure.serializeForDraft(),
            _meta: buildMeta(),
          },
        });
        setIsSavingDraft(false);
        setShowSaveModal(false);
        notice(
          "This draft is saved on this device and queued for sync. Return to Home with a connection to retry syncing it.",
          "Saved on this device",
        );
        router.replace("/");
        return;
      } catch (qe) {
        console.warn("Could not queue draft:", qe);
      }
      setIsSavingDraft(false);
      notice(
        `Could not save draft: ${e?.message ?? "Unknown error"}. Check that the backend is running.`,
        "Save failed",
      );
      return;
    }
    setIsSavingDraft(false);
    } finally {
      savingDraftRef.current = false;
      setIsSavingDraft(false);
    }
  };

  // ─── Navigation ───────────────────────────────────────────────────────────

  const goNext = () => {
    const visible = getVisibleSteps();
    const idx = visible.indexOf(currentStep);
    if (idx < visible.length - 1) {
      setCurrentStep(visible[idx + 1]);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  };

  const goPrev = () => {
    const visible = getVisibleSteps();
    const idx = visible.indexOf(currentStep);
    if (idx > 0) {
      setCurrentStep(visible[idx - 1]);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  };

  const goToStep = (step: number) => {
    setCurrentStep(step);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  // EVERY BLOCKER IS A PLACE TO GO, NOT JUST A COMPLAINT (user, 2026-09-27).
  // The list sits on the LAST step, so "Step 5: wall C needs a height" was an
  // instruction to go and find step 5, then find the C tab, with Generate grey
  // the whole way. Each row is a button to exactly that field now.
  //
  // The WALL is set before the step so the builder mounts on the right tab
  // rather than switching under the rep.
  const fixBlocker = (reason: string) => {
    const t = blockerTarget(reason);
    if (!t) return null;
    // The capture is re-plotted on the CAMERA, so this is the flow menu's own
    // Photo jump: publish the work, then hand the camera the row it belongs
    // to. Without that id the camera reads the arrival as a brand-new capture
    // and calls resetSession, which is the photo and the points the rep just
    // plotted. `replace`, like FlowNav, so the stack does not grow a second
    // configurator behind it.
    if (t.photo)
      return async () => {
        const id = (await autoSaveRef.current()) ?? draftId ?? "";
        router.replace({ pathname: "/camera", params: { draftId: id } });
      };
    // A step that is not on screen for this design would be a button that
    // lands nowhere. getVisibleSteps is the same list the indicator walks.
    if (!t.step || !getVisibleSteps().includes(t.step)) return null;
    const step = t.step;
    return () => {
      if (t.wallId) setActiveWallId(t.wallId);
      goToStep(step);
      scrollToAnchor(t.anchor);
    };
  };

  // Bring the FIELD into view, not just its step: the step mounts on the
  // next render, so this looks for the element for up to ~half a second and
  // gives up quietly (the rep is then at the top of the right step, which is
  // where the jump used to leave them). Web only -- nativeID is the DOM id
  // there, and web is where the reps are.
  const scrollToAnchor = (id?: string) => {
    if (!id || Platform.OS !== "web" || typeof document === "undefined") return;
    let tries = 0;
    const seek = () => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
      else if (++tries < 30) requestAnimationFrame(seek);
    };
    requestAnimationFrame(seek);
  };

  // ONE ROW PER DESIGN, even if two taps land in the same second.
  //
  // autoSaveDraft reads `draftId` out of state, so two concurrent calls both
  // see null and both POST /sessions/draft/save — two identical rows, same
  // name, same minute. That is what a rep got on an iPad at an appointment
  // (2026-09-17): the button stays enabled for the whole round trip and says
  // nothing, so a slow driveway connection reads as a missed tap and invites a
  // second one. The ref blocks the same tick; the state disables the control
  // and SHOWS the wait, which is what stops the second tap being made at all.
  // Same pattern as handleSaveDraft below.
  const generatingRef = useRef(false);
  const [isGenerating, setIsGenerating] = useState(false);

  // THREE ways out of the configurator, one set of params for all of them:
  //   "preview"  — the free composite drawn onto the house photo.
  //   "scene"    — the free rotating 3D view. Same screen, viewer only: it
  //                skips the Puppeteer composite, so it is the quick look.
  //   "generate" — straight to the AI run, the one tap that spends credits.
  const handleGenerate = async (
    dest: "preview" | "scene" | "generate" = "preview",
  ) => {
    if (generatingRef.current) return;
    generatingRef.current = true;
    setIsGenerating(true);
    try {
      await runGenerate(dest);
    } finally {
      generatingRef.current = false;
      setIsGenerating(false);
    }
  };

  // WARM BOTH FREE LOOKS WHILE THE REP WORKS (user, 2026-10-26). 1.5s after
  // the design stops changing, and only once it could be previewed, upload the
  // photo, solve the 3D scene, render the composite and fetch the viewer's
  // assets, so "See in 3D" / "See it on the photo" find them done. The SAME
  // params the buttons send (buildGenerateParams + the capture), read through
  // the same caches by preview.tsx and SceneViewer. Web only, focused only:
  // this screen stays mounted under the editor and the quote.
  useEffect(() => {
    if (Platform.OS !== "web" || !startReady || !photoUri || !allOptions.length) return;
    if (!navigation.isFocused() || !configure.canPreview(wallCorners, allOptions)) return;
    const t = setTimeout(() => {
      if (!navigation.isFocused()) return;
      const p = configure.buildGenerateParams(
        photoUri,
        boxCoords.box_x1,
        boxCoords.box_y1,
        boxCoords.box_x2,
        boxCoords.box_y2,
        allOptions,
      );
      warmLooks(photoUri, lookConfig({ ...p, wall_corners: wallCorners }));
    }, 1500);
    return () => clearTimeout(t);
  }, [configure.state, wallCorners, photoUri, boxCoords, allOptions, startReady]);

  const runGenerate = async (dest: "preview" | "scene" | "generate") => {
    if (!(dest === "generate" ? configure.canGenerate : configure.canPreview)(wallCorners, allOptions)) return;

    // Only GENERATING may create a row, and only because the render needs one
    // to hang on. The preview is a free 3D composite that touches no session
    // row at all, so taking that branch must leave the sessions list untouched
    // — previewing used to leave an "Untitled Configuration" behind. Either way
    // the work is published to the shared session, so the preview's own
    // Generate button still has the whole configuration behind it.
    const activeDraftId = await autoSaveDraft({ create: dest === "generate" });
    // Generating commits the design: the server clears auto_created on start.
    if (dest === "generate") setLiveAuto(false);

    const total = configure.calculateTotal(allOptions);
    const breakdown = configure.buildPriceBreakdown(allOptions);
    // The Quote is normally reached THROUGH a render. With no signal there is
    // no render, and the quote is the one thing the appointment cannot do
    // without — so the price travels in the shared session and the flow menu
    // opens Quote on the strength of it.
    setQuoteDraft({
      totalPrice: String(Math.round(total)),
      priceBreakdown: JSON.stringify(breakdown),
    });

    const generateParams = configure.buildGenerateParams(
      photoUri,
      boxCoords.box_x1,
      boxCoords.box_y1,
      boxCoords.box_x2,
      boxCoords.box_y2,
      allOptions,
    );

    // Whether anything render-affecting has moved since the last generation.
    // Changing only the customer name/email/notes or pricing line items leaves
    // this key identical.
    //
    // This USED to short-circuit: an unchanged key sent the rep back to the
    // render they already had, for free. That made Generate double as "take me
    // back to my design", which cost them the one thing they actually needed
    // some days — a second draw of the SAME configuration. gpt-image-2 is
    // stochastic, so a render can come out wrong in a way no refine can talk it
    // out of, and the only fix was to nudge a dimension and put it back to make
    // the key move (user, 2026-09-02). Generate now always generates; the key
    // only picks the wording of the confirmation, so a double-tap still cannot
    // spend by accident. Getting BACK to a render is navigation, and navigation
    // is the flow menu's Design step — one way to do it, not two.
    const key = renderKey({ ...generateParams, wall_corners: wallCorners });
    const unchanged = !!lastRender && lastRender.key === key;

    // Destinations are described on handleGenerate above. Both free ones are
    // the SAME screen, because it already owns the photo upload, the param ->
    // config mapping and the viewer; a second host for the viewer would be a
    // second answer to "what config is being shown".
    // photoUri is deliberately NOT forwarded — it lives on the shared session
    // (a data: URI would blow up the URL expo-router builds from params).
    const { photoUri: _photo, ...routeParams } = generateParams;
    const go = () =>
      router.push({
        pathname: dest === "generate" ? "/generate" : "/preview",
        params: {
          ...routeParams,
          view: dest === "scene" ? "3d" : "",
          totalPrice: String(Math.round(total)),
          priceBreakdown: JSON.stringify(breakdown),
          draftId: activeDraftId ?? "",
          wall_corners: wallCorners,
          renderKey: key,
          // What engineering refuses, so the preview's own Generate stays shut.
          engBlocked: JSON.stringify(
            engineeringFlags(configure.state)
              .filter((f) => !f.override)
              .map((f) => `Step ${f.step}: ${f.message}`),
          ),
        },
      });

    // Skipping the preview means this tap is the one that spends credits, so it
    // carries the confirmation the preview screen would otherwise show. Say
    // which of the two it is: a re-draw of the same design reads as a misfire
    // unless the modal admits nothing changed.
    if (dest === "generate" && lastRender && lastRender.renderUrls.length > 0) {
      confirmLeave(
        unchanged
          ? "Nothing has changed since your last render. Draw this same design again?"
          : "This replaces your current design render. Generate now?",
        go,
        {
          title: unchanged ? "Try another render?" : "Regenerate design?",
          confirmText: "Generate",
        },
      );
      return;
    }
    go();
  };

  // ─── Loading / error ──────────────────────────────────────────────────────

  const renderMessage = useMemo(() => {
    // The product line stands in for "there is a real config here yet". A patio
    // cover legitimately has NONE — the product line IS the wall system and a
    // cover has no walls — so this suppressed the notice on every roof-only
    // design. Same exemption generateBlockers() makes for the same reason;
    // roofStyle is what says a cover has hydrated.
    const configured =
      !!configure.state.selectedProductLine ||
      configure.state.roofStyle === "roof_only";
    if (loading || !lastRender?.renderUrls.length || !configured ||
      (params.draftId && loadedDraftId !== params.draftId)) return null;
    if (!lastRender.key) return renderStatus("", "");
    const current = configure.buildGenerateParams(
      photoUri, boxCoords.box_x1, boxCoords.box_y1, boxCoords.box_x2, boxCoords.box_y2, allOptions,
    );
    return renderStatus(lastRender.key, renderKey({ ...current, wall_corners: wallCorners }));
  }, [loading, lastRender, configure.state, params.draftId, loadedDraftId, photoUri, boxCoords, allOptions, wallCorners]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={styles.loadingText}>Loading catalog...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>{error}</Text>
      </View>
    );
  }

  // ─── Step content ─────────────────────────────────────────────────────────
  // Each step is its own component under components/configure/steps/ — this
  // screen keeps owning currentStep/allOptions/productLines/the scroll+footer
  // chrome and just dispatches to the matching step's UI.

  const renderStep = () => {
    switch (currentStep) {
      case 1:
        return <Step1Setup configure={configure} productLines={productLines} />;

      case 4:
        return <StepDeck configure={configure} allOptions={allOptions} />;
      case 2:
      case 3:
      case 7:
      case 8:
        return (
          <StepLineItems
            step={currentStep}
            configure={configure}
            allOptions={allOptions}
          />
        );

      case 5:
        return (
          <Step5Walls
            configure={configure}
            allOptions={allOptions}
            activeWallId={activeWallId}
            onActiveWallChange={setActiveWallId}
            hasKeep={hasKeepRegions(wallCorners)}
          />
        );

      case 6:
        return <Step6Roof configure={configure} allOptions={allOptions} />;

      case 9:
        return <Step9Summary configure={configure} allOptions={allOptions} />;

      default:
        return null;
    }
  };

  const total = configure.calculateTotal(allOptions);
  const visibleSteps = getVisibleSteps();
  const currentVisibleIndex = visibleSteps.indexOf(currentStep);
  const isLastStep = currentVisibleIndex === visibleSteps.length - 1;
  const isFirstStep = currentVisibleIndex === 0;
  const hasRender = !!lastRender && lastRender.renderUrls.length > 0;
  const nextLabel = STEP_LABELS_MAP[visibleSteps[currentVisibleIndex + 1]];
  const blockers = configure.generateBlockers(wallCorners, false, allOptions);

  // ── What each step holds, for the step list ────────────────────────────────
  // Read-only and derived on every render from the same state the steps edit,
  // so the list cannot disagree with the step it describes.
  const categoryFor: Record<number, string[]> = {
    2: ["demo"],
    3: ["concrete"],
    4: ["deck", "deck_options"],
    7: ["electrical"],
    8: ["miscellaneous"],
  };
  const lineStep = (step: number) => {
    const opts = allOptions.filter((o) => categoryFor[step].includes(o.category));
    const count = opts.filter((o) => configure.isLineItemChecked(o.id)).length;
    return { summary: count ? `${count} item${count === 1 ? "" : "s"}` : "None" };
  };
  const feet = (inches: string) => {
    const n = parseFloat(inches);
    if (!n) return null;
    const ft = Math.floor(n / 12);
    const rem = Math.round(n - ft * 12);
    return rem ? `${ft}' ${rem}"` : `${ft}'`;
  };
  const ROOF_NAMES: Record<string, string> = {
    studio: "Studio roof",
    gable: "Gable roof",
    under_existing: "Under existing",
    roof_only: "Patio cover",
  };
  const st = configure.state;
  // Every step's figure comes from the quote's own lines, so they add up to
  // the total (user, 2026-10-26: walls showed nothing and the steps did not sum).
  const byStep = configure.stepTotals(allOptions);
  const summaryFor = (step: number): { summary?: string | null; amount?: number } => {
    switch (step) {
      case 1:
        return {
          summary:
            [
              st.roofStyle === "roof_only" ? null : st.selectedProductLine?.product_name,
              st.roofStyle ? ROOF_NAMES[st.roofStyle] : null,
              st.roofStyle !== "roof_only" && st.numberOfWalls
                ? `${st.numberOfWalls} wall${st.numberOfWalls === 1 ? "" : "s"}`
                : null,
            ]
              .filter(Boolean)
              .join(", ") || "Not started",
        };
      case 5: {
        const walls = isScreenRoomLine(st) ? st.screenRoom.walls : st.walls;
        const sized = walls
          .map((w) => (feet(w.widthIn) ? `${w.id} ${feet(w.widthIn)}` : null))
          .filter(Boolean);
        return {
          summary: sized.length ? sized.join(", ") : "No sizes yet",
          amount: byStep[5],
        };
      }
      case 6:
        return {
          summary: st.roofType?.name ?? "No roof chosen",
          amount: byStep[6],
        };
      case 9:
        return { summary: "Review and price", amount: total };
      default:
        return categoryFor[step] ? { ...lineStep(step), amount: byStep[step] } : {};
    }
  };
  // A step only shows "needs info" once the rep has moved PAST it: on a fresh
  // design every step is incomplete, and nine red marks on arrival say nothing.
  const blockedSteps = new Set(
    blockers.map((r) => blockerTarget(r)?.step).filter(Boolean) as number[],
  );
  const railSteps: RailStep[] = visibleSteps.map((step, i) => ({
    step,
    label: STEP_LABELS_MAP[step],
    ...(wide ? summaryFor(step) : {}),
    attention:
      blockedSteps.has(step) && (i < currentVisibleIndex || isLastStep) && step !== 9,
  }));

  const stepNav = (
    <StepRail
      variant={wide ? "sidebar" : "rail"}
      steps={railSteps}
      current={currentStep}
      onSelect={goToStep}
      title={st.customerName?.trim() || sessionName || "New design"}
    />
  );
  // The FOOTER'S width in default-size text (the sidebar takes 300 of a wide
  // screen): by the screen width alone, an iPad mini at the largest standard
  // text drew the total on top of Update draft & exit (simulator, 2026-12-14).
  const footerTextW = textW * (wide ? 1 - 300 / screenW : 1);
  const footerW = footerTextW * fontScale;
  // A SHORT screen (a phone on its side, a short iPad window, or larger
  // text): the footer never shrinks, so on the last step it took all of a
  // landscape iPhone at the largest standard text and pushed its own buttons
  // off the bottom (sweep, 2026-12-14). The free-look hint goes first; the
  // buttons under it say the same thing.
  const short = screenH / fontScale < 520;
  // A phone: Back is an arrow and Next takes what is left of the row, or
  // "Next: Electrical" runs off the edge.
  const compact = screenW < 480;
  // Beside the Back arrow on a small phone (or one with larger text) the step
  // name does not fit: "Next: Concr…" on an iPhone SE (2026-12-11). The step
  // strip above already says where Next goes.
  const nextNamed = !!nextLabel && (isFirstStep || textW >= 400);
  // Narrower still (320, a zoomed or first iPhone SE, or larger text): the
  // total moves down beside Save & exit, so Back and Next/Generate get the
  // whole row ("Rege…" otherwise). The row under them was there anyway.
  const tight = textW < 360;
  // How much of a phone's row the total takes depends on the amount, so the
  // row is added up from its parts (footerRowNeed): "$13,223" left
  // "Regenerate" short on an iPhone SE ("Regener…", 2026-12-14). The step
  // name drops first; then the total moves down beside Update & exit, as on
  // a 320 phone.
  const totalText = `$${total.toLocaleString()}`;
  const nextNameFits =
    !nextNamed || !compact || textW >= footerRowNeed(tight ? null : totalText, `Next: ${nextLabel}`, !isFirstStep);
  const mainLabel = isLastStep
    ? hasRender ? "Regenerate" : "Generate"
    : nextNamed && nextNameFits ? `Next: ${nextLabel}` : "Next";
  const totalBelow = tight || (compact
    ? textW < footerRowNeed(totalText, mainLabel, !isFirstStep)
    : footerW < footerWideNeed(totalText, mainLabel, !isFirstStep, null, fontScale));
  // Off a phone, Update draft & exit joins the row only if the whole row fits,
  // added up from its parts like a phone's. A fixed width (640) let an iPad
  // mini draw an eight-digit total on top of it (simulator, 2026-12-14), and a
  // five-digit total with "Next: Electrical" needs 744, all of an iPad mini 6.
  // Otherwise the link moves to the row under.
  const saveLabel = draftId && !liveAuto ? "Update draft & exit" : "Save & exit";
  const roomy = !compact && !totalBelow && footerW >= footerWideNeed(totalText, mainLabel, !isFirstStep, saveLabel, fontScale);
  // An iPhone on its side at a larger text size: the last step's footer took
  // the whole screen and Update draft & exit fell off the bottom (sweep,
  // 2026-12-14). On a short screen the free looks take their short words and
  // the save link joins their row instead of taking one of its own.
  const freeShort = tight || (short && !compact);
  const saveInFree = isLastStep && short && !compact && !roomy && !totalBelow;
  const totalView = (
    <View style={[styles.footerTotal, totalBelow && styles.footerTotalInline]}>
      <Text style={styles.footerTotalLabel}>Total</Text>
      <Money
        hideKey="total"
        style={[styles.footerTotalValue, compact && styles.footerTotalValueCompact]}
        text={totalText}
      />
    </View>
  );

  const work = (
    <View style={styles.main}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, wide && styles.scrollContentWide]}
        keyboardShouldPersistTaps="handled"
      >
        <Column>
          {renderMessage && <View style={styles.renderStatus}>
            <Text style={styles.renderStatusTitle}>Saved render</Text>
            <Text style={styles.renderStatusText}>{renderMessage}</Text>
          </View>}
          {renderStep()}
        </Column>
      </ScrollView>

      {/* On a short screen the last step's footer (the reasons, the total and
          Generate, the free looks, the save link) took the whole screen: a
          phone on its side, or an iPhone SE at the largest text, showed
          nothing of the step (sweep, 2026-12-14). There it takes at most half
          and scrolls inside. */}
      <StickyFooter maxHeight={short && isLastStep ? Math.round(screenH * 0.5) : undefined}>
        {/* Why Preview/Generate are grey. Only on the last step, where those
            buttons actually appear - listing blockers on step 2 would just be
            noise for a form the rep has not finished filling in yet. */}
        {/* Capped, and scrolls inside: three long reasons at the largest
            text took all of a 320 x 568 iPhone, and the total and Update &
            exit fell off the bottom (sweep, 2026-12-14). */}
        {isLastStep && (
          <BlockedNote
            reasons={blockers}
            fix={fixBlocker}
            maxHeight={Math.max(48, Math.round(screenH * (short ? 0.14 : 0.25)))}
          />
        )}

        {/* ONE ROW (2026-10 redesign): the total the rep is steering on the
            left, the way forward on the right. It used to be three stacked
            full-width rows (TOTAL, Next, Save & exit), which read as a form's
            submit area rather than a running quote. */}
        <View style={[styles.footerRow, compact ? styles.footerRowCompact : styles.footerRowWrap]}>
          {!totalBelow && totalView}

          <View style={styles.footerActions}>
            {roomy && (
              <Button
                label={saveLabel}
                icon="bookmark"
                variant="ghost"
                size="lg"
                onPress={() => setShowSaveModal(true)}
              />
            )}
            {!isFirstStep && (
              <Button
                label={compact ? "" : "Back"}
                accessibilityLabel="Back"
                icon="arrow-left"
                variant="secondary"
                size="lg"
                onPress={goPrev}
              />
            )}
            {!isLastStep ? (
              <Button
                label={mainLabel}
                iconRight="arrow-right"
                size="lg"
                onPress={goNext}
                style={[styles.nextButton, compact && styles.nextButtonCompact]}
              />
            ) : (
              /* "Regenerate" once a render exists: the button no longer returns
                 the rep to it, so a label promising a fresh draw is the honest
                 one. */
              <Button
                label={mainLabel}
                iconRight={hasRender ? "refresh-cw" : "arrow-right"}
                size="lg"
                onPress={() => handleGenerate("generate")}
                loading={isGenerating}
                disabled={!configure.canGenerate(wallCorners, allOptions)}
                style={[styles.nextButton, compact && styles.nextButtonCompact]}
              />
            )}
          </View>
        </View>

        {/* The two FREE checks, in their own row so they read as a choice
            between each other rather than as two more steps beside Generate.
            They answer different questions and the rep has to be able to tell
            which is which at a glance, hence the line above them. */}
        {isLastStep && (
          <View style={styles.freeRow}>
            {!compact && !short ? (
              <Text style={styles.footerHint}>
                Free to look first: on their photo, or in 3D where you can spin
                it and step inside.
              </Text>
            ) : null}
            <View style={[styles.freeButtons, compact && styles.freeButtonsFill]} {...WATCH_ALLOW}>
              <Button
                label={freeShort ? "On photo" : "See on photo"}
                icon="image"
                variant="tinted"
                fill={compact}
                onPress={() => handleGenerate("preview")}
                disabled={!configure.canPreview(wallCorners, allOptions) || isGenerating}
              />
                <Button
                  label={freeShort ? "In 3D" : "See in 3D"}
                  icon="box"
                  variant="tinted"
                  fill={compact}
                  onPress={() => handleGenerate("scene")}
                  disabled={!configure.canPreview(wallCorners, allOptions) || isGenerating}
                />
                {arOk && (
                  <Button
                    label={freeShort ? "In the yard" : "See it in the yard"}
                    icon="map-pin"
                    variant="tinted"
                    fill={compact}
                    onPress={openArLive}
                  />
                )}
            </View>
            {saveInFree && (
              <View style={styles.freeSave}>
                <Button
                  label={draftId && !liveAuto ? "Update & exit" : "Save & exit"}
                  accessibilityLabel={saveLabel}
                  icon="bookmark"
                  variant="ghost"
                  size="sm"
                  onPress={() => setShowSaveModal(true)}
                />
              </View>
            )}
          </View>
        )}

        {((!roomy && !saveInFree) || (configure.canPreview(wallCorners, allOptions) && !isLastStep)) && (
        <View style={styles.minorRow}>
          {!roomy && !saveInFree && (
            <View style={totalBelow ? styles.minorLead : undefined}>
              {/* Tight (a small phone, or larger text): the short words, so the
                  total fits beside them instead of on a row of its own. With
                  the free links below also short, the footer on an iPhone SE
                  at the largest standard text is three rows, not five
                  (simulator, 2026-12-14). */}
              <Button
                label={draftId && !liveAuto ? (totalBelow ? "Update & exit" : "Update draft & exit") : "Save & exit"}
                accessibilityLabel={saveLabel}
                icon="bookmark"
                variant="ghost"
                size="sm"
                onPress={() => setShowSaveModal(true)}
              />
              {totalBelow && totalView}
            </View>
          )}
          {configure.canPreview(wallCorners, allOptions) && !isLastStep && (
            <View style={styles.freeMinor} {...WATCH_ALLOW}>
              <Button
                label={tight ? "On photo" : "See it on the photo now"}
                accessibilityLabel="See it on the photo now"
                icon="image"
                variant="ghost"
                size="sm"
                onPress={() => handleGenerate("preview")}
                disabled={isGenerating}
              />
                <Button
                  label={tight ? "In 3D" : "See in 3D"}
                  accessibilityLabel="See in 3D"
                  icon="box"
                  variant="ghost"
                  size="sm"
                  onPress={() => handleGenerate("scene")}
                  disabled={isGenerating}
                />
                {arOk && (
                  <Button
                    label={tight ? "In the yard" : "See it in the yard"}
                    accessibilityLabel="See it in the yard"
                    icon="map-pin"
                    variant="ghost"
                    size="sm"
                    onPress={openArLive}
                  />
                )}
            </View>
          )}
        </View>
        )}
      </StickyFooter>
    </View>
  );

  return (
    <View style={styles.container}>
      {wide ? (
        <View style={styles.split}>
          {stepNav}
          {work}
        </View>
      ) : (
        <>
          {stepNav}
          {work}
        </>
      )}

      <SaveDraftModal
        visible={showSaveModal}
        initialName={
          sessionName ||
          (configure.state.customerName
            ? `${configure.state.customerName} draft`
            : "Untitled Configuration")
        }
        isSaving={isSavingDraft}
        onSave={handleSaveDraft}
        onCancel={() => setShowSaveModal(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  split: { flex: 1, flexDirection: "row" },
  main: { flex: 1 },
  centered: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: "center",
    justifyContent: "center",
    gap: Space.md,
    padding: Space.xl,
  },
  scroll: { flex: 1 },
  scrollContent: { padding: Space.lg, paddingTop: Space.xl, paddingBottom: Space.xxl },
  scrollContentWide: { paddingHorizontal: Space.xxl },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Space.lg,
  },
  // A phone keeps the one row (it used to stack below 380 wide, three rows
  // that took half an iPhone SE): a smaller total, a tighter gap.
  footerRowCompact: { gap: Space.md },
  // Off a phone, a row that still does not fit (an unusual total, a longer
  // label) puts the buttons under the total instead of over it.
  footerRowWrap: { flexWrap: "wrap", rowGap: Space.sm },
  footerTotalValueCompact: { fontSize: FontSize.heading, letterSpacing: -0.2 },
  footerTotal: { gap: 0 },
  // paddingLeft: the minor row is pulled left by Space.md for the ghost
  // buttons' own padding; if the total wraps under Save & exit (larger text
  // on a 320 phone) it would otherwise sit on the screen edge.
  footerTotalInline: { flexDirection: "row", alignItems: "baseline", gap: Space.sm, paddingLeft: Space.md },
  minorLead: { width: "100%", paddingRight: Space.md, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" },
  footerTotalLabel: {
    fontSize: FontSize.caption,
    fontWeight: "600",
    color: Colors.text.tertiary,
  },
  footerTotalValue: {
    ...Numeric,
    fontSize: FontSize.sectionTitle,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.4,
  },
  footerActions: { flexDirection: "row", gap: Space.sm, flexShrink: 1, flexGrow: 1, justifyContent: "flex-end" },
  nextButton: { flexGrow: 1, minWidth: 168 },
  nextButtonCompact: { minWidth: 0, flexShrink: 1 },
  freeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: Space.md,
    paddingTop: Space.md,
    borderTopWidth: Hairline.base,
    borderTopColor: Colors.border,
  },
  // Wraps inside the row when it must: "See it in the yard" ran off an iPad in
  // split view (507 wide) at the largest standard text (sweep, 2026-12-14).
  freeButtons: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm, maxWidth: "100%" },
  freeSave: { marginLeft: "auto" },
  // A phone: they wrap, "See it in the yard" to a line of its own. In one row
  // the third ran off the edge of every iPhone (2026-12-11).
  freeButtonsFill: { flexGrow: 1, width: "100%", flexWrap: "wrap" },
  // maxWidth: without it the row grows to its content and never wraps: "In
  // the yard" ran off a 320-wide phone at the largest text (sweep, 2026-12-14);
  // now it takes a line of its own there.
  freeMinor: { flexDirection: "row", flexWrap: "wrap", gap: Space.xs, maxWidth: "100%" },
  footerHint: {
    flex: 1,
    minWidth: 220,
    fontSize: FontSize.small,
    color: Colors.text.secondary,
  },
  // Out into the gutter on both sides by the links' own padding, so their
  // words line up with the content edge and the last link's padding has room:
  // "On photo · In 3D · In the yard" stays one row on a 375 phone at the
  // largest standard text.
  minorRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Space.xs,
    marginLeft: -Space.md,
    marginRight: -Space.md,
    marginBottom: -Space.sm,
  },
  loadingText: { fontSize: FontSize.callout, color: Colors.text.secondary },
  renderStatus: {
    padding: Space.md,
    marginBottom: Space.lg,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    gap: Space.xs,
  },
  renderStatusTitle: { fontSize: FontSize.small, fontWeight: "600", color: Colors.text.primary },
  renderStatusText: { fontSize: FontSize.small, color: Colors.text.secondary },
  errorText: {
    fontSize: FontSize.label,
    color: Colors.status.failed,
    textAlign: "center",
  },
});

/** The top-level keys of `next` whose value differs from `base`: what an
 *  auto-save sends as draft_patch. Every key the configurator serializes is
 *  always present, so a key is never removed by leaving it out. */
/** A patch that changes the DESIGN: any config key, or the plotted points.
 *  The rest of `_meta` (step, overrideAt, photo) is bookkeeping. */
function designChanged(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
  patch: Record<string, unknown>,
): boolean {
  if (Object.keys(patch).some((k) => k !== "_meta")) return true;
  const corners = (s: Record<string, unknown>) => (s._meta as Record<string, unknown> | undefined)?.wall_corners;
  return !sameJson(corners(base), corners(next));
}

function changedKeys(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(next)) if (!sameJson(next[k], base[k])) out[k] = next[k];
  return out;
}

/** Equal as JSON, IGNORING KEY ORDER. The row comes back from Postgres jsonb,
 *  which re-orders object keys, so a plain JSON.stringify compare calls an
 *  unchanged design changed. Undefined and a missing key are the same. */
function sameJson(a: unknown, b: unknown): boolean {
  return stableJson(a) === stableJson(b);
}
function stableJson(v: unknown): string {
  return JSON.stringify(v === undefined ? null : v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.keys(x).sort().filter((k) => x[k] !== undefined).map((k) => [k, x[k]]))
      : x,
  );
}
