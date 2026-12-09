// AR CAPTURE: the photo step on an iPhone or iPad that runs ARKit.
//
// Instead of tapping five or six corners on a photo, the rep stands in the
// yard and:
//   1. picks the room's shape,
//   2. points at the ground until ARKit finds it (a grid appears),
//   3. aims the centre circle at the two ends where the room meets the house
//      and sets each,
//   4. sees the room drawn full size in the yard and adjusts it (slide it,
//      change its width, depth and height),
//   5. steps back until the whole room is in view, holds still and takes the
//      photo.
// The room's corners are then projected through the camera ARKit reported at
// the shutter into the same _6pt/_5pt capture the camera screen writes by hand
// (utils/arCapture.ts), so Configure, the backend and the renderer are
// unchanged. The measured sizes go to Configure as ar_dims.
//
// Under an existing roof, and a one-wall nook, stay on the camera screen: a
// roof edge to trace and a recessed opening aren't things ARKit can place.
// "Mark points by hand" goes there from any step.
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
  hasLidar,
  isArSupported,
  type SightlineArHandle,
  type ArStatus,
} from "@/modules/sightline-ar";
import { deleteSession } from "@/services/api";
import { startLiveSession } from "@/services/livePresence";
import { reportError } from "@/services/observability";
import { useWatch } from "@/services/watchMode";
import {
  aimShapes,
  designRoom,
  designShapes,
  type ArDesign,
  arCapture,
  arRoomFromEnds,
  cornerSpan,
  feetLabel,
  outlineShapes,
  rayToGround,
  withCornerDepth,
  type ArKind,
  type ArRoom,
  type ArShape,
  type V3,
} from "@/utils/arCapture";
import { notice } from "@/utils/confirm";
import { useIsFocused } from "@react-navigation/native";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type ShapeKey = "flat" | "corner" | "roof";
type Phase = "shape" | "ground" | "ends" | "adjust" | "shoot";

const SHAPES: {
  key: ShapeKey;
  title: string;
  sub: string;
  icon: "square" | "corner-down-right" | "umbrella";
  kind: ArKind;
  size: { W: number; D: number; H: number };
}[] = [
  { key: "flat", title: "3 walls", sub: "Comes out from a flat wall of the house", icon: "square", kind: "flat", size: { W: 16, D: 12, H: 8 } },
  { key: "corner", title: "2 walls in a corner", sub: "Tucked into an inside corner of the house", icon: "corner-down-right", kind: "corner", size: { W: 14, D: 12, H: 8 } },
  { key: "roof", title: "Patio cover", sub: "A roof on posts, no walls", icon: "umbrella", kind: "flat", size: { W: 16, D: 12, H: 9 } },
];

/** Steps of 6 inches, and the sizes a room can be. */
const STEP = 0.5;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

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
          : "flat",
  );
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

  // ─── Ground ────────────────────────────────────────────────────────────────
  const groundFound = !!status && status.planes > 0 && status.groundY != null && status.tracking === "normal";
  useEffect(() => {
    if (phase !== "ground" || !groundFound) return;
    const t = setTimeout(() => setPhase("ends"), 700);
    return () => clearTimeout(t);
  }, [phase, groundFound]);

  // ─── Aim ───────────────────────────────────────────────────────────────────
  // Once the first end is set, every later aim is held to its ground height:
  // the second end of a room is on the same ground, and the estimate ARKit
  // makes far from a found plane drifts up and down.
  const aimPoint: V3 | null = useMemo(() => {
    if (!status) return null;
    if (firstEnd && status.rayOrigin && status.rayDirection)
      return rayToGround(status.rayOrigin, status.rayDirection, firstEnd[1]);
    return status.aim ?? null;
  }, [status, firstEnd]);

  const setEnd = async () => {
    let p = aimPoint;
    // A fresh aim at the moment of the tap, rather than the last status.
    try {
      const a = await arRef.current?.aim();
      if (a?.origin && a.direction && firstEnd) p = rayToGround(a.origin, a.direction, firstEnd[1]) ?? p;
      else if (a?.hit) p = a.hit;
    } catch {
      // keep the status's aim
    }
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
    setPhase("adjust");
  };

  const redoEnds = () => {
    setFirstEnd(null);
    setRoom(null);
    setPhase("ends");
  };

  // ─── What the AR view draws ────────────────────────────────────────────────
  // The room (or design) only changes when the rep changes it: kept apart from
  // the aim, which moves with every status, so the native view isn't handed a
  // fresh copy of the whole design eight times a second.
  const roomShapes = useMemo(
    () => (room ? (design ? designShapes(room, design) : outlineShapes(room)) : []),
    [room, design],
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
  const shapes = phase === "adjust" || phase === "shoot" ? roomShapes : aimLayer;

  // ─── Adjust ────────────────────────────────────────────────────────────────
  const nudge = (field: "W" | "D" | "H" | "slide", by: number) => {
    if (!room) return;
    if (room.kind === "corner" && field === "D") {
      setRoom(withCornerDepth(room, room.D + by));
      return;
    }
    const next = { ...room };
    if (field === "W") next.W = clamp(room.W + by, 4, 60);
    if (field === "D") next.D = clamp(room.D + by, 3, 40);
    if (field === "H") next.H = clamp(room.H + by, 6, 16);
    if (field === "slide") next.slide = clamp(room.slide + by, -40, 40);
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

  // ─── Shutter ───────────────────────────────────────────────────────────────
  const takePhoto = async () => {
    if (!room || !arRef.current || saving) return;
    setSaving(true);
    try {
      const photo = await arRef.current.capture();
      const result = arCapture(room, photo);
      if ("issue" in result) {
        notice(result.issue, "Take it again");
        return;
      }
      const isRoofOnly = shape === "roof";
      const wallCount = spec.kind === "flat" ? 3 : 2;
      const wallCombo = spec.kind === "corner" ? combo : null;
      const cornersJson = JSON.stringify(result.wallCorners);
      setSessionPhoto(photo.uri);
      setSessionCapture({
        wallCorners: cornersJson,
        wallCount,
        wallCombo,
        buildType: isRoofOnly ? "roof_only" : "new_roof",
      });
      ensureLiveRow(photo.uri);
      const configureParams = {
        box_x1: String(result.box.box_x1),
        box_y1: String(result.box.box_y1),
        box_x2: String(result.box.box_x2),
        box_y2: String(result.box.box_y2),
        wall_corners: cornersJson,
        preset_wall_count: String(wallCount),
        preset_wall_combo: wallCombo ?? "",
        preset_roof_style: isRoofOnly ? "roof_only" : "",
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
      case "ground":
        return groundFound
          ? "Ground found"
          : lidar
            ? "Point at the ground where the room will go."
            : "Point at the ground where the room will go and move slowly side to side until a grid appears.";
      case "ends":
        if (spec.kind === "corner")
          return firstEnd
            ? "Now aim at the bottom of the other house corner."
            : "Aim the circle at the bottom of one house corner the room tucks into.";
        return firstEnd
          ? "Now aim at the other end, where the room meets the house."
          : "Aim the circle at one end of the room, on the ground where it meets the house.";
      case "adjust":
        return live
          ? "This is the design, full size, where it will stand."
          : "This is the room, full size. Adjust it until it looks right.";
      case "shoot":
        return "Step back until the whole room is in view, hold still, and take the photo.";
    }
  })();

  const panel = (
    <ScrollView
      style={[styles.panel, isPhone ? styles.panelPhone : styles.panelTablet]}
      contentContainerStyle={[styles.panelBody, { paddingBottom: Space.lg + (isPhone ? insets.bottom : 0) }]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.instruction}>{instruction}</Text>
      {hint && phase !== "shape" && <Text style={styles.warn}>{hint}</Text>}

      {phase === "shape" && (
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
          <Button label="Start" iconRight="arrow-right" size="lg" fill onPress={() => setPhase("ground")} />
          <Text style={styles.note}>Under an existing roof, or a one-wall nook? Mark the points by hand.</Text>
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
          <Button
            label={firstEnd ? (spec.kind === "corner" ? "Set second corner" : "Set second end") : spec.kind === "corner" ? "Set first corner" : "Set first end"}
            icon="map-pin"
            size="lg"
            fill
            disabled={!aimPoint}
            onPress={setEnd}
          />
          {firstEnd && <Button label="Start over" variant="secondary" icon="rotate-ccw" onPress={redoEnds} />}
        </>
      )}

      {(phase === "adjust" || phase === "shoot") && room && (
        <>
          {phase === "adjust" && live && (
            <>
              {room.kind === "flat" && (
                <Stepper label="Slide along the house" value={feetLabel(Math.abs(room.slide)) + (room.slide < 0 ? " left" : room.slide > 0 ? " right" : "")} onMinus={() => nudge("slide", -STEP)} onPlus={() => nudge("slide", STEP)} minusIcon="chevron-left" plusIcon="chevron-right" />
              )}
              <Text style={styles.note}>
                Sizes, colour, doors and roof come from Configure. To change them, go back and change them there.
              </Text>
              <Button label="Done" icon="check" size="lg" fill onPress={() => router.back()} />
              <Button label="Retake the photo here" variant="secondary" icon="camera" onPress={() => setPhase("shoot")} />
              <Button label="Set the ends again" variant="secondary" icon="rotate-ccw" onPress={redoEnds} />
            </>
          )}
          {phase === "adjust" && !live && (
            <>
              {room.kind === "flat" ? (
                <>
                  <Stepper label="Along the house" value={feetLabel(room.W)} onMinus={() => nudge("W", -STEP)} onPlus={() => nudge("W", STEP)} />
                  <Stepper label="Out from the house" value={feetLabel(room.D)} onMinus={() => nudge("D", -STEP)} onPlus={() => nudge("D", STEP)} />
                  <Stepper
                    label={shape === "roof" ? "Height at the house" : "Wall height"}
                    value={feetLabel(room.H)}
                    onMinus={() => nudge("H", -STEP)}
                    onPlus={() => nudge("H", STEP)}
                  />
                  <Stepper label="Slide along the house" value={feetLabel(Math.abs(room.slide)) + (room.slide < 0 ? " left" : room.slide > 0 ? " right" : "")} onMinus={() => nudge("slide", -STEP)} onPlus={() => nudge("slide", STEP)} minusIcon="chevron-left" plusIcon="chevron-right" />
                </>
              ) : (
                <>
                  <Stepper label="Left wall" value={feetLabel(room.D)} onMinus={() => nudge("D", -STEP)} onPlus={() => nudge("D", STEP)} />
                  <Text style={styles.note}>
                    Right wall {feetLabel(room.W)}: the two walls meet square between the house corners ({feetLabel(cornerSpan(room))} apart).
                  </Text>
                  <Stepper label="Wall height" value={feetLabel(room.H)} onMinus={() => nudge("H", -STEP)} onPlus={() => nudge("H", STEP)} />
                </>
              )}
              <Button label="Looks right" iconRight="arrow-right" size="lg" fill onPress={() => setPhase("shoot")} />
              <Button label="Set the ends again" variant="secondary" icon="rotate-ccw" onPress={redoEnds} />
            </>
          )}
          {phase === "shoot" && (
            <>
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
              <Button label={live ? "Back" : "Back to adjust"} variant="secondary" icon="arrow-left" onPress={() => setPhase("adjust")} />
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
          showPlanes={phase === "ground" || phase === "ends"}
          shapes={shapes}
          onStatus={setStatus}
          onError={(e) => {
            if (e.code !== "unsupported") reportError(new Error(e.message), "ar-capture.session");
            notice(e.code === "unsupported" ? e.message : "AR stopped. Try again, or mark the points by hand.");
          }}
        />
        {phase === "shape" && (
          <View style={[StyleSheet.absoluteFill, styles.centered]}>
            <Icon name="box" size="hero" color="rgba(255,255,255,0.5)" />
            <Text style={styles.stageText}>Measure the room in the yard with the camera.</Text>
          </View>
        )}
        {phase === "ends" && (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.centered]}>
            <View style={[styles.reticle, aimPoint ? styles.reticleOn : null]}>
              <View style={styles.reticleDot} />
            </View>
          </View>
        )}
      </View>
      {panel}
    </View>
  );
}

function Stepper(props: {
  label: string;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
  minusIcon?: "minus" | "chevron-left";
  plusIcon?: "plus" | "chevron-right";
}) {
  return (
    <View style={styles.stepper}>
      <Text style={[styles.label, { flex: 1 }]}>{props.label}</Text>
      <Pressable onPress={props.onMinus} style={styles.stepBtn} hitSlop={6} accessibilityLabel={`${props.label}: less`}>
        <Icon name={props.minusIcon ?? "minus"} size="md" color={Colors.primary} />
      </Pressable>
      <Text style={styles.stepValue}>{props.value}</Text>
      <Pressable onPress={props.onPlus} style={styles.stepBtn} hitSlop={6} accessibilityLabel={`${props.label}: more`}>
        <Icon name={props.plusIcon ?? "plus"} size="md" color={Colors.primary} />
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
  cardTitle: { fontSize: FontSize.body, fontWeight: "600", color: Colors.text.primary },
  cardSub: { fontSize: FontSize.small, color: Colors.text.secondary },
  row: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  label: { fontSize: FontSize.body, color: Colors.text.primary },
  note: { fontSize: FontSize.small, color: Colors.text.tertiary },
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
