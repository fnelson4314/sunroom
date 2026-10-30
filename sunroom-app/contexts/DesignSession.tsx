import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  clearRecovery,
  loadRecovery,
  saveRecovery,
} from "@/services/sessionRecovery";
import { currentUserId } from "@/services/auth";

// One active design, shared across every screen so navigating between them never
// loses data. The DB draft row (draftId) is the persistent source of truth for
// the photo, plotted points, full config and customer info; this context holds
// the light cross-screen bits: which row we're on, how far the user has
// progressed (to gate the back-nav menu), and the last completed render.

// The ordered flow. index 0..n; "editor" is shown to the user as "Design".
// "generate" is a transient job screen, not a destination you jump back to —
// it's marked nonNavigable so the jump menu always shows it locked/inert.
export const FLOW_STEPS = [
  { route: "/camera", label: "Photo & Points" },
  { route: "/configure", label: "Configure" },
  { route: "/generate", label: "Generate", nonNavigable: true },
  { route: "/editor", label: "Design" },
  { route: "/quote", label: "Quote" },
] as const;

/** One completed capture, exactly as the camera screen produced it. */
export type Capture = {
  /** Normalized wall corners, the JSON the renderer takes. */
  wallCorners: string;
  wallCount: 1 | 2 | 3;
  wallCombo: "AB" | "BC" | null;
  buildType: "new_roof" | "under_existing" | "roof_only";
  /** Gone from the camera (2026-10-28: the walls step asks it as
   *  underExistingShape). Optional so an older snapshot still types. */
  existingRoof?: "studio" | "gable";
};

export type LastRender = {
  key: string;
  sessionId: string;
  renderUrls: string[];
} | null;

// The fields that determine the rendered image. Keep in sync with the
// startGeneration payload — if a field changes the picture it belongs here; if
// it only changes the quote/customer info it must not (so those edits reuse the
// render). Camera fields (photo/box/points) are included so re-plotting points
// invalidates the render, while wall config stays untouched.
const RENDER_KEY_FIELDS = [
  "photoUri",
  "box_x1",
  "box_y1",
  "box_x2",
  "box_y2",
  "productLineId",
  "wallSystem",
  "selectedOptions",
  "wallData",
  "screenOptions",
  "roofStyle",
  "roofOnlySubStyle",
  // A roof-only job has no walls, so `wallData` is "[]" and carries none of its
  // geometry — its footprint lives in these three instead. Without them the key
  // was blind to every dimension change except the mount height: nudging the
  // depth by an inch produced an identical key, so the app decided nothing had
  // changed and handed back the render it already had.
  "roofOnlyWidthIn",
  "roofOnlyDepthIn",
  "roofOnlyWallHeightIn",
  // The rest of a patio cover: post count, solid wing/gable and their material,
  // ceiling colour, gutter. One JSON field, so one entry — but it MUST be here,
  // or toggling a solid gable is a change the picture never gets.
  "roofOnlyOpts",
  "underExistingShape",
  "wallCombo",
  "includeGableWings",
  "mountHeight",
  "wallColor",
  "projectionDistance",
  "wall_corners",
] as const;

export function renderKey(params: Record<string, unknown>): string {
  return RENDER_KEY_FIELDS.map((f) => String(params[f] ?? "")).join("|~|");
}

type DesignSessionValue = {
  draftId: string | null;
  setDraftId: (id: string | null) => void;
  // The house photo for this design. Lives here and NOT in navigation params:
  // on web a captured photo is a multi-megabyte `data:` URI, and expo-router
  // serializes every param into the URL — `new URL()` then throws
  // ("... is not a valid URL") and navigation dies. Screens read it from here.
  photoUri: string;
  setPhotoUri: (uri: string) => void;
  // The whole capture: the plotted points AND the settings they were placed
  // under. Here for the same reason as photoUri — it belongs to the design, not
  // to one screen. The camera used to hold this in local state only, so walking
  // forward to Configure and back lost every tap.
  //
  // The presets travel WITH the points because they are what the points mean.
  // Restoring six 3-wall points while wallCount sat at its default of 2 drew the
  // 2-wall guide lines over them (0->5, 1->5, 4->5), which put diagonals across
  // the photo and read as the capture having been scrambled.
  capture: Capture | null;
  setCapture: (c: Capture | null) => void;
  // Furthest step reached (index into FLOW_STEPS). The back-nav menu only lets
  // you jump to steps <= this.
  furthestStep: number;
  // Advance progress to at least `step` (never moves backward).
  reachStep: (step: number) => void;
  lastRender: LastRender;
  setLastRender: (r: LastRender) => void;
  // ── Offline ───────────────────────────────────────────────────────────────
  // One id per design, stable across screens, so the offline queue can tell
  // "the configuration" and "the render request" for the SAME design apart from
  // two different designs — before either has a server id to go by.
  localId: string;
  // The last serialized configuration. Kept in memory so the generate screen
  // can park a whole render request with no signal: the config is far too big
  // for navigation params, which expo-router serializes into the URL.
  draftState: Record<string, unknown> | null;
  setDraftState: (s: Record<string, unknown> | null) => void;
  // The price and line items as last computed by the configurator. This is what
  // makes the Quote reachable with no render behind it — the whole point of an
  // offline appointment is that the customer still gets a number and a PDF.
  quoteDraft: { totalPrice: string; priceBreakdown: string } | null;
  setQuoteDraft: (q: { totalPrice: string; priceBreakdown: string } | null) => void;
  // Wipe everything when a brand-new design starts (Home → new capture).
  resetSession: (draftId?: string | null) => void;
  // Re-open an EXISTING design from its saved row (Home → session detail, or a
  // direct link / refresh on /quote). The forward flow fills this context screen
  // by screen; nothing filled it on the way back IN, so a revisited session had
  // draftId null and lastRender null — which locked Design and Quote in the flow
  // menu, made its Configure jump hydrate a BLANK configurator from draftId "",
  // and made its Photo jump call resetSession (camera treats a missing draftId
  // as a brand-new capture). Seeds the whole thing from the row instead.
  enterSavedSession: (row: SavedSessionRow) => void;
  // The saved design as it was when the rep OPENED it this time, so the Home
  // button can offer to discard what changed since (user, 2026-10-11). Kept
  // because the configurator saves to the row as the rep edits: by the time
  // they press Home the changes are already on the row, and "discard" can only
  // mean writing this copy back. See ExitToHome.
  baseline: Baseline | null;
  /** Keeps the FIRST copy for a design; a later load of the same row (which
   *  already holds the rep's edits) never replaces it. */
  rememberBaseline: (b: Baseline) => void;
  clearBaseline: () => void;
  // The row was made by the camera the moment the main photo was taken
  // (startLiveSession), so a manager can watch from the start. Until the rep
  // saves or generates it is NOT a save they asked for: Home's leave dialog
  // still says "Leave without saving?" and Discard deletes the row.
  liveAuto: boolean;
  setLiveAuto: (v: boolean) => void;
};

export type Baseline = {
  id: string;
  /** Raw from the row, for writing back. */
  draftState: Record<string, unknown>;
  sessionName: string;
  housePhotoUrl: string | null;
  activeCheckpoint: string | null;
  /** Every render url the design had when opened, to tell a NEW render (a
   *  generation, or a version switched to) from a touch-up or a picked
   *  variation, which keep these. */
  renders: string[];
  /** Undefined when the API does not return it; then it is not restored. */
  totalPrice?: number | null;
  /** The camera screenshot Print all uses. Re-plotted points write a new one
   *  at Confirm, so Discard has to put this back with the points (QA
   *  2026-10-29, finding 12). Undefined = an API without it: left alone. */
  captureImageUrl?: string | null;
  /** The configurator's own serialization right after hydrating, for the
   *  "anything changed?" comparison. Not the raw row: hydrating fills in
   *  defaults an older draft lacks, and those are not the rep's changes. */
  stateJson: string;
  /** The plotted points, which live in _meta and not in the state. */
  corners: string;
};

export type SavedSessionRow = {
  id: string;
  render_url?: string | null;
  render_urls?: string[] | null;
  house_photo_url?: string | null;
  // The active checkpoint stores the render_key its render was drawn under, so
  // a reopened design CAN know the inputs behind its own picture. Home's list
  // endpoint does not select these; that path degrades to an empty key.
  checkpoints?: { id: string; render_key?: string }[] | null;
  active_checkpoint?: string | null;
  auto_created?: boolean | null;
  // Absent on Home's list (it does not select it); present on a full row load.
  draft_state?: Record<string, unknown> | null;
};

const DesignSessionContext = createContext<DesignSessionValue>({
  draftId: null,
  setDraftId: () => {},
  photoUri: "",
  setPhotoUri: () => {},
  capture: null,
  setCapture: () => {},
  furthestStep: 0,
  reachStep: () => {},
  lastRender: null,
  setLastRender: () => {},
  localId: "",
  draftState: null,
  setDraftState: () => {},
  quoteDraft: null,
  setQuoteDraft: () => {},
  resetSession: () => {},
  enterSavedSession: () => {},
  baseline: null,
  rememberBaseline: () => {},
  clearBaseline: () => {},
  liveAuto: false,
  setLiveAuto: () => {},
});

/** A stable client-side id for a design that may not have a server id yet. */
const newLocalId = () =>
  `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function DesignSessionProvider({ children }: { children: ReactNode }) {
  const [draftId, setDraftId] = useState<string | null>(null);
  const [photoUri, setPhotoUri] = useState("");
  const [capture, setCapture] = useState<Capture | null>(null);
  const [furthestStep, setFurthestStep] = useState(0);
  const [lastRender, setLastRender] = useState<LastRender>(null);
  const [localId, setLocalId] = useState(newLocalId);
  const [draftState, setDraftState] = useState<Record<string, unknown> | null>(
    null,
  );
  const [quoteDraft, setQuoteDraft] = useState<{
    totalPrice: string;
    priceBreakdown: string;
  } | null>(null);
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const rememberBaseline = (b: Baseline) =>
    setBaseline((prev) => (prev && prev.id === b.id ? prev : b));
  const clearBaseline = () => setBaseline(null);
  const [liveAuto, setLiveAuto] = useState(false);

  const reachStep = (step: number) =>
    setFurthestStep((prev) => (step > prev ? step : prev));

  // ── Survives a refresh (services/sessionRecovery) ─────────────────────────
  // RESTORED BEFORE ANY SCREEN MOUNTS. The camera decides "brand-new capture,
  // wipe the session" on mount when it sees no photo, so a restore that landed
  // a moment later would arrive after the wipe. Children wait for the read --
  // and the wait is CAPPED and cleared in `finally`, because a gate in front of
  // the whole app that fails to clear is the AuthProvider bug this file's
  // neighbours already record.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    let done = false;
    const cap = setTimeout(() => {
      done = true;
      setRestored(true);
    }, 1500);
    (async () => {
      try {
        const snap0 = await loadRecovery();
        // Someone else's copy (see RecoverySnapshot.owner) is not restored.
        const me = snap0 ? await currentUserId() : null;
        const snap = snap0 && snap0.owner !== undefined && snap0.owner !== me ? null : snap0;
        // A copy of ANOTHER design is not restored: the page's own draftId
        // names the design it is on, and restoring a different one put that
        // design's photo under this one (user, 2026-10-20).
        const urlDraft =
          typeof window !== "undefined" && window.location
            ? new URLSearchParams(window.location.search).get("draftId")
            : null;
        if (snap && !done && !(urlDraft && snap.draftId && snap.draftId !== urlDraft)) {
          setDraftId(snap.draftId);
          setLocalId(snap.localId);
          setPhotoUri(snap.photoUri || "");
          setCapture((snap.capture as Capture | null) ?? null);
          setFurthestStep(snap.furthestStep || 0);
          setLastRender((snap.lastRender as LastRender) ?? null);
          setDraftState(snap.draftState ?? null);
          setQuoteDraft(
            (snap.quoteDraft as { totalPrice: string; priceBreakdown: string } | null) ??
              null,
          );
          setBaseline((snap.baseline as Baseline | null) ?? null);
          setLiveAuto(!!snap.liveAuto);
        }
      } finally {
        clearTimeout(cap);
        if (!done) setRestored(true);
        done = true;
      }
    })();
  }, []);

  // SAVED AS IT CHANGES, half a second after the last change. Nothing worth
  // keeping (no photo, no configuration, no row) clears it instead, which is
  // what resetSession leaves behind -- so Discard & leave and New design throw
  // the copy away with the design. Not before the restore has run, or the
  // empty first render would overwrite the copy it is about to read.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!restored) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      if (!photoUri && !draftState && !draftId) void clearRecovery();
      else
        void currentUserId().then((owner) => saveRecovery({
          owner,
          savedAt: Date.now(),
          draftId,
          localId,
          photoUri,
          capture,
          furthestStep,
          lastRender,
          draftState,
          quoteDraft,
          baseline,
          liveAuto,
        }));
    }, 500);
  }, [restored, draftId, localId, photoUri, capture, furthestStep, lastRender, draftState, quoteDraft, baseline, liveAuto]);

  const enterSavedSession = (row: SavedSessionRow) => {
    // Already the active design — mid-flow (editor → quote) this fires with the
    // session we are ALREADY on, and re-seeding would replace a lastRender that
    // carries a real renderKey with one keyed "", losing Generate's reuse check.
    // The row's own config, so screens off the configurator (the Examples
    // filter on the quote) see this design at once (user, 2026-10-25). Only a
    // row-less design is hydrated from this copy, so it cannot override a load.
    const rowState = row.draft_state ?? null;
    if (row.id === draftId) {
      if (rowState && !draftState) setDraftState(rowState);
      return;
    }
    setDraftId(row.id);
    setLiveAuto(!!row.auto_created);
    // A different design: its own queue identity, and none of the previous
    // one's config or price left behind to be quoted by mistake.
    setLocalId(newLocalId());
    setDraftState(rowState);
    setQuoteDraft(null);
    setBaseline(null);
    // Assigned, not merged: the persistent Supabase URL when the row has one,
    // otherwise CLEARED so configure falls back to the draft's own stored photo
    // — never left holding the previous design's.
    setPhotoUri(row.house_photo_url ?? "");
    // Cleared, not merged — same rule as the photo. The camera refills this
    // from the row's own _meta; holding the PREVIOUS design's points here would
    // plot them over this design's house.
    setCapture(null);
    const urls = (
      row.render_urls?.length
        ? row.render_urls
        : row.render_url
          ? [row.render_url]
          : []
    ).filter(Boolean);
    // Switching designs, so this ASSIGNS progress rather than advancing it —
    // opening a render-less draft after a completed one must not leave the
    // previous design's render showing behind the Design step.
    if (urls.length > 0) {
      // The inputs behind this render ARE known whenever the row carries its
      // checkpoints: the active one stores the render_key it was drawn under.
      // Seeding "" made every reopened design compare as CHANGED, so pressing
      // Regenerate after changing nothing said "this replaces your current
      // design render" — the misread the two wordings exist to prevent — and
      // the render-status notice could never resolve (configure returns early
      // on an empty key). Safe now that nothing reuses a render: the key only
      // picks that wording and rides onto the next checkpoint.
      const activeKey =
        row.checkpoints?.find((c) => c.id === row.active_checkpoint)?.render_key ?? "";
      setLastRender({ key: activeKey, sessionId: row.id, renderUrls: urls });
      setFurthestStep(FLOW_STEPS.length - 1);
    } else {
      setLastRender(null);
      setFurthestStep(1);
    }
  };

  const resetSession = (id: string | null = null) => {
    setDraftId(id);
    setPhotoUri("");
    setCapture(null);
    setFurthestStep(0);
    setLastRender(null);
    setLocalId(newLocalId());
    setDraftState(null);
    setQuoteDraft(null);
    setBaseline(null);
    setLiveAuto(false);
  };

  return (
    <DesignSessionContext.Provider
      value={{
        draftId,
        setDraftId,
        photoUri,
        setPhotoUri,
        capture,
        setCapture,
        furthestStep,
        reachStep,
        lastRender,
        setLastRender,
        localId,
        draftState,
        setDraftState,
        quoteDraft,
        setQuoteDraft,
        resetSession,
        enterSavedSession,
        baseline,
        rememberBaseline,
        clearBaseline,
        liveAuto,
        setLiveAuto,
      }}
    >
      {restored ? children : null}
    </DesignSessionContext.Provider>
  );
}

export const useDesignSession = () => useContext(DesignSessionContext);
