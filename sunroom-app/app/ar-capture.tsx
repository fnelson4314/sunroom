// AR CAPTURE: the photo step on an iPhone or iPad that runs ARKit.
//
// Instead of tapping five or six corners on a photo, the rep stands in the
// yard and:
//   1. picks the room's shape,
//   2. points at the ground until ARKit finds it (a grid appears),
//   3. aims the centre circle at the two ends where the room meets the house
//      and sets each, then at the room's last point with the room drawn live
//      as the circle moves: the front wall (3 walls, patio cover) or, for 2
//      walls, the house's inside corner (or where the new walls meet),
//   4. sees the room drawn full size in the yard and adjusts it (its width,
//      depth and height),
//   5. steps back until the whole room is in view, holds still and takes the
//      photo.
// The room's corners are then projected through the camera ARKit reported at
// the shutter into the same _6pt/_5pt capture the camera screen writes by hand
// (utils/arCapture.ts), so Configure, the backend and the renderer are
// unchanged. The measured sizes go to Configure as ar_dims.
//
// Progress is kept as the rep goes (services/arProgress): the steps and points
// here, and the place ARKit has mapped in the native view. Coming back to this
// screen for the same design offers to pick up where they left off; "See it
// in the yard" finds the place on its own and puts the design where the room
// was measured, without setting the ends again. Builds made before
// 2026-12-11 can't save a place, so they start fresh as before (arHas).
//
// In the yard, a tap on a door or an operable window opens it, as in the 3D
// view (utils/arCapture designParts / pickMotion; the native view animates).
//
// Under an existing roof, after the room is placed the rep traces the roof's
// underside wall by wall (each aim meets that wall's plane, extended upward),
// which becomes the capture's _roofline. A one-wall nook is the opening's two
// bottom corners and its top, aimed at the same way. Things to build around
// (a column) are still marked on the photo afterwards, from the Photo step.
// "Mark points by hand" goes to the camera screen from any step.
import Button from "@/components/ui/Button";
import FlowNav from "@/components/FlowNav";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import { useIsPhone } from "@/hooks/useIsPhone";
import {
  SightlineArView,
  arHas,
  deleteArWorldMap,
  hasArWorldMap,
  hasLidar,
  isArSupported,
  type ArRay,
  type SightlineArHandle,
  type ArStatus,
} from "@/modules/sightline-ar";
import { deleteSession } from "@/services/api";
import {
  clearArProgress,
  loadArProgress,
  newArFrame,
  saveArProgress,
  savedCapture,
  savedYardRoom,
  type ArSaved,
} from "@/services/arProgress";
import { startLiveSession } from "@/services/livePresence";
import { reportError } from "@/services/observability";
import { useWatch } from "@/services/watchMode";
import {
  aimShapes,
  designParts,
  designRoom,
  pickMotion,
  resumePhase,
  resumeYardRoom,
  existingRoofFrom,
  mountShapes,
  mountTap,
  topLineWorld,
  topShapes,
  topTap,
  tracedWallShapes,
  withTopHeight,
  type TopTap,
  type ArDesign,
  arCapture,
  arRoomFromEnds,
  cornerSpan,
  feetLabel,
  outlineShapes,
  aimReach,
  AIM_MAX_FT,
  closeEnough,
  medianPoint,
  frontLineShapes,
  steadyPoint,
  cornerArcShapes,
  cornerRoomAimed,
  cornerSide,
  cornerWorld,
  groundFeet,
  groundPoint,
  guideShapes,
  pinShapes,
  roomPins,
  withEndAt,
  withCornerDepth,
  pinMove,
  movedRoom,
  alignedRoom,
  withFrontAt,
  type ArKind,
  type ArRoom,
  type ArMotion,
  type ArShape,
  type V3,
} from "@/utils/arCapture";
import { notice } from "@/utils/confirm";
import { useIsFocused } from "@react-navigation/native";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { useScreenBottom } from "@/components/ScreenFrame";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type ShapeKey = "flat" | "corner" | "nook" | "roof";
// After the two ends, the room's LAST point is aimed at too, with the room
// drawn live as the circle moves (user, 2026-12-10: the rough size typed on
// the first step placed it, and there was no good way to fix it):
//   "corner": a two-wall room, at the spot where the two new walls meet: the
//             corner goes exactly there (cornerRoomThrough);
//   "front":  a three-wall room or patio cover, at where the front wall (or
//             the front posts) will stand.
// "end": one end set again from the adjust step (which: `reaim`), the rest of
// the room kept.
// "relocate": a saved place loaded, waiting for ARKit to recognise it.
// "mount": a new roof's height at the house, aimed at the house wall.
type Phase = "shape" | "relocate" | "ground" | "ends" | "corner" | "front" | "end" | "adjust" | "top" | "mount" | "shoot" | "align";

const SHAPES: {
  key: ShapeKey;
  title: string;
  sub: string;
  icon: "square" | "corner-down-right" | "columns" | "umbrella";
  kind: ArKind;
  size: { W: number; D: number; H: number };
}[] = [
  { key: "flat", title: "3 walls", sub: "Comes out from a flat wall of the house", icon: "square", kind: "flat", size: { W: 16, D: 12, H: 8 } },
  { key: "corner", title: "2 walls in a corner", sub: "Tucked into an inside corner of the house", icon: "corner-down-right", kind: "corner", size: { W: 14, D: 12, H: 8 } },
  { key: "nook", title: "1 wall (nook)", sub: "Closes an opening with the house on three sides", icon: "columns", kind: "nook", size: { W: 10, D: 0, H: 8 } },
  { key: "roof", title: "Patio cover", sub: "A roof on posts, no walls", icon: "umbrella", kind: "flat", size: { W: 16, D: 12, H: 9 } },
];

/** Steps of 6 inches, and the sizes a room can be. */
// One inch per press, and every stepped value lands on a whole inch so
// repeated 1/12 additions do not drift.
const STEP = 1 / 12;
const clamp = (v: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, v)) * 12) / 12;

const trackingHint = (s: ArStatus | null): string | null => {
  if (!s || s.tracking === "normal") return null;
  if (s.tracking === "notAvailable") return "Starting the camera…";
  switch (s.reason) {
    case "initializing":
      return "Getting started: move the device slowly side to side.";
    case "excessiveMotion":
      return "Slow down a little.";
    case "insufficientFeatures":
      return "Not enough detail here. Point at grass, pavers or the edge of the slab, in good light.";
    case "relocalizing":
      return "Hold on, finding its place again.";
    default:
      return "Move the device slowly.";
  }
};

export default function ArCaptureScreen() {
  const params = useLocalSearchParams<{
    draftId?: string;
    preset_wall_count?: string;
    preset_wall_combo?: string;
    preset_roof_style?: string;
    /** "live": see the configured design in the yard (from Configure). */
    mode?: string;
    /** The design to draw in live mode (utils/arCapture ArDesign, JSON). */
    design?: string;
  }>();
  const live = params.mode === "live";
  const design = useMemo((): ArDesign | null => {
    if (!live || !params.design) return null;
    try {
      return JSON.parse(params.design) as ArDesign;
    } catch {
      return null;
    }
  }, [live, params.design]);
  const isPhone = useIsPhone();
  // Home bar plus anything the screen hangs below the display (ScreenFrame).
  const screenBottom = useScreenBottom();
  // The screen runs edge to edge, so the panel and the stage's message keep
  // their words off the sides themselves: an iPhone's notch held sideways, and
  // the iPhone Duo's cover screen with its status bar down the right side
  // (sweep, 2026-12-14). Off a phone the panel is the right-hand column and
  // the stage the left, so each takes only its own side's inset.
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const watch = useWatch();
  const {
    draftId: sessionDraftId,
    reachStep,
    setPhotoUri: setSessionPhoto,
    setCapture: setSessionCapture,
    setDraftId: setSessionDraftId,
    setLiveAuto,
    localId,
  } = useDesignSession();
  const draftId = params.draftId || sessionDraftId || "";

  const navigation = useNavigation();
  useLayoutEffect(() => {
    navigation.setOptions(
      live ? { title: "See it in the yard" } : { headerTitle: () => <FlowNav current={0} /> },
    );
  }, [navigation, live]);
  useEffect(() => {
    if (!live) reachStep(0);
  }, []);

  const supported = useMemo(() => isArSupported(), []);
  const lidar = useMemo(() => hasLidar(), []);
  const arRef = useRef<SightlineArHandle>(null);

  // What the camera screen had chosen, as the starting answer.
  // In live mode, what the design is.
  const [shape, setShape] = useState<ShapeKey>(
    design
      ? design.roofOnly
        ? "roof"
        : design.kind
      : params.preset_roof_style === "roof_only"
        ? "roof"
        : params.preset_wall_count === "2"
          ? "corner"
          : params.preset_wall_count === "1"
            ? "nook"
            : "flat",
  );
  // Under an existing roof (not for a patio cover, which IS a roof). In live
  // mode the design's own height is drawn, so there is nothing to trace.
  const [existingRoof, setExistingRoof] = useState(!live && params.preset_roof_style === "under_existing");
  const underExisting = existingRoof && shape !== "roof" && !live;
  const [combo, setCombo] = useState<"AB" | "BC">(
    design ? (design.walls.some((w) => w.id === "A") ? "AB" : "BC") : params.preset_wall_combo === "AB" ? "AB" : "BC",
  );
  const spec = SHAPES.find((s) => s.key === shape)!;
  /** The size the ends are read with: the design's in live mode. */
  const size = design ? { W: design.W, D: design.D, H: design.H } : spec.size;

  const [phase, setPhase] = useState<Phase>(live ? "ground" : "shape");
  const [status, setStatus] = useState<ArStatus | null>(null);
  const [firstEnd, setFirstEnd] = useState<V3 | null>(null);
  const [room, setRoom] = useState<ArRoom | null>(null);
  const [saving, setSaving] = useState(false);

  // ─── The top ───────────────────────────────────────────────────────────────
  // Traced: under an existing roof (the roof's underside, wall by wall).
  // Level: a nook under a new roof (the top of the opening, one height).
  const needsTop = !live && (underExisting || shape === "nook");
  const levelTop = shape === "nook" && !underExisting;
  const [taps, setTaps] = useState<TopTap[]>([]);
  const [topWall, setTopWall] = useState(0);
  const wallCount = room ? (room.kind === "flat" ? 3 : room.kind === "corner" ? 2 : 1) : 0;
  const wallIds: string[] =
    shape === "nook" ? ["B"] : spec.kind === "flat" ? ["A", "B", "C"] : combo === "AB" ? ["A", "B"] : ["B", "C"];
  /** The room as captured: its height read off the trace when there is one. */
  const capRoom = useMemo(
    () => (room && needsTop && !levelTop && taps.length ? withTopHeight(room, taps, false) : room),
    [room, needsTop, levelTop, taps],
  );
  /**
   * Under an existing roof, what the trace says (utils/arCapture
   * existingRoofFrom): the walls' height (the eave), the roof at its highest,
   * and the gable or wings between, filled with glass unless the rep turns
   * that off ("walls only": something above them stays).
   */
  const existing = useMemo(
    () => (underExisting && room && !levelTop && taps.length ? existingRoofFrom(room, taps) : null),
    [underExisting, room, levelTop, taps],
  );
  const [fillAbove, setFillAbove] = useState(true);
  /** A new roof's height at the house (Configure's mount height), aimed. */
  const [mount, setMount] = useState<number | null>(null);
  /**
   * A patio cover's front beam (Configure's roof-only Wall Height); null: the
   * same as at the house. The cover's own height (room.H) stays the height AT
   * THE HOUSE, which is what the renderer reads the photo's house points as
   * (server.js: the synthesized walls are the ledger's height).
   */
  const [beam, setBeam] = useState<number | null>(null);
  const canMount = !live && !underExisting && !!room && room.kind !== "nook";
  const mountAimRef = useRef<{ y: number; at: V3 } | null>(null);
  const mountAimNow =
    phase === "mount" && room && status?.rayOrigin && status.rayDirection
      ? mountTap(room, status.rayOrigin, status.rayDirection)
      : null;
  const mountAim = (mountAimRef.current =
    mountAimNow && mountAimRef.current && steadyPoint(mountAimRef.current.at, mountAimNow.at, 0.015) === mountAimRef.current.at
      ? mountAimRef.current
      : mountAimNow);
  const setMountAimed = async () => {
    if (!room) return;
    let t = mountAim;
    try {
      const a = await arRef.current?.aim();
      if (a?.origin && a.direction) t = mountTap(room, a.origin, a.direction) ?? t;
    } catch {
      // keep the status's aim
    }
    if (!t) {
      notice("Aim the circle at the house wall, above the room, where the new roof will meet it.");
      return;
    }
    const y = Math.round(t.y * 24) / 24;
    if (shape === "roof") {
      // A cover: this IS its height at the house.
      setRoom({ ...room, H: y });
      setPhase("adjust");
      return;
    }
    if (t.y < room.H + 0.25) {
      notice(
        `That's ${feetLabel(t.y)}, not above the ${feetLabel(room.H)} walls. Aim higher, where the top of the new roof will meet the house.`,
      );
      return;
    }
    setMount(y);
    setPhase("adjust");
  };
  const topAimRef = useRef<TopTap | null>(null);
  const topAimNow: TopTap | null =
    phase === "top" && room && status?.rayOrigin && status.rayDirection
      ? topTap(room, topWall, status.rayOrigin, status.rayDirection)
      : null;
  // Held while it moves under half an inch, as the ground aim is.
  const topAim: TopTap | null = (topAimRef.current =
    topAimNow &&
    topAimRef.current &&
    topAimRef.current.wall === topAimNow.wall &&
    Math.abs(topAimRef.current.y - topAimNow.y) < 0.04 &&
    Math.abs(topAimRef.current.u - topAimNow.u) * Math.max(1, room ? room.W : 1) < 0.04
      ? topAimRef.current
      : topAimNow);
  const addTap = async () => {
    if (!room) return;
    let t = topAim;
    try {
      const a = await arRef.current?.aim();
      if (a?.origin && a.direction) t = topTap(room, topWall, a.origin, a.direction) ?? t;
    } catch {
      // keep the status's aim
    }
    if (!t) {
      notice(
        shape === "nook" && levelTop
          ? "Aim the circle at the top of the opening, between its two sides."
          : `Aim the circle at the roof's underside right above wall ${wallIds[topWall]}.`,
      );
      return;
    }
    setTaps((all) => [...all, t]);
  };
  const finishTop = () => {
    if (!room || !taps.length) return;
    if (levelTop) {
      // The aimed height becomes the room's; the height stepper fine-tunes it.
      setRoom(withTopHeight(room, taps, true));
      setPhase("adjust");
      return;
    }
    setPhase("shoot");
  };

  // ─── Ground ────────────────────────────────────────────────────────────────
  const groundFound = !!status && status.planes > 0 && status.groundY != null && status.tracking === "normal";
  useEffect(() => {
    if (phase !== "ground" || !groundFound) return;
    const t = setTimeout(() => setPhase("ends"), 700);
    return () => clearTimeout(t);
  }, [phase, groundFound]);

  // ─── Aim ───────────────────────────────────────────────────────────────────
  // Where the circle meets the ground (utils/arCapture groundPoint): the plane
  // found right there when the native view reports one, else the ray meets
  // the main ground's level, held at the first end's height once it is set.
  const groundH = firstEnd ? firstEnd[1] : status?.groundY;
  // Held still while the device is (utils/arCapture steadyPoint): what is
  // drawn from it is rebuilt only when the aim really moves.
  const steadyAim = useRef<V3 | null>(null);
  const aimPoint: V3 | null = useMemo(() => {
    if (!status) return null;
    steadyAim.current = steadyPoint(steadyAim.current, groundPoint(
      {
        origin: status.rayOrigin,
        direction: status.rayDirection,
        hit: status.aim,
        localHit: status.localAim,
        estHit: status.estAim,
        wallHit: status.wallAim,
        meshHit: status.meshAim,
        meshUp: status.meshUp,
      },
      groundH,
    ));
    return steadyAim.current;
  }, [status, groundH]);
  // Fresh aims at the moment of the tap, rather than the last status: five
  // over a fifth of a second, the middle one of each axis, so a shake of the
  // hand as the button is pressed doesn't move the point.
  const freshPoint = async (): Promise<V3 | null> => {
    const got: V3[] = [];
    for (let i = 0; i < 5; i++) {
      try {
        const p = groundPoint(await arRef.current?.aim(), groundH);
        if (p) got.push(p);
      } catch {
        break;
      }
      if (i < 4) await new Promise((r) => setTimeout(r, 40));
    }
    return medianPoint(got) ?? aimPoint;
  };
  // How far off the aimed point is: a shallow look from far away puts it a
  // long way out for a little error, so the rep is asked to walk closer.
  const reach = status?.position && aimPoint ? aimReach(status.position, aimPoint) : null;
  // Measuring, a point is set from close up and looking down at it (user,
  // 2026-12-13). Putting a design in the yard only asks.
  const tooFar = !!reach && (live ? reach.feet > 12 && reach.steep < 22 : !closeEnough(reach));
  const reachLine = !reach
    ? null
    : !tooFar
      ? `${Math.round(reach.feet)} ft away.`
      : live
        ? `${Math.round(reach.feet)} ft away. Walk closer to it: from a few steps away the point lands exactly where the circle is.`
        : reach.feet > AIM_MAX_FT
          ? `${Math.round(reach.feet)} ft away. Walk to within about 6 ft of the spot to set it: from close up, looking down at it, the point lands exactly where the circle is.`
          : "Look down at the spot more steeply to set it: hold the phone a little higher, or step closer.";

  const setEnd = async () => {
    const p = await freshPoint();
    if (!p) {
      notice("Aim the circle at the ground first.");
      return;
    }
    if (!firstEnd) {
      setFirstEnd(p);
      return;
    }
    const from = status?.position;
    if (!from) return;
    const r = arRoomFromEnds(spec.kind, firstEnd, p, from, size);
    if (!r) {
      notice("Those two ends are too close together. Aim at the other end of the room.");
      return;
    }
    setRoom(design ? designRoom(r, design) : r);
    setTaps([]);
    setTopWall(0);
    side.current = 1;
    setPhase(
      needsTop && r.kind === "nook" ? "top" : live || r.kind === "nook" ? "adjust" : r.kind === "corner" ? "corner" : "front",
    );
  };

  // The room as it would be with the circle at `p` (see Phase), or null when
  // that is no room (a corner on top of an end, an end past the other).
  const [reaim, setReaim] = useState<0 | 1>(0);
  // Which side of the two ends the corner is going (utils/arCapture
  // cornerSide): held while the aim wanders back and forth over the line
  // between them, so the room doesn't flip round. Starts on the rep's side
  // each time the corner is set.
  const side = useRef<1 | -1>(1);
  const placeAt = (r: ArRoom, p: V3): ArRoom | null => {
    if (phase === "end") return withEndAt(r, reaim, p);
    if (r.kind === "corner") {
      side.current = cornerSide(r, p, side.current);
      return cornerRoomAimed(r, p, side.current);
    }
    return r.kind === "flat" ? withFrontAt(r, p) : r;
  };
  const setLast = async () => {
    if (!room) return;
    const p = await freshPoint();
    if (!p) {
      notice("Aim the circle at the ground first.");
      return;
    }
    const next = placeAt(room, p);
    if (!next) {
      notice(
        phase === "end"
          ? "That end is past the other one. Aim at where this end of the room meets the house."
          : "That's right on top of one of the ends. Aim at where the two new walls meet.",
      );
      return;
    }
    setRoom(next);
    setPhase("adjust");
  };
  const setCornerAgain = () => {
    side.current = 1;
    setPhase("corner");
  };
  // ─── Line up before the photo (utils/arCapture alignedRoom) ────────────────
  // The two ends aimed again from the photo spot, one at a time.
  const [alignAt, setAlignAt] = useState<V3[]>([]);
  const startAlign = () => {
    setAlignAt([]);
    setPhase("align");
  };
  const setAlignPoint = async () => {
    if (!room) return;
    const p = await freshPoint();
    if (!p) {
      notice("Aim the circle at where this end of the room meets the house.");
      return;
    }
    if (alignAt.length === 0) {
      setAlignAt([p]);
      return;
    }
    const { room: next, movedFt } = alignedRoom(room, [alignAt[0], p]);
    setRoom(next);
    setAlignAt([]);
    setPhase("shoot");
    const inches = Math.round(movedFt * 12);
    notice(
      inches < 1
        ? "The room was already lined up with the house."
        : `Lined up: the room moved ${inches} in to meet the points you just aimed at.`,
      "Lined up",
    );
  };
  const moveEnd = (which: 0 | 1) => {
    setReaim(which);
    setPhase("end");
  };

  const redoEnds = () => {
    setPlacedFromSaved(false);
    setFirstEnd(null);
    setRoom(null);
    setTaps([]);
    setTopWall(0);
    setPhase("ends");
  };

  // ─── What the AR view draws ────────────────────────────────────────────────
  // The room (or design) only changes when the rep changes it: kept apart from
  // the aim, which moves with every status, so the native view isn't handed a
  // fresh copy of the whole design eight times a second.
  // In the yard: the design, with what opens on a tap (its doors and sashes).
  const yardParts = useMemo(() => (capRoom && design ? designParts(capRoom, design) : null), [capRoom, design]);
  const roomShapes = useMemo(() => {
    if (!capRoom) return [];
    if (yardParts) return yardParts.shapes;
    // Green pins where the rep set the room's points stay on show.
    const pins = pinShapes(roomPins(capRoom));
    // Traced: the walls up to the roof, the gable or wings filled (or not).
    if (needsTop && !levelTop && taps.length) return [...tracedWallShapes(capRoom, taps, fillAbove), ...pins];
    // A new roof: its line on the house once the mount height is aimed.
    if (canMount && mount != null) return [...mountShapes(capRoom, mount, null), ...pins];
    return [...outlineShapes(capRoom), ...pins];
  }, [capRoom, yardParts, needsTop, levelTop, taps, fillAbove, canMount, mount]);
  // While tracing, the walls rise to the line as it goes (user, 2026-12-13:
  // "even when we tried to trace the roof line, the wings just remained
  // empty"): before, they stayed a box at the rough height under it.
  const topLayer: ArShape[] = useMemo(
    () =>
      phase === "top" && room
        ? !levelTop && taps.length
          ? [...tracedWallShapes(room, taps, fillAbove, topWall), ...topShapes(room, taps, topWall, topAim, true)]
          : [...outlineShapes(room), ...topShapes(room, taps, topWall, topAim)]
        : [],
    [phase, room, levelTop, taps, fillAbove, topWall, topAim],
  );
  const mountLayer: ArShape[] = useMemo(
    () => (phase === "mount" && room ? mountShapes(room, shape === "roof" ? null : mount, mountAim) : []),
    [phase, room, shape, mount, mountAim],
  );
  const aimLayer: ArShape[] = useMemo(() => {
    if (phase !== "ends") return [];
    // Before the second end the room's facing isn't known: point the hint
    // line from the first end toward where the rep stands.
    let out: V3 | null = null;
    if (firstEnd && status?.position) {
      const dx = status.position[0] - firstEnd[0];
      const dz = status.position[2] - firstEnd[2];
      const n = Math.hypot(dx, dz);
      if (n > 0.1) out = [dx / n, 0, dz / n];
    }
    return aimShapes(spec.kind, firstEnd, aimPoint, out, size.D);
  }, [phase, firstEnd, aimPoint, status?.position, spec.kind, size.D]);
  const placing = phase === "corner" || phase === "front" || phase === "end";
  const preview: ArRoom | null = useMemo(
    () => (placing && room ? (aimPoint && placeAt(room, aimPoint)) || room : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [placing, phase, room, aimPoint, reaim],
  );
  // The pins stay where the rep set the points (user, 2026-12-10: "the 2
  // points don't stay in place"): setting the corner, both ends as tapped;
  // setting an end again, the other end and the corner as they were. The
  // dashed curve is where the corner meets square with the ends as they are.
  const lastLayer: ArShape[] = useMemo(() => {
    if (!preview || !room) return [];
    const pins =
      phase === "corner"
        ? [room.ends[0], cornerWorld(preview), room.ends[1]]
        : phase === "end" && room.kind === "corner"
          ? [room.ends[reaim === 0 ? 1 : 0], cornerWorld(room), ...(aimPoint ? [aimPoint] : [])]
          : roomPins(preview);
    const curve = phase === "corner" && preview.kind === "corner" ? cornerArcShapes(room, side.current) : [];
    const front = phase === "front" ? frontLineShapes(preview, aimPoint) : [];
    return [...outlineShapes(preview), ...curve, ...front, ...pinShapes(pins), ...guideShapes(aimPoint)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);
  // Lining up: the room as it is now, and only the end being aimed at,
  // so it is plain which spot on the house to aim the circle at.
  const alignLayer: ArShape[] = useMemo(() => {
    if (phase !== "align" || !capRoom) return [];
    return [...outlineShapes(capRoom), ...pinShapes([capRoom.ends[alignAt.length === 0 ? 0 : 1]]), ...guideShapes(aimPoint)];
  }, [phase, capRoom, alignAt, aimPoint]);
  const shapes =
    phase === "align"
      ? alignLayer
      : phase === "adjust" || phase === "shoot"
      ? roomShapes
      : phase === "top"
        ? topLayer
        : phase === "mount"
          ? mountLayer
          : placing
            ? lastLayer
            : aimLayer;

  // ─── Pinned points (builds with "pins") ────────────────────────────────────
  // Every point the rep has set is an ARAnchor. When ARKit corrects its map as
  // the rep walks, it moves the anchors and the room follows them (pinMove),
  // instead of staying at coordinates the world has shifted under. Older
  // builds keep the plain coordinates.
  const pins: V3[] = room ? room.ends : firstEnd ? [firstEnd] : [];
  const pinsSent = useRef<V3[]>([]);
  const anchorsAt = useRef<V3[]>([]);
  const pinKey = JSON.stringify(pins);
  useEffect(() => {
    if (!arHas("pins") || pinKey === JSON.stringify(pinsSent.current)) return;
    pinsSent.current = pins;
    anchorsAt.current = pins;
    arRef.current?.pin(pins).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinKey]);
  const onPins = (now: V3[]) => {
    if (now.length !== anchorsAt.current.length) return;
    const move = pinMove(anchorsAt.current, now);
    anchorsAt.current = now;
    if (room) {
      const next = movedRoom(room, move);
      pinsSent.current = next.ends;
      setRoom(next);
    } else if (firstEnd) {
      const next = move(firstEnd);
      pinsSent.current = [next];
      setFirstEnd(next);
    }
  };

  // ─── Adjust ────────────────────────────────────────────────────────────────
  const nudge = (field: "W" | "D" | "H", by: number) => {
    if (!room) return;
    if (room.kind === "corner" && field === "D") {
      setRoom(withCornerDepth(room, clamp(room.D + by, 1, 40)));
      return;
    }
    const next = { ...room };
    if (field === "W") next.W = clamp(room.W + by, 4, 60);
    if (field === "D") next.D = clamp(room.D + by, 3, 40);
    if (field === "H") next.H = clamp(room.H + by, 6, 16);
    setRoom(next);
  };

  // ─── Live row (camera.tsx ensureLiveRow) ───────────────────────────────────
  const sessionNow = useRef({ localId, draftId: sessionDraftId });
  sessionNow.current = { localId, draftId: sessionDraftId };
  const ensureLiveRow = (uri: string) => {
    if (draftId) return;
    const forDesign = localId;
    void startLiveSession(uri, localId).then((id) => {
      if (!id) return;
      const now = sessionNow.current;
      if (now.localId !== forDesign || now.draftId) {
        void deleteSession(id).catch(() => {});
        return;
      }
      setSessionDraftId(id);
      setLiveAuto(true);
    });
  };

  // ─── Progress (services/arProgress) ────────────────────────────────────────
  const canSave = useMemo(() => supported && !watch && arHas("worldMap"), [supported, watch]);
  const idsRef = useRef({ localId, draftId });
  idsRef.current = { localId, draftId };
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const firstEndRef = useRef(firstEnd);
  firstEndRef.current = firstEnd;
  /** This session's world (see services/arProgress). */
  const frame = useRef(newArFrame());
  /** What was saved for this design when the screen opened. */
  const [saved, setSaved] = useState<ArSaved | null>(null);
  /** The photo step's "pick up where you left off" card. */
  const [offer, setOffer] = useState(false);
  const [searchSince, setSearchSince] = useState(0);
  /** The yard view put the design where it was measured, by itself. */
  const [placedFromSaved, setPlacedFromSaved] = useState(false);

  const progressPatch = (): Partial<ArSaved> | null => {
    const at = Date.now();
    if (live) return room ? { yard: { frame: frame.current, at, room } } : null;
    if (!firstEnd && !room) return null;
    return {
      capture: { frame: frame.current, at, shape, existingRoof, combo, phase, firstEnd, room, taps, topWall, fill: fillAbove, mount, beam },
    };
  };
  const saveProgress = () => {
    const patch = progressPatch();
    if (!canSave || !patch) return Promise.resolve(null);
    return saveArProgress(idsRef.current, () => patch);
  };
  useEffect(() => {
    if (!canSave || phase === "shape" || phase === "relocate" || phase === "ground") return;
    const t = setTimeout(() => void saveProgress(), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSave, phase, firstEnd, room, taps, topWall, fillAbove, mount, beam]);

  // The place ARKit has mapped, saved at each step and when the app goes to
  // the background. Never while looking for a saved place: that would save
  // the half-found one over it.
  const lastMapSave = useRef(0);
  const saveMap = async (force = false) => {
    if (!canSave || !arRef.current || phaseRef.current === "relocate" || phaseRef.current === "shape") return;
    if (!force && Date.now() - lastMapSave.current < 4000) return;
    lastMapSave.current = Date.now();
    const f = frame.current;
    try {
      const rec = await saveProgress();
      const key = rec?.map ?? (await saveArProgress(idsRef.current, () => ({})))?.map;
      if (!key) return;
      await arRef.current?.saveWorldMap(key);
      await saveArProgress(idsRef.current, () => ({ mapFrame: f, mapAt: Date.now() }));
    } catch {
      // Nothing mapped yet: the next step tries again.
    }
  };
  // The listener below outlives renders: it calls the latest saveMap, not
  // the one from when it was added (that one saved the steps as they were
  // then, over the ones set since).
  const saveMapNow = useRef(saveMap);
  saveMapNow.current = saveMap;
  /** Before leaving: a moment for the map, then go regardless. */
  const saveMapBriefly = () => Promise.race([saveMap(true), new Promise((r) => setTimeout(r, 1500))]);
  useEffect(() => {
    if ((firstEnd && phase === "ends") || (room && ["corner", "front", "adjust", "top", "shoot"].includes(phase))) {
      void saveMap();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, !!firstEnd]);
  const hasPoints = !!firstEnd || !!room;
  useEffect(() => {
    if (!canSave || !hasPoints) return;
    const sub = AppState.addEventListener("change", (st) => {
      if (st !== "active") void saveMapNow.current(true);
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSave, hasPoints]);

  /** Load the saved place and wait for ARKit to recognise it. */
  const relocate = (s: ArSaved) => {
    setPhase("relocate");
    setSearchSince(Date.now());
    arRef.current
      ?.loadWorldMap(s.map)
      .then((ok) => {
        if (!ok) {
          notice("The saved spot couldn't be opened. Set the points again.");
          startFresh();
        }
      })
      .catch(() => startFresh());
  };
  /** A new world: the saved place is let go of (it stays saved until this one is). */
  const startFresh = () => {
    frame.current = newArFrame();
    void arRef.current?.reset().catch(() => {});
    setFirstEnd(null);
    setRoom(null);
    setTaps([]);
    setTopWall(0);
    setPlacedFromSaved(false);
    setPhase("ground");
  };
  useEffect(() => {
    if (!canSave) return;
    let gone = false;
    void loadArProgress(idsRef.current).then((s) => {
      if (gone || !s || !hasArWorldMap(s.map)) return;
      setSaved(s);
      if (live) {
        // Straight to finding the place, unless the rep has started setting
        // the ends meanwhile.
        const untouched = (phaseRef.current === "ground" || phaseRef.current === "ends") && !firstEndRef.current;
        if (untouched && design && resumeYardRoom(savedYardRoom(s), design)) relocate(s);
      } else if (savedCapture(s)) {
        setOffer(true);
      }
    });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Found: the saved points are back where they were set.
  useEffect(() => {
    if (phase !== "relocate" || status?.map !== "found" || !saved) return;
    frame.current = saved.mapFrame ?? frame.current;
    if (live) {
      const r = design ? resumeYardRoom(savedYardRoom(saved), design) : null;
      if (!r) return startFresh();
      setRoom(r);
      setPlacedFromSaved(true);
      setPhase("adjust");
      return;
    }
    const c = savedCapture(saved);
    if (!c) return startFresh();
    setFirstEnd(c.firstEnd);
    setRoom(c.room);
    setTaps(c.taps ?? []);
    setTopWall(c.topWall ?? 0);
    setFillAbove(c.fill ?? true);
    setMount(c.mount ?? null);
    setBeam(c.beam ?? null);
    side.current = 1;
    setPhase(resumePhase(c.phase, !!c.room, !!c.firstEnd) as Phase);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, status?.map]);
  const pickUp = () => {
    const c = savedCapture(saved);
    if (!c || !saved) return;
    setShape(c.shape as ShapeKey);
    setExistingRoof(c.existingRoof);
    setCombo(c.combo);
    setOffer(false);
    relocate(saved);
  };
  const startNew = () => {
    setOffer(false);
    if (saved) deleteArWorldMap(saved.map);
    setSaved(null);
    void clearArProgress(idsRef.current);
  };
  const searchingLong = phase === "relocate" && searchSince > 0 && Date.now() - searchSince > 20000;

  // ─── Doors and windows open on a tap (the yard) ────────────────────────────
  const canOpen =
    !!yardParts?.motions.length && arHas("tap") && (phase === "adjust" || phase === "shoot");
  const openAt = (ray: ArRay) => {
    if (!yardParts) return;
    const unit = pickMotion(yardParts.motions, ray.origin, ray.direction);
    if (unit) void arRef.current?.toggle(unit).catch(() => {});
  };

  // ─── Shutter ───────────────────────────────────────────────────────────────
  const takePhoto = async () => {
    if (!room || !arRef.current || saving) return;
    setSaving(true);
    try {
      const photo = await arRef.current.capture();
      const capture = capRoom ?? room;
      const traced = needsTop && !levelTop ? topLineWorld(capture, taps) : null;
      // The sizes, as measured: under an existing roof the walls are the
      // eave's height and the gable or wings go up to the roof's highest
      // (mount); a new roof's mount is the height aimed at on the house.
      const ex = needsTop && !levelTop ? existingRoofFrom(capture, taps) : null;
      // A cover: its beam is Configure's wall height, and the height at the
      // house its mount height when that is higher (a studio cover's ledger;
      // a gable cover's eave is level, and its peak is asked on Configure).
      const front = beam ?? capture.H;
      // A LEVEL trace sets the walls' height too: under an existing roof the
      // height stepper is hidden, so the room's own H is only a starting guess.
      const dims = ex
        ? { H: ex.eave, ...(ex.shape ? { mount: ex.mount, shape: ex.shape, fill: fillAbove } : {}) }
        : shape === "roof"
          ? { H: front, ...(capture.H > front + 0.2 ? { mount: capture.H } : {}) }
          : canMount && mount != null
            ? { mount }
            : {};
      const result = arCapture(capture, photo, { ...(traced ? { roofline: traced } : {}), dims });
      if ("issue" in result) {
        notice(result.issue, "Take it again");
        return;
      }
      const isRoofOnly = shape === "roof";
      const wallCount = spec.kind === "flat" ? 3 : spec.kind === "corner" ? 2 : 1;
      const wallCombo = spec.kind === "corner" ? combo : null;
      const cornersJson = JSON.stringify(result.wallCorners);
      setSessionPhoto(photo.uri);
      setSessionCapture({
        wallCorners: cornersJson,
        wallCount,
        wallCombo,
        buildType: isRoofOnly ? "roof_only" : underExisting ? "under_existing" : "new_roof",
      });
      ensureLiveRow(photo.uri);
      await saveMapBriefly();
      const configureParams = {
        box_x1: String(result.box.box_x1),
        box_y1: String(result.box.box_y1),
        box_x2: String(result.box.box_x2),
        box_y2: String(result.box.box_y2),
        wall_corners: cornersJson,
        preset_wall_count: String(wallCount),
        preset_wall_combo: wallCombo ?? "",
        preset_roof_style: isRoofOnly ? "roof_only" : underExisting ? "under_existing" : "",
        ar_dims: JSON.stringify(result.dims),
        draftId,
      };
      // Live mode came from Configure: back to it with the new capture
      // (configure.tsx picks a changed wall_corners up). Otherwise the same
      // rule as camera.tsx confirmPoints: re-plotting a design replaces this
      // screen, a brand-new capture steps forward.
      if (live) router.dismissTo({ pathname: "/configure", params: configureParams });
      else if (params.draftId) router.replace({ pathname: "/configure", params: configureParams });
      else router.push({ pathname: "/configure", params: configureParams });
    } catch (e) {
      reportError(e, "ar-capture.takePhoto");
      notice("The photo couldn't be taken. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const byHand = () =>
    router.replace({
      pathname: "/camera",
      params: { draftId },
    });

  // ─── Screens ───────────────────────────────────────────────────────────────

  if (watch) {
    return (
      <View style={[styles.stage, styles.centered]}>
        <Text style={styles.stageText}>Waiting for the rep to take the photo.</Text>
      </View>
    );
  }

  if (live && !design) {
    return (
      <View style={[styles.stage, styles.centered]}>
        <Text style={styles.stageText}>There's no design to show yet.</Text>
        <Button label="Back" icon="arrow-left" onPress={() => router.back()} />
      </View>
    );
  }

  if (!supported) {
    return (
      <View style={[styles.stage, styles.centered]}>
        <Text style={styles.stageText}>This device can't measure with AR.</Text>
        {live ? (
          <Button label="Back" icon="arrow-left" onPress={() => router.back()} />
        ) : (
          <Button label="Mark points by hand" icon="crosshair" onPress={byHand} />
        )}
      </View>
    );
  }

  const hint = trackingHint(status);
  const instruction = (() => {
    switch (phase) {
      case "shape":
        return "What are you building?";
      case "relocate":
        return live ? "Finding where you measured the room" : "Finding where you left off";
      case "ground":
        return groundFound
          ? "Ground found"
          : lidar
            ? "Point at the ground where the room will go."
            : "Point at the ground where the room will go and move slowly side to side until a grid appears.";
      case "ends":
        if (spec.kind === "nook")
          return firstEnd
            ? "Now aim at the bottom of the opening's other side."
            : "Aim the circle at the bottom of one side of the opening, where the house wall meets the ground.";
        if (spec.kind === "corner")
          return firstEnd
            ? "Now aim at the other house wall, at the ground where the room's other new wall will meet it."
            : "Aim the circle at one house wall, at the ground where one of the room's new walls will meet it.";
        return firstEnd
          ? "Now aim at the other end, where the room meets the house."
          : "Aim the circle at one end of the room, on the ground where it meets the house.";
      case "corner":
        return "Now aim at the ground where the two new walls will meet. The corner goes right where the circle is.";
      case "end":
        return reaim === 0
          ? "Aim at where the room's left end meets the house. The room follows the circle."
          : "Aim at where the room's right end meets the house. The room follows the circle.";
      case "front":
        return shape === "roof"
          ? "Now aim at the ground where the front posts will stand. The cover follows the circle."
          : "Now aim at the ground anywhere along where the front wall will stand. The front wall follows the circle; its corners stay square to the house.";
      case "adjust":
        return live
          ? "This is the design, full size, where it will stand."
          : "This is the room, full size. Adjust it until it looks right.";
      case "top":
        if (levelTop) return "Aim at the top of the opening and add a point. One at each side reads it best.";
        return topWall === 0
          ? `Aim at the roof's underside above wall ${wallIds[0]}, starting where it meets the house. Add a point at each end of the wall and wherever the roof changes.`
          : `Now the underside above wall ${wallIds[topWall]}. Add a point at each end and wherever the roof changes.`;
      case "mount":
        if (shape === "roof")
          return "Aim at the house wall where the cover will meet it: where its ledger goes.";
        return room?.kind === "corner"
          ? "Aim at the house straight above one of the room's ends, where the top of the new roof will meet the house."
          : "Aim at the house wall, above the room, where the top of the new roof will meet it: where the ledger goes, or the peak of a gable.";
      case "shoot":
        return "Step back until the whole room is in view, hold still, and take the photo.";
    }
  })();

  // A new roof's mount height, beside the wall height: aimed at the house,
  // then fine-tuned. Configure asks for it either way (Mount Height).
  const mountRow = canMount ? (
    mount != null ? (
      <>
        <Stepper
          label="Roof at the house"
          value={feetLabel(mount)}
          onMinus={() => setMount((m) => (m == null ? m : clamp(m - STEP, 6, 30)))}
          onPlus={() => setMount((m) => (m == null ? m : clamp(m + STEP, 6, 30)))}
        />
        <Button label="Aim at the house again" size="sm" variant="secondary" icon="crosshair" onPress={() => setPhase("mount")} />
      </>
    ) : (
      <>
        <Text style={styles.note}>
          {shape === "roof"
            ? "The beam height is the front of the cover. Its mount height is where it meets the house."
            : "The wall height is the top of the walls at the front. The mount height is where the new roof meets the house."}
        </Text>
        <Button label="Aim at the mount height" size="sm" variant="secondary" icon="crosshair" onPress={() => setPhase("mount")} />
      </>
    )
  ) : null;

  // A patio cover: its height at the house, aimed, and its front beam.
  const coverRow =
    shape === "roof" && room ? (
      <>
        <Button label="Aim at the house" size="sm" variant="secondary" icon="crosshair" onPress={() => setPhase("mount")} />
        <Stepper
          label="Beam height at the front"
          value={feetLabel(beam ?? room.H)}
          onMinus={() => setBeam((b) => clamp((b ?? room.H) - STEP, 6, 16))}
          onPlus={() => setBeam((b) => clamp((b ?? room.H) + STEP, 6, 16))}
        />
        <Text style={styles.note}>
          The height at the house is where the cover meets it (its mount height). The beam height is the bottom of the front beam.
        </Text>
      </>
    ) : null;

  // Under an existing roof, once traced: the two heights it gives, and the
  // gable or wings between them, filled unless the rep says something stays.
  const existingPanel = existing ? (
    <>
      <Text style={styles.note}>
        {existing.shape
          ? `Walls ${feetLabel(existing.eave)}, up to the roof's lowest edge. ` +
            `${existing.shape === "gable" ? "Gable" : "Wings"} up to ${feetLabel(existing.mount)}, the roof's highest.`
          : `Walls ${feetLabel((existing.eave + existing.mount) / 2)}, up to the roof.`}
      </Text>
      {existing.shape && (
        <>
          <View style={styles.row}>
            <Text style={[styles.label, { flex: 1 }]}>
              {existing.shape === "gable" ? "Glass in the gable" : "Glass in the wings"}
            </Text>
            <Switch
              value={fillAbove}
              onValueChange={setFillAbove}
              accessibilityLabel={existing.shape === "gable" ? "Glass in the gable" : "Glass in the wings"}
            />
          </View>
          {!fillAbove && (
            <Text style={styles.note}>Walls only: what's above them now stays as it is.</Text>
          )}
        </>
      )}
    </>
  ) : null;

  const panel = (
    <ScrollView
      // Choosing the shape there is nothing to aim at yet, so on a phone the
      // panel can take most of the screen: at 48% Start sat under the home
      // bar of even a Pro Max, a scroll away (2026-12-11).
      style={[
        styles.panel,
        isPhone ? styles.panelPhone : styles.panelTablet,
        isPhone && (phase === "shape" || phase === "relocate") && styles.panelPhoneTall,
      ]}
      contentContainerStyle={[
        styles.panelBody,
        // Off a phone the panel is the right-hand column: only that side's inset.
        { paddingBottom: Space.lg + screenBottom, paddingLeft: Space.lg + (isPhone ? insets.left : 0), paddingRight: Space.lg + insets.right },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.instruction}>{instruction}</Text>
      {hint && phase !== "shape" && phase !== "relocate" && <Text style={styles.warn}>{hint}</Text>}

      {phase === "shape" && offer && saved && savedCapture(saved) && (
        <View style={styles.resume}>
          <Text style={styles.cardTitle}>Pick up where you left off?</Text>
          <Text style={styles.cardSub}>{resumeLine(savedCapture(saved)!)}</Text>
          <Button label="Pick up where I left off" icon="rotate-cw" size="lg" fill onPress={pickUp} />
          <Button label="Start new" variant="secondary" onPress={startNew} />
        </View>
      )}

      {phase === "relocate" && (
        <>
          <View style={styles.row}>
            <Icon name="loader" size="md" color={Colors.text.tertiary} />
            <Text style={styles.label}>Looking for the spot…</Text>
          </View>
          <Text style={styles.note}>
            {live
              ? "Stand where you measured the room and point at the same part of the house and yard, moving slowly. The design appears where the room was measured."
              : "Stand where you were and point at the same part of the house and yard, moving slowly. Your points come back where you set them."}
          </Text>
          {searchingLong && (
            <Text style={styles.warn}>
              Still looking. It's harder when the light has changed a lot since (sun to shade, day to dusk). You can set the points again instead.
            </Text>
          )}
          <Button
            label={live ? "Set the ends instead" : "Set the points again"}
            variant="secondary"
            icon="rotate-ccw"
            onPress={startFresh}
          />
        </>
      )}

      {phase === "shape" && !offer && (
        <>
          {SHAPES.map((s) => (
            <Pressable
              key={s.key}
              onPress={() => setShape(s.key)}
              style={[styles.card, shape === s.key && styles.cardOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: shape === s.key }}
            >
              <Icon name={s.icon} size="lg" color={shape === s.key ? Colors.primary : Colors.text.secondary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{s.title}</Text>
                <Text style={styles.cardSub}>{s.sub}</Text>
              </View>
            </Pressable>
          ))}
          {shape === "corner" && (
            <View style={styles.row}>
              <Text style={styles.label}>Walls</Text>
              {(["AB", "BC"] as const).map((c) => (
                <Pressable key={c} onPress={() => setCombo(c)} style={[styles.chip, combo === c && styles.chipOn]}>
                  <Text style={[styles.chipText, combo === c && styles.chipTextOn]}>{c}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {shape !== "roof" && (
            <Pressable
              onPress={() => setExistingRoof((v) => !v)}
              style={styles.row}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: existingRoof }}
            >
              <Icon name={existingRoof ? "check-square" : "square"} size="md" color={existingRoof ? Colors.primary : Colors.text.tertiary} />
              <Text style={styles.label}>Under an existing roof</Text>
            </Pressable>
          )}
          {underExisting && (
            <Text style={styles.note}>
              You'll trace the roof's underside after placing the room. Something to build around, like a column? Mark it on the photo afterwards, from the Photo step.
            </Text>
          )}
          <Button label="Start" iconRight="arrow-right" size="lg" fill onPress={() => setPhase("ground")} />
        </>
      )}

      {phase === "ground" && (
        <View style={styles.row}>
          <Icon name={groundFound ? "check-circle" : "loader"} size="md" color={groundFound ? Colors.status.complete : Colors.text.tertiary} />
          <Text style={styles.label}>{groundFound ? "Ground found" : "Looking for the ground…"}</Text>
        </View>
      )}

      {phase === "ends" && (
        <>
          {reachLine && <Text style={tooFar ? styles.warn : styles.note}>{reachLine}</Text>}
          <Button
            label={`Set ${firstEnd ? "second" : "first"} ${spec.kind === "corner" ? "corner" : spec.kind === "nook" ? "side" : "end"}`}
            icon="map-pin"
            size="lg"
            fill
            disabled={!aimPoint || (tooFar && !live)}
            onPress={setEnd}
          />
          {firstEnd && <Button label="Start over" variant="secondary" icon="rotate-ccw" onPress={redoEnds} />}
        </>
      )}

      {placing && room && preview && (
        <>
          {reachLine && <Text style={tooFar ? styles.warn : styles.note}>{reachLine}</Text>}
          <Text style={styles.note}>
            {preview.kind === "corner"
              ? `Left wall ${feetLabel(preview.D)}, right wall ${feetLabel(preview.W)}. They meet square.` +
                (phase === "corner" && aimPoint && groundFeet(cornerWorld(preview), aimPoint) > 1
                  ? " They can't meet square at the circle with the ends where they are, so the corner keeps to the dashed curve."
                  : "")
              : preview.kind === "nook"
                ? `Opening ${feetLabel(preview.W)} wide.`
                : `${feetLabel(preview.W)} along the house, ${feetLabel(preview.D)} out from it.`}
          </Text>
          <Button
            label={
              phase === "end"
                ? "Set this end"
                : phase === "corner"
                  ? "Set the corner"
                  : shape === "roof"
                    ? "Set the front posts"
                    : "Set the front wall"
            }
            icon="map-pin"
            size="lg"
            fill
            disabled={!aimPoint || (tooFar && !live)}
            onPress={setLast}
          />
          {phase === "end" ? (
            <Button label="Cancel" variant="secondary" onPress={() => setPhase("adjust")} />
          ) : (
            <Button label="Set the ends again" variant="secondary" icon="rotate-ccw" onPress={redoEnds} />
          )}
        </>
      )}

      {(phase === "adjust" || phase === "top" || phase === "mount" || phase === "shoot" || phase === "align") && room && (
        <>
          {phase === "adjust" && live && (
            <>
              {placedFromSaved && (
                <Text style={styles.note}>Put where you measured the room. To put it somewhere else, set the ends again.</Text>
              )}
              {canOpen && (
                <Text style={styles.note}>Tap a door or window to open it. Walk around the room to see it from every side.</Text>
              )}
              <Text style={styles.note}>
                Sizes, colour, doors and roof come from Configure. To change them, go back and change them there.
              </Text>
              <Button
                label="Done"
                icon="check"
                size="lg"
                fill
                onPress={() => {
                  void saveMapBriefly().then(() => router.back());
                }}
              />
              <Button label="Retake the photo here" variant="secondary" icon="camera" onPress={() => setPhase("shoot")} />
              <Button label="Set the ends again" variant="secondary" icon="rotate-ccw" onPress={redoEnds} />
            </>
          )}
          {phase === "adjust" && !live && (
            <>
              {room.kind === "nook" ? (
                <>
                  <Text style={styles.note}>Opening {feetLabel(room.W)} wide, from the two sides you set.</Text>
                  <Stepper label="Height of the opening" value={feetLabel(room.H)} onMinus={() => nudge("H", -STEP)} onPlus={() => nudge("H", STEP)} />
                </>
              ) : room.kind === "flat" ? (
                <>
                  <Stepper label="Along the house" value={feetLabel(room.W)} onMinus={() => nudge("W", -STEP)} onPlus={() => nudge("W", STEP)} />
                  <Stepper label="Out from the house" value={feetLabel(room.D)} onMinus={() => nudge("D", -STEP)} onPlus={() => nudge("D", STEP)} />
                  {!underExisting && (
                    <Stepper
                      label={shape === "roof" ? "Height at the house" : "Wall height"}
                      value={feetLabel(room.H)}
                      onMinus={() => nudge("H", -STEP)}
                      onPlus={() => nudge("H", STEP)}
                    />
                  )}
                  {shape === "roof" ? coverRow : canMount && mountRow}
                </>
              ) : (
                <>
                  <Stepper label="Left wall" value={feetLabel(room.D)} onMinus={() => nudge("D", -STEP)} onPlus={() => nudge("D", STEP)} />
                  <Text style={styles.note}>
                    Right wall {feetLabel(room.W)}. The new walls meet square; where they meet the house is {feetLabel(cornerSpan(room))} apart.
                  </Text>
                  {!underExisting && (
                    <Stepper label="Wall height" value={feetLabel(room.H)} onMinus={() => nudge("H", -STEP)} onPlus={() => nudge("H", STEP)} />
                  )}
                  {canMount && mountRow}
                </>
              )}
              {/* Any one point aimed at again, the rest of the room kept. */}
              <Text style={styles.label}>Set a point again</Text>
              <View style={styles.pointRow}>
                <Button label={room.kind === "nook" ? "Left side" : "Left end"} size="sm" variant="secondary" fill onPress={() => moveEnd(0)} />
                {room.kind === "corner" ? (
                  <Button label="Corner" size="sm" variant="secondary" fill onPress={setCornerAgain} />
                ) : room.kind === "flat" ? (
                  <Button label={shape === "roof" ? "Front posts" : "Front wall"} size="sm" variant="secondary" fill onPress={() => setPhase("front")} />
                ) : null}
                <Button label={room.kind === "nook" ? "Right side" : "Right end"} size="sm" variant="secondary" fill onPress={() => moveEnd(1)} />
              </View>
              {underExisting && room.kind !== "nook" && (
                <Text style={styles.note}>The walls' height comes from the roof, which you'll trace next.</Text>
              )}
              <Button
                label="Looks right"
                iconRight="arrow-right"
                size="lg"
                fill
                onPress={() => setPhase(underExisting && room.kind !== "nook" ? "top" : "shoot")}
              />
              <Button label="Set the ends again" variant="secondary" icon="rotate-ccw" onPress={redoEnds} />
            </>
          )}
          {phase === "top" && (
            <>
              {!levelTop && wallCount > 1 && (
                <View style={styles.row}>
                  <Text style={styles.label}>Wall</Text>
                  {wallIds.map((id, i) => (
                    <Pressable key={id} onPress={() => setTopWall(i)} style={[styles.chip, topWall === i && styles.chipOn]}>
                      <Text style={[styles.chipText, topWall === i && styles.chipTextOn]}>
                        {id}
                        {taps.some((t) => t.wall === i) ? " ✓" : ""}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <Button label="Add point" icon="plus" size="lg" fill disabled={!topAim} onPress={addTap} />
              <Text style={styles.note}>
                {taps.length
                  ? `${taps.length} point${taps.length === 1 ? "" : "s"}` +
                    (levelTop ? `, ${feetLabel(taps.reduce((a, t) => a + t.y, 0) / taps.length)} high` : "")
                  : "No points yet."}
              </Text>
              {!levelTop && topWall < wallCount - 1 ? (
                <Button
                  label={`Next: wall ${wallIds[topWall + 1]}`}
                  iconRight="arrow-right"
                  variant="secondary"
                  disabled={!taps.some((t) => t.wall === topWall)}
                  onPress={() => setTopWall(topWall + 1)}
                />
              ) : (
                <Button label="Done" icon="check" disabled={!taps.length} onPress={finishTop} />
              )}
              {existingPanel}
              {taps.length > 0 && (
                <Button label="Undo last point" variant="secondary" icon="rotate-ccw" onPress={() => setTaps((all) => all.slice(0, -1))} />
              )}
              <Button
                label={room.kind === "nook" ? "Set the sides again" : "Back to adjust"}
                variant="secondary"
                icon="arrow-left"
                onPress={() => (room.kind === "nook" ? redoEnds() : setPhase("adjust"))}
              />
            </>
          )}
          {phase === "mount" && (
            <>
              <Text style={styles.note}>
                {mountAim
                  ? `${feetLabel(mountAim.y)} at the house` +
                    (shape !== "roof" && mountAim.y < room.H + 0.25 ? `: not above the ${feetLabel(room.H)} walls` : "")
                  : "Aim the circle at the house wall above the room."}
              </Text>
              <Button label="Set this height" icon="check" size="lg" fill disabled={!mountAim} onPress={setMountAimed} />
              <Button label="Back to adjust" variant="secondary" icon="arrow-left" onPress={() => setPhase("adjust")} />
            </>
          )}
          {phase === "align" && room && (
            <>
              <Text style={styles.note}>
                {`Line up, end ${alignAt.length + 1} of 2: aim the circle at where the ring's end of the room really meets the house, on the ground, and tap Set.`}
              </Text>
              {reachLine ? <Text style={styles.note}>{reachLine}</Text> : null}
              <Button label="Set this end" icon="check" size="lg" fill disabled={!aimPoint} onPress={setAlignPoint} />
              <Button label="Cancel" variant="secondary" icon="x" onPress={() => { setAlignAt([]); setPhase("shoot"); }} />
            </>
          )}
          {phase === "shoot" && (
            <>
              {existingPanel}
              <Check ok={!!status?.inView} label="Whole room in view" />
              <Check ok={!!status?.steady} label="Held steady" />
              <Button
                label="Take photo"
                icon="camera"
                size="lg"
                fill
                loading={saving}
                disabled={!status?.inView || status.tracking !== "normal"}
                onPress={takePhoto}
              />
              {!live ? (
                <Button
                  label="Line up the room"
                  variant="secondary"
                  icon="crosshair"
                  onPress={startAlign}
                />
              ) : null}
              <Button
                label={live ? "Back" : underExisting ? "Back to the roof" : "Back to adjust"}
                variant="secondary"
                icon="arrow-left"
                onPress={() => setPhase(underExisting ? "top" : "adjust")}
              />
            </>
          )}
        </>
      )}

      {!live && (
        <Pressable onPress={byHand} style={styles.link} accessibilityRole="link">
          <Text style={styles.linkText}>Mark points by hand instead</Text>
        </Pressable>
      )}
    </ScrollView>
  );

  return (
    <View style={[styles.stage, { flexDirection: isPhone ? "column" : "row" }]}>
      <View style={{ flex: 1 }}>
        <SightlineArView
          ref={arRef}
          style={StyleSheet.absoluteFill}
          active={focused && phase !== "shape"}
          showPlanes={phase === "ground" || phase === "ends" || placing || phase === "align"}
          shapes={shapes}
          motions={phase === "adjust" || phase === "shoot" ? yardParts?.motions ?? NO_MOTIONS : NO_MOTIONS}
          onTap={canOpen ? openAt : undefined}
          onStatus={setStatus}
          onPins={onPins}
          onError={(e) => {
            if (e.code !== "unsupported") reportError(new Error(e.message), "ar-capture.session");
            notice(e.code === "unsupported" ? e.message : "AR stopped. Try again, or mark the points by hand.");
          }}
        />
        {phase === "shape" && (
          <View
            style={[
              StyleSheet.absoluteFill,
              styles.centered,
              { paddingLeft: Space.xl + insets.left, paddingRight: Space.xl + (isPhone ? insets.right : 0) },
            ]}
          >
            <Icon name="box" size="hero" color="rgba(255,255,255,0.5)" />
            <Text style={styles.stageText}>Measure the room in the yard with the camera.</Text>
          </View>
        )}
        {(phase === "ends" || placing || phase === "top" || phase === "mount") && (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.centered]}>
            <View
              style={[
                styles.reticle,
                (phase === "top" ? topAim : phase === "mount" ? mountAim : aimPoint) ? styles.reticleOn : null,
              ]}
            >
              <View style={styles.reticleDot} />
            </View>
          </View>
        )}
      </View>
      {panel}
    </View>
  );
}

const NO_MOTIONS: ArMotion[] = [];

/** "3 walls, room placed, saved 2 hours ago." */
function resumeLine(c: { shape: string; room: unknown; at: number }): string {
  const title = SHAPES.find((s) => s.key === c.shape)?.title ?? "The room";
  const mins = Math.max(0, Math.round((Date.now() - c.at) / 60000));
  const ago =
    mins < 2
      ? "just now"
      : mins < 90
        ? `${mins} minutes ago`
        : mins < 36 * 60
          ? `${Math.round(mins / 60)} hours ago`
          : `${Math.round(mins / 1440)} days ago`;
  return `${title}, ${c.room ? "room placed" : "first point set"}, saved ${ago}. Stand where you were and the points come back where you set them.`;
}

function Stepper(props: {
  label: string;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
}) {
  return (
    <View style={styles.stepper}>
      <Text style={[styles.label, { flex: 1 }]}>{props.label}</Text>
      <Pressable onPress={props.onMinus} style={styles.stepBtn} hitSlop={6} accessibilityLabel={`${props.label}: less`}>
        <Icon name="minus" size="md" color={Colors.primary} />
      </Pressable>
      <Text style={styles.stepValue}>{props.value}</Text>
      <Pressable onPress={props.onPlus} style={styles.stepBtn} hitSlop={6} accessibilityLabel={`${props.label}: more`}>
        <Icon name="plus" size="md" color={Colors.primary} />
      </Pressable>
    </View>
  );
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  return (
    <View style={styles.row}>
      <Icon name={ok ? "check-circle" : "circle"} size="md" color={ok ? Colors.status.complete : Colors.text.tertiary} />
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: Colors.stage },
  centered: { alignItems: "center", justifyContent: "center", gap: Space.lg, padding: Space.xl },
  stageText: { color: Colors.white, fontSize: FontSize.body, textAlign: "center" },
  panel: { backgroundColor: Colors.surface, flexGrow: 0 },
  panelPhone: { maxHeight: "48%", borderTopLeftRadius: Radius.lg, borderTopRightRadius: Radius.lg },
  panelPhoneTall: { maxHeight: "80%" },
  panelTablet: { width: 360 },
  panelBody: { padding: Space.lg, gap: Space.md },
  instruction: { fontSize: FontSize.subhead, fontWeight: "600", color: Colors.text.primary },
  warn: { fontSize: FontSize.small, color: Colors.status.generating },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    padding: Space.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cardOn: { borderColor: Colors.primary, backgroundColor: Colors.primaryWash },
  resume: {
    gap: Space.sm,
    padding: Space.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryWash,
  },
  cardTitle: { fontSize: FontSize.body, fontWeight: "600", color: Colors.text.primary },
  cardSub: { fontSize: FontSize.small, color: Colors.text.secondary },
  row: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  label: { fontSize: FontSize.body, color: Colors.text.primary },
  note: { fontSize: FontSize.small, color: Colors.text.tertiary },
  pointRow: { flexDirection: "row", gap: Space.sm },
  chip: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  chipOn: { borderColor: Colors.primary, backgroundColor: Colors.primary },
  chipText: { fontSize: FontSize.body, color: Colors.text.primary },
  chipTextOn: { color: Colors.text.onPrimary },
  stepper: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  stepValue: { minWidth: 64, textAlign: "center", fontSize: FontSize.body, fontWeight: "600", color: Colors.text.primary },
  link: { paddingVertical: Space.sm, alignSelf: "flex-start" },
  linkText: { fontSize: FontSize.small, color: Colors.primary, textDecorationLine: "underline" },
  reticle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 3,
    borderColor: "rgba(255,255,255,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  reticleOn: { borderColor: Colors.white },
  reticleDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Colors.white },
});
