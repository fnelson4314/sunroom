import InstructionBanner, {
  cornerNames,
  wallLetters,
} from "@/components/camera/InstructionBanner";
import FlowNav from "@/components/FlowNav";
import Button from "@/components/ui/Button";
import { Colors } from "@/constants/Colors";
import { Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import PhotosSheet from "@/components/PhotosSheet";
import { publishLive, startLiveSession } from "@/services/livePresence";
import { onLivePing } from "@/services/livePing";
import { useWatch } from "@/services/watchMode";
import { queueCaptureShot, shotOfCapture } from "@/utils/captureShot";
import { deleteSession, getFullCatalog, getOverrideMark, getSession } from "@/services/api";
import { reportError } from "@/services/observability";
import { notice } from "@/utils/confirm";
import { CAPTURE_CORNER_TOP_POINT } from "@/services/config";
import CameraPane, { type CameraPaneHandle } from "@/components/camera/CameraPane";
import Icon from "@/components/ui/Icon";
import FitRoom, { type FitStep } from "@/components/camera/FitRoom";
import Magnifier from "@/components/camera/Magnifier";
import PointMarkers from "@/components/camera/PointMarkers";
import RoomOutline from "@/components/camera/RoomOutline";
import { CAPTURE_ASSIST, roomOutline, type Outline } from "@/utils/captureAssist";
import {
  FIT_ROOM,
  focal35FromJpeg,
  lensFrom35,
  newFit,
  readFit,
  upFromSensor,
  type FitKind,
  type FitState,
  type V3,
} from "@/utils/fitRoom";
import { readTilt } from "@/utils/tiltSensor";
import { pickMagnifierSide, type Side } from "@/utils/magnifier";
import { useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Svg, { Line as SvgLine } from "react-native-svg";
import {
  Dimensions,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type ViewStyle,
} from "react-native";

const SCREEN_WIDTH = Dimensions.get("window").width;
const SCREEN_HEIGHT = Dimensions.get("window").height;
type BuildType = "new_roof" | "under_existing" | "roof_only";

const POINT_RADIUS = 26;

type WallCount = 1 | 2 | 3;
type WallCombo = "AB" | "BC" | null;
type PlacedPoint = { x: number; y: number };

// ─── Point count ──────────────────────────────────────────────────────────────
// 2-wall: 5 points (4 house wall corners + 1 front corner ground)
// 1-wall and 3-wall: 4 points (rectangle)

function getPointCount(wallCount: WallCount, isUnderExisting = false): number {
  //  1 wall — a recessed nook: the flat 4-point rectangle of the opening.
  //  2 walls — the angled 5-point L: two walls meeting at a near corner, tucked
  //            into an existing corner of the house, so the far ends land on
  //            real house corners you can see.
  //  3 walls — a rectangle on a FLAT run of house wall. There are no corners at
  //            the house end to click, so it is captured as the square where the
  //            room meets the house (4 points, traced off a siding course or
  //            brick line) plus the two outer corners marked with ground flags.
  //            The flags are not optional: the four house points are coplanar,
  //            and a 3-wall capture is taken standing square-on to that plane,
  //            which is the ill-conditioned case. Measured in
  //            sunroom-3d/test_pnp_synth.js — dropping them costs ~40x.
  if (wallCount === 1) return 4;
  // 3 walls under existing: still the six. Since 2026-10-17 the roof is a
  //            free TRACE after them, the same as a 2-wall build, instead of
  //            two fixed taps (user: a studio wing could not be followed).
  if (wallCount === 3) return 6;
  return 5;
}

// OPTIONAL 6th point: the TOP of the near corner post. The 5 required markers
// never pin it (two house-side tops + three ground points), so on a capture with
// any inconsistency the solve leaves a family of poses that all fit yet disagree
// about where that corner top lands, and the drawn corner DROOPS. pnp.js takes a
// 6th correspondence at [0, wallH, wallW_B] and the auto-height sweep is then
// forced to seat the corner top on the clicked pixel.
//
// OPTIONAL, and OFF by default (CAPTURE_CORNER_TOP_POINT in services/config.ts).
// It only helps when there is something real to click — a LORA capture, or any
// re-creation of a structure that already exists. On a genuine new-build quote
// the corner post isn't there yet, and an ESTIMATED click is worse than none: it
// enters the solve as a hard constraint and drags the whole box toward the guess
// (see sunroom-3d/test_corner_top.js, "guessed" row). Under-existing never
// offers it — server.js already lifts the same correspondence out of the
// roofline trace.
function getMaxPointCount(
  wallCount: WallCount,
  isUnderExisting: boolean,
): number {
  const required = getPointCount(wallCount, isUnderExisting);
  // Only the 2-wall L has an optional extra (the shared corner post's top). The
  // nook and the 3-wall square have fixed point sets.
  return CAPTURE_CORNER_TOP_POINT && wallCount === 2 && !isUnderExisting
    ? required + 1
    : required;
}

// ─── Labels ───────────────────────────────────────────────────────────────────

function getPointLabels(
  wallCount: WallCount,
  wallCombo: WallCombo,
  isRoofOnly = false,
  isUnderExisting = false,
): string[] {
  // ROOF ONLY (attached patio cover). Identical SIX-POINT geometry to a 3-wall
  // room — the footprint is the same rectangle projecting from a flat run of
  // house wall — so it uses the same key, the same solver and the same tap
  // order. Only the nouns change: a ledger instead of a wall top, posts instead
  // of wall corners. The ORDER must not be touched; solveCameraThreeWall maps
  // each index to a fixed world point.
  if (isRoofOnly) {
    return [
      "Roof attachment point A",
      "Roof attachment point C",
      "Bottom right",
      "Bottom left",
      "Right post base",
      "Left post base",
    ];
  }
  if (wallCount === 1) {
    // Recessed nook: the four corners of the opening the sunroom fills. No
    // letters — a nook is one opening, not a set of walls.
    // Named by the house corners the nook's ends sit on (user, 2026-10-08).
    return ["Top AB", "Top BC", "Bottom BC", "Bottom AB"];
  }
  if (wallCount === 3) {
    // Square on the house first, in the same order as the nook above, then the
    // two ground flags. A = left side wall, B = front (parallel to the house),
    // C = right side wall — the same letters the configurator uses.
    //
    // The combo is GUIDANCE ONLY here (user, 2026-08-31). It says which corner
    // the rep is standing at, and the only thing that changes is which outer
    // corner gets called the near one — the hardest thing to judge on a wide
    // flat wall, where both flags sit on bare grass with nothing to line them
    // up against.
    //
    // The tap ORDER is NOT touched by it, and must not be: solveCameraThreeWall
    // maps each index to a specific world point ([0,0,D] for the left flag,
    // [Wb,0,D] for the right), so reordering the taps to suit the viewpoint
    // would silently mirror the whole footprint. All three walls are drawn
    // either way — from a yard position every one of them is in front of the
    // camera, so there is no pair to choose between.
    return [
      // Under an existing roof these two are where the ROOF'S UNDERSIDE meets
      // the house, and the walls are cut to a line through them (user,
      // 2026-09-29). Clicked lower, on the ceiling line, they slice a wedge
      // off the side walls -- the 2026-09-02 report.
      isUnderExisting ? "Top A — where the roof's underside meets the house" : "Top A",
      isUnderExisting ? "Top C — where the roof's underside meets the house" : "Top C",
      "Bottom C",
      "Bottom A",
      "Bottom BC",
      "Bottom AB",
    ];
  }
  // 2-wall: the angled 5-point L (the front wall + the visible side wall).
  // Capture order is top-left, top-right, bottom-right, bottom-left, front corner.
  // LEFT/RIGHT, not side/front: these labels describe where the point sits in
  // the photo, and on BC the left wall is the FRONT one. See wallLetters.
  // The outer points are named by the CORNER they sit on (cornerNames): on BC
  // the far-left end is the AB corner even with no A wall being built.
  const { left, right } = wallLetters(wallCombo);
  const ends = cornerNames(2, wallCombo);
  return [
    `Top ${ends.left}`,
    `Top ${ends.right}`,
    `Bottom ${ends.right}`,
    `Bottom ${ends.left}`,
    `Bottom ${left}${right} — nearest ground corner`,
    // The OPTIONAL corner-post top (CAPTURE_CORNER_TOP_POINT). getInstruction
    // reads labels[5] for it and there was no entry, so the one time this flag
    // is on the banner read "Point 6 (optional): undefined".
    `Top ${left}${right} — top of that corner post`,
  ];
}

// ─── Photo <-> overlay mapping ────────────────────────────────────────────────
// The review photo is shown with resizeMode="contain": the WHOLE photo is
// visible, letterboxed on one axis, so every part of it (including the patio at
// the bottom) can be tapped. This is the one definition of where the photo sits
// inside the tap overlay, and it runs in both directions — normalizing taps on
// confirm, and putting SAVED points back on screen when a design is reopened.
// A second copy of this arithmetic is exactly how the two would drift, and a
// drift here moves every plotted point.
function photoBox(overlayW: number, overlayH: number, photoAspect: number) {
  if (photoAspect > overlayW / overlayH) {
    // Photo relatively wider — fits width, letterbox top/bottom.
    const displayedH = overlayW / photoAspect;
    return {
      displayedW: overlayW,
      displayedH,
      offsetX: 0,
      offsetY: (overlayH - displayedH) / 2,
    };
  }
  // Photo relatively taller — fits height, letterbox left/right.
  const displayedW = overlayH * photoAspect;
  return {
    displayedW,
    displayedH: overlayH,
    offsetX: (overlayW - displayedW) / 2,
    offsetY: 0,
  };
}

// Inverse of buildWallCorners: the saved capture back into TAP ORDER. Each
// shape lives under its own key precisely so this can tell them apart — see
// buildWallCorners for why a 6-long "_5pt" must never be read as a "_6pt".
function pointsFromWallCorners(
  wc: Record<string, number[][]> | null | undefined,
): number[][] {
  if (!wc) return [];
  if (wc._6pt) return wc._6pt;
  return wc._5pt ?? wc.B ?? [];
}

// Which capture this is, read off the key it was stored under. The same
// mapping the backend uses (_parse_capture in app/tasks.py). Derived rather
// than trusted from a stored preset so the GUIDE LINES can never disagree with
// the points they are drawn over: restoring six 3-wall points under a wallCount
// still sitting at its default of 2 drew the 2-wall pattern and put diagonals
// straight across the photo.
// The free-form roofline TRACE, for restoring roofTrace: [top0, ...taps, top1].
function rooflineForTrace(
  wc: Record<string, number[][]> | null | undefined,
): number[][] {
  if (!wc) return [];
  // A 3-wall capture from before 2026-10-17 stored two roof-edge taps
  // (_roofpts, BC then AB) instead of a trace. Reopened, they become the
  // trace, left to right, between the two house tops.
  if (wc._roofpts && wc._6pt && wc._roofpts.length === 2)
    return [wc._6pt[0], wc._roofpts[1], wc._roofpts[0], wc._6pt[1]];
  return wc._roofline ?? [];
}

// The rep's KEEP regions (under-existing only): polygons in 0-1 photo space
// around things the new room is built AROUND -- a stone column, a chimney. The
// backend pastes the photo back inside them on the composite AND cuts them out
// of the re-lock mask, so they ship as photographed. Stored beside the capture
// in wall_corners under `_keep`, which nothing else there reads.
function keepFromWallCorners(
  wc: Record<string, unknown> | null | undefined,
): number[][][] {
  const k = wc?._keep;
  return Array.isArray(k) ? (k as number[][][]) : [];
}

function wallCountFromWallCorners(
  wc: Record<string, number[][]> | null | undefined,
): WallCount | null {
  if (!wc) return null;
  if (wc._6pt) return 3;
  if (wc._5pt) return 2;
  if (wc.B) return 1;
  return null;
}

// ─── Build wall corners ───────────────────────────────────────────────────────
// Returns raw screen pixel coords — normalization happens in confirmPoints.
// For 2-wall: stores the 5 raw points under key "_5pt" for the renderer
// to use for perspective-correct placement.

function buildWallCorners(
  pts: PlacedPoint[],
  wallCount: WallCount,
  wallCombo: WallCombo,
): Record<string, number[][]> {
  const p = (i: number): number[] => [pts[i].x, pts[i].y];

  if (wallCount === 1) {
    return { B: [p(0), p(1), p(2), p(3)] };
  }

  // 3-wall: the house square (pt0-3, TL/TR/BR/BL) plus the two ground flags
  // (pt4 = right, where B meets C; pt5 = left, where A meets B). Stored under
  // its OWN key so the renderer routes it to solveCameraThreeWall instead of
  // the L solve — the two point sets mean completely different things and a
  // 6-length _5pt would silently be read as an L plus a corner-top.
  if (wallCount === 3) {
    return {
      _6pt: [p(0), p(1), p(2), p(3), p(4), p(5)],
    };
  }

  // 2-wall: pass all 5 points — renderer uses them for perspective
  // placement and draws the two visible walls (front + near side). A 3rd wall is
  // priced/built via the configurator but never rendered (it's off-camera).
  // pt0=left-top, pt1=right-top, pt2=right-bottom, pt3=left-bottom,
  // pt4=front-corner-ground, pt5=front-corner-TOP (new-roof captures only —
  // pnp.js reads it as the 6th correspondence; under-existing has 5 here and the
  // renderer derives the same point from the roofline trace).
  const five = [p(0), p(1), p(2), p(3), p(4)];
  return {
    _5pt: pts.length >= 6 ? [...five, p(5)] : five,
  };
}

// ─── Fit the Room helpers ─────────────────────────────────────────────────────

// The size the design already has, so a fit on a configured design starts
// from it rather than from 16 x 12. Inches in the configurator, feet here, to
// the nearest half foot. undefined = nothing usable, use the defaults.
function sizeFromDraft(
  ds: Record<string, unknown> | null | undefined,
  kind: FitKind,
  combo: WallCombo,
  roofOnly: boolean,
): { W: number; D: number; H: number } | undefined {
  if (!ds) return undefined;
  const ft = (v: unknown) => {
    const n = parseFloat(String(v ?? ""));
    return n > 0 ? Math.round(n / 6) / 2 : null;
  };
  if (roofOnly) {
    const W = ft(ds.roofOnlyWidthIn), D = ft(ds.roofOnlyDepthIn);
    return W && D ? { W, D, H: 8 } : undefined;
  }
  const walls = Array.isArray(ds.walls)
    ? (ds.walls as { id?: string; widthIn?: string; heightIn?: string }[])
    : [];
  const wall = (id: string) => walls.find((w) => w.id === id);
  const H = Math.min(14, Math.max(6, ft(walls[0]?.heightIn) ?? 8));
  if (kind === "flat") {
    const W = ft(wall("B")?.widthIn);
    const D = ft(wall("A")?.widthIn) ?? ft(wall("C")?.widthIn);
    return W && D ? { W, D, H } : undefined;
  }
  // A corner fit's D is the LEFT wall in the photo, W the right (fitRoom.ts).
  const [l, r] = combo === "AB" ? ["A", "B"] : ["B", "C"];
  const D = ft(wall(l)?.widthIn), W = ft(wall(r)?.widthIn);
  return W && D ? { W, D, H } : undefined;
}

// The lens a photo was taken with, from its own details: the native picker
// hands them over, and on the web the file's bytes are read. null = unknown.
async function focal35OfPhoto(
  uri: string,
  exif?: Record<string, unknown> | null,
): Promise<number | null> {
  const n = Number(exif?.FocalLenIn35mmFilm ?? exif?.FocalLengthIn35mmFormat);
  if (n > 0) return n;
  try {
    const buf = await (await fetch(uri)).arrayBuffer();
    // The details live at the front of the file.
    return focal35FromJpeg(new Uint8Array(buf.slice(0, 262144)));
  } catch {
    return null;
  }
}

// ─── Guide lines ──────────────────────────────────────────────────────────────

function GuideLines({
  points,
  wallCount,
  width,
  height,
  active = null,
}: {
  points: PlacedPoint[];
  wallCount: WallCount;
  width: number;
  height: number;
  /** The point under the finger: the lines it moves are drawn dashed. */
  active?: number | null;
}) {
  if (points.length < 2 || !width) return null;

  let pairs: [number, number][] = [];

  if (wallCount === 1) {
    pairs = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
    ];
  } else if (wallCount === 3) {
    // 3-wall: the square on the house, then the footprint out to the two ground
    // flags. Drawing 3→5 and 2→4 (each bottom house corner to ITS flag) is what
    // makes a mis-ordered flag obvious on screen — the footprint crosses over
    // itself if the rep taps them the wrong way round.
    pairs = [
      [0, 1], // top of the house square
      [1, 2], // right side
      [2, 3], // bottom, along the house
      [3, 0], // left side
      [2, 4], // house bottom-right → right flag  (wall C footprint)
      [3, 5], // house bottom-left  → left flag   (wall A footprint)
      [4, 5], // right flag → left flag           (wall B footprint)
    ];
  } else {
    // 2-wall: house wall rectangle + lines to front corner
    // House wall: 0-1 top, 1-2 right side, 2-3 bottom, 3-0 left side
    // Front corner connections: 3→4 (left bottom to front corner)
    //                           2→4 (right bottom to front corner)
    pairs = [
      [0, 1], // top of house wall
      [1, 2], // right side of house wall
      [2, 3], // bottom of house wall
      [3, 0], // left side of house wall
      [3, 4], // left bottom → front corner (Wall B footprint)
      [2, 4], // right bottom → front corner (Wall C footprint)
      [4, 5], // front corner → its TOP (the corner post itself)
      [0, 5], // side wall top rail
      [1, 5], // front wall top rail
    ];
  }

  // White with a dark edge of its own (2026-12-08): it holds on light siding,
  // sky and grass alike, which the old yellow and green did not, and colour no
  // longer has to mean anything. The lines the dragged point moves go dashed.
  const segs = pairs.filter(([a, b]) => a < points.length && b < points.length);
  return (
    // Never the touch target: the overlay owns every gesture, and a line that
    // captured one would make locationX relative to ITSELF, so a point dragged
    // along a guide line would jump.
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={height}>
        {segs.map(([a, b], i) => (
          <SvgLine
            key={`h${i}`}
            x1={points[a].x}
            y1={points[a].y}
            x2={points[b].x}
            y2={points[b].y}
            stroke="rgba(0,0,0,0.4)"
            strokeWidth={4.5}
            strokeLinecap="round"
          />
        ))}
        {segs.map(([a, b], i) => (
          <SvgLine
            key={`w${i}`}
            x1={points[a].x}
            y1={points[a].y}
            x2={points[b].x}
            y2={points[b].y}
            stroke="#fff"
            strokeWidth={2}
            strokeLinecap="round"
            strokeDasharray={a === active || b === active ? "7 5" : undefined}
          />
        ))}
      </Svg>
    </View>
  );
}

// The outline in the magnifier's own pixels.
function mapOutline(o: Outline, f: (p: PlacedPoint) => PlacedPoint): Outline {
  return {
    ...o,
    walls: o.walls.map((q) => q.map(f)),
    faces: o.faces.map((fc) => ({
      poly: fc.poly.map(f),
      bays: fc.bays.map(([a, b]) => [f(a), f(b)] as [PlacedPoint, PlacedPoint]),
    })),
    top: o.top ? o.top.map(f) : null,
  };
}

// ─── Roofline trace (under-existing) ───────────────────────────────────────────
// Draws the traced existing-roof underside as an orange polyline from the left
// top point (pt0) through the intermediate trace taps to the right top point (pt1),
// plus a dot on each intermediate tap.

function RoofTraceLines({
  top0,
  top1,
  trace,
}: {
  top0?: PlacedPoint;
  top1?: PlacedPoint;
  trace: PlacedPoint[];
}) {
  if (!top0 || !top1) return null;
  const chain = [top0, ...trace, top1];
  // pointerEvents="none" throughout, same reason as GuideLines: the overlay owns
  // every gesture, and a child that captured one would break locationX mid-drag.
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {chain.slice(1).map((pb, i) => {
        const pa = chain[i];
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const len = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dy, dx) * (180 / Math.PI);
        const cx = (pa.x + pb.x) / 2;
        const cy = (pa.y + pb.y) / 2;
        return (
          <View
            key={`rl${i}`}
            style={{
              position: "absolute",
              left: cx - len / 2,
              top: cy - 1.5,
              width: len,
              height: 3,
              backgroundColor: "rgba(255,130,0,0.95)",
              transform: [{ rotate: `${angle}deg` }],
            }}
          />
        );
      })}
      {trace.map((pt, i) => (
        <View
          key={`rt${i}`}
          style={{
            position: "absolute",
            left: pt.x - 8,
            top: pt.y - 8,
            width: 16,
            height: 16,
            borderRadius: 8,
            backgroundColor: "#ff8200",
            borderWidth: 2,
            borderColor: "#fff",
          }}
        />
      ))}
    </View>
  );
}

// ─── Keep regions (under-existing) ─────────────────────────────────────────────
// Each finished region is a closed cyan outline with its number; the one being
// traced is an open chain, closing back to its first point once it has three.

const KEEP_COLOR = "#00d4ff";

function Segment({ a, b, faint }: { a: PlacedPoint; b: PlacedPoint; faint?: boolean }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  return (
    <View
      style={{
        position: "absolute",
        left: (a.x + b.x) / 2 - len / 2,
        top: (a.y + b.y) / 2 - 1.5,
        width: len,
        height: 3,
        backgroundColor: KEEP_COLOR,
        opacity: faint ? 0.45 : 0.95,
        transform: [{ rotate: `${(Math.atan2(dy, dx) * 180) / Math.PI}deg` }],
      }}
    />
  );
}

function KeepShapes({
  regions,
  draft,
}: {
  regions: PlacedPoint[][];
  draft: PlacedPoint[] | null;
}) {
  const shapes = draft ? [...regions, draft] : regions;
  // pointerEvents="none" throughout, same reason as GuideLines.
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {shapes.map((poly, r) => {
        const isDraft = draft !== null && r === shapes.length - 1;
        const cx = poly.reduce((s, p) => s + p.x, 0) / (poly.length || 1);
        const cy = poly.reduce((s, p) => s + p.y, 0) / (poly.length || 1);
        return (
          <View key={`k${r}`} style={StyleSheet.absoluteFill}>
            {poly.slice(1).map((p, i) => (
              <Segment key={i} a={poly[i]} b={p} />
            ))}
            {poly.length >= 3 && (
              <Segment a={poly[poly.length - 1]} b={poly[0]} faint={isDraft} />
            )}
            {poly.map((p, i) => (
              <View
                key={`v${i}`}
                style={[styles.keepVertex, { left: p.x - 7, top: p.y - 7 }]}
              />
            ))}
            {!isDraft && poly.length > 0 && (
              <Text style={[styles.keepLabel, { left: cx - 30, top: cy - 10 }]}>
                Keep {r + 1}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
}

// ─── Instruction ──────────────────────────────────────────────────────────────

function getInstruction(
  wallCount: WallCount,
  wallCombo: WallCombo,
  nextIndex: number,
  isUnderExisting: boolean,
  isRoofOnly = false,
): string {
  const labels = getPointLabels(
    wallCount,
    wallCombo,
    isRoofOnly,
    isUnderExisting,
  );
  const total = getPointCount(wallCount, isUnderExisting);
  const max = getMaxPointCount(wallCount, isUnderExisting);
  // Past the required points but the optional corner top is still open: offer it
  // rather than declaring the capture finished.
  if (nextIndex >= total && nextIndex < max) {
    return `Point ${nextIndex + 1} (optional): ${labels[nextIndex]}`;
  }
  if (nextIndex >= total)
    return "All points placed. Drag any point to adjust, or confirm.";
  return `Point ${nextIndex + 1} of ${total}: ${labels[nextIndex]}`;
}

// Full-width/height hairlines through the point being dragged. The fingertip
// covers the very pixel being aimed at, and marker accuracy feeds straight into
// the camera solve (test_pnp_synth.js: ±3px of click noise costs ~1.5px of
// corner error, ±6px costs ~3px). The lines extend well past the finger, so the
// rep lines the point up against a siding course or a brick line instead of
// guessing at what their thumb is hiding.
function Crosshair({ at }: { at: PlacedPoint }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[styles.crosshair, { top: at.y, left: 0, right: 0, height: 1 }]} />
      <View style={[styles.crosshair, { left: at.x, top: 0, bottom: 0, width: 1 }]} />
    </View>
  );
}

/**
 * A gesture that has grown a SECOND finger is a pinch-zoom, not a plot.
 *
 * The overlay places a point on the first touch, deliberately, so that tapping
 * and then sliding onto the exact corner is ONE gesture. The cost is that the
 * opening finger of a pinch looks identical to a tap -- on an iPad or a Surface
 * the rep zooms in to aim, and lands a point they never asked for (user,
 * 2026-09-19).
 *
 * `touches` is every finger currently down, on native and on web alike:
 * react-native-web builds it from the DOM's own `touches` list, and a second
 * touchstart reaches the element that is ALREADY the responder as
 * onResponderStart, which is the earliest this can be known.
 */
export const isPinchGesture = (evt: {
  nativeEvent?: { touches?: unknown[] };
}) => (evt?.nativeEvent?.touches?.length ?? 0) > 1;

// ─── Main screen ──────────────────────────────────────────────────────────────

export default function CameraScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [mode, setMode] = useState<"camera" | "review">("camera");
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [points, setPoints] = useState<PlacedPoint[]>([]);
  const [wallCount, setWallCount] = useState<WallCount>(2);
  const [wallCombo, setWallCombo] = useState<WallCombo>("BC");
  const [photoSize, setPhotoSize] = useState<{ w: number; h: number } | null>(
    null,
  );
  // Actual measured size of the tap overlay. Tap coords (locationX/Y) are
  // relative to THIS element, so we must normalize against its real size — not
  // window.innerWidth/Height, which can differ (DevTools open, browser chrome,
  // resize) and silently push normalized points past 0–1, floating the build.
  const [overlaySize, setOverlaySize] = useState<{
    w: number;
    h: number;
  } | null>(null);
  const cameraRef = useRef<CameraPaneHandle>(null);
  const overlayRef = useRef<View>(null);
  // The photo + overlay together, screenshotted at Confirm for Print all.
  const photoAreaRef = useRef<View>(null);
  // Drawn only when there is somewhere to flip TO. A laptop with one lid webcam
  // gets no control rather than a dead one; see CameraPane.
  const [cameraCount, setCameraCount] = useState(0);

  // Build type: "new_roof" = today's flow (renderer builds a roof). "under_existing"
  // = walls go under the EXISTING roof, so after the 5 points we also trace the
  // existing roof's underside (roofTrace) → passed to the renderer as _roofline.
  const [buildType, setBuildType] = useState<BuildType>(
    "new_roof",
  );
  // An attached patio cover projects from a flat run of house wall, which is the
  // same footprint a 3-wall room has — so it is captured with the same six
  // points and solved by the same solver. Only the labels and what gets DRAWN
  // differ. Declared here, not with isUnderExisting further down, because the
  // effect that pins the wall count needs it.
  const isRoofOnly = buildType === "roof_only";
  const [roofTrace, setRoofTrace] = useState<PlacedPoint[]>([]);
  const [traceComplete, setTraceComplete] = useState(false);
  // Which placed point the finger is currently moving, if any. A point becomes
  // draggable the INSTANT it is placed — the same gesture that drops it can
  // slide it into position — and stays draggable afterwards.
  //
  // This replaces tap-to-truncate. Touching an existing marker used to run
  // `points.slice(0, i)`, throwing that point away along with every one after
  // it, so nudging point 1 meant re-tapping the whole capture.
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  // The roof-trace point under the finger (user, 2026-10-20: trace points
  // drag like the corner points do).
  const [dragTrace, setDragTrace] = useState<number | null>(null);
  // Which band the magnifier parks in. Chosen when a finger goes down and held
  // for the whole drag (utils/magnifier.ts): opposite the finger, and a touch
  // in the middle fifth keeps the last side, so it can never flip mid-move.
  const [loupeSide, setLoupeSide] = useState<Side>("left");
  // CAPTURE ASSIST (utils/captureAssist.ts): the live room outline, with a
  // switch on screen. Snapping was built, measured and REMOVED (CLAUDE.md).
  const [assistOutline, setAssistOutline] = useState(true);
  // FIT THE ROOM (utils/fitRoom.ts, components/camera/FitRoom.tsx): "fit"
  // shows the fit steps in place of the points, "hand" is the points screen.
  // fitInit is what FitRoom starts from; a new key starts it afresh.
  const [fitMode, setFitMode] = useState<"fit" | "hand">("hand");
  const [fitInit, setFitInit] = useState<{
    fit: FitState;
    step: FitStep;
    key: number;
  } | null>(null);
  // What the photo itself says about the lens and the tilt, read as it is
  // taken or chosen.
  const photoMeta = useRef<{ focal35: number | null; up: V3 | null }>({
    focal35: null,
    up: null,
  });
  // KEEP regions: finished outlines, the one being traced (null = not tracing
  // one), and which vertex the finger is moving. r === -1 is the draft.
  const [keepRegions, setKeepRegions] = useState<PlacedPoint[][]>([]);
  const [keepDraft, setKeepDraft] = useState<PlacedPoint[] | null>(null);
  const [dragKeep, setDragKeep] = useState<{ r: number; i: number } | null>(
    null,
  );
  /**
   * What the plot looked like BEFORE the current gesture, so a gesture that
   * turns out to be a pinch can be undone whole.
   *
   * A snapshot rather than "remove the last point": a tap in the trace phase
   * can also TRUNCATE the trace at an existing point, and that is not something
   * a pop can put back. Restoring both arrays covers every branch in the
   * handler, including whatever gets added to it next.
   */
  const beforeGesture = useRef<{
    points: PlacedPoint[];
    trace: PlacedPoint[];
    keep: PlacedPoint[][];
    keepDraft: PlacedPoint[] | null;
  } | null>(null);
  /** Latched for the whole gesture: one pinch must not resume plotting when a
   *  finger lifts and the other keeps moving. */
  const pinchedRef = useRef(false);

  // A reopened design's saved points, still in 0–1 PHOTO space. They cannot be
  // placed until the overlay has been measured (onLayout) and the photo's own
  // aspect is known, so they wait here for the effect below.
  const [savedCapture, setSavedCapture] = useState<{
    pts: number[][];
    roofline: number[][];
    keep: number[][][];
  } | null>(null);

  const params = useLocalSearchParams<{ draftId?: string }>();
  const {
    draftId: sessionDraftId,
    reachStep,
    resetSession,
    photoUri: sessionPhoto,
    setPhotoUri: setSessionPhoto,
    capture: sessionCapture,
    setCapture: setSessionCapture,
    setDraftId: setSessionDraftId,
    setLiveAuto,
    localId,
    draftState: sessionDraftState,
  } = useDesignSession();
  const [photosOpen, setPhotosOpen] = useState(false);

  // LIVE FROM THE FIRST PHOTO (user, 2026-10-15): a brand-new design gets its
  // row the moment the main photo is taken, so a manager can watch the whole
  // appointment. Only when there is no row yet -- a re-take on a design that
  // has one keeps it. The configurator's auto-save keeps the row up to date
  // from there. No signal = no row, and the design carries on as before.
  const liveStarting = useRef(false);
  // The session as it is NOW, for a row that lands seconds after it was
  // asked for (a big photo on one bar).
  const sessionNow = useRef({ localId, draftId: sessionDraftId });
  sessionNow.current = { localId, draftId: sessionDraftId };
  const ensureLiveRow = (uri: string) => {
    if (draftId || liveStarting.current) return;
    liveStarting.current = true;
    const forDesign = localId;
    void startLiveSession(uri, localId).then((id) => {
      liveStarting.current = false;
      if (!id) return;
      // The rep discarded this design, or it got a row some other way
      // (Save draft, Generate), before this one landed. Taking it anyway left
      // an orphan "New design" row and put its id on whatever design was open
      // by then (QA 2026-10-29, finding 7).
      const now = sessionNow.current;
      if (now.localId !== forDesign || now.draftId) {
        void deleteSession(id).catch(() => {});
        return;
      }
      setSessionDraftId(id);
      setLiveAuto(true);
    });
  };
  // A draftId to carry forward: the one we were opened with (returning to edit
  // points) or the shared session's.
  const draftId = params.draftId || sessionDraftId || "";

  const navigation = useNavigation();
  useLayoutEffect(() => {
    navigation.setOptions({ headerTitle: () => <FlowNav current={0} /> });
  }, [navigation]);

  const resetCapture = () => {
    setPoints([]);
    setRoofTrace([]);
    setTraceComplete(false);
    setKeepRegions([]);
    setKeepDraft(null);
  };

  // A saved capture made with Fit the Room carries its fit (wall_corners._fit):
  // reopened, it comes back as that fit, ready to adjust. Anything else is
  // hand-plotted and comes back as points.
  const restoreFit = (wc: Record<string, unknown> | null | undefined) => {
    const fit = FIT_ROOM ? readFit(wc?._fit) : null;
    if (fit && fit.anchors) {
      setFitInit({ fit, step: "place", key: Date.now() });
      setFitMode("fit");
    } else {
      setFitMode("hand");
    }
  };

  useEffect(() => {
    getFullCatalog().catch(() => {});
  }, []);

  // A patio cover is captured with the 6-point set, always — it has no wall
  // count to choose. Pinned here rather than just hiding the selector, because
  // this is what makes buildWallCorners write "_6pt", and that key is what
  // routes the backend to the three-wall solver.
  useEffect(() => {
    if (isRoofOnly) setWallCount(3);
  }, [isRoofOnly]);

  // Returning to re-plot points on an existing design: load its saved photo and
  // capture presets and drop straight into review mode. The wall config stays
  // put (it lives on the draft row and is untouched here) — only the points and
  // photo can change, which is exactly what should force a re-render later.
  useEffect(() => {
    // Wiping the active design is the destructive branch, so it needs POSITIVE
    // evidence of a brand-new capture: no row to return to AND nothing captured
    // in this session yet. It used to fire on a falsy `params.draftId`, and
    // FlowNav sends `draftId: ""` on a design's first jump (its row id did not
    // exist when it read the context) — so walking Configure → Photo called
    // resetSession and destroyed the photo and points the rep had just plotted.
    if (!draftId && !sessionPhoto) {
      // Fresh capture from Home → start a brand-new design.
      resetSession(null);
      reachStep(0);
      return;
    }
    reachStep(0);
    // What is ALREADY in memory goes up first, whether or not there is a row to
    // fetch. enterSavedSession seeds photoUri from the row it was opened with,
    // so this is normally the right photo before a single request is made — and
    // it is what stops a slow or failed fetch showing a live camera over an
    // existing design. That was the "photo and points didn't show up, then did
    // when I came back" report: the fetch below failed once, this branch was
    // reachable only when params.draftId was absent, and nothing else ever
    // looked at the copy sitting in context the whole time.
    if (sessionPhoto) {
      setPhotoUri(sessionPhoto);
      setMode("review");
    }
    if (sessionCapture) {
      // Restore the SETTINGS before the points: they decide how many points
      // this capture has, which guide lines are drawn between them, and what
      // the instructions say.
      setWallCount(sessionCapture.wallCount);
      setWallCombo(sessionCapture.wallCombo);
      setBuildType(sessionCapture.buildType);
      try {
        const wc = JSON.parse(sessionCapture.wallCorners) as Record<
          string,
          number[][]
        >;
        const pts = pointsFromWallCorners(wc);
        if (pts.length)
          setSavedCapture({
            pts,
            roofline: rooflineForTrace(wc),
            keep: keepFromWallCorners(wc),
          });
        restoreFit(wc);
      } catch (e) {
        console.warn("Could not read in-session points:", e);
      }
    }
    // Still in the design we were just on: everything needed is in memory, and
    // there may be no row yet at all (offline, or before the first auto-save).
    if (!params.draftId) return;
    (async () => {
      try {
        const s = await getSession(params.draftId!);
        const meta = (s?.draft_state?._meta ?? {}) as Record<string, string>;
        const photo = s?.house_photo_url || meta.photoUri;
        if (photo) {
          setPhotoUri(photo);
          setMode("review");
        }
        // The plotted points. They were always SAVED (configure.tsx's
        // buildMeta writes _meta.wall_corners and the generate path reads it);
        // nothing ever put them back on the camera screen, so reopening a
        // design showed a bare photo and the rep had to re-tap every corner.
        let derivedCount: WallCount | null = null;
        try {
          // The session's own copy wins: it is this design's CURRENT capture,
          // while the row holds whatever was last saved.
          const raw = sessionCapture?.wallCorners || meta.wall_corners;
          const wc = raw
            ? (JSON.parse(raw) as Record<string, number[][]>)
            : null;
          const pts = pointsFromWallCorners(wc);
          if (pts.length) {
            setSavedCapture({
            pts,
            roofline: rooflineForTrace(wc),
            keep: keepFromWallCorners(wc),
          });
            // The capture itself outranks the stored preset — they are two
            // records of the same fact and only one of them can be wrong.
            derivedCount = wallCountFromWallCorners(wc);
          }
          restoreFit(wc);
        } catch (e) {
          console.warn("Could not read saved points:", e);
        }
        if (derivedCount) setWallCount(derivedCount);
        else if (meta.preset_wall_count)
          setWallCount(Number(meta.preset_wall_count) as WallCount);
        if (meta.preset_wall_combo === "AB" || meta.preset_wall_combo === "BC")
          setWallCombo(meta.preset_wall_combo);
        if (meta.preset_roof_style === "under_existing")
          setBuildType("under_existing");
      } catch (e) {
        console.warn("Could not load design for re-plot:", e);
        // reportError had no call sites at all, so a failure here was invisible
        // in Sentry AND invisible on screen — the worst pair.
        reportError(e, "camera:load-design");
        // Nothing in memory to fall back on either, so the screen is about to
        // look like a brand-new capture over somebody's finished design, which
        // invites the rep to re-tap six points over a good one. Say what
        // happened instead of silently offering the camera.
        if (!sessionPhoto)
          notice(
            "Could not load this design's photo and points. Go back and open it again.",
            "Couldn't load design",
          );
      }
    })();
  }, [params.draftId]);

  useEffect(() => {
    if (!photoUri) return;
    // RN's getSize works on web (it loads an <img>, so EXIF orientation is
    // honoured as before) and on native, where `window.Image` does not exist.
    Image.getSize(
      photoUri,
      (w, h) => setPhotoSize({ w, h }),
      () => {},
    );
  }, [photoUri]);

  // onLayout is the primary measurement, but on web it does not reliably fire
  // on a COLD load — it DOES fire after a fast-refresh remount, which is why
  // this looked fine in development and failed the moment a rep opened the
  // screen for real. Without a measurement the saved capture can never be
  // placed, so a reopened design showed the photo with none of its points and
  // the rep re-tapped every corner: exactly the bug DesignSession.capture was
  // added to kill. Measure the node directly until it answers, then stop.
  useEffect(() => {
    if (mode !== "review" || overlaySize) return;
    let cancelled = false;
    const measure = () => {
      if (cancelled) return;
      overlayRef.current?.measure((_x, _y, w, h) => {
        if (!cancelled && w > 0 && h > 0) setOverlaySize({ w, h });
      });
    };
    measure();
    const poll = setInterval(measure, 150);
    // Bounded: a node that has not sized itself in two seconds is not going to,
    // and a timer left running would fight a rep who is dragging points.
    const stop = setTimeout(() => clearInterval(poll), 2000);
    return () => {
      cancelled = true;
      clearInterval(poll);
      clearTimeout(stop);
    };
  }, [mode, overlaySize]);

  // WATCHING (2026-10-17): a manager on this screen sees the rep's points as
  // the rep places them (presence carries them mid-plot), or the saved ones,
  // on this same overlay. Not while they are overriding: then the points on
  // screen are the manager's own edit, saved by Confirm like the rep's.
  const watch = useWatch();
  const watchRow = watch && watch.id === draftId ? watch.row : null;
  const watchKey = watchRow
    ? JSON.stringify([watchRow.live?.screen === "camera" ? watchRow.live?.capture : null, (watchRow.draft_state?._meta as any)?.wall_corners, watchRow.house_photo_url])
    : "";
  useEffect(() => {
    if (!watchRow || watch?.override) return;
    const meta = (watchRow.draft_state?._meta ?? {}) as Record<string, string>;
    const photo = watchRow.house_photo_url || "";
    if (photo && photo !== photoUri) setPhotoUri(photo);
    if (photo) setMode("review");
    let wc: Record<string, number[][]> | null = null;
    try {
      wc = meta.wall_corners ? JSON.parse(meta.wall_corners) : null;
    } catch {
      wc = null;
    }
    const mid = watchRow.live?.screen === "camera" ? watchRow.live?.capture : null;
    const pts = mid?.length ? mid : pointsFromWallCorners(wc);
    const count = wallCountFromWallCorners(wc);
    if (count) setWallCount(count);
    setSavedCapture({ pts, roofline: mid?.length ? [] : rooflineForTrace(wc), keep: keepFromWallCorners(wc) });
  }, [watchKey, watch?.override]);

  // THE REP'S SIDE: a manager moved the points (Override, then Confirm) while
  // this screen is open. Same signal the configurator listens for: the
  // "override" ping, and the overrideAt stamp polled as its fallback.
  const seenCamOverride = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!params.draftId || watch) return;
    let busy = false;
    const reload = async (mark?: string | null) => {
      if (busy) return;
      busy = true;
      try {
        const sess = await getSession(params.draftId!);
        const meta = (sess?.draft_state?._meta ?? {}) as Record<string, string>;
        seenCamOverride.current = meta.overrideAt ?? mark ?? null;
        const wc = meta.wall_corners ? (JSON.parse(meta.wall_corners) as Record<string, number[][]>) : null;
        const pts = pointsFromWallCorners(wc);
        if (pts.length) setSavedCapture({ pts, roofline: rooflineForTrace(wc), keep: keepFromWallCorners(wc) });
        // A manager's edit is hand-plotted points: show them as points.
        restoreFit(wc);
        if (meta.wall_corners)
          setSessionCapture({ wallCorners: meta.wall_corners, wallCount, wallCombo, buildType });
      } catch {
        // The next tick tries again.
      } finally {
        busy = false;
      }
    };
    const off = onLivePing((p) => p.id === params.draftId && p.kind === "override" && void reload());
    const t = setInterval(async () => {
      try {
        const mark = await getOverrideMark(params.draftId!);
        // The first answer is the baseline: only a NEW stamp reloads.
        if (seenCamOverride.current === undefined) seenCamOverride.current = mark;
        else if (mark && mark !== seenCamOverride.current) void reload(mark);
      } catch {
        // No signal.
      }
    }, 3000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [params.draftId, !!watch]);

  // Put a reopened design's points back on the overlay. Waits for BOTH the
  // measured overlay and the photo's real aspect, because the photo→overlay
  // mapping needs both; runs once and clears itself so a later re-measure (a
  // web resize) never fights with points the rep is currently editing.
  useEffect(() => {
    if (!savedCapture || !overlaySize || !photoSize) return;
    const { displayedW, displayedH, offsetX, offsetY } = photoBox(
      overlaySize.w,
      overlaySize.h,
      photoSize.w / photoSize.h,
    );
    const place = ([nx, ny]: number[]): PlacedPoint => ({
      x: nx * displayedW + offsetX,
      y: ny * displayedH + offsetY,
    });
    setPoints(savedCapture.pts.map(place));
    if (savedCapture.roofline.length >= 2) {
      // _roofline is [pt0, ...trace, pt1] — the endpoints are the two top
      // points, already restored above, so only the middle taps are the trace.
      setRoofTrace(savedCapture.roofline.slice(1, -1).map(place));
      setTraceComplete(true);
    }
    setKeepRegions(savedCapture.keep.map((poly) => poly.map(place)));
    setSavedCapture(null);
  }, [savedCapture, overlaySize, photoSize]);

  // The points mid-plot, for a watching manager (0-1 photo space, the same
  // transform confirmPoints uses). Sent by <LivePresence/>.
  useEffect(() => {
    if (!overlaySize || !photoSize) return;
    const { displayedW, displayedH, offsetX, offsetY } = photoBox(
      overlaySize.w,
      overlaySize.h,
      photoSize.w / photoSize.h,
    );
    publishLive({
      capture: points.map((p) => [
        Math.round(((p.x - offsetX) / displayedW) * 1000) / 1000,
        Math.round(((p.y - offsetY) / displayedH) * 1000) / 1000,
      ]),
    });
  }, [points, overlaySize, photoSize]);

  // Keep a dragged point inside the PHOTO, not merely inside the overlay: the
  // bars either side are not part of the image, and a marker parked in one
  // normalizes outside 0–1, which is the old "floating structure" bug.
  const clampToPhoto = (x: number, y: number): PlacedPoint => {
    if (!overlaySize || !photoSize) return { x, y };
    const { displayedW, displayedH, offsetX, offsetY } = photoBox(
      overlaySize.w,
      overlaySize.h,
      photoSize.w / photoSize.h,
    );
    return {
      x: Math.min(Math.max(x, offsetX), offsetX + displayedW),
      y: Math.min(Math.max(y, offsetY), offsetY + displayedH),
    };
  };

  const isUnderExisting = buildType === "under_existing";
  // Fit the Room covers the shapes whose hard points are imaginary: three walls
  // on a flat wall (and a patio cover, the same six points) and the two-wall
  // corner. A nook's four corners are real and easy to tap, and under an
  // existing roof the trace still has to be drawn, so both stay on points. A
  // watching manager sees the rep's points, never the fit steps.
  const fitKind: FitKind = wallCount === 2 && !isRoofOnly ? "corner" : "flat";
  const fitEligible =
    FIT_ROOM && !watch && !isUnderExisting && (wallCount !== 1 || isRoofOnly);
  const freshFit = (): FitState => {
    const f = newFit(fitKind, sizeFromDraft(sessionDraftState, fitKind, wallCombo, isRoofOnly));
    const m = photoMeta.current;
    return {
      ...f,
      lens: m.focal35 ? lensFrom35(m.focal35) : f.lens,
      lensFrom: m.focal35 ? "photo" : "typical",
      up: m.up ?? f.up,
      tiltFrom: m.up ? "sensor" : "level",
    };
  };
  // A new photo: straight into the fit when the shape has one.
  const beginFit = () => {
    if (!fitEligible) {
      setFitMode("hand");
      return;
    }
    setFitInit({ fit: freshFit(), step: "size", key: Date.now() });
    setFitMode("fit");
  };
  // Every under-existing capture traces the roof edge after its points, 3
  // walls included (user, 2026-10-17). The renderer reads a 3-wall trace for
  // its own left-to-right line and front corners (threeWallTrace, server.js).
  const needsRoofTrace = isUnderExisting;
  const totalPoints = getPointCount(wallCount, isUnderExisting);
  // Taps beyond the required set are accepted up to maxPoints (the optional
  // corner top) — but the capture is complete, and Confirm live, at totalPoints.
  const maxPoints = getMaxPointCount(wallCount, isUnderExisting);
  const allPlaced = points.length >= totalPoints;
  // After the 5 points are placed, under-existing enters the roofline-trace phase
  // until the user taps "Done Tracing".
  const inTracePhase = needsRoofTrace && allPlaced && !traceComplete;
  // The trace is REQUIRED (user, 2026-10-20): without it the clip line and the
  // 3D cut fall back to the house tops and the room comes out skewed. A 3-wall
  // trace needs a tap over each front corner (threeWallTrace reads its roof
  // edge there); the 1- and 2-wall eave needs at least one.
  const minTraceTaps = wallCount === 3 ? 2 : 1;
  const traceEnough = !needsRoofTrace || roofTrace.length >= minTraceTaps;
  const readyToConfirm =
    allPlaced && (!needsRoofTrace || traceComplete) && traceEnough;
  // Keep regions are offered once the capture itself is finished, and only
  // under an existing roof, where the room is built around what is already
  // standing there.
  const canKeep = isUnderExisting && readyToConfirm;
  const inKeepPhase = canKeep && keepDraft !== null;
  const instructionMainLine = inKeepPhase
    ? `Tap around the object to keep. ${keepDraft!.length} point${keepDraft!.length === 1 ? "" : "s"} added`
    : inTracePhase
    ? `Trace the existing roof edge. ${roofTrace.length} point${roofTrace.length === 1 ? "" : "s"} added`
    : traceComplete
      ? "Roofline traced. Confirm when ready."
      : getInstruction(
          wallCount,
          wallCombo,
          points.length,
          isUnderExisting,
          isRoofOnly,
        );

  // The live camera is only needed to TAKE a photo. Reopening a saved design
  // lands in review mode with its stored photo and plotted points already
  // restored, and gating that behind a permission the screen never uses locked
  // the rep out of their own capture: a rep who had denied camera access could
  // not get back to the points at all. Retake switches back to "camera", which
  // is where the permission genuinely is required.
  if (mode === "camera") {
    if (!permission) return <View style={styles.container} />;
    if (!permission.granted) {
      return (
        <View style={styles.centered}>
          <Text style={styles.permissionText}>Camera access is required</Text>
          {/* THE Button, per DESIGN.md. This was a hand-rolled Pressable
              wearing `styles.button` — which is `{flex: 1}` and nothing else,
              a LAYOUT style for the footer's real <Button>s. So the permission
              screen drew white label text on the light `centered` background
              with no surface behind it: legible only as a faint smudge, on the
              one screen a rep sees before they can do anything at all. */}
          <Button
            label="Grant camera access"
            icon="camera"
            size="lg"
            onPress={requestPermission}
          />
        </View>
      );
    }
  }

  const takePhoto = async () => {
    if (!cameraRef.current) return;
    // The tilt FIRST, and before any await: on iPad Safari the permission to
    // read it can only be asked inside this tap. Rear camera only (the sensor's
    // axes are the device's, and only the rear lens looks out of its back), so
    // a laptop's webcam never waits for a sensor it does not have.
    const tilt =
      FIT_ROOM && Platform.OS === "web" && cameraRef.current.facing() === "environment"
        ? await readTilt()
        : null;
    try {
      const photo = await cameraRef.current?.takePictureAsync();
      if (photo) {
        photoMeta.current = {
          focal35: null,
          up: tilt ? upFromSensor(tilt.beta, tilt.gamma, tilt.screenAngle) : null,
        };
        setPhotoUri(photo.uri);
        // Into the shared session NOW, not at confirm: that copy is what is
        // kept on the device, so a refresh mid-plotting brings the photo back
        // instead of a live camera (user, 2026-10-08).
        setSessionPhoto(photo.uri);
        // The previous photo's points do not belong to this one.
        setSessionCapture(null);
        setMode("review");
        resetCapture();
        beginFit();
        ensureLiveRow(photo.uri);
      }
    } catch (e) {
      console.error("Failed to take photo:", e);
    }
  };

  const pickFromLibrary = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.9,
        allowsEditing: false,
        // The lens (Fit the Room). The web picker has no exif option and keeps
        // the file's own bytes, which focal35OfPhoto reads instead.
        exif: FIT_ROOM && Platform.OS !== "web",
      });
      if (!result.canceled && result.assets[0]) {
        photoMeta.current = {
          focal35: FIT_ROOM
            ? await focal35OfPhoto(result.assets[0].uri, result.assets[0].exif)
            : null,
          up: null,
        };
        setPhotoUri(result.assets[0].uri);
        setSessionPhoto(result.assets[0].uri); // see takePhoto
        setSessionCapture(null);
        setMode("review");
        resetCapture();
        beginFit();
        ensureLiveRow(result.assets[0].uri);
      }
    } catch (e) {
      console.error("Failed to pick image:", e);
    }
  };

  // ─── Confirm ───────────────────────────────────────────────────────────────

  const confirmPoints = async () => {
    if (!allPlaced || !photoUri) return;

    // Normalize against the tap overlay's MEASURED size (onLayout), because the
    // tap coords are relative to that element. window.innerWidth/Height can
    // differ from it (DevTools open, browser chrome, resize) — using them was
    // producing normalized y > 1.0 (points below the photo), which floated the
    // whole structure. Fall back to window dims only if the layout hasn't fired.
    const screenW = overlaySize?.w ?? Dimensions.get("window").width;
    const screenH = overlaySize?.h ?? Dimensions.get("window").height;

    const wallCorners = buildWallCorners(points, wallCount, wallCombo);

    // Under-existing: the existing roof's underside, traced left→right. Endpoints
    // are the two top points (pt0, pt1); roofTrace holds the intermediate taps
    // (e.g. the front-corner top). The renderer clips the walls to this line.
    if (needsRoofTrace && points.length >= 2) {
      const chain = [points[0], ...roofTrace, points[1]];
      wallCorners._roofline = chain.map((p) => [p.x, p.y]);
    }

    const photoAspect = photoSize
      ? photoSize.w / photoSize.h
      : screenW / screenH;
    const screenAspect = screenW / screenH;

    // Map taps from overlay space into 0–1 photo space: the photo sits inside
    // the overlay with bars on one axis, so SUBTRACT the bar before dividing.
    const { displayedW, displayedH, offsetX, offsetY } = photoBox(
      screenW,
      screenH,
      photoAspect,
    );
    void screenAspect;

    // Normalize all points to 0-1 photo space
    const normalizedCorners: Record<string, number[][]> = {};
    for (const [wallId, corners] of Object.entries(wallCorners)) {
      normalizedCorners[wallId] = (corners as number[][]).map(([x, y]) => [
        (x - offsetX) / displayedW,
        (y - offsetY) / displayedH,
      ]);
    }

    const allNormPts = Object.entries(normalizedCorners)
      .filter(([key]) => key !== "_combo")
      .flatMap(([, corners]) => corners)
      .filter(
        (p): p is number[] =>
          Array.isArray(p) && p.every((v) => v !== null && !isNaN(v)),
      );
    // Added AFTER the box above is measured: a keep region is not part of the
    // structure and must not widen its bounding box. Only under an existing
    // roof -- switching the build type away takes them off the design.
    const keepNorm = isUnderExisting
      ? keepRegions
          .filter((poly) => poly.length >= 3)
          .map((poly) =>
            poly.map((p) => [
              (p.x - offsetX) / displayedW,
              (p.y - offsetY) / displayedH,
            ]),
          )
      : [];
    const cornersJson = JSON.stringify(
      keepNorm.length ? { ...normalizedCorners, _keep: keepNorm } : normalizedCorners,
    );

    const nxs = allNormPts.map(([x]) => x);
    const nys = allNormPts.map(([, y]) => y);
    const box_x1 = Math.min(...nxs);
    const box_y1 = Math.min(...nys);
    const box_x2 = Math.max(...nxs);
    const box_y2 = Math.max(...nys);

    console.log(
      "FINAL NORMALIZED",
      JSON.stringify(
        {
          screenW,
          screenH,
          displayedW,
          displayedH,
          offsetX,
          offsetY,
          normalizedCorners,
          box_x1,
          box_y1,
          box_x2,
          box_y2,
        },
        null,
        2,
      ),
    );

    // THE SCREEN AS THE REP SEES IT, for Print all: lines, keep objects,
    // roofline and numbered markers, cropped to the photo. NOT awaited: the
    // overlay is cloned right here, before navigating, and rasterized in the
    // background, so Confirm is immediate. A miss falls back to drawn points.
    const shotDraftId = draftId || null;
    shotOfCapture(photoAreaRef.current, {
      x: offsetX,
      y: offsetY,
      w: displayedW,
      h: displayedH,
    })
      .then((shot) => { if (shot) queueCaptureShot(shot, shotDraftId); })
      .catch(() => {});

    finishCapture(cornersJson, { box_x1, box_y1, box_x2, box_y2 }, "");
  };

  // Fit the Room's "Looks right": the fitted points are already 0-1 of the
  // photo, so there is no overlay to measure. The fit rides along under _fit
  // (nothing downstream reads it; it is for reopening) and the size goes to
  // Configure so the walls start at the size the room was fitted at.
  const confirmFit = (pts01: number[][], fit: FitState) => {
    if (!photoUri) return;
    const key = fit.kind === "flat" ? "_6pt" : "_5pt";
    const cornersJson = JSON.stringify({ [key]: pts01, _fit: fit });
    const xs = pts01.map(([x]) => x), ys = pts01.map(([, y]) => y);
    finishCapture(
      cornersJson,
      {
        box_x1: Math.min(...xs),
        box_y1: Math.min(...ys),
        box_x2: Math.max(...xs),
        box_y2: Math.max(...ys),
      },
      JSON.stringify({ kind: fit.kind, W: fit.W, D: fit.D, H: fit.H }),
    );
  };

  const finishCapture = (
    cornersJson: string,
    box: { box_x1: number; box_y1: number; box_x2: number; box_y2: number },
    fitDims: string,
  ) => {
    if (!photoUri) return;
    const { box_x1, box_y1, box_x2, box_y2 } = box;
    // The photo and the points go through the shared session, NOT route params
    // — on web the photo is a multi-MB data: URI and expo-router puts every
    // param in the URL. Keeping the points here too is what lets the rep walk
    // forward to Configure and back without re-tapping every corner, including
    // before any draft row exists to reload them from.
    setSessionPhoto(photoUri);
    setSessionCapture({
      wallCorners: cornersJson,
      wallCount,
      wallCombo,
      buildType,
    });

    const configureParams = {
      box_x1: String(box_x1),
      box_y1: String(box_y1),
      box_x2: String(box_x2),
      box_y2: String(box_y2),
      wall_corners: cornersJson,
      preset_wall_count: String(wallCount),
      // No combo for a 1-wall nook — there is no corner to stand at. Forwarded
      // for 2 AND 3 walls so the configurator's own picker shows the answer the
      // rep already gave here instead of its own default. On a 3-wall capture
      // the renderer overrides it with "ABC" anyway (it reports the combo it
      // actually drew, and tasks.py rebuilds the prompt from that), so a
      // guidance-only value can never reach the render as a wall selection.
      preset_wall_combo: wallCount === 1 ? "" : (wallCombo ?? ""),
      preset_roof_style: isUnderExisting
        ? "under_existing"
        : isRoofOnly
          ? "roof_only"
          : "",
      // Carry the design's row forward so configure hydrates the EXISTING wall
      // config (which must NOT reset just because points changed) and merges the
      // new points into it.
      draftId,
      // Fit the Room: the size the room was fitted at, for the walls. Only on
      // a fit, so a hand-plotted capture's URL is unchanged.
      ...(fitDims ? { fit_dims: fitDims } : {}),
    };
    // Re-plotting an existing design: replace so we don't stack a second capture
    // screen. A brand-new capture pushes as before.
    // Keyed on the PARAM: a brand-new design now has a row from its first
    // photo (the live row), but it is still a forward step, not a re-plot.
    if (params.draftId) {
      router.replace({ pathname: "/configure", params: configureParams });
    } else {
      router.push({ pathname: "/configure", params: configureParams });
    }
  };

  // ─── Camera mode ───────────────────────────────────────────────────────────

  // A watching manager has no business opening THEIR camera: the photo is
  // the rep's to take, and it shows here the moment it is uploaded.
  if (mode === "camera" && watch) {
    return (
      <View style={[styles.container, { alignItems: "center", justifyContent: "center", padding: 24 }]}>
        <Text style={{ color: "#fff", fontSize: 16, textAlign: "center" }}>
          Waiting for the rep to take the photo.
        </Text>
      </View>
    );
  }

  if (mode === "camera") {
    return (
      <View style={styles.container}>
        <CameraPane
          ref={cameraRef}
          style={styles.camera}
          onCameraCount={setCameraCount}
        >
          <View style={styles.angleGuide}>
            <View style={styles.angleGuideCorner} />
            <View
              style={[styles.angleGuideCorner, styles.angleGuideCornerBR]}
            />
          </View>
        </CameraPane>

        {/* A patio cover has no wall count to choose. */}
        <View style={[styles.wallCountBar, isRoofOnly && styles.hidden]}>
          <View style={styles.track}>
          <Text style={styles.wallCountLabel}>Walls</Text>
          {([1, 2, 3] as WallCount[]).map((n) => (
            <TouchableOpacity
              key={n}
              style={[
                styles.wallCountBtn,
                wallCount === n && styles.wallCountBtnActive,
              ]}
              // Keep the AB/BC choice across wall-count changes — the combo is
              // remembered even while 1-wall hides it (1-wall sends no combo).
              onPress={() => setWallCount(n)}
            >
              <Text
                style={[
                  styles.wallCountBtnText,
                  wallCount === n && styles.wallCountBtnTextActive,
                ]}
              >
                {n}
              </Text>
            </TouchableOpacity>
          ))}
          {/* 2-WALL ONLY. There it decides which two walls exist and get
              rendered, so it is a real choice. A 3-wall capture draws all three
              whatever it says — server.js forces combo="ABC" on `threeWall` and
              never reads `wallCombo` — so it was asking the rep a question with
              no consequence (user, 2026-09-02). A 1-wall nook is a flat opening
              with no corner to stand at. */}
          {wallCount === 2 && (
            <>
              <View style={styles.wallCountDivider} />
              {(["AB", "BC"] as WallCombo[]).map((combo) => (
                <TouchableOpacity
                  key={combo!}
                  style={[
                    styles.wallCountBtn,
                    wallCombo === combo && styles.wallCountBtnActive,
                  ]}
                  onPress={() => setWallCombo(combo)}
                >
                  <Text
                    style={[
                      styles.wallCountBtnText,
                      wallCombo === combo && styles.wallCountBtnTextActive,
                    ]}
                  >
                    {combo}
                  </Text>
                </TouchableOpacity>
              ))}
            </>
          )}
          </View>
        </View>

        <View style={styles.cameraFooter}>
          <View style={styles.buildTypeRow}>
            {(
              [
                ["new_roof", "New Roof"],
                ["under_existing", "Under Existing"],
                ["roof_only", "Roof Only"],
              ] as const
            ).map(([bt, label]) => (
              <TouchableOpacity
                key={bt}
                style={[
                  styles.buildTypeBtn,
                  buildType === bt && styles.buildTypeBtnActive,
                ]}
                onPress={() => setBuildType(bt)}
              >
                <Text
                  style={[
                    styles.buildTypeBtnText,
                    buildType === bt && styles.buildTypeBtnTextActive,
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.hint}>
            {needsRoofTrace
              ? "Under-Existing: capture the patio, then trace the existing roof edge"
              : wallCount === 1
                ? "Position the U-shaped nook in frame"
                : "Position the house wall and patio area in frame (front + one side)"}
          </Text>
          <View style={styles.captureRow}>
            <View style={styles.uploadButton}>
              <Pressable
                style={({ pressed }) => [styles.uploadPill, pressed && styles.flipButtonPressed]}
                onPress={pickFromLibrary}
                accessibilityRole="button"
                accessibilityLabel="Upload Photo"
              >
                <Icon name="image" size="sm" color="#fff" />
                <Text style={styles.uploadButtonText}>Upload</Text>
              </Pressable>
            </View>
            <Pressable style={styles.captureButton} onPress={takePhoto}>
              <View style={styles.captureInner} />
            </Pressable>
            {/* Keeps the shutter centred whether or not there is a camera to
                flip to — the slot is the same width either way. */}
            <View style={styles.uploadButton}>
              {cameraCount > 1 && (
                <Pressable
                  style={({ pressed }) => [
                    styles.flipButton,
                    pressed && styles.flipButtonPressed,
                  ]}
                  onPress={() => cameraRef.current?.flip()}
                  accessibilityRole="button"
                  accessibilityLabel="Switch camera"
                  hitSlop={8}
                >
                  <Icon name="refresh-cw" size={26} color="#fff" />
                </Pressable>
              )}
            </View>
          </View>
        </View>
      </View>
    );
  }

  // ─── Review mode ───────────────────────────────────────────────────────────

  if (fitMode === "fit" && fitInit && fitEligible && photoUri) {
    const names = wallLetters(wallCombo);
    return (
      <View style={styles.container}>
        <FitRoom
          key={fitInit.key}
          photoUri={photoUri}
          photoSize={photoSize}
          initial={fitInit.fit}
          startStep={fitInit.step}
          roofOnly={isRoofOnly}
          wallNames={{ left: `Wall ${names.left}`, right: `Wall ${names.right}` }}
          onDone={confirmFit}
          onHand={(pts01, fit) => {
            // Today's points screen, starting from the fitted points when there
            // are any, so nothing the rep did is thrown away.
            setFitInit({ fit, step: fit.anchors ? "place" : "size", key: Date.now() });
            setFitMode("hand");
            resetCapture();
            setSavedCapture(pts01 ? { pts: pts01, roofline: [], keep: [] } : null);
          }}
          onRetake={() => {
            setFitMode("hand");
            setFitInit(null);
            setMode("camera");
            setPhotoUri(null);
          }}
          onLive={(pts01) =>
            publishLive({
              capture: (pts01 ?? []).map(([x, y]) => [
                Math.round(x * 1000) / 1000,
                Math.round(y * 1000) / 1000,
              ]),
            })
          }
          onAddPhotos={() => setPhotosOpen(true)}
        />
        <PhotosSheet
          visible={photosOpen}
          onClose={() => setPhotosOpen(false)}
          sessionId={draftId || null}
          mainPhoto={photoUri}
        />
      </View>
    );
  }

  // Capture assist: the room the points describe so far, redrawn on every drag.
  const outline =
    CAPTURE_ASSIST && assistOutline && overlaySize
      ? roomOutline(
          points,
          wallCount,
          { x: overlaySize.w / 2, y: overlaySize.h / 2 },
          // Under an existing roof the walls stop at the orange line, exactly
          // as it is drawn on screen (RoofTraceLines: Top A, taps, Top C).
          needsRoofTrace && allPlaced && roofTrace.length > 0
            ? [points[0], ...roofTrace, points[1]]
            : null,
        )
      : null;

  // Where the photo sits in the overlay: the magnifier parks in the bands
  // around it.
  const box =
    overlaySize && photoSize
      ? photoBox(overlaySize.w, overlaySize.h, photoSize.w / photoSize.h)
      : null;
  const pointLabels = getPointLabels(wallCount, wallCombo, isRoofOnly, isUnderExisting);
  // A point's name without its qualifier: "Top A", not the whole instruction.
  const shortLabel = (i: number) =>
    (pointLabels[i] ?? `Point ${i + 1}`).split(" — ")[0];
  // Name tags beside the markers where there is room; the number alone on a
  // phone, where a name per point would cover the photo.
  const wideTags = (overlaySize?.w ?? 0) >= 700;
  const markerTags = points.map((_, i) =>
    wideTags ? `${i + 1} ${shortLabel(i)}` : `${i + 1}`,
  );
  // What the finger is moving right now, for the magnifier.
  const dragAt: PlacedPoint | undefined =
    dragIndex !== null
      ? points[dragIndex]
      : dragTrace !== null
        ? roofTrace[dragTrace]
        : dragKeep
          ? dragKeep.r === -1
            ? keepDraft?.[dragKeep.i]
            : keepRegions[dragKeep.r]?.[dragKeep.i]
          : undefined;
  const dragLabel =
    dragIndex !== null
      ? `${dragIndex + 1} · ${shortLabel(dragIndex)}`
      : dragTrace !== null
        ? "Roofline"
        : dragKeep
          ? `Keep ${dragKeep.r === -1 ? keepRegions.length + 1 : dragKeep.r + 1}`
          : "";

  return (
    <View style={styles.container}>
      {/* Photo + tap overlay live in their OWN area, inset to clear the banner
          (top) and footer (bottom). Previously both filled the whole screen and
          the footer covered the bottom of the photo, so the ground couldn't be
          tapped — points landed high and the structure floated. */}
      <View ref={photoAreaRef} style={styles.photoArea}>
        <Image
          source={{ uri: photoUri! }}
          style={styles.photo}
          resizeMode="contain"
        />

        <View
          ref={overlayRef}
          style={styles.overlay}
          onLayout={(e) =>
            setOverlaySize({
              w: e.nativeEvent.layout.width,
              h: e.nativeEvent.layout.height,
            })
          }
          onStartShouldSetResponder={() => true}
          onResponderGrant={(evt) => {
            // Snapshot BEFORE anything is mutated, so a pinch can be rolled
            // back to exactly what the rep had.
            beforeGesture.current = {
              points,
              trace: roofTrace,
              keep: keepRegions,
              keepDraft,
            };
            pinchedRef.current = false;
            const { locationX, locationY } = evt.nativeEvent;
            // The magnifier's side, decided once per touch (utils/magnifier.ts).
            if (box) setLoupeSide((prev) => pickMagnifierSide(prev, locationX, box));
            const near = (p: PlacedPoint) =>
              Math.hypot(p.x - locationX, p.y - locationY) < POINT_RADIUS;
            // Tracing a keep region: a touch on one of ITS points moves it,
            // anything else adds a point and hands it to the finger, the same
            // one-gesture place-and-slide the capture points use.
            if (inKeepPhase) {
              const hit = keepDraft!.findIndex(near);
              if (hit !== -1) {
                setDragKeep({ r: -1, i: hit });
                return;
              }
              const at = clampToPhoto(locationX, locationY);
              setKeepDraft((prev) => [...(prev ?? []), at]);
              setDragKeep({ r: -1, i: keepDraft!.length });
              return;
            }
            // A finished region's points stay adjustable afterwards.
            if (canKeep) {
              for (let r = 0; r < keepRegions.length; r++) {
                const i = keepRegions[r].findIndex(near);
                if (i !== -1) {
                  setDragKeep({ r, i });
                  return;
                }
              }
            }
            // A touch that lands ON a placed marker adjusts it, whatever phase
            // we are in. Checked FIRST so it always beats placing/tracing.
            if (!traceComplete) {
              const hit = points.findIndex(
                (p) =>
                  Math.hypot(p.x - locationX, p.y - locationY) < POINT_RADIUS,
              );
              if (hit !== -1) {
                setDragIndex(hit);
                return;
              }
            }
            // Roofline-trace phase (under-existing): taps build the roof trace.
            if (inTracePhase) {
              const nearT = roofTrace.findIndex(
                (p) =>
                  Math.hypot(p.x - locationX, p.y - locationY) < POINT_RADIUS,
              );
              // Touching a trace point picks it up (it used to cut the trace
              // back to it; Undo removes the last tap instead).
              if (nearT !== -1) {
                setDragTrace(nearT);
                return;
              }
              setRoofTrace((prev) => [...prev, { x: locationX, y: locationY }]);
              // Tap roughly, slide onto the eave: one gesture, like a corner.
              setDragTrace(roofTrace.length);
              return;
            }
            if (traceComplete) return; // locked; use "Edit Trace" to reopen
            if (points.length >= maxPoints) return;
            setPoints((prev) => [...prev, { x: locationX, y: locationY }]);
            // Hand the finger the point it just dropped, so placing and
            // fine-tuning are ONE gesture: tap roughly where it goes, then slide
            // onto the exact corner without lifting.
            setDragIndex(points.length);
          }}
          // Fires for the first touch too, and again for each one after it.
          // Only the second is interesting: by then the point from the opening
          // finger is already placed, so it is taken back rather than prevented.
          onResponderStart={(evt) => {
            if (pinchedRef.current || !isPinchGesture(evt)) return;
            pinchedRef.current = true;
            setDragIndex(null);
            setDragKeep(null);
            setDragTrace(null);
            const before = beforeGesture.current;
            if (before) {
              setPoints(before.points);
              setRoofTrace(before.trace);
              setKeepRegions(before.keep);
              setKeepDraft(before.keepDraft);
            }
          }}
          onResponderMove={(evt) => {
            // A backstop for the same thing: if a platform ever delivers the
            // extra finger as a move rather than a start, the plot must still
            // not follow the pinch.
            if (pinchedRef.current || isPinchGesture(evt)) return;
            const { locationX, locationY } = evt.nativeEvent;
            const at = clampToPhoto(locationX, locationY);
            if (dragKeep) {
              const move = (poly: PlacedPoint[]) =>
                poly.map((p, i) => (i === dragKeep.i ? at : p));
              if (dragKeep.r === -1) setKeepDraft((prev) => prev && move(prev));
              else
                setKeepRegions((prev) =>
                  prev.map((poly, r) => (r === dragKeep.r ? move(poly) : poly)),
                );
              return;
            }
            if (dragTrace !== null) {
              setRoofTrace((prev) => prev.map((p, i) => (i === dragTrace ? at : p)));
              return;
            }
            if (dragIndex === null) return;
            setPoints((prev) =>
              prev.map((p, i) => (i === dragIndex ? at : p)),
            );
          }}
          onResponderRelease={() => {
            setDragIndex(null);
            setDragKeep(null);
            setDragTrace(null);
            pinchedRef.current = false;
            beforeGesture.current = null;
          }}
          onResponderTerminate={() => {
            setDragIndex(null);
            setDragKeep(null);
            setDragTrace(null);
            pinchedRef.current = false;
            beforeGesture.current = null;
          }}
        >
          {outline && outline.walls.length > 0 && overlaySize ? (
            <RoomOutline
              outline={outline}
              width={overlaySize.w}
              height={overlaySize.h}
              roofOnly={isRoofOnly}
              active={dragIndex !== null ? points[dragIndex] : null}
            />
          ) : (
            <GuideLines
              points={points}
              wallCount={wallCount}
              width={overlaySize?.w ?? 0}
              height={overlaySize?.h ?? 0}
              active={dragIndex}
            />
          )}

          {needsRoofTrace && allPlaced && (
            <RoofTraceLines
              top0={points[0]}
              top1={points[1]}
              trace={roofTrace}
            />
          )}
          {dragIndex !== null && points[dragIndex] && (
            <Crosshair at={points[dragIndex]} />
          )}

          {canKeep && (keepRegions.length > 0 || keepDraft) && (
            <KeepShapes regions={keepRegions} draft={keepDraft} />
          )}
          {dragKeep &&
            (() => {
              const at =
                dragKeep.r === -1
                  ? keepDraft?.[dragKeep.i]
                  : keepRegions[dragKeep.r]?.[dragKeep.i];
              return at ? <Crosshair at={at} /> : null;
            })()}

          {overlaySize ? (
            <PointMarkers
              points={points}
              width={overlaySize.w}
              height={overlaySize.h}
              active={dragIndex}
              tags={markerTags}
            />
          ) : null}

          {/* PARKED beside the photo, never on it, and on the side chosen when
              the finger went down (utils/magnifier.ts). The outline is drawn
              again inside it at the same magnification as the photo. */}
          {dragAt && box && photoUri && overlaySize ? (
            <Magnifier
              photoUri={photoUri}
              at={dragAt}
              box={box}
              overlayW={overlaySize.w}
              overlayH={overlaySize.h}
              side={loupeSide}
              label={dragLabel}
              renderOverlay={(project, size) =>
                outline && outline.walls.length > 0 ? (
                  <RoomOutline
                    outline={mapOutline(outline, project)}
                    width={size}
                    height={size}
                    roofOnly={isRoofOnly}
                    active={dragIndex !== null ? project(points[dragIndex]) : null}
                  />
                ) : (
                  <GuideLines
                    points={points.map(project)}
                    wallCount={wallCount}
                    width={size}
                    height={size}
                    active={dragIndex}
                  />
                )
              }
            />
          ) : null}
        </View>
      </View>

      {(CAPTURE_ASSIST || fitEligible) && (
        <View style={styles.assistBar}>
          {fitEligible ? (
            // Back to the fit (or a new one). The points on screen stay as
            // they are until the fit's "Looks right" replaces them.
            <Pressable
              style={styles.assistSwitch}
              onPress={() => {
                if (!fitInit) setFitInit({ fit: freshFit(), step: "size", key: Date.now() });
                setFitMode("fit");
              }}
              accessibilityRole="button"
            >
              <Icon name="maximize" size="sm" color="#fff" />
              <Text style={styles.assistSwitchText}>Fit the Room instead</Text>
            </Pressable>
          ) : null}
          {CAPTURE_ASSIST && outline?.issue ? (
            <View style={[styles.keepChip, styles.assistIssue]}>
              <Icon name="alert-triangle" size="sm" color="#ffd24a" />
              <Text style={styles.keepChipText}>{outline.issue}</Text>
            </View>
          ) : null}
          {CAPTURE_ASSIST && (
          <Pressable
            style={styles.assistSwitch}
            onPress={() => setAssistOutline(!assistOutline)}
            accessibilityRole="switch"
            accessibilityState={{ checked: assistOutline }}
            accessibilityLabel="Room outline"
          >
            <Text style={styles.assistSwitchText}>Room outline</Text>
            <View style={[styles.switchTrack, assistOutline && styles.switchTrackOn]}>
              <View style={[styles.switchKnob, assistOutline && styles.switchKnobOn]} />
            </View>
          </Pressable>
          )}
        </View>
      )}

      <InstructionBanner
        mainLine={instructionMainLine}
        inTracePhase={inTracePhase}
        needsRoofTrace={needsRoofTrace}
        underExisting={isUnderExisting}
        allPlaced={allPlaced}
        pointsPlaced={points.length}
        wallCount={wallCount}
        wallCombo={wallCombo}
        cornerTopOpen={allPlaced && points.length < maxPoints}
        sketch={
          !inTracePhase && !inKeepPhase
            ? { shape: wallCount, placed: points.length, total: maxPoints, active: dragIndex }
            : null
        }
      />

      {((canKeep && !inKeepPhase) || (readyToConfirm && !inKeepPhase)) && (
        // box-none: the bar spans the full width over the bottom of the
        // photo; only its pills take touches, so bottom points stay draggable.
        <View style={styles.keepBar} pointerEvents="box-none">
          {readyToConfirm ? (
            // Optional extra photos once the main one is plotted (user,
            // 2026-10-15). A floating pill like Upload, NOT one of the footer
            // buttons: it is a side trip, not a step (user: it read as one).
            <Pressable
              style={({ pressed }) => [styles.uploadPill, styles.addPhotosPill, pressed && styles.flipButtonPressed]}
              onPress={() => setPhotosOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Add photos"
            >
              <Icon name="plus" size="sm" color="#fff" />
              <Text style={styles.uploadButtonText}>Add photos</Text>
            </Pressable>
          ) : null}
          {canKeep && keepRegions.map((_, r) => (
            <Pressable
              key={r}
              style={styles.keepChip}
              onPress={() =>
                setKeepRegions((prev) => prev.filter((__, i) => i !== r))
              }
              accessibilityRole="button"
              accessibilityLabel={`Remove keep ${r + 1}`}
            >
              <Text style={styles.keepChipText}>Keep {r + 1}</Text>
              <Icon name="x" size={14} color="#fff" />
            </Pressable>
          ))}
          {canKeep ? (
            <Pressable
              style={styles.keepChip}
              onPress={() => setKeepDraft([])}
              accessibilityRole="button"
              accessibilityLabel="Outline something in the photo to keep"
            >
              <Icon name="plus" size={14} color="#fff" />
              <Text style={styles.keepChipText}>Keep object</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      <View style={styles.reviewFooter}>
        {inKeepPhase ? (
          <>
            <Pressable
              style={styles.secondaryButton}
              onPress={() =>
                keepDraft!.length > 0
                  ? setKeepDraft((prev) => prev!.slice(0, -1))
                  : setKeepDraft(null)
              }
            >
              <Text style={styles.secondaryButtonText}>
                {keepDraft!.length > 0 ? "Undo" : "Cancel"}
              </Text>
            </Pressable>
            <Button
              label={
                keepDraft!.length >= 3
                  ? "Done object"
                  : `${keepDraft!.length} of 3+ points`
              }
              size="lg"
              disabled={keepDraft!.length < 3}
              onPress={() => {
                setKeepRegions((prev) => [...prev, keepDraft!]);
                setKeepDraft(null);
              }}
              style={styles.button}
            />
          </>
        ) : (
        <>
        <Pressable
          style={styles.secondaryButton}
          onPress={() => {
            // Step back one phase at a time.
            if (traceComplete) {
              setTraceComplete(false);
            } else if (roofTrace.length > 0) {
              setRoofTrace((prev) => prev.slice(0, -1));
            } else if (points.length > 0) {
              resetCapture();
            } else {
              setMode("camera");
              setPhotoUri(null);
            }
          }}
        >
          <Text style={styles.secondaryButtonText}>
            {traceComplete
              ? "Edit trace"
              : roofTrace.length > 0
                ? "Undo"
                : points.length > 0
                  ? "Clear"
                  : "Retake"}
          </Text>
        </Pressable>
        {inTracePhase ? (
          <Button
            label={
              traceEnough
                ? "Done tracing"
                : `Trace the roof edge (${roofTrace.length} of ${minTraceTaps})`
            }
            iconRight={traceEnough ? "arrow-right" : undefined}
            size="lg"
            onPress={() => setTraceComplete(true)}
            disabled={!traceEnough}
            style={styles.button}
          />
        ) : (
          <>
          <Button
            label={
              readyToConfirm
                ? "Confirm"
                : allPlaced && traceComplete && !traceEnough
                  ? // A capture saved before the trace was required.
                    "Edit trace: trace the roof edge"
                  : allPlaced
                  ? // Every point is down but under-existing still wants the
                    // roofline traced. Without this the button read "5 of 5
                    // points" and stayed grey, which looks broken rather than
                    // unfinished.
                    "Trace the roofline first"
                  : `${points.length} of ${totalPoints} points`
            }
            iconRight={readyToConfirm ? "arrow-right" : undefined}
            size="lg"
            onPress={confirmPoints}
            disabled={!readyToConfirm}
            style={styles.button}
          />
          </>
        )}
        </>
        )}
      </View>
      <PhotosSheet
        visible={photosOpen}
        onClose={() => setPhotosOpen(false)}
        sessionId={draftId || null}
        mainPhoto={photoUri}
      />
    </View>
  );
}

// Controls that float over the LIVE camera preview cannot assume a background.
// A translucent WHITE chip with white text is invisible the moment the lens is
// pointed at white siding or a bright sky — reported 2026-09-13 on the wall
// count and AB/BC chips, and true of every control on this screen. A DARK
// scrim is the only fill that holds against both extremes (sky and siding are
// the two bright ends; grass and shadow are already darker than the text), and
// the shadow carries each glyph even where the scrim is thin. One recipe, so a
// new overlay control cannot be added back in the faint style.
const overCamera = {
  chip: {
    backgroundColor: "rgba(17,22,28,0.62)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.55)",
  },
  text: {
    color: "#fff",
    textShadowColor: "rgba(0,0,0,0.85)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
} as const;

const styles = StyleSheet.create({
  // The photo's surround: the stage colour the editor uses, not pure black.
  container: { flex: 1, backgroundColor: Colors.stage },
  centered: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 16,
  },
  camera: { flex: 1 },
  // Clickable photo region, inset to clear the instruction banner (top) and the
  // footer/Confirm bar (bottom) so the WHOLE photo — including the ground at the
  // bottom — is tappable. The photo + overlay fill this box; normalization keys
  // off the overlay's measured size, so the inset never distorts the mapping.
  photoArea: { position: "absolute", top: 92, left: 0, right: 0, bottom: 132 },
  photo: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  // NOTHING IN THE OVERLAY IS SELECTABLE (user, 2026-09-18: the point numbers
  // highlighting on the iPad). Plotting a point is a long-press drag over text,
  // which is exactly the gesture iOS Safari reads as "select this" — so the
  // number under the finger goes blue, the OS takes over the touch, and the
  // drag the rep meant fights a selection they did not ask for.
  //
  // On the CONTAINER, not on each label: `user-select` inherits, RNW 0.21 only
  // emits a rule when the deprecated `selectable` prop is passed, and the
  // overlay is exactly the region a drag happens in — so one property covers
  // the markers, their numbers, the crosshair and the lens, and cannot be
  // forgotten on the next thing added here. `pointerEvents="none"` does NOT
  // cover this: iOS selection runs below React's event system and still finds
  // the text under the finger.
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    userSelect: "none",
    // Zoomed in, a one-finger drag PANNED the page instead of moving the point
    // (user, 2026-11-05, Surface): the browser claims the touch and cancels
    // ours. pinch-zoom keeps two-finger pan and zoom, so the rep can still
    // move around zoomed in, and leaves one finger to the points.
    touchAction: "pinch-zoom",
    // A web-only property React Native's style types do not list; RNW passes
    // it through as `touch-action` (tests/camera_overlay.test.mjs checks that).
  } as ViewStyle,
  hidden: { display: "none" },
  // Faint now that the magnifier does the aiming: it stays for lining a point
  // up with a siding course or a corner across the photo.
  crosshair: { position: "absolute", backgroundColor: "rgba(255,255,255,0.4)" },
  permissionText: {
    fontSize: FontSize.label,
    color: Colors.text.secondary,
    textAlign: "center",
    lineHeight: 24,
  },
  angleGuide: {
    position: "absolute",
    top: "25%",
    left: "5%",
    right: "5%",
    height: "55%",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  angleGuideCorner: {
    width: 40,
    height: 40,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderColor: "rgba(255,255,255,0.5)",
  },
  // The bottom-right bracket faces the other way, so the two close a frame.
  angleGuideCornerBR: {
    alignSelf: "flex-end",
    borderTopWidth: 0,
    borderLeftWidth: 0,
    borderBottomWidth: 3,
    borderRightWidth: 3,
  },
  wallCountBar: {
    position: "absolute",
    top: 20,
    left: 0,
    right: 0,
    alignItems: "center",
    paddingHorizontal: 16,
  },
  // ONE dark glass track per question (2026-10 redesign), with the picked
  // answer as a white segment. It used to be a row of separate outlined
  // capsules, five shapes floating over the photo for one question.
  track: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    padding: 4,
    borderRadius: 12,
    backgroundColor: "rgba(6,16,34,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  wallCountLabel: {
    color: "rgba(255,255,255,0.72)",
    fontSize: FontSize.small,
    fontWeight: "600",
    paddingHorizontal: 10,
  },
  wallCountDivider: {
    width: 1,
    height: 22,
    backgroundColor: "rgba(255,255,255,0.22)",
    marginHorizontal: 6,
  },
  // Camera-screen controls are used one-handed outdoors, often in gloves/sun —
  // touch targets bumped up across the board (2026-08-15).
  wallCountBtn: {
    minWidth: 48,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  wallCountBtnActive: { backgroundColor: Colors.white },
  wallCountBtnText: {
    color: "#fff",
    fontSize: FontSize.callout,
    fontWeight: "600",
  },
  wallCountBtnTextActive: { color: Colors.chrome },
  buildTypeRow: {
    flexDirection: "row",
    gap: 2,
    padding: 4,
    borderRadius: 12,
    backgroundColor: "rgba(6,16,34,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  buildTypeBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  buildTypeBtnActive: { backgroundColor: Colors.white },
  buildTypeBtnText: {
    color: "#fff",
    fontSize: FontSize.callout,
    fontWeight: "600",
  },
  buildTypeBtnTextActive: { color: Colors.chrome },
  cameraFooter: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingBottom: 40,
    paddingTop: 20,
    alignItems: "center",
    gap: 16,
    backgroundColor: "rgba(6,16,34,0.55)",
  },
  hint: {
    color: "#fff",
    fontSize: FontSize.callout,
    textAlign: "center",
    paddingHorizontal: 24,
  },
  captureRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    maxWidth: 560,
    paddingHorizontal: 16,
  },
  captureButton: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: "rgba(255,255,255,0.3)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "#fff",
  },
  captureInner: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "#fff",
  },
  uploadButton: {
    width: 112,
    alignItems: "center",
    justifyContent: "center",
  },
  // The iOS camera's flip control: a translucent white disc over the preview,
  // no border, sized to be hit with a thumb while holding a tablet.
  flipButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(255,255,255,0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
  flipButtonPressed: {
    backgroundColor: "rgba(255,255,255,0.45)",
  },
  uploadPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 23,
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  addPhotosPill: {
    backgroundColor: "rgba(10,18,30,0.62)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.5)",
  },
  uploadButtonText: {
    color: "#fff",
    fontSize: FontSize.callout,
    fontWeight: "600",
  },
  reviewFooter: {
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
  button: { flex: 1 },
  // Sits just above the footer, over the bottom of the photo: the keep chips
  // are only there once the capture is finished, so nothing is left to tap
  // underneath them.
  keepBar: {
    position: "absolute",
    bottom: 140,
    left: 0,
    right: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: Space.sm,
    paddingHorizontal: Space.lg,
  },
  keepChip: {
    ...overCamera.chip,
    borderColor: KEEP_COLOR,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.pill,
  },
  keepChipText: { ...overCamera.text, fontSize: FontSize.small, fontWeight: "600" },
  // Capture assist switches and its one warning: bottom-left over the photo,
  // above the footer, clear of the centred keep chips.
  assistBar: {
    position: "absolute",
    left: Space.md,
    bottom: 196,
    maxWidth: 340,
    gap: Space.sm,
    alignItems: "flex-start",
  },
  // The outline on/off, as a switch: a dark chip like the rest of the controls
  // over the photo, the brand blue only when it is on.
  assistSwitch: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: Space.sm,
    paddingLeft: Space.md,
    paddingRight: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    backgroundColor: "rgba(15,18,21,0.82)",
  },
  assistSwitchText: { color: "#fff", fontSize: FontSize.caption, fontWeight: "600" },
  switchTrack: {
    width: 34,
    height: 20,
    borderRadius: 10,
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  switchTrackOn: { backgroundColor: Colors.primary },
  switchKnob: { width: 14, height: 14, borderRadius: 7, marginLeft: 3, backgroundColor: "#fff" },
  switchKnobOn: { marginLeft: 17 },
  assistIssue: { borderColor: "#ffd24a", borderRadius: Radius.md },
  keepVertex: {
    position: "absolute",
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: KEEP_COLOR,
    borderWidth: 2,
    borderColor: "#fff",
  },
  keepLabel: {
    position: "absolute",
    width: 60,
    textAlign: "center",
    ...overCamera.text,
    fontSize: FontSize.small,
    fontWeight: "700",
  },
  buttonDisabled: { opacity: 0.4 },
  secondaryButton: {
    flex: 1,
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingVertical: Space.lg,
    borderRadius: Radius.md,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.34)",
  },
  secondaryButtonText: {
    color: "#fff",
    fontSize: FontSize.label,
    fontWeight: "600",
  },
});
