import { createContext, useContext, useState, type ReactNode } from "react";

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
};

export type SavedSessionRow = {
  id: string;
  render_url?: string | null;
  render_urls?: string[] | null;
  house_photo_url?: string | null;
};

const DesignSessionContext = createContext<DesignSessionValue>({
  draftId: null,
  setDraftId: () => {},
  photoUri: "",
  setPhotoUri: () => {},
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
});

/** A stable client-side id for a design that may not have a server id yet. */
const newLocalId = () =>
  `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function DesignSessionProvider({ children }: { children: ReactNode }) {
  const [draftId, setDraftId] = useState<string | null>(null);
  const [photoUri, setPhotoUri] = useState("");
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

  const reachStep = (step: number) =>
    setFurthestStep((prev) => (step > prev ? step : prev));

  const enterSavedSession = (row: SavedSessionRow) => {
    // Already the active design — mid-flow (editor → quote) this fires with the
    // session we are ALREADY on, and re-seeding would replace a lastRender that
    // carries a real renderKey with one keyed "", losing Generate's reuse check.
    if (row.id === draftId) return;
    setDraftId(row.id);
    // A different design: its own queue identity, and none of the previous
    // one's config or price left behind to be quoted by mistake.
    setLocalId(newLocalId());
    setDraftState(null);
    setQuoteDraft(null);
    // Assigned, not merged: the persistent Supabase URL when the row has one,
    // otherwise CLEARED so configure falls back to the draft's own stored photo
    // — never left holding the previous design's.
    setPhotoUri(row.house_photo_url ?? "");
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
      // key "" — the inputs behind this render aren't known here, so Generate
      // can never mistake it for a cache hit on the current config.
      setLastRender({ key: "", sessionId: row.id, renderUrls: urls });
      setFurthestStep(FLOW_STEPS.length - 1);
    } else {
      setLastRender(null);
      setFurthestStep(1);
    }
  };

  const resetSession = (id: string | null = null) => {
    setDraftId(id);
    setPhotoUri("");
    setFurthestStep(0);
    setLastRender(null);
    setLocalId(newLocalId());
    setDraftState(null);
    setQuoteDraft(null);
  };

  return (
    <DesignSessionContext.Provider
      value={{
        draftId,
        setDraftId,
        photoUri,
        setPhotoUri,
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
      }}
    >
      {children}
    </DesignSessionContext.Provider>
  );
}

export const useDesignSession = () => useContext(DesignSessionContext);
