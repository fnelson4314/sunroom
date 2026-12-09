// FIT THE ROOM on the camera screen (test build, EXPO_PUBLIC_FIT_ROOM=1).
// The geometry is utils/fitRoom.ts; this file is the three steps a rep sees
// after the photo is in:
//
//   1. How big is the room?            width, depth, wall height (steppers)
//   2. Upright edges (uploads only)    two blue lines on things that are
//                                      straight up and down. Skipped when
//                                      the iPad's tilt sensor was read as the
//                                      photo was taken.
//   3. Two taps at the house, then     the room appears; Move / Width / Depth /
//      "does it look right?"           Height / Lean until it sits right.
//
// "Looks right" hands back the same points a hand-plotted capture has, plus
// the fit itself, and camera.tsx's Confirm path takes it from there. "Place
// points by hand" drops back to today's screen, with the fitted points on it.
//
// Same frame as the review screen: the photo between the banner and the
// footer, letterboxed, the magnifier parked in a band beside it.
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import Magnifier from "@/components/camera/Magnifier";
import RoomOutline from "@/components/camera/RoomOutline";
import { Colors } from "@/constants/Colors";
import { Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import type { Outline } from "@/utils/captureAssist";
import {
  defaultEdges,
  fitOutline,
  fitPoints,
  rebaseAnchors,
  upFromEdges,
  type FitState,
  type Pt,
} from "@/utils/fitRoom";
import { pickMagnifierSide, type PhotoBox, type Side } from "@/utils/magnifier";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Svg, { Circle, Line } from "react-native-svg";

export type FitStep = "size" | "tilt" | "place";

type Drag = { kind: "anchor"; i: 0 | 1 } | { kind: "edge"; e: 0 | 1; i: 0 | 1 };

const HIT = 30;
const HALO = "rgba(0,0,0,0.45)";
const EDGE_BLUE = "#4C8DF0";

// The steppers' limits and steps, feet. A sunroom is not narrower than a door
// or taller than two storeys of glass.
const LIMITS = { W: [4, 40], D: [3, 30], H: [6, 14] } as const;
const STEP_FT = { W: 1, D: 1, H: 0.5 } as const;
const MOVE_FT = 0.5;
const LEAN_DEG = 0.5;

/** 16 -> "16 ft", 8.5 -> "8 ft 6 in". */
export function feet(v: number): string {
  const whole = Math.floor(v + 1e-9);
  const inches = Math.round((v - whole) * 12);
  return inches ? `${whole} ft ${inches} in` : `${whole} ft`;
}

// A name over the photo: the same dark tag the point markers carry
// (PointMarkers), so it reads on sky, siding and grass alike.
function Tag({ x, y, text }: { x: number; y: number; text: string }) {
  return (
    <View pointerEvents="none" style={[styles.tag, { left: x, top: y - 12 }]}>
      <Text style={styles.tagText}>{text}</Text>
    </View>
  );
}

function photoBox(overlayW: number, overlayH: number, aspect: number): PhotoBox {
  if (aspect > overlayW / overlayH) {
    const displayedH = overlayW / aspect;
    return { displayedW: overlayW, displayedH, offsetX: 0, offsetY: (overlayH - displayedH) / 2 };
  }
  const displayedW = overlayH * aspect;
  return { displayedW, displayedH: overlayH, offsetX: (overlayW - displayedW) / 2, offsetY: 0 };
}

export default function FitRoom({
  photoUri,
  photoSize,
  initial,
  startStep,
  roofOnly,
  wallNames,
  onDone,
  onHand,
  onRetake,
  onLive,
  onAddPhotos,
}: {
  photoUri: string;
  photoSize: { w: number; h: number } | null;
  initial: FitState;
  startStep: FitStep;
  roofOnly: boolean;
  /** corner fits: what to call the left and right walls ("Wall A", "Wall B"). */
  wallNames: { left: string; right: string };
  onDone: (points01: number[][], fit: FitState) => void;
  /** Leave for the hand-plotted screen, with these points on it (or none). */
  onHand: (points01: number[][] | null, fit: FitState) => void;
  onRetake: () => void;
  /** The capture as it stands, for a watching manager. */
  onLive?: (points01: number[][] | null) => void;
  onAddPhotos?: () => void;
}) {
  const [fit, setFit] = useState<FitState>(initial);
  const { width: winW } = useWindowDimensions();
  const [step, setStep] = useState<FitStep>(startStep);
  const [overlay, setOverlay] = useState<{ w: number; h: number } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [side, setSide] = useState<Side>("left");
  const overlayRef = useRef<View>(null);

  // The tilt step is only there when nothing else said which way is up.
  const needsTilt = fit.tiltFrom !== "sensor";
  const totalSteps = needsTilt ? 3 : 2;
  const stepNo = step === "size" ? 1 : step === "tilt" ? 2 : totalSteps;

  // Measured like the review screen's overlay: onLayout, and a short poll for
  // the web's cold load where onLayout does not always fire.
  useEffect(() => {
    if (overlay) return;
    let off = false;
    const measure = () =>
      overlayRef.current?.measure((_x, _y, w, h) => {
        if (!off && w > 0 && h > 0) setOverlay({ w, h });
      });
    measure();
    const poll = setInterval(measure, 150);
    const stop = setTimeout(() => clearInterval(poll), 2000);
    return () => {
      off = true;
      clearInterval(poll);
      clearTimeout(stop);
    };
  }, [overlay]);

  const pw = photoSize?.w ?? 0;
  const ph = photoSize?.h ?? 0;
  const box = overlay && pw && ph ? photoBox(overlay.w, overlay.h, pw / ph) : null;
  const toScreen = (p: Pt): Pt =>
    box ? { x: box.offsetX + p.x * box.displayedW, y: box.offsetY + p.y * box.displayedH } : p;
  const toPhoto = (x: number, y: number): Pt => {
    if (!box) return { x: 0, y: 0 };
    return {
      x: Math.min(1, Math.max(0, (x - box.offsetX) / box.displayedW)),
      y: Math.min(1, Math.max(0, (y - box.offsetY) / box.displayedH)),
    };
  };
  // Photo pixels -> overlay pixels.
  const fromPx = (p: Pt): Pt => toScreen({ x: p.x / pw, y: p.y / ph });

  // ── The tilt from the two edges, live as they are dragged ────────────────
  const edges = fit.edges ?? defaultEdges();
  const edgeUp = useMemo(
    () =>
      pw && ph
        ? upFromEdges(
            edges.map(([a, b]) => [{ x: a.x * pw, y: a.y * ph }, { x: b.x * pw, y: b.y * ph }] as [Pt, Pt]),
            pw,
            ph,
            fit.lens,
          )
        : null,
    [edges, pw, ph, fit.lens],
  );

  // ── The room ─────────────────────────────────────────────────────────────
  const both = !!fit.anchors;
  const out = both && pw && ph ? fitOutline(fit, pw, ph) : null;
  const outline: Outline | null = out
    ? {
        walls: out.walls.map((q) => q.map(fromPx)),
        faces: out.faces.map((f) => ({
          poly: f.poly.map(fromPx),
          bays: f.bays.map(([a, b]) => [fromPx(a), fromPx(b)] as [Pt, Pt]),
        })),
        top: out.top ? out.top.map(fromPx) : null,
        issue: out.issue,
      }
    : null;
  const ready = !!out && !out.issue;

  // The taps as drawn. A flat room's markers follow the room's ENDS, so after
  // Move or Width they sit where the room now meets the house; a corner fit's
  // taps are the house corners and never move.
  const [pending, setPending] = useState<Pt | null>(null);
  const shownAnchors: Pt[] = (() => {
    if (fit.anchors && out && fit.kind === "flat") {
      const l = out.corners[3], r = out.corners[2];
      return [{ x: l.x / pw, y: l.y / ph }, { x: r.x / pw, y: r.y / ph }];
    }
    if (fit.anchors) return fit.anchors;
    return pending ? [pending] : [];
  })();

  // A watching manager sees the capture move as the rep adjusts it.
  const live = ready ? fitPoints(fit, pw, ph) : null;
  const liveKey = live ? live.map((p) => p.map((v) => v.toFixed(3)).join(",")).join(";") : "";
  useEffect(() => {
    onLive?.(live);
  }, [liveKey]);

  // ── Touches ──────────────────────────────────────────────────────────────
  const hitAt = (x: number, y: number): Drag | null => {
    const near = (p: Pt) => {
      const s = toScreen(p);
      return Math.hypot(s.x - x, s.y - y) < HIT;
    };
    if (step === "tilt") {
      for (const e of [0, 1] as const)
        for (const i of [0, 1] as const) if (near(edges[e][i])) return { kind: "edge", e, i };
      return null;
    }
    if (step === "place") {
      for (const i of [0, 1] as const) if (shownAnchors[i] && near(shownAnchors[i])) return { kind: "anchor", i };
    }
    return null;
  };

  const moveTo = (d: Drag, p: Pt) => {
    if (d.kind === "edge") {
      setFit((f) => {
        const ed = (f.edges ?? defaultEdges()).map((e) => [...e] as [Pt, Pt]);
        ed[d.e][d.i] = p;
        return { ...f, edges: ed };
      });
      return;
    }
    if (!fit.anchors) {
      setPending(p);
      return;
    }
    setFit((f) => {
      if (!f.anchors) return f;
      const a = [...f.anchors] as [Pt, Pt];
      a[d.i] = p;
      return { ...f, anchors: a };
    });
  };

  const onGrant = (x: number, y: number) => {
    if (!box) return;
    setSide((prev) => pickMagnifierSide(prev, x, box));
    const hit = hitAt(x, y);
    if (hit) {
      // Picking up a flat room's end: the taps become the room's ends as it
      // stands, so the drag moves exactly the end under the finger.
      if (hit.kind === "anchor" && fit.kind === "flat" && fit.anchors && pw && ph)
        setFit((f) => rebaseAnchors(f, pw, ph));
      setDrag(hit);
      return;
    }
    if (step !== "place" || fit.anchors) return;
    const p = toPhoto(x, y);
    if (!pending) {
      setPending(p);
      setDrag({ kind: "anchor", i: 0 });
    } else {
      // The second tap: the room appears. Left is whichever is further left,
      // so tapping the right end first is not a mistake to correct.
      const pair = (pending.x <= p.x ? [pending, p] : [p, pending]) as [Pt, Pt];
      setFit((f) => ({ ...f, anchors: pair, span: f.kind === "flat" ? f.W : f.span, move: 0 }));
      setPending(null);
      setDrag({ kind: "anchor", i: pending.x <= p.x ? 1 : 0 });
    }
  };

  const onRelease = () => {
    // Ends dragged past each other swap names rather than turn the room inside out.
    setFit((f) =>
      f.anchors && f.anchors[0].x > f.anchors[1].x
        ? { ...f, anchors: [f.anchors[1], f.anchors[0]] }
        : f,
    );
    setDrag(null);
  };

  const dragPt: Pt | null = !drag
    ? null
    : drag.kind === "edge"
      ? edges[drag.e][drag.i]
      : shownAnchors[drag.i] ?? null;
  const anchorName = (i: number) =>
    fit.kind === "flat" ? (i === 0 ? "Left end" : "Right end") : i === 0 ? "Left corner" : "Right corner";
  const dragLabel = !drag ? "" : drag.kind === "edge" ? `Edge ${drag.e + 1}` : anchorName(fit.anchors ? drag.i : 0);

  // ── Words ────────────────────────────────────────────────────────────────
  const what = roofOnly ? "patio cover" : "room";
  const banner = (() => {
    if (step === "size")
      return {
        main: `Step ${stepNo} of ${totalSteps}: How big is the ${what}?`,
        sub:
          fit.kind === "flat"
            ? "Width along the house, how far it comes out, and the wall height. You can change them again later."
            : "How long each new wall is, and the wall height. You can change them again later.",
      };
    if (step === "tilt")
      return {
        main: `Step ${stepNo} of ${totalSteps}: Put each blue line on something straight up and down`,
        sub: "A house corner, a door or window frame, a downspout or a post. Drag the round ends. Not a roof line or a tree.",
      };
    if (!fit.anchors) {
      const first = !pending;
      return {
        main:
          fit.kind === "flat"
            ? `Step ${stepNo} of ${totalSteps}: Tap where the ${first ? "LEFT" : "RIGHT"} end of the ${what} meets the bottom of the house`
            : `Step ${stepNo} of ${totalSteps}: Tap the bottom of the ${first ? "LEFT" : "RIGHT"} house corner the ${what} reaches`,
        sub: first
          ? "Right at the bottom of the wall, on the ground. You can drag it after."
          : fit.kind === "flat"
            ? `Then the ${what} appears, ${feet(fit.W)} wide.`
            : "Then the room appears.",
      };
    }
    return {
      main: "Does it look right?",
      sub: `Move or resize it with the buttons until it sits where the customer wants it. Drag a round marker to move that end.`,
    };
  })();

  const lensLine = fit.lensFrom === "photo" ? "Lens: from the photo's details" : "Lens: a typical phone or tablet";
  const tiltLine =
    fit.tiltFrom === "sensor"
      ? "Tilt: from the device's tilt sensor"
      : fit.tiltFrom === "edges"
        ? "Tilt: from the two upright edges"
        : "Tilt: camera held level";

  // ── Size controls (step 1 and the adjust panel) ──────────────────────────
  const bump = (k: "W" | "D" | "H", dir: 1 | -1) =>
    setFit((f) => {
      const [lo, hi] = LIMITS[k];
      const v = Math.min(hi, Math.max(lo, Math.round((f[k] + dir * STEP_FT[k]) * 2) / 2));
      return { ...f, [k]: v };
    });
  const sizeRows: { k: "W" | "D" | "H"; label: string }[] =
    fit.kind === "flat"
      ? [
          { k: "W", label: "Width along the house" },
          { k: "D", label: "How far it comes out" },
          { k: "H", label: roofOnly ? "Height at the house" : "Wall height" },
        ]
      : [
          { k: "D", label: `${wallNames.left} (left)` },
          { k: "W", label: `${wallNames.right} (right)` },
          { k: "H", label: "Wall height" },
        ];

  const Stepper = ({ k, label, compact }: { k: "W" | "D" | "H"; label: string; compact?: boolean }) => (
    <View style={compact ? styles.stepperCompact : styles.stepper}>
      <Text style={compact ? styles.ctlLabel : styles.stepperLabel}>{label}</Text>
      <View style={[styles.stepperRow, compact && styles.stepperRowSm]}>
        <Pressable
          style={({ pressed }) => [compact ? styles.roundBtnSm : styles.roundBtn, pressed && styles.pressed]}
          onPress={() => bump(k, -1)}
          accessibilityRole="button"
          accessibilityLabel={`${label}: less`}
        >
          <Text style={styles.roundBtnText}>−</Text>
        </Pressable>
        <Text style={compact ? styles.valueSm : styles.value} numberOfLines={1}>{feet(fit[k])}</Text>
        <Pressable
          style={({ pressed }) => [compact ? styles.roundBtnSm : styles.roundBtn, pressed && styles.pressed]}
          onPress={() => bump(k, 1)}
          accessibilityRole="button"
          accessibilityLabel={`${label}: more`}
        >
          <Text style={styles.roundBtnText}>+</Text>
        </Pressable>
      </View>
    </View>
  );

  const presets: [number, number][] = [[12, 10], [16, 12], [20, 14]];

  // The adjust panel parks in the band beside the photo when there is one (a
  // landscape iPad or a laptop); on a narrow screen it is a strip above the
  // footer.
  const band = box ? box.offsetX : 0;
  const sidePanel = band >= 176;
  // A phone in portrait: three footer buttons share ~360 px, and the room fills
  // the photo, so the footer words are shorter and the info chips step aside.
  const narrow = winW < 520;

  const adjust = (
    <>
      {fit.kind === "flat" && (
        <View style={sidePanel ? styles.stepperCompact : styles.stripItem}>
          <Text style={styles.ctlLabel}>Move along the house</Text>
          <View style={styles.stepperRow}>
            <Pressable
              style={({ pressed }) => [styles.wideBtn, pressed && styles.pressed]}
              onPress={() => setFit((f) => ({ ...f, move: f.move - MOVE_FT }))}
              accessibilityRole="button"
              accessibilityLabel="Move left"
            >
              <Icon name="chevron-left" size="sm" color="#fff" />
              <Text style={styles.wideBtnText}>Left</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.wideBtn, pressed && styles.pressed]}
              onPress={() => setFit((f) => ({ ...f, move: f.move + MOVE_FT }))}
              accessibilityRole="button"
              accessibilityLabel="Move right"
            >
              <Text style={styles.wideBtnText}>Right</Text>
              <Icon name="chevron-right" size="sm" color="#fff" />
            </Pressable>
          </View>
        </View>
      )}
      {sizeRows.map((r) => (
        <View key={r.k} style={sidePanel ? undefined : styles.stripItem}>
          <Stepper k={r.k} label={r.label} compact />
        </View>
      ))}
      <View style={sidePanel ? styles.stepperCompact : styles.stripItem}>
        <Text style={styles.ctlLabel}>Only if it looks tipped</Text>
        <View style={styles.stepperRow}>
          <Pressable
            style={({ pressed }) => [styles.wideBtn, pressed && styles.pressed]}
            onPress={() => setFit((f) => ({ ...f, lean: Math.min(8, f.lean + LEAN_DEG) }))}
            accessibilityRole="button"
            accessibilityLabel="Lean back"
          >
            <Text style={styles.wideBtnText} numberOfLines={1}>Lean back</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.wideBtn, pressed && styles.pressed]}
            onPress={() => setFit((f) => ({ ...f, lean: Math.max(-8, f.lean - LEAN_DEG) }))}
            accessibilityRole="button"
            accessibilityLabel="Lean forward"
          >
            <Text style={styles.wideBtnText} numberOfLines={1}>Lean fwd</Text>
          </Pressable>
        </View>
      </View>
    </>
  );

  // ── Footer ───────────────────────────────────────────────────────────────
  const back = () => {
    if (step === "size") onRetake();
    else if (step === "tilt") setStep("size");
    else setStep(needsTilt ? "tilt" : "size");
  };
  const next = () => {
    if (step === "size") setStep(needsTilt ? "tilt" : "place");
    else if (step === "tilt") {
      if (!edgeUp) return;
      setFit((f) => ({ ...f, up: edgeUp, tiltFrom: "edges", edges }));
      setStep("place");
    }
  };

  const anchorDots = step === "place" ? shownAnchors.map(toScreen) : [];
  const edgeLines = step === "tilt" ? edges.map(([a, b]) => [toScreen(a), toScreen(b)] as [Pt, Pt]) : [];

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={styles.photoArea}>
        <Image source={{ uri: photoUri }} style={styles.photo} resizeMode="contain" />
        {step === "size" && <View style={styles.dim} pointerEvents="none" />}
        <View
          ref={overlayRef}
          style={styles.overlay}
          onLayout={(e) => setOverlay({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
          onStartShouldSetResponder={() => step !== "size"}
          onResponderGrant={(e) => onGrant(e.nativeEvent.locationX, e.nativeEvent.locationY)}
          onResponderMove={(e) => {
            if (!drag || !box) return;
            moveTo(drag, toPhoto(e.nativeEvent.locationX, e.nativeEvent.locationY));
          }}
          onResponderRelease={onRelease}
          onResponderTerminate={onRelease}
        >
          {step === "place" && outline && overlay ? (
            <RoomOutline outline={outline} width={overlay.w} height={overlay.h} roofOnly={roofOnly} active={null} />
          ) : null}

          {overlay ? (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Svg width={overlay.w} height={overlay.h}>
                {edgeLines.map(([a, b], i) => (
                  <Line key={`eh${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={HALO} strokeWidth={6} strokeLinecap="round" />
                ))}
                {edgeLines.map(([a, b], i) => (
                  <Line key={`e${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={EDGE_BLUE} strokeWidth={3} strokeLinecap="round" />
                ))}
                {edgeLines.flatMap(([a, b], i) =>
                  [a, b].map((p, j) => (
                    <Circle key={`ec${i}${j}`} cx={p.x} cy={p.y} r={11} fill="rgba(76,141,240,0.25)" stroke="#fff" strokeWidth={2.5} />
                  )),
                )}

                {anchorDots.map((p, i) => {
                  const on = drag?.kind === "anchor" && drag.i === i;
                  return [
                    <Circle key={`ah${i}`} cx={p.x} cy={p.y} r={on ? 13 : 10} fill="none" stroke={HALO} strokeWidth={6} />,
                    <Circle key={`a${i}`} cx={p.x} cy={p.y} r={on ? 13 : 10} fill="none" stroke={on ? Colors.primary : "#fff"} strokeWidth={on ? 3.5 : 2.5} />,
                    <Circle key={`ad${i}`} cx={p.x} cy={p.y} r={2} fill="#fff" />,
                  ];
                })}
              </Svg>
              {edgeLines.map(([a, b], i) =>
                drag?.kind === "edge" && drag.e === i ? null : (
                  <Tag key={`et${i}`} x={(a.x + b.x) / 2 + 14} y={(a.y + b.y) / 2} text={`Edge ${i + 1}`} />
                ),
              )}
              {step === "place" && !drag
                ? anchorDots.map((p, i) => (
                    <Tag key={`at${i}`} x={p.x + 16} y={p.y + 18} text={anchorName(i)} />
                  ))
                : null}
            </View>
          ) : null}

          {drag && dragPt && box && overlay ? (
            <Magnifier
              photoUri={photoUri}
              at={toScreen(dragPt)}
              box={box}
              overlayW={overlay.w}
              overlayH={overlay.h}
              side={side}
              label={dragLabel}
              renderOverlay={(project, size) =>
                step === "tilt" ? (
                  <Svg width={size} height={size}>
                    {edgeLines.map(([a, b], i) => {
                      const pa = project(a), pb = project(b);
                      return <Line key={i} x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} stroke={EDGE_BLUE} strokeWidth={2} />;
                    })}
                  </Svg>
                ) : outline ? (
                  <RoomOutline
                    outline={{
                      ...outline,
                      walls: outline.walls.map((q) => q.map(project)),
                      faces: outline.faces.map((f) => ({
                        poly: f.poly.map(project),
                        bays: f.bays.map(([a, b]) => [project(a), project(b)] as [Pt, Pt]),
                      })),
                      top: outline.top ? outline.top.map(project) : null,
                    }}
                    width={size}
                    height={size}
                    roofOnly={roofOnly}
                    active={null}
                  />
                ) : null
              }
            />
          ) : null}
        </View>

        {step === "size" && (
          <View style={styles.sizeCardWrap} pointerEvents="box-none">
            <View style={styles.sizeCard}>
              {fit.kind === "flat" && (
                <View style={styles.presetRow}>
                  {presets.map(([w, d]) => {
                    const on = fit.W === w && fit.D === d;
                    return (
                      <Pressable
                        key={`${w}x${d}`}
                        style={({ pressed }) => [styles.preset, on && styles.presetOn, pressed && styles.pressed]}
                        onPress={() => setFit((f) => ({ ...f, W: w, D: d }))}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[styles.presetText, on && styles.presetTextOn]}>{`${w} × ${d} ft`}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              {sizeRows.map((r) => (
                <Stepper key={r.k} k={r.k} label={r.label} />
              ))}
            </View>
          </View>
        )}
      </View>

      {/* Banner: the step, in words, at the top. */}
      <View style={styles.banner}>
        <Text style={styles.bannerMain}>{banner.main}</Text>
        <Text style={styles.bannerSub}>{banner.sub}</Text>
      </View>

      {/* What the fit was made from, and the warnings. Bottom-left over the photo. */}
      {step !== "size" && (
        <View
          style={[
            styles.infoCol,
            sidePanel && box ? { maxWidth: Math.max(170, band - 24) } : null,
            !sidePanel && step === "place" && fit.anchors ? { bottom: 290 } : null,
          ]}
          pointerEvents="none"
        >
          {step === "tilt" && !edgeUp ? (
            <View style={[styles.chip, styles.chipWarn]}>
              <Icon name="alert-triangle" size="sm" color="#ffd24a" />
              <Text style={styles.chipText}>Those don't look upright yet. Line each one up on a straight edge.</Text>
            </View>
          ) : null}
          {out?.issue ? (
            <View style={[styles.chip, styles.chipWarn]}>
              <Icon name="alert-triangle" size="sm" color="#ffd24a" />
              <Text style={styles.chipText}>{out.issue}</Text>
            </View>
          ) : null}
          {step === "place" && fit.anchors && !out ? (
            <View style={[styles.chip, styles.chipWarn]}>
              <Icon name="alert-triangle" size="sm" color="#ffd24a" />
              <Text style={styles.chipText}>A tap is above the ground line. Drag both markers to the bottom of the house wall.</Text>
            </View>
          ) : null}
          {/* On a narrow screen the drawn room fills the photo: the lens and
              tilt notes would sit on it, so they go once it is drawn. */}
          {narrow && step === "place" && fit.anchors ? null : (
            <>
              <View style={styles.chip}>
                <Text style={styles.chipText}>{lensLine}</Text>
              </View>
              {step === "place" && (
                <View style={styles.chip}>
                  <Text style={styles.chipText}>{tiltLine}</Text>
                </View>
              )}
            </>
          )}
        </View>
      )}

      {/* Adjust: beside the photo, or a strip above the footer. */}
      {step === "place" && fit.anchors && (
        sidePanel ? (
          <View style={[styles.sidePanel, { width: Math.min(200, band - 16) }]}>
            <ScrollView contentContainerStyle={{ gap: Space.md }} showsVerticalScrollIndicator={false}>
              <Text style={styles.panelTitle}>Adjust</Text>
              {adjust}
            </ScrollView>
          </View>
        ) : (
          <View style={styles.strip}>
            <ScrollView horizontal contentContainerStyle={styles.stripInner} showsHorizontalScrollIndicator={false}>
              {adjust}
            </ScrollView>
          </View>
        )
      )}

      {/* Side trips: hand plotting, extra photos. */}
      {step !== "size" && (
        <View style={[styles.tripBar, !sidePanel && step === "place" && fit.anchors ? { bottom: 236 } : null]} pointerEvents="box-none">
          <Pressable
            style={({ pressed }) => [styles.tripPill, pressed && styles.pressed]}
            onPress={() => onHand(ready ? fitPoints(fit, pw, ph) : null, fit)}
            accessibilityRole="button"
          >
            <Icon name="crosshair" size="sm" color="#fff" />
            <Text style={styles.tripText}>Place points by hand</Text>
          </Pressable>
          {ready && onAddPhotos ? (
            <Pressable
              style={({ pressed }) => [styles.tripPill, pressed && styles.pressed]}
              onPress={onAddPhotos}
              accessibilityRole="button"
            >
              <Icon name="plus" size="sm" color="#fff" />
              <Text style={styles.tripText}>Add photos</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      <View style={[styles.footer, narrow && styles.footerNarrow]}>
        <Pressable style={styles.secondary} onPress={back} accessibilityRole="button">
          <Text style={styles.secondaryText}>{step === "size" ? "Retake" : "Back"}</Text>
        </Pressable>
        {step === "tilt" && (
          <Pressable
            style={styles.secondary}
            onPress={() => {
              setFit((f) => ({ ...f, up: [0, -1, 0], tiltFrom: "level", edges: null }));
              setStep("place");
            }}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryText}>{narrow ? "It was level" : "Skip: it was level"}</Text>
          </Pressable>
        )}
        {step === "place" && (fit.anchors || pending) && (
          <Pressable
            style={styles.secondary}
            onPress={() => {
              setPending(null);
              setFit((f) => ({ ...f, anchors: null, move: 0, lean: 0 }));
            }}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryText}>Start over</Text>
          </Pressable>
        )}
        {step === "size" ? (
          <Button label="Next" iconRight="arrow-right" size="lg" onPress={next} style={[styles.primary, narrow && styles.primaryNarrow]} />
        ) : step === "tilt" ? (
          <Button
            label={narrow ? "Next" : "Edges look right"}
            iconRight="arrow-right"
            size="lg"
            onPress={next}
            disabled={!edgeUp}
            style={[styles.primary, narrow && styles.primaryNarrow]}
          />
        ) : (
          <Button
            label={
              ready
                ? "Looks right"
                : fit.anchors
                  ? narrow ? "Fix the taps" : "Fix the taps first"
                  : narrow ? `Tap ${2 - shownAnchors.length} more` : `${shownAnchors.length} of 2 placed`
            }
            iconRight={ready && !narrow ? "arrow-right" : undefined}
            size="lg"
            disabled={!ready}
            onPress={() => {
              const pts = fitPoints(fit, pw, ph);
              if (pts) onDone(pts, fit);
            }}
            style={[styles.primary, narrow && styles.primaryNarrow]}
          />
        )}
      </View>
    </View>
  );
}

const chipBase = {
  backgroundColor: "rgba(15,18,21,0.82)",
  borderWidth: 1,
  borderColor: "rgba(255,255,255,0.18)",
} as const;

const styles = StyleSheet.create({
  // The same frame as the review screen (camera.tsx photoArea).
  photoArea: { position: "absolute", top: 92, left: 0, right: 0, bottom: 132 },
  photo: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    // See camera.tsx: a drag over text must never become a text selection.
    userSelect: "none",
  } as any,
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(6,10,16,0.55)" },
  banner: {
    position: "absolute",
    top: 24,
    left: 16,
    right: 16,
    backgroundColor: "rgba(15,18,21,0.86)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 2,
  },
  bannerMain: { color: "#fff", fontSize: FontSize.callout, fontWeight: "600" },
  bannerSub: { color: "rgba(255,255,255,0.7)", fontSize: FontSize.body },
  sizeCardWrap: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", padding: Space.lg },
  sizeCard: {
    ...chipBase,
    borderRadius: 16,
    padding: Space.lg,
    gap: Space.md,
    width: "100%",
    maxWidth: 460,
  },
  presetRow: { flexDirection: "row", gap: Space.sm, flexWrap: "wrap" },
  preset: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
    backgroundColor: "rgba(255,255,255,0.06)",
    justifyContent: "center",
  },
  presetOn: { borderWidth: 2, borderColor: EDGE_BLUE, backgroundColor: "rgba(76,141,240,0.16)" },
  presetText: { color: "#fff", fontSize: FontSize.body, fontWeight: "600" },
  presetTextOn: { fontWeight: "700" },
  stepper: { gap: 6 },
  stepperCompact: { gap: 6 },
  stepperLabel: { color: "rgba(255,255,255,0.8)", fontSize: FontSize.body },
  stepperRow: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  // The side panel is 200 wide less its padding: two 44 buttons and "8 ft 6 in"
  // fit only with the tighter gap.
  stepperRowSm: { gap: Space.xs },
  roundBtn: {
    width: 52,
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  roundBtnSm: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  roundBtnText: { color: "#fff", fontSize: 24, lineHeight: 28 },
  value: { flex: 1, textAlign: "center", color: "#fff", fontSize: 22, fontWeight: "700" },
  valueSm: { flex: 1, minWidth: 0, textAlign: "center", color: "#fff", fontSize: FontSize.label, fontWeight: "700" },
  pressed: { opacity: 0.7 },
  ctlLabel: { color: "rgba(255,255,255,0.75)", fontSize: FontSize.small },
  wideBtn: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(255,255,255,0.08)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  wideBtnText: { color: "#fff", fontSize: FontSize.small, fontWeight: "600" },
  sidePanel: {
    ...chipBase,
    position: "absolute",
    top: 100,
    right: 8,
    bottom: 140,
    borderRadius: 14,
    padding: 12,
  },
  panelTitle: { color: "#fff", fontSize: FontSize.label, fontWeight: "700" },
  strip: {
    ...chipBase,
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 132,
    borderLeftWidth: 0,
    borderRightWidth: 0,
  },
  stripInner: { flexDirection: "row", gap: Space.md, padding: Space.md, alignItems: "flex-end" },
  stripItem: { width: 190, gap: 6 },
  infoCol: {
    position: "absolute",
    left: Space.md,
    bottom: 196,
    maxWidth: 340,
    gap: Space.sm,
    alignItems: "flex-start",
  },
  chip: {
    ...chipBase,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.md,
  },
  chipWarn: { borderColor: "#ffd24a" },
  chipText: { color: "#fff", fontSize: FontSize.small, fontWeight: "600", flexShrink: 1 },
  tripBar: {
    position: "absolute",
    bottom: 140,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    gap: Space.sm,
  },
  tripPill: {
    ...chipBase,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
  },
  tripText: { color: "#fff", fontSize: FontSize.small, fontWeight: "600" },
  tag: {
    position: "absolute",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: "rgba(15,18,21,0.78)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  tagText: { color: "#fff", fontSize: FontSize.tiny, fontWeight: "600" },
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    padding: 16,
    paddingBottom: 48,
    gap: 12,
    backgroundColor: "rgba(6,16,34,0.6)",
  },
  footerNarrow: { paddingHorizontal: 12, gap: 8 },
  primary: { flex: 1.4 },
  primaryNarrow: { flex: 1.6 },
  secondary: {
    flex: 1,
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingVertical: Space.lg,
    borderRadius: Radius.md,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.34)",
  },
  secondaryText: { color: "#fff", fontSize: FontSize.label, fontWeight: "600" },
});
