import { selectAll } from "@/utils/selectAll";
import Money from "@/components/ui/Money";
import WallTabs from "@/components/configure/WallTabs";
import FrameWidthBox from "@/components/configure/FrameWidthBox";
import LimitNote from "@/components/ui/LimitNote";
import { fillPx, fitCanvasToBox, kingPostPx } from "@/components/configure/wallCanvasMath";
import FtInInput from "@/components/ui/FtInInput";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import type {
  EngineeringFlag,
  GableGlassConfig,
  Option,
  ScreenRoomConfig,
  ScreenUnitType,
  ScreenWallSelection,
  SolidMaterial,
} from "@/hooks/useConfigureState";
import {
  builtUnitWidthsIn,
  frameWidthsOf,
  unitSpaceIn,
  frameColorsFor,
  handrailLinFt,
  isScreenDoorUnit,
  screenDoorCharges,
  railOnWall,
  unitCountFor,
  evenUnitsWall,
  MAX_UNIT_IN,
  inToCeilFt,
  inToFtLabel,
  screenGableFlatIn,
  screenTransomAllowed,
  BLOCKER_ANCHORS,
} from "@/hooks/useConfigureState";
import { usePhoneCanvasBox } from "@/hooks/useIsPhone";
import React, { useEffect } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as look from "./canvasLook";
import { RakeFrame } from "./RakeFrame";
import { PolygonClip } from "./PolygonClip";
import { SolidFill, SolidStylePicker } from "./solids";
import Segmented from "@/components/ui/Segmented";

// ─── Visual constants ─────────────────────────────────────────────────────────

const DOOR_COLOR = "#585858"; // slightly darker for door
const KNEEWALL_BG = look.SOLID; // warm white, like the glass rooms' panels
// The SAME white as a glass room's frame (getFrameColor), so one room colour
// looks like one colour in both builders. It was a darker #b0b0b0 here.
const SCREEN_FRAME = "#d0d0d0";

const FRAME_COLORS = {
  white: { frame: SCREEN_FRAME, swatch: "#e8e8e8", label: "White" },
  // The same tan as a glass room's frame (WallBuilder's FRAME_COLORS).
  tan: { frame: "#e8e4d8", swatch: "#f1eee6", label: "Tan" },
  bronze: { frame: "#3e2810", swatch: "#6b4228", label: "Bronze" },
} as const;

export function getDynamicFrame(wallColor: "white" | "tan" | "bronze" | null): string {
  if (!wallColor || wallColor === "white") return SCREEN_FRAME;
  return FRAME_COLORS[wallColor].frame;
}
const SOLID_WHITE = "#e8e8e8";
const DOOR_MAX_IN = 84; // 7 ft max door height
const CANVAS_MAX_W = 680;

// ─── Gable / wing screen shape ────────────────────────────────────────────────

const GABLE_DOOR_HEIGHT_FT = 7; // same threshold as WallBuilder

function ScreenGableShape({
  wallId,
  roofStyle,
  wallHeightFt,
  mountHeightFt,
  config,
  innerWidth,
  canvasInnerHeight,
  wallHeightIn,
  frameColor,
  paneWidth,
  framePerimeterPx,
  dividerXPositions = [],
  dividerExtraPx = [],
  endExtraPx = [0, 0],
  kingDivIdx = -1,
  transomEnabled = false,
  transomHeightIn = "",
  openBase = false,
}: {
  wallId: "A" | "B" | "C";
  roofStyle: string | null;
  wallHeightFt: number;
  mountHeightFt: number;
  config: GableGlassConfig;
  innerWidth: number;
  canvasInnerHeight: number;
  wallHeightIn: string;
  frameColor: string;
  paneWidth: number;
  /** The canvas padding: the frame round the wall's edge. */
  framePerimeterPx: number;
  dividerXPositions?: number[];
  /** A typed frame's extra width at each divider (see WallBuilder). */
  dividerExtraPx?: number[];
  /** The typed END frames, left and right (see WallBuilder). */
  endExtraPx?: [number, number];
  kingDivIdx?: number;
  transomEnabled?: boolean;
  transomHeightIn?: string;
  /** No rail under it: the mesh carries on into the units below. */
  openBase?: boolean;
}) {
  const pxPerFt =
    wallHeightFt > 0
      ? canvasInnerHeight / wallHeightFt
      : canvasInnerHeight / GABLE_DOOR_HEIGHT_FT;

  const riseFt =
    mountHeightFt > wallHeightFt ? mountHeightFt - wallHeightFt : 2.5;
  const triangleH = Math.round(riseFt * pxPerFt);

  // UNLIKE sunrooms (WallBuilder), extra wall height does NOT create the
  // pentagon flat base — screen units run full height (7ft+ is fine), so the
  // shape stays a pure triangle no matter how tall the wall is. The flat
  // vertical sides exist ONLY when this wall's transom is enabled: the transom
  // band lives in the gable/wing shape (sides = transom height), not as a band
  // inside the unit cells (suppressed at the cell call site).
  const transomFt = transomEnabled
    ? (parseFloat(transomHeightIn) || 0) / 12
    : 0;
  const flatSectionPx = Math.round(transomFt * pxPerFt);
  const shapeHeight = triangleH + flatSectionPx;

  // E = where the sloped sides begin as a % from the top of the shape
  const E =
    shapeHeight > 0 ? ((triangleH / shapeHeight) * 100).toFixed(1) : "0";

  // One point list feeds the clip AND the rake frame drawn along it.
  const { clipPath, px } = look.polygon(
    look.gablePoints(wallId, roofStyle, flatSectionPx === 0, Number(E)),
    innerWidth,
    shapeHeight,
  );

  const isSolid = config.glassType === "solid";
  const rake = {
    clipPath,
    px,
    width: innerWidth,
    height: shapeHeight,
    // The wall's visible perimeter frame plus the 1px edge line.
    member: framePerimeterPx + 1,
    color: frameColor,
    // The colour the wall's own screen edge shows under it: look.mesh's
    // border over the mesh. look.EDGE drawn on the frame-coloured side came
    // out light (168 vs 71), a step at both sides of every gable and wing.
    edge: look.MESH_EDGE,
    overhang: 0,
    ends: endExtraPx,
  };
  rake.overhang = look.eaveOverhang(pxPerFt, rake.member);
  // Room above for the roof member, which sits ON the slope (RakeFrame).
  const eaveTop = look.eaveBands(px, rake.width, rake.height, rake.member, rake.overhang).top;

  // A gable's or wing's pane dividers, built EXACTLY as the wall builds the
  // posts under them (user, 2026-10-28: "all frames going from walls to
  // gable or walls to wing line up"). The wall is a frame-coloured body with
  // one MESH PANE PER BAY and the posts as the gaps between them. The gable
  // used to be one mesh sheet with frame strips laid over it, which sat on
  // the same CSS pixels and still drew a device pixel narrower at 1.25x: a
  // post's edge on a fractional device pixel is antialiased in both, and
  // that partial pixel blends frame with FRAME on the wall but frame with
  // MESH on the gable. So the gable is built the wall's way: `paneRow` is a
  // frame-coloured row of mesh panes, and the gaps between them are the
  // posts. Only a SOLID fill lays posts over itself (`postRow`).
  const posts = Array.from({ length: config.count - 1 }).map((_, i) => {
    const xPx =
      dividerXPositions[i] ??
      Math.round(((i + 1) / config.count) * innerWidth);
    const w =
      (i === kingDivIdx ? kingPostPx(paneWidth).width : paneWidth) +
      (dividerExtraPx[i] ?? 0);
    // Whole pixels, so it lines up with the divider below.
    return { start: Math.round(xPx - w / 2), w };
  });
  // One row in the wall's layout: a bay, a post, a bay ... the last bay takes
  // what is left. `bay` and `post` say what each draws.
  const bayRow = (
    bay: (width: number | undefined, first: boolean, last: boolean) => React.ReactNode,
    post: (width: number) => React.ReactNode,
    backgroundColor?: string,
  ) => (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: innerWidth, flexDirection: "row", backgroundColor }}
    >
      {posts.map((p, i) => (
        <React.Fragment key={i}>
          {bay(p.start - (i ? posts[i - 1].start + posts[i - 1].w : 0), i === 0, false)}
          {post(p.w)}
        </React.Fragment>
      ))}
      {bay(undefined, posts.length === 0, true)}
    </View>
  );
  const bayBox = (width: number | undefined) =>
    width === undefined ? { flex: 1 } : { width: Math.max(0, width) };
  // The mesh panes, on frame colour: the posts' gaps ARE the frame here.
  const paneRow = bayRow(
    (width) => (
      <View style={bayBox(width)}>
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            ...look.mesh(),
            ...(openBase ? { borderBottomWidth: 0 } : {}),
          }}
        />
      </View>
    ),
    // A frame-coloured post BETWEEN the panes in paint order, on a frame-
    // coloured row: the wall's exact structure (body, pane, divider, pane).
    // Each post edge is antialiased on a fractional device pixel, so what it
    // blends with depends on what is painted under and after it; any other
    // order left a post a device pixel narrower or wider than the wall's at
    // 1.25x (measured three ways, 2026-10-28).
    (width) => <View style={{ width, backgroundColor: frameColor }} />,
    frameColor,
  );
  // A SOLID fill has no mesh panes to leave gaps in, so its posts are laid
  // over it, with the light panel edge on each side.
  const postRow = posts.length
    ? bayRow(
        (width, first, last) => (
          <View style={bayBox(width)}>
            {isSolid && (
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: 0,
                  right: 0,
                  borderColor: look.EDGE,
                  borderLeftWidth: first ? 0 : 1,
                  borderRightWidth: last ? 0 : 1,
                }}
              />
            )}
          </View>
        ),
        (width) => <View style={{ width, backgroundColor: frameColor }} />,
      )
    : null;

  return (
    // A FRESH LAYER WHENEVER ANYTHING IN THE GABLE CHANGES (user,
    // 2026-10-20, twice: a thin light vertical line in a pane that came and
    // went on its own). Chrome can leave a stale strip of a clip-path'd
    // drawing on screen at a fractional zoom after its content moves; a
    // remount repaints all of it. Keyed on everything that draws, not just
    // the pane positions (the first fix), so no change can slip past it.
    <View
      key={JSON.stringify([dividerXPositions, dividerExtraPx, endExtraPx, kingDivIdx, config, innerWidth, shapeHeight, frameColor])}
      style={{
        width: innerWidth,
        height: shapeHeight,
        marginTop: eaveTop,
        // Above the wall: the roof band laps over its top corner.
        zIndex: 1,
        backgroundColor: "transparent",
      }}
    >
      <PolygonClip
        clipPath={clipPath}
        px={px}
        width={innerWidth}
        height={shapeHeight}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          overflow: "hidden",
        }}
      >
        {isSolid ? (
          <View style={{ width: innerWidth, height: shapeHeight }}>
            <SolidFill
              width={innerWidth}
              height={shapeHeight}
              material={config.solidStyle ?? "panel"}
              // The whole shape, flat base included (see WallBuilder's gable).
              areaHeightIn={String(Math.round((shapeHeight / pxPerFt) * 12))}
              baseColor={KNEEWALL_BG}
            />
            <RakeFrame {...rake} layer="edge" />
            {/* Solid panes show on a gable AND a wing (user, 2026-10-20),
                as buildGable and buildWing draw them. */}
            {postRow}
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            {/* The posts are the gaps between the panes, as on the wall.
                No second post layer on top: two antialiased edges stacked
                made each post a device pixel wider than the wall's at 1.25x
                (measured, 2026-10-28). */}
            {paneRow}
          </View>
        )}
      </PolygonClip>
      <RakeFrame {...rake} />
    </View>
  );
}

// ─── Single unit canvas cell ──────────────────────────────────────────────────

function ScreenUnitCell({
  type,
  unitWidthPx,
  canvasHeight,
  wallHeightIn,
  kneewallEnabled,
  kneewallHeightIn,
  kneewallSolidStyle,
  chairrailEnabled,
  chairrailHeightIn,
  handrailEnabled,
  transomEnabled,
  transomHeightIn,
  frameColor,
  openTop = false,
  onPress,
}: {
  type: ScreenUnitType;
  unitWidthPx: number;
  canvasHeight: number;
  wallHeightIn: string;
  kneewallEnabled: boolean;
  kneewallHeightIn: string;
  kneewallSolidStyle: SolidMaterial;
  chairrailEnabled: boolean;
  chairrailHeightIn: string;
  handrailEnabled: boolean;
  transomEnabled: boolean;
  transomHeightIn: string;
  frameColor?: string;
  /** No rail above: no edge line along the top of the screen. */
  openTop?: boolean;
  onPress: () => void;
}) {
  const wallH = parseFloat(wallHeightIn) || 96;
  const noTopEdge = openTop ? { borderTopWidth: 0 } : {};
  const pxPerIn = canvasHeight / wallH;
  const isDoor = isScreenDoorUnit(type);
  // A glass STORM door in a screen wall (user, 2026-11-09): drawn as glass in
  // a frame, the way a glass room draws one, so the rep can see it is not mesh.
  const isStorm = type === "storm";
  const nonDoorTransomPx =
    transomEnabled && parseFloat(transomHeightIn) > 0
      ? Math.round(parseFloat(transomHeightIn) * pxPerIn)
      : 0;
  const resolvedFrameColor = frameColor ?? SCREEN_FRAME;

  // Doors are always DOOR_MAX_IN (7ft) — any extra wall height becomes an
  // automatic transom above the door, independent of the wall's transom toggle.
  const overDoorIn = Math.max(0, wallH - DOOR_MAX_IN);
  const doorHeightIn = wallH - overDoorIn;
  const doorHeightPx = Math.round(doorHeightIn * pxPerIn);
  const overDoorPx = Math.round(overDoorIn * pxPerIn);
  const transomPx = isDoor ? overDoorPx : nonDoorTransomPx;

  // Non-door zones
  const kneewallPx =
    !isDoor && kneewallEnabled
      ? Math.round((parseFloat(kneewallHeightIn) || 0) * pxPerIn)
      : 0;
  const handrailPx = !isDoor && handrailEnabled ? Math.round(36 * pxPerIn) : 0;
  const chairrailFromBottom =
    !isDoor && !handrailEnabled && chairrailEnabled
      ? Math.round((parseFloat(chairrailHeightIn) || 0) * pxPerIn)
      : 0;

  // Balusters inside handrail zone
  const barSpacingPx = Math.max(3, Math.round(4 * pxPerIn));
  const barCount =
    handrailEnabled && !isDoor
      ? Math.max(0, Math.floor(unitWidthPx / barSpacingPx) - 1)
      : 0;

  const screenBottom = kneewallPx + handrailPx;

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      style={{ width: unitWidthPx, height: canvasHeight, overflow: "hidden" }}
    >
      {isDoor ? (
        <>
          {/* Screen mesh above transom on door units */}
          {transomPx > 0 && (
            <View
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: transomPx,
                ...look.mesh(),
                ...noTopEdge,
              }}
            />
          )}
          {/* Door panel — starts at transom line if transom exists, otherwise top */}
          <View
            style={{
              position: "absolute",
              top: transomPx > 0 ? transomPx : 0,
              left: 0,
              right: 0,
              bottom: 0,
              ...(isStorm ? look.glass : look.mesh(DOOR_COLOR)),
              ...(isStorm ? { borderWidth: 4, borderColor: resolvedFrameColor } : {}),
            }}
          >
            {/* Door frame rails + stiles use resolvedFrameColor (the wall's
                chosen white/tan/bronze), NOT the fixed SCREEN_FRAME grey — the
                door frame is the same extrusion as the wall frame, so a tan or
                bronze room left the door outlined in grey. The handle below
                keeps its own colour. */}
            {/* Top rail */}
            <View
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: 3,
                backgroundColor: resolvedFrameColor,
              }}
            />
            {/* Bottom rail */}
            <View
              style={{
                position: "absolute",
                bottom: 0,
                left: 0,
                right: 0,
                height: 3,
                backgroundColor: resolvedFrameColor,
              }}
            />
            {/* Vertical door frame lines */}
            <View
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                bottom: 0,
                width: 3,
                backgroundColor: resolvedFrameColor,
              }}
            />
            <View
              style={{
                position: "absolute",
                right: 0,
                top: 0,
                bottom: 0,
                width: 3,
                backgroundColor: resolvedFrameColor,
              }}
            />
            {/* Door handle. A storm door's is the short SIDEWAYS lever a
                glass room's storm door carries; a screen door keeps its pull. */}
            <View
              style={
                isStorm
                  ? {
                      position: "absolute",
                      right: 4,
                      top: Math.round(doorHeightPx * 0.48),
                      width: Math.max(6, Math.round(unitWidthPx * 0.18)),
                      height: 3,
                      backgroundColor: "#2b2f33",
                      borderRadius: 1.5,
                    }
                  : {
                      position: "absolute",
                      right: 6,
                      top: Math.round(doorHeightPx * 0.42),
                      width: 4,
                      height: Math.max(6, Math.round(doorHeightPx * 0.14)),
                      backgroundColor: "#999",
                      borderRadius: 2,
                    }
              }
            />
          </View>
        </>
      ) : (
        <>
          {/* Screen area above handrail+kneewall */}
          <View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: screenBottom,
              ...look.mesh(),
              ...noTopEdge,
            }}
          />

          {/* Handrail zone */}
          {handrailPx > 0 && (
            <View
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: kneewallPx,
                height: handrailPx,
                // The screen runs on behind the railing.
                ...look.mesh(),
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  height: 3,
                  backgroundColor: resolvedFrameColor,
                }}
              />
              <View
                style={{
                  position: "absolute",
                  bottom: 0,
                  left: 0,
                  right: 0,
                  height: 3,
                  backgroundColor: resolvedFrameColor,
                }}
              />
              {Array.from({ length: barCount }).map((_, i) => (
                <View
                  key={i}
                  style={{
                    position: "absolute",
                    left: Math.round((i + 1) * barSpacingPx),
                    top: 3,
                    bottom: 3,
                    // A border, so every baluster snaps to the same whole
                    // number of device pixels (see SolidFill's seams).
                    width: 0,
                    borderLeftWidth: 2,
                    borderLeftColor: resolvedFrameColor,
                  }}
                />
              ))}
            </View>
          )}

          {/* Chairrail line */}
          {!handrailEnabled && chairrailFromBottom > 0 && (
            <View
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: Math.max(chairrailFromBottom, kneewallPx),
                height: 3,
                // Full strength and the room's own colour, like every other
                // rail (it was a faded fixed grey, user 2026-10-15).
                backgroundColor: resolvedFrameColor,
              }}
            />
          )}

          {/* Kneewall */}
          {kneewallPx > 0 && (
            <View
              style={{
                position: "absolute",
                bottom: 0,
                left: 0,
                right: 0,
                height: kneewallPx,
                overflow: "hidden",
              }}
            >
              <SolidFill
                width={unitWidthPx}
                height={kneewallPx}
                material={kneewallSolidStyle}
                areaHeightIn={kneewallHeightIn || "12"}
                baseColor={KNEEWALL_BG}
              />
            </View>
          )}
        </>
      )}
      {/* Transom bar — overlays both screen and door units, matches the wall's
          chosen frame color (same extrusion as the rest of the frame), not the
          fixed SCREEN_FRAME grey. */}
      {transomPx > 0 && (
        <View
          style={{
            position: "absolute",
            // 3px like every other rail, and starting AT the line, so over a
            // door it lies exactly on the door's own 3px top rail instead of
            // stacking into a thicker bar.
            top: transomPx,
            left: 0,
            right: 0,
            height: 3,
            backgroundColor: resolvedFrameColor,
          }}
        />
      )}
    </TouchableOpacity>
  );
}

// ─── Checkbox row ─────────────────────────────────────────────────────────────

function CheckboxRow({
  label,
  checked,
  onToggle,
  disabled,
  children,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <View style={[styles.checkRow, disabled && { opacity: 0.35 }]}>
      <TouchableOpacity
        style={styles.checkRowTop}
        onPress={disabled ? undefined : onToggle}
        activeOpacity={disabled ? 1 : 0.7}
      >
        <View style={[styles.checkbox, checked && styles.checkboxActive]}>
          {checked && <Icon name="check" size={14} color={Colors.white} />}
        </View>
        <Text style={styles.checkLabel}>{label}</Text>
      </TouchableOpacity>
      {checked && children && (
        <View style={styles.checkRowBody}>{children}</View>
      )}
    </View>
  );
}

// ─── Props ────────────────────────────────────────────────────────────────────

/**
 * Does this wall carry a gable or wing area at all? Wall B under a GABLE roof,
 * the side walls under a STUDIO. Exported because the contract's worksheet
 * draws the same canvas and has to answer it the same way.
 */
export function canHaveGableScreenFor(wallId: string, roofStyle: string | null) {
  return (
    (wallId === "B" && roofStyle === "gable") ||
    ((wallId === "A" || wallId === "C") && roofStyle === "studio")
  );
}

/**
 * ONE SCREEN WALL, DRAWN TO SCALE — ScreenRoomBuilder's own canvas, on its own.
 *
 * The sibling of WallCanvas in WallBuilder, extracted the same day and for the
 * same reason: the CONTRACT's worksheet box shows the walls the rep
 * configured, and a screen room keeps its walls in its own array with its own
 * builder (user, 2026-09-21). Two product lines drawing the same picture two
 * different ways is exactly the drift this codebase keeps paying for.
 *
 * MOVED, NOT COPIED. ScreenRoomBuilder renders this too, so the rep approves
 * on paper the picture he configured against.
 */
export function ScreenWallCanvas({
  wall,
  screenRoom,
  roofStyle,
  mountHeight,
  frameColor,
  canHaveGableScreen,
  maxWidth = CANVAS_MAX_W,
  maxHeight = 420,
  minWidth = 220,
  onUnitPress,
}: {
  wall: ScreenWallSelection;
  screenRoom: ScreenRoomConfig;
  roofStyle: string | null;
  /** INCHES, like every other measurement in this app. */
  mountHeight: string;
  frameColor: string;
  canHaveGableScreen: boolean;
  maxWidth?: number;
  maxHeight?: number;
  minWidth?: number;
  onUnitPress?: (i: number) => void;
}) {
  const wIn = parseFloat(wall.widthIn || "0") || 0;
  const hIn = parseFloat(wall.heightIn || "0") || 0;
  const wFt = wIn / 12;
  const hFt = hIn / 12;
  const unitWidths = wall.unitWidths ?? [];
  const transom = screenRoom.transom ?? { enabled: false, heightIn: "" };
  // Canvas sizing — fit the wall's TRUE aspect inside a max box.
  // Previously the width was pinned at CANVAS_MAX_W and only the height flexed,
  // capped at 420px: a tall wall (84w × 102h) wanted 825px of height, got 420,
  // and rendered at 680/420 ≈ 1.6:1 instead of its real 0.82:1 — i.e. drawn
  // wider than tall when it is actually taller than wide. Scale WIDTH down when
  // the height hits the cap so the proportions stay honest either way.
  const aspectRatio = wFt > 0 && hFt > 0 ? wFt / hFt : 2.5;
  const { width: canvasWidth, height: canvasHeight } = fitCanvasToBox(
    aspectRatio,
    maxWidth,
    maxHeight,
    minWidth,
  );
  const canvasInner = canvasHeight - 16;

  // Gable/wing flat base: those inches come OUT of the wall canvas and are drawn
  // by ScreenGableShape above it, so the total drawn height is unchanged. The
  // units keep their scale because the canvas and the wall height they're given
  // shrink by the same amount.
  const gableFlatIn = wall
    ? screenGableFlatIn(wall, roofStyle, transom)
    : 0;
  const gableFlatPx =
    hIn > 0 ? Math.round((gableFlatIn / hIn) * canvasInner) : 0;
  const wallCanvasHeight = canvasHeight - gableFlatPx;
  const wallCanvasInner = canvasInner - gableFlatPx;
  const unitWallHeightIn = String(Math.max(1, hIn - gableFlatIn));

  // Unit pixel widths — proportional to their inch widths, accounting for dividers
  const DIVIDER_PX = 7;
  const PADDING_PX = 8;
  // What the <=48in rule would pick, shown as the placeholder and on the way
  // back. Same function the layout uses, with the override deliberately left
  // out, so the two can never drift into disagreeing about "auto".
  // A hand-picked count may put panels over the maximum. That is ALLOWED — it
  // is the point of the control — but it must be said out loud, because it is
  // the one thing the rep cannot see by looking at the drawing. Doors are a
  // fixed 36in leaf and never count.
  // "0" is not an override — unitCountFor reads it as auto — so it must not
  // wear the override's highlight or offer a way back to where it already is.
  // The BUILT widths (builtUnitWidthsIn) and the typed FRAMES, at one
  // inches-to-pixels scale -- the same rule as the glass wall's canvas. All
  // frames zero (the default) draws exactly what it always did.
  const built = builtUnitWidthsIn(wall);
  const totalUnitIn = built.reduce((s, w) => s + w, 0) || unitWidths.length * 48 || 1;
  const frames = frameWidthsOf(wall);
  const framesIn = frames.reduce((a, b) => a + b, 0);
  const dividerTotal = Math.max(0, unitWidths.length - 1) * DIVIDER_PX;
  const availableForUnits = canvasWidth - 2 * PADDING_PX - dividerTotal;
  const pxPerIn = availableForUnits / (totalUnitIn + framesIn);
  const framePx = frames.map((f) => Math.round(f * pxPerIn));
  // Whole pixels that fill the row EXACTLY (fillPx, see WallBuilder).
  const unitPixelWidths = fillPx(
    unitWidths.map((_, i) => built[i] || 48),
    availableForUnits - framePx.reduce((a, b) => a + b, 0),
    12,
  );

  // Compute gable divider positions aligned with canvas unit dividers
  const gableDivXPositions: number[] = [];
  {
    let cumX = PADDING_PX + (framePx[0] ?? 0);
    for (let i = 0; i < unitPixelWidths.length - 1; i++) {
      cumX += unitPixelWidths[i];
      const gap = DIVIDER_PX + (framePx[i + 1] ?? 0);
      gableDivXPositions.push(cumX + gap / 2);
      cumX += gap;
    }
  }

  // The frame running up to the gable peak is a beefier king post. Pick the
  // divider nearest the wall centre; only wall B has a centred gable peak.
  const kingDivIdx =
    wall.id === "B" && roofStyle === "gable" && gableDivXPositions.length
      ? gableDivXPositions.reduce(
          (best, x, i) =>
            Math.abs(x - canvasWidth / 2) <
            Math.abs(gableDivXPositions[best] - canvasWidth / 2)
              ? i
              : best,
          0,
        )
      : -1;
  // The king post widens about its own centre (kingPostPx), so the units
  // either side give up the extra and nothing right of the peak moves.
  const king = kingPostPx(DIVIDER_PX);
  if (kingDivIdx >= 0) {
    unitPixelWidths[kingDivIdx] -= king.half;
    unitPixelWidths[kingDivIdx + 1] -= king.half;
  }
  // No rail between the units and a SCREEN gable/wing (screenRoom.gableRail,
  // the same test scene.html's openTop makes): the top frame strip turns to
  // screen and the dividers run up through it into the mullions above.
  const openTop =
    canHaveGableScreen &&
    !!wall.gableGlass &&
    wall.gableGlass.glassType !== "solid" &&
    screenRoom.gableRail === false;

  return (
      <View style={{ alignItems: "center" }}>
        {/* Gable shape + canvas are flush — no gap between them */}
        <View style={{ alignItems: "center" }}>
          {canHaveGableScreen && wall.gableGlass && (
            <ScreenGableShape
              wallId={wall.id}
              roofStyle={roofStyle}
              wallHeightFt={hFt || 8}
              // mountHeight state is INCHES; this prop is feet
              mountHeightFt={(parseFloat(mountHeight) || 132) / 12}
              config={wall.gableGlass}
              innerWidth={canvasWidth}
              canvasInnerHeight={canvasInner}
              wallHeightIn={wall.heightIn}
              frameColor={frameColor}
              paneWidth={DIVIDER_PX}
              framePerimeterPx={PADDING_PX}
              dividerXPositions={gableDivXPositions}
              dividerExtraPx={framePx.slice(1, unitWidths.length)}
              endExtraPx={[framePx[0] ?? 0, framePx[unitWidths.length] ?? 0]}
              kingDivIdx={kingDivIdx}
              transomEnabled={gableFlatIn > 0}
              transomHeightIn={String(gableFlatIn)}
              openBase={openTop}
            />
          )}

          <View
            style={{
              width: canvasWidth,
              height: wallCanvasHeight,
              // A gable or wing sits on this frame: no line along the top.
              ...look.frameBody(frameColor, !!(canHaveGableScreen && wall.gableGlass)),
              marginTop:
                canHaveGableScreen && wall.gableGlass ? -1 : 0,
              overflow: "hidden",
            }}
          >
            {openTop && unitWidths.length > 0 && (
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  left: PADDING_PX + (framePx[0] ?? 0),
                  right: PADDING_PX + (framePx[unitWidths.length] ?? 0),
                  // Runs 2px on UNDER the units: two anti-aliased edges
                  // sharing a pixel row let the frame colour show through as
                  // a light hairline at a fractional zoom (measured at 1.25x).
                  height: PADDING_PX + 2,
                  ...look.mesh(),
                  borderTopWidth: 0,
                  borderBottomWidth: 0,
                }}
              />
            )}
            <View
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                flexDirection: "row",
                padding: PADDING_PX,
                paddingLeft: PADDING_PX + (framePx[0] ?? 0),
                paddingRight: PADDING_PX + (framePx[unitWidths.length] ?? 0),
              }}
            >
              {unitWidths.length > 0 ? (
                unitWidths.map((uw, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && (
                      <View
                        style={{
                          width:
                            (i - 1 === kingDivIdx ? king.width : DIVIDER_PX) +
                            (framePx[i] ?? 0),
                          height: wallCanvasInner + (openTop ? PADDING_PX : 0),
                          marginTop: openTop ? -PADDING_PX : 0,
                          backgroundColor: frameColor,
                        }}
                      />
                    )}
                    <ScreenUnitCell
                      type={wall.unitTypes[i] ?? "screen"}
                      unitWidthPx={unitPixelWidths[i] ?? 80}
                      canvasHeight={wallCanvasInner}
                      wallHeightIn={unitWallHeightIn}
                      kneewallEnabled={railOnWall(screenRoom.kneewall, wall.id)}
                      kneewallHeightIn={screenRoom.kneewall.heightIn}
                      kneewallSolidStyle={
                        screenRoom.kneewall.solidStyle ?? "panel"
                      }
                      // Rails are chosen PER WALL — the drawing has to
                      // agree with what the wall is charged for.
                      chairrailEnabled={railOnWall(
                        screenRoom.chairrail,
                        wall.id,
                      )}
                      chairrailHeightIn={screenRoom.chairrail.heightIn}
                      handrailEnabled={railOnWall(
                        screenRoom.handrail,
                        wall.id,
                      )}
                      transomEnabled={
                        // On the gable/wing wall the transom lives in the
                        // gable shape's flat base — not as an in-cell band.
                        transom.enabled && gableFlatIn === 0
                      }
                      transomHeightIn={transom.heightIn}
                      frameColor={frameColor}
                      openTop={openTop}
                      onPress={() => onUnitPress?.(i)}
                    />
                  </React.Fragment>
                ))
              ) : (
                // Empty state
                <View
                  style={{
                    flex: 1,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      // On the frame itself, so not the frame's own colour
                      // (it was, and the hint was invisible on a white room).
                      color: Colors.text.secondary,
                      fontSize: FontSize.small,
                    }}
                  >
                    Enter wall width to generate units
                  </Text>
                </View>
              )}
            </View>
          </View>
        </View>
      </View>
  );
}


interface ScreenRoomBuilderProps {
  screenRoom: ScreenRoomConfig;
  roofStyle: string | null;
  mountHeight: string;
  allOptions: Option[];
  selectedWallType: Option | null;
  activeWallId: "A" | "B" | "C";
  onActiveWallChange: (id: "A" | "B" | "C") => void;
  onWallTypeSelect: (option: Option) => void;
  onWallDimensionChange: (
    wallId: "A" | "B" | "C",
    field: "widthIn" | "heightIn",
    value: string,
  ) => void;
  /** A typed width, or NULL to hand the unit back to the share. */
  onUnitWidthChange: (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    value: string | null,
  ) => void;
  /** The frame at one gap: 0 = left end, units = right end. "" is zero. */
  onFrameWidthChange: (
    wallId: "A" | "B" | "C",
    gapIndex: number,
    value: string,
  ) => void;
  /** The design's engineering flags; this builder shows its frame ones. */
  limitFlags?: EngineeringFlag[];
  /** One line under the wall's size fields saying what its height is
   *  measured to (under an existing roof: the roof's lowest edge). */
  heightNote?: string;
  onUnitTypeChange: (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    type: ScreenUnitType,
  ) => void;
  /** How many panels this wall is divided into. "" = back to auto. */
  onUnitCountChange: (wallId: "A" | "B" | "C", value: string) => void;
  onKneewallChange: (update: { enabled?: boolean; heightIn?: string }) => void;
  onKneewallSolidStyle: (style: SolidMaterial) => void;
  onChairrailChange: (update: { enabled?: boolean; heightIn?: string }) => void;
  onHandrailChange: (enabled: boolean) => void;
  /** Toggle a rail on ONE wall — rails are chosen per wall, never per unit. */
  onRailWallChange: (
    rail: "handrail" | "chairrail" | "kneewall",
    wallId: string,
    on: boolean,
  ) => void;
  onTransomChange: (enabled: boolean) => void;
  onTransomHeightChange: (value: string) => void;
  /** Room-wide: the rail under a screen gable/wing, on or off. */
  onGableRailChange?: (on: boolean) => void;
  onGableGlassChange: (
    wallId: "A" | "B" | "C",
    config: GableGlassConfig | null,
  ) => void;
  wallColor: "white" | "tan" | "bronze" | null;
  onWallColorChange: (color: "white" | "tan" | "bronze") => void;
  handrailOption: Option | null;
  /** "Match house siding?" (being tested), its own section under the drawing. */
  sidingSlot?: React.ReactNode;
  extraDoorOption: Option | null;
  stormDoorOption?: Option | null;
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function ScreenRoomBuilder({
  screenRoom,
  roofStyle,
  mountHeight,
  allOptions,
  selectedWallType,
  activeWallId,
  onActiveWallChange,
  onWallTypeSelect,
  onWallDimensionChange,
  onUnitWidthChange,
  onFrameWidthChange,
  limitFlags = [],
  heightNote,
  onUnitTypeChange,
  onUnitCountChange,
  onKneewallChange,
  onKneewallSolidStyle,
  onChairrailChange,
  onHandrailChange,
  onRailWallChange,
  onTransomChange,
  onTransomHeightChange,
  onGableRailChange,
  onGableGlassChange,
  wallColor,
  onWallColorChange,
  handrailOption,
  extraDoorOption,
  stormDoorOption = null,
  sidingSlot,
}: ScreenRoomBuilderProps) {
  const phoneCanvas = usePhoneCanvasBox();
  const walls = screenRoom.walls;
  const activeWall = walls.find((w) => w.id === activeWallId) ?? walls[0];
  // See WallBuilder: drawn only when the wall type sells more than one colour.
  const frameColors = frameColorsFor(selectedWallType?.name);
  const dynamicFrame = getDynamicFrame(wallColor);

  const baseWallTypeOptions = allOptions.filter(
    (o) => o.category === "wall_type" && o.sort_order <= 2,
  );

  const canHaveGableScreen = canHaveGableScreenFor(activeWallId, roofStyle);
  const glassLabel = activeWallId === "B" ? "Gable Screen" : "Wing Screen";

  // ONE transom for the whole room (`??` covers drafts saved before it moved off
  // the walls). On the gable/wing wall it is eaten out of the TOP of the wall and
  // drawn as the flat base of the ScreenGableShape pentagon; on every other wall
  // it stays the in-cell band.
  const transom = screenRoom.transom ?? { enabled: false, heightIn: "" };

  // Auto-init gable/wing config for EVERY eligible wall, not just the tab being
  // viewed. Keyed to activeWall this left any wall you never opened with
  // gableGlass=null, and screenGableFlatIn returns 0 without it — so on a 3-wall
  // studio the 2D showed the trapezoid on the wall you'd opened while the 3D
  // drew a plain triangle on the one you hadn't (user report 2026-07-27).
  useEffect(() => {
    // Seed from a wall that already has one so the room's material choice wins:
    // the setter propagates material across walls, so hardcoding "uninsulated"
    // here would clobber an existing "solid" pick the moment a second wall
    // initialised.
    const seed = walls.find((w) => w.gableGlass)?.gableGlass;
    for (const w of walls) {
      const eligible =
        (w.id === "B" && roofStyle === "gable") ||
        (w.id !== "B" && roofStyle === "studio");
      if (eligible && !w.gableGlass) {
        onGableGlassChange(w.id, {
          glassType: seed?.glassType ?? "uninsulated",
          solidStyle: seed?.solidStyle ?? "panel",
          count: w.unitWidths.length || 1,
        });
      }
    }
  }, [roofStyle, walls.length]);

  // Keep gable pane count in sync with unit count — only when panes are enabled
  useEffect(() => {
    if (
      activeWall?.gableGlass &&
      activeWall.gableGlass.count > 1 &&
      activeWall.unitWidths.length > 0 &&
      activeWall.gableGlass.count !== activeWall.unitWidths.length
    ) {
      onGableGlassChange(activeWall.id, {
        ...activeWall.gableGlass,
        count: activeWall.unitWidths.length,
      });
    }
  }, [activeWall?.unitWidths.length]);

  const effectiveGable: GableGlassConfig = activeWall?.gableGlass ?? {
    glassType: "uninsulated",
    solidStyle: "panel",
    count: activeWall?.unitWidths.length || 1,
  };

  const wIn = parseFloat(activeWall?.widthIn || "0") || 0;
  const hIn = parseFloat(activeWall?.heightIn || "0") || 0;
  const wFt = wIn / 12;
  const hFt = hIn / 12;
  const unitWidths = activeWall?.unitWidths ?? [];
  const frameFlags = limitFlags.filter(
    (f) => f.field === "frameWidth" && f.wallId === activeWall?.id,
  );
  // Auto counts the panels in what the frames leave, the same as the layout.
  const autoUnitCount = unitCountFor(
    activeWall ? unitSpaceIn(activeWall) : 0,
    (activeWall?.unitTypes ?? []).filter(isScreenDoorUnit).length,
    undefined,
    activeWall ? evenUnitsWall(activeWall) : false,
  );
  const countOverridden = (parseInt(activeWall?.unitCount || "", 10) || 0) > 0;
  const gableEven = activeWall ? evenUnitsWall(activeWall) : false;
  const countStep = gableEven ? 2 : 1;
  const countMin = gableEven ? 2 : 1;
  // BUILT widths, not stored ones -- a pinned value the app has since re-laid
  // is stale, the same miss engineeringFlags had (user, 2026-10-08).
  const builtWidths = activeWall ? builtUnitWidthsIn(activeWall) : [];
  const overWideUnits = builtWidths.filter(
    (w, i) =>
      !isScreenDoorUnit((activeWall?.unitTypes ?? [])[i]) && w > MAX_UNIT_IN + 0.05,
  ).length;
  // Pricing
  // Mirrors handrailLinFt in useConfigureState: only the walls the rail is on,
  // and a 36in door leaf comes off each door (no handrail across a doorway).
  const totalLinFt = handrailLinFt(screenRoom);
  const totalDoors = walls.reduce(
    (s, w) => s + w.unitTypes.filter(isScreenDoorUnit).length,
    0,
  );
  // The same rule the price uses, so this card and the quote cannot disagree.
  const doorCharges = screenDoorCharges(walls);
  const stormDoorCost =
    doorCharges.storms > 0 && stormDoorOption
      ? stormDoorOption.unit_price * doorCharges.storms
      : 0;
  const handrailCost =
    screenRoom.handrail.enabled && handrailOption
      ? handrailOption.unit_price * totalLinFt
      : 0;
  const extraDoorCost =
    doorCharges.additional > 0 && extraDoorOption
      ? extraDoorOption.unit_price * doorCharges.additional
      : 0;

  const pricingWFt = inToCeilFt(activeWall?.widthIn || "");
  const pricingHFt = inToCeilFt(activeWall?.heightIn || "");

  // Progressive disclosure gate — mirrors WallBuilder: reveal the rest of the
  // builder only once a base wall type is picked, so the screen isn't a wall of
  // controls on arrival. Don't block when there's nothing to pick, or when the
  // wall already has dimensions (e.g. a draft, or a product-line switch that
  // cleared wallType) — re-gating a configured wall would look like data loss.
  const hasDims = wIn > 0 && hIn > 0;
  const hasWallType =
    !!selectedWallType || baseWallTypeOptions.length === 0 || hasDims;

  if (!activeWall) return null;

  return (
    <View style={styles.container}>
      {/* Wall type */}
      {baseWallTypeOptions.length > 0 && (
        <View style={styles.sectionCard}>
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionLabel}>Base Wall Type</Text>
            <View style={styles.chipRow}>
                {baseWallTypeOptions.map((opt) => {
                  const sel = selectedWallType?.id === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[
                        styles.wallTypeChip,
                        sel && styles.wallTypeChipSel,
                      ]}
                      onPress={() => onWallTypeSelect(opt)}
                    >
                      <Text
                        style={[
                          styles.wallTypeChipText,
                          sel && styles.wallTypeChipTextSel,
                        ]}
                      >
                        {opt.name}
                      </Text>
                      <Text style={styles.wallTypeChipPrice}>
                        ${opt.unit_price}/sq ft
                      </Text>
                    </TouchableOpacity>
                  );
                })}
            </View>
          </View>
        </View>
      )}

      {!hasWallType && (
        <View style={styles.sectionCard}>
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionHint}>
              Pick a wall type above to start configuring this wall.
            </Text>
          </View>
        </View>
      )}

      {hasWallType && (
        <>
          {/* Wall tabs */}
          {/* Frame colour picker — only when the wall type sells a choice */}
          {frameColors.length > 1 && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionLabel}>Frame Color</Text>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  {frameColors.map((key) => {
                    const val = FRAME_COLORS[key];
                    const isSelected = (wallColor ?? "tan") === key;
                    return (
                      <TouchableOpacity
                        key={key}
                        style={[
                          styles.wallTypeChip,
                          isSelected && styles.wallTypeChipSel,
                          {
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 8,
                          },
                        ]}
                        onPress={() => onWallColorChange(key)}
                      >
                        <View
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: Radius.md,
                            backgroundColor: val.swatch,
                            borderWidth: 2,
                            borderColor: val.frame,
                          }}
                        />
                        <Text
                          style={[
                            styles.wallTypeChipText,
                            isSelected && styles.wallTypeChipTextSel,
                          ]}
                        >
                          {val.label}
                        </Text>
                        {isSelected && (
                          <Text
                            style={{ color: Colors.primary, fontWeight: "700" }}
                          >
                            {"✓"}
                          </Text>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </View>
          )}

          {/* Wall tabs */}
          <WallTabs
            walls={walls}
            activeWallId={activeWallId}
            onChange={onActiveWallChange}
          />

          {/* Active wall card */}
          <View style={styles.sectionCard}>
            {/* Dimensions */}
            <View style={styles.sectionBlock} nativeID={BLOCKER_ANCHORS.wallDims}>
              <Text style={styles.sectionLabel}>
                Dimensions, wall {activeWall.id}
              </Text>
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 20,
                  alignItems: "flex-start",
                }}
              >
                <View style={styles.dimField}>
                  <Text style={styles.dimLabel}>Width</Text>
                  <FtInInput
                    style={styles.dimInput}
                    value={activeWall.widthIn}
                    onChangeText={(v) =>
                      onWallDimensionChange(activeWall.id, "widthIn", v)
                    }
                  />
                  {pricingWFt > 0 && (
                    <Text style={styles.dimConvert}>
                      {unitWidths.length} units
                    </Text>
                  )}
                </View>
                <View style={styles.dimField}>
                  <Text style={styles.dimLabel}>Height</Text>
                  <FtInInput
                    style={styles.dimInput}
                    value={activeWall.heightIn}
                    onChangeText={(v) =>
                      onWallDimensionChange(activeWall.id, "heightIn", v)
                    }
                  />
                </View>
                {pricingWFt > 0 && pricingHFt > 0 && (
                  <View style={styles.dimSqFt}>
                    <Text style={styles.dimSqFtText}>
                      {pricingWFt * pricingHFt}
                    </Text>
                    <Text style={styles.dimSqFtLabel}>sq ft</Text>
                  </View>
                )}
              </View>
              {!!heightNote && <Text style={styles.sectionHint}>{heightNote}</Text>}
            </View>

            {/* Gable/wing screen inline */}
            {canHaveGableScreen && (
              <View
                style={[
                  styles.sectionBlock,
                  { borderBottomWidth: 0.5, borderBottomColor: Colors.border },
                ]}
              >
                <Text style={styles.sectionLabel}>{glassLabel}</Text>
                <Text style={styles.sectionHint}>
                  {activeWallId === "B"
                    ? "Screen or solid fill in gable peak"
                    : "Screen or solid fill at wing roofline"}
                </Text>
                <View style={{ flexDirection: "row", gap: 14 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.dimLabel}>Material</Text>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      {[
                        { v: "uninsulated" as const, l: "Screen" },
                        { v: "solid" as const, l: "Solid" },
                      ].map((opt) => {
                        const active =
                          opt.v === "solid"
                            ? effectiveGable.glassType === "solid"
                            : effectiveGable.glassType !== "solid";
                        return (
                          <TouchableOpacity
                            key={opt.v}
                            style={[
                              styles.toggleBtn,
                              active && styles.toggleBtnActive,
                            ]}
                            onPress={() =>
                              onGableGlassChange(activeWall.id, {
                                ...effectiveGable,
                                glassType: opt.v,
                                solidStyle:
                                  effectiveGable.solidStyle ?? "panel",
                              })
                            }
                          >
                            <Text
                              style={[
                                styles.toggleBtnText,
                                active && styles.toggleBtnTextActive,
                              ]}
                            >
                              {opt.l}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                  <View style={{ flex: 1 }}>
                    <TouchableOpacity
                      onPress={() => {
                        const enabling = effectiveGable.count <= 1;
                        onGableGlassChange(activeWall.id, {
                          ...effectiveGable,
                          count: enabling ? unitWidths.length || 1 : 1,
                        });
                      }}
                      activeOpacity={0.75}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                        paddingVertical: 10,
                        paddingHorizontal: 12,
                        borderRadius: 9,
                        borderWidth: 1.5,
                        borderColor:
                          effectiveGable.count > 1
                            ? Colors.primary
                            : Colors.border,
                        backgroundColor:
                          effectiveGable.count > 1
                            ? Colors.primaryTint
                            : Colors.background,
                      }}
                    >
                      <View
                        style={[
                          styles.checkbox,
                          effectiveGable.count > 1 && styles.checkboxActive,
                          { flexShrink: 0 },
                        ]}
                      >
                        {effectiveGable.count > 1 && (
                          <Icon name="check" size={14} color={Colors.white} />
                        )}
                      </View>
                      {/* Shrinks so the caption wraps on a phone instead of
                          running past the card. */}
                      <View style={{ flexShrink: 1, minWidth: 0 }}>
                        <Text
                          style={{
                            fontSize: FontSize.body,
                            fontWeight: "600",
                            color:
                              effectiveGable.count > 1
                                ? Colors.primary
                                : Colors.text.primary,
                          }}
                        >
                          Pane dividers
                        </Text>
                        <Text
                          style={{
                            fontSize: FontSize.caption,
                            color: Colors.text.tertiary,
                            marginTop: 1,
                          }}
                        >
                          {effectiveGable.count > 1
                            ? `${effectiveGable.count} panes, matches unit count`
                            : "Tap to add dividers matching units"}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  </View>
                </View>
                {/* The rail under the gable/wing, for the WHOLE room (user,
                    2026-10-28). Screen only: a solid fill has nothing for
                    the units' screen to run into. */}
                {effectiveGable.glassType !== "solid" && onGableRailChange && (
                  <TouchableOpacity
                    onPress={() =>
                      onGableRailChange(screenRoom.gableRail === false)
                    }
                    activeOpacity={0.75}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: screenRoom.gableRail !== false }}
                    style={{
                      marginTop: 10,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      paddingVertical: 10,
                      paddingHorizontal: 12,
                      borderRadius: 9,
                      borderWidth: 1.5,
                      borderColor:
                        screenRoom.gableRail !== false
                          ? Colors.primary
                          : Colors.border,
                      backgroundColor:
                        screenRoom.gableRail !== false
                          ? Colors.primaryTint
                          : Colors.background,
                    }}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        screenRoom.gableRail !== false && styles.checkboxActive,
                        { flexShrink: 0 },
                      ]}
                    >
                      {screenRoom.gableRail !== false && (
                        <Icon name="check" size={14} color={Colors.white} />
                      )}
                    </View>
                    <View style={{ flexShrink: 1, minWidth: 0 }}>
                      <Text
                        style={{
                          fontSize: FontSize.body,
                          fontWeight: "600",
                          color:
                            screenRoom.gableRail !== false
                              ? Colors.primary
                              : Colors.text.primary,
                        }}
                      >
                        {activeWallId === "B"
                          ? "Frame under the gable"
                          : "Frame under the wings"}
                      </Text>
                      <Text
                        style={{
                          fontSize: FontSize.caption,
                          color: Colors.text.tertiary,
                          marginTop: 1,
                        }}
                      >
                        {screenRoom.gableRail !== false
                          ? "Tap to remove it so the screen runs straight up"
                          : "Off for the whole room: screen runs straight up"}
                      </Text>
                    </View>
                  </TouchableOpacity>
                )}
                {/* Solid material picker for gable */}
                {effectiveGable.glassType === "solid" && (
                  <View style={{ marginTop: 8 }}>
                    <Text style={styles.dimLabel}>Solid Material</Text>
                    <SolidStylePicker
                      value={effectiveGable.solidStyle ?? "panel"}
                      onChange={(m) =>
                        onGableGlassChange(activeWall.id, {
                          ...effectiveGable,
                          solidStyle: m,
                        })
                      }
                    />
                  </View>
                )}
              </View>
            )}

            {/* Canvas */}
            <View style={{ padding: 14, gap: 8, alignItems: "center" }}>
              <ScreenWallCanvas
                wall={activeWall}
                {...phoneCanvas}
                screenRoom={screenRoom}
                roofStyle={roofStyle}
                mountHeight={mountHeight}
                frameColor={dynamicFrame}
                canHaveGableScreen={canHaveGableScreen}
                onUnitPress={(i) => {
                  // A tap toggles screen <-> door. A STORM door is rare, so it
                  // is NOT in the tap (user, 2026-11-09); it is the door-type
                  // switch under the drawing. A storm door tapped goes back to
                  // a screen like any door.
                  const cur = activeWall.unitTypes[i] ?? "screen";
                  onUnitTypeChange(activeWall.id, i, cur === "screen" ? "door" : "screen");
                }}
              />
              {/* end gable+canvas flush wrapper */}

              {unitWidths.length > 0 && (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <View
                    style={[
                      styles.legendSwatch,
                      look.mesh(),
                    ]}
                  />
                  <Text style={styles.legendText}>Screen</Text>
                  <View
                    style={[
                      styles.legendSwatch,
                      { ...look.mesh(DOOR_COLOR), marginLeft: 8 },
                    ]}
                  />
                  <Text style={styles.legendText}>
                    Door ← tap a unit to toggle
                  </Text>
                </View>
              )}

              {/* WHICH KIND OF DOOR, only once a unit IS a door (user,
                  2026-11-09). A glass storm door is rare, so it stays out of
                  the tap; each door on this wall gets its own switch. */}
              {activeWall.unitTypes.map((t, i) =>
                isScreenDoorUnit(t) ? (
                  <View key={`doorkind-${i}`} style={styles.doorKindRow}>
                    <Text style={styles.legendText}>
                      {`Door (unit ${i + 1})`}
                    </Text>
                    <Segmented
                      accessibilityLabel={`Door type, unit ${i + 1}`}
                      options={[
                        { key: "door", label: "Screen door" },
                        { key: "storm", label: "Storm door" },
                      ]}
                      value={t === "storm" ? "storm" : "door"}
                      onChange={(k) => {
                        if (k !== t) onUnitTypeChange(activeWall.id, i, k);
                      }}
                    />
                  </View>
                ) : null,
              )}

              {/* HOW MANY PANELS. Auto is ceil(remaining / 48in) and is right
                  nearly always, but how a porch is divided is also a LOOK —
                  matching the screen bays to the house's windows, or to the
                  room next door — and the rep is standing in front of it (user,
                  2026-09-17). The stepper is the control because the answer is
                  always a nudge of one or two off the automatic number; the
                  number itself is typable for the rare big jump. Empty puts it
                  back on auto, and the button says so rather than making the
                  rep guess that clearing the box is how. */}
              {unitWidths.length > 0 && (
                <View style={{ width: "100%", gap: 4 }}>
                  <Text style={styles.dimLabel}>Panels across this wall</Text>
                  <View style={styles.panelCountRow}>
                    {/* On the gable wall the count is EVEN (evenUnitsWall), so
                        the buttons step 2 from the count actually BUILT and
                        stop at 2. Stepping 1 asked for odd counts the wall
                        rounded straight back up: 4 -> 5 (built 6) -> 7, and
                        minus from 4 asked for 3 and stayed on 4 (user,
                        2026-10-17). */}
                    <TouchableOpacity
                      style={styles.panelCountStep}
                      onPress={() =>
                        onUnitCountChange(
                          activeWall.id,
                          String(Math.max(countMin, unitWidths.length - countStep)),
                        )
                      }
                      disabled={unitWidths.length <= countMin}
                    >
                      <Icon
                        name="minus"
                        size={14}
                        color={
                          unitWidths.length <= countMin
                            ? Colors.text.tertiary
                            : Colors.text.primary
                        }
                      />
                    </TouchableOpacity>
                    <TextInput
                      style={[
                        styles.unitWidthInput,
                        countOverridden && styles.unitWidthInputLocked,
                      ]}
                      value={activeWall.unitCount ?? ""}
                      onChangeText={(v) =>
                        onUnitCountChange(activeWall.id, v.replace(/[^0-9]/g, ""))
                      }
                      // Typed raw (a box that rounds every keystroke cannot
                      // take "12"); on leaving it shows what is built.
                      onBlur={() => {
                        if (countOverridden && activeWall.unitCount !== String(unitWidths.length))
                          onUnitCountChange(activeWall.id, String(unitWidths.length));
                      }}
                      placeholder={String(autoUnitCount)}
                      placeholderTextColor={Colors.text.tertiary}
                      keyboardType="number-pad"
                    />
                    <TouchableOpacity
                      style={styles.panelCountStep}
                      onPress={() =>
                        onUnitCountChange(
                          activeWall.id,
                          String(unitWidths.length + countStep),
                        )
                      }
                    >
                      <Icon name="plus" size={14} color={Colors.text.primary} />
                    </TouchableOpacity>
                    {countOverridden && (
                      <TouchableOpacity
                        onPress={() => onUnitCountChange(activeWall.id, "")}
                      >
                        <Text style={styles.panelCountAuto}>
                          Auto ({autoUnitCount})
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  {overWideUnits > 0 && (
                    <Text style={styles.panelCountWarn}>
                      {overWideUnits === 1 ? "1 panel is" : `${overWideUnits} panels are`}
                      {` over the ${MAX_UNIT_IN}in maximum. Add a panel, or keep it if that is what you want built.`}
                    </Text>
                  )}
                </View>
              )}

              {/* Per-unit width adjustments, with a FRAME box at each end and
                  between every pair of units -- the same row a glass wall
                  has (user, 2026-10-08). */}
              {unitWidths.length >= 1 && (
                <View style={{ width: "100%", gap: 4 }}>
                  <Text style={styles.dimLabel}>
                    Unit and frame widths (in)
                  </Text>
                  <Text style={styles.sectionHint}>
                    A width you type is pinned; tap its lock to hand it back.
                    Frames start at 0. Type one and the panels re-share what
                    is left.
                  </Text>
                    <View style={styles.unitWidthsRow}>
                      {Array.from({ length: unitWidths.length + 1 }).map((_, g) => {
                        const frameBox = (
                          <FrameWidthBox
                            key={`f${g}`}
                            gap={g}
                            units={unitWidths.length}
                            value={activeWall.frameWidths?.[g] ?? ""}
                            flagged={frameFlags.some((f) => f.frameIndex === g)}
                            onChange={(v) => onFrameWidthChange(activeWall.id, g, v)}
                          />
                        );
                        if (g === unitWidths.length) return frameBox;
                        const i = g;
                        const uw = unitWidths[i];
                        // ONE panel is whatever the frames leave of the wall,
                        // shown and not typed -- there is nothing to share with.
                        const single = unitWidths.length === 1;
                        return (
                        <React.Fragment key={i}>
                        {frameBox}
                        <View style={{ alignItems: "center", gap: 2 }}>
                          {/* Tap the lock to un-pin -- see WallBuilder, which
                              draws the same control for a glass wall. */}
                          <Pressable
                            onPress={
                              activeWall.unitLocked?.[i]
                                ? () => onUnitWidthChange(activeWall.id, i, null)
                                : undefined
                            }
                            disabled={!activeWall.unitLocked?.[i]}
                            // The pill is ~46x22: small on purpose, so it cannot
                            // push the 52px width boxes out of line. hitSlop is
                            // what makes it a finger-sized target anyway.
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={`Unit ${i + 1} width`}
                            accessibilityHint={
                              activeWall.unitLocked?.[i]
                                ? "Locked to what you typed. Activate to go back to the automatic width."
                                : undefined
                            }
                            style={[
                              styles.unitLabelRow,
                              activeWall.unitLocked?.[i] &&
                                styles.unitLabelRowLocked,
                            ]}
                          >
                            <Text
                              style={[
                                styles.unitLabel,
                                activeWall.unitLocked?.[i] &&
                                  styles.unitLabelLocked,
                              ]}
                            >
                              U{i + 1}
                            </Text>
                            {activeWall.unitLocked?.[i] ? (
                              <Icon name="lock" size={13} color={Colors.primary} />
                            ) : null}
                          </Pressable>
                          <TextInput
                            style={[
                              styles.unitWidthInput,
                              activeWall.unitLocked?.[i] &&
                                styles.unitWidthInputLocked,
                            ]}
                            value={
                              single
                                ? String(Math.round((builtUnitWidthsIn(activeWall)[0] ?? 0) * 10) / 10)
                                : uw
                            }
                            editable={!single}
                            onChangeText={(v) =>
                              onUnitWidthChange(activeWall.id, i, v)
                            }
                            keyboardType="decimal-pad"
                            // The whole number, selected, so a new one is one
                            // keystroke and a small correction is one arrow
                            // key (user, 2026-09-21). These are two or three
                            // digits in a 52px box: placing a caret inside
                            // one is a worse aim than the box itself.
                            {...selectAll}
                          />
                        </View>
                        </React.Fragment>
                        );
                      })}
                    </View>
                    {frameFlags.map((f) => (
                      <LimitNote key={`f${f.frameIndex}`} message={f.message} />
                    ))}
                </View>
              )}
            </View>
            {sidingSlot && (
              <View style={styles.sidingBlock}>
                <Text style={styles.sidingLabel}>Siding colour</Text>
                {sidingSlot}
              </View>
            )}
          </View>

          {/* Wall options */}
          <View style={styles.sectionCard} nativeID={BLOCKER_ANCHORS.panelHeights}>
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionLabel}>Wall options</Text>
              <Text style={styles.sectionHint}>
                Choose which walls receive each option. Handrail overrides chairrail.
              </Text>
            </View>
            <View style={{ paddingVertical: 4 }}>
              {/* Kneewall */}
              <CheckboxRow
                label="Kneewall (solid)"
                checked={screenRoom.kneewall.enabled}
                onToggle={() =>
                  onKneewallChange({ enabled: !screenRoom.kneewall.enabled })
                }
              >
                <View style={styles.heightInputRow}>
                  <Text style={styles.dimLabel}>Height (in)</Text>
                  <TextInput
                    style={styles.heightInput}
                    value={screenRoom.kneewall.heightIn}
                    onChangeText={(v) => onKneewallChange({ heightIn: v })}
                    keyboardType="decimal-pad"
                    placeholder="e.g. 36"
                    placeholderTextColor={Colors.text.tertiary}
                  />
                  {!!screenRoom.kneewall.heightIn && (
                    <Text style={styles.heightConvert}>
                      = {inToFtLabel(screenRoom.kneewall.heightIn)} ft
                    </Text>
                  )}
                </View>
                <View style={{ marginTop: 10 }}>
                  <Text style={styles.dimLabel}>Kneewall Material</Text>
                  <SolidStylePicker
                    value={screenRoom.kneewall.solidStyle ?? "panel"}
                    onChange={onKneewallSolidStyle}
                  />
                </View>
                <RailWallPicker
                  walls={walls}
                  selected={screenRoom.kneewall.walls ?? walls.map((w) => w.id)}
                  onToggle={(id, on) => onRailWallChange("kneewall", id, on)}
                />
              </CheckboxRow>

              {/* Chairrail — disabled when handrail is on */}
              <CheckboxRow
                label={
                  screenRoom.handrail.enabled
                    ? "Chairrail (disabled, handrail active)"
                    : "Chairrail"
                }
                checked={
                  !screenRoom.handrail.enabled && screenRoom.chairrail.enabled
                }
                disabled={screenRoom.handrail.enabled}
                onToggle={() =>
                  onChairrailChange({ enabled: !screenRoom.chairrail.enabled })
                }
              >
                <View style={styles.heightInputRow}>
                  <Text style={styles.dimLabel}>Height from floor (in)</Text>
                  <TextInput
                    style={styles.heightInput}
                    value={screenRoom.chairrail.heightIn}
                    onChangeText={(v) => onChairrailChange({ heightIn: v })}
                    keyboardType="decimal-pad"
                    placeholder="e.g. 42"
                    placeholderTextColor={Colors.text.tertiary}
                  />
                  {!!screenRoom.chairrail.heightIn && (
                    <Text style={styles.heightConvert}>
                      = {inToFtLabel(screenRoom.chairrail.heightIn)} ft
                    </Text>
                  )}
                </View>
                <RailWallPicker
                  walls={walls}
                  selected={screenRoom.chairrail.walls}
                  onToggle={(id, on) => onRailWallChange("chairrail", id, on)}
                />
              </CheckboxRow>

              {/* Handrail */}
              <CheckboxRow
                label="Handrail (36″)"
                checked={screenRoom.handrail.enabled}
                onToggle={() => onHandrailChange(!screenRoom.handrail.enabled)}
              >
                <RailWallPicker
                  walls={walls}
                  selected={screenRoom.handrail.walls}
                  onToggle={(id, on) => onRailWallChange("handrail", id, on)}
                />
                {handrailOption && totalLinFt > 0 && (
                  <View style={styles.priceNote}>
                    <Text style={styles.priceNoteText}>
                      <Money text={`$${handrailOption.unit_price.toLocaleString()}`} />/lin
                      ft × {totalLinFt} ft ={" "}
                      <Money text={`$${handrailCost.toLocaleString()}`} />
                    </Text>
                    <Text style={styles.priceNoteText}>
                      selected walls, less 36″ per door
                    </Text>
                  </View>
                )}
              </CheckboxRow>

              {/* Transom screen — one height for the whole room. Never on a
                  7 ft room (NO_TRANSOM_MAX_IN): the setter refuses it too. */}
              {!screenTransomAllowed(walls) ? (
                <Text style={styles.sectionHint}>
                  No transom on a 7 ft room.
                </Text>
              ) : (
              <CheckboxRow
                label="Transom Screen (all walls)"
                checked={transom.enabled}
                onToggle={() => onTransomChange(!transom.enabled)}
              >
                <View style={styles.heightInputRow}>
                  <Text style={styles.dimLabel}>Height (in)</Text>
                  <TextInput
                    style={styles.heightInput}
                    value={transom.heightIn}
                    onChangeText={onTransomHeightChange}
                    keyboardType="decimal-pad"
                    placeholder="e.g. 18"
                    placeholderTextColor={Colors.text.tertiary}
                  />
                  {!!transom.heightIn && (
                    <Text style={styles.heightConvert}>
                      = {inToFtLabel(transom.heightIn)} ft
                    </Text>
                  )}
                </View>
              </CheckboxRow>
              )}
            </View>
          </View>

          {/* Door pricing */}
          {totalDoors > 0 && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionLabel}>Doors</Text>
                <Text style={styles.sectionHint}>
                  1 door included ·{" "}
                  {doorCharges.additional > 0
                    ? `${doorCharges.additional} additional screen`
                    : "no additional screen"}{" "}
                  doors
                  {doorCharges.storms > 0
                    ? ` · ${doorCharges.storms} storm door${doorCharges.storms > 1 ? "s" : ""}`
                    : ""}
                </Text>
                {extraDoorCost > 0 && extraDoorOption && (
                  <View style={[styles.priceNote, { marginTop: 8 }]}>
                    <Text style={styles.priceNoteText}>
                      Additional doors:{" "}
                      <Money
                        text={`$${extraDoorOption.unit_price.toLocaleString()}`}
                      />{" "}
                      × {doorCharges.additional} ={" "}
                      <Money text={`$${extraDoorCost.toLocaleString()}`} />
                    </Text>
                  </View>
                )}
                {stormDoorCost > 0 && stormDoorOption && (
                  <View style={[styles.priceNote, { marginTop: 8 }]}>
                    <Text style={styles.priceNoteText}>
                      Storm doors:{" "}
                      <Money text={`$${stormDoorOption.unit_price.toLocaleString()}`} />{" "}
                      × {doorCharges.storms} ={" "}
                      <Money text={`$${stormDoorCost.toLocaleString()}`} />
                    </Text>
                  </View>
                )}
              </View>
            </View>
          )}
        </>
      )}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

/**
 * Per-wall rail selector. Rails are chosen per WALL (never per unit), so a
 * chairrail or handrail can run on the front wall only, both sides, etc.
 */
function RailWallPicker({
  walls,
  selected,
  onToggle,
}: {
  walls: { id: string }[];
  selected: string[];
  onToggle: (wallId: string, on: boolean) => void;
}) {
  return (
    <View style={styles.railWallRow}>
      <Text style={styles.dimLabel}>On walls</Text>
      <View style={styles.railWallChips}>
        {walls.map((w) => {
          const on = selected.includes(w.id);
          return (
            <Pressable
              key={w.id}
              onPress={() => onToggle(w.id, !on)}
              style={[styles.railChip, on && styles.railChipOn]}
            >
              <Text style={[styles.railChipText, on && styles.railChipTextOn]}>
                Wall {w.id}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  doorKindRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  container: { gap: 12 },
  sectionCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  sectionBlock: {
    padding: 14,
    gap: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
  },
  // Sentence case and one size up (2026-10 redesign): tracked capitals over
  // every block of the wall builder made six section heads read as six labels
  // of equal, low importance.
  sectionLabel: {
    fontSize: FontSize.callout,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  sectionHint: { fontSize: FontSize.caption, color: Colors.text.tertiary },
  // The same section the glass builder draws (WallBuilder's autoChipsBlock).
  sidingBlock: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 6,
    borderTopWidth: 0.5,
    borderTopColor: Colors.border,
  },
  sidingLabel: { fontSize: FontSize.small, fontWeight: "700", color: Colors.primary },

  // Wraps rather than scrolling sideways — a clipped option reads as broken
  // and hides a product line the rep may not know exists.
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm },
  unitWidthsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Space.sm,
    paddingVertical: Space.xs,
  },
  wallTypeChip: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.sm,
    padding: Space.md,
    borderWidth: Hairline.thick,
    borderColor: Colors.border,
    // A PERCENTAGE basis with a pixel floor. The percentage keeps rows even
    // (three across on a tablet or browser, so six product lines make two tidy
    // rows); the floor takes over on a phone, where 31% would be unreadably
    // narrow, and lets a single chip fill the width instead of sitting short.
    flexGrow: 1,
    flexBasis: "31%",
    minWidth: 160,
    gap: 2,
  },
  // Was a one-off #EEF2FF that existed nowhere else; the app's selected fill is
  // the Champion blue wash.
  wallTypeChipSel: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryWash,
  },
  wallTypeChipText: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  wallTypeChipTextSel: { color: Colors.primary },
  wallTypeChipPrice: { fontSize: FontSize.tiny, color: Colors.text.tertiary },


  dimField: { flexGrow: 1, flexBasis: 122, minWidth: 122, gap: 4 },
  dimLabel: {
    fontSize: FontSize.caption,
    fontWeight: "600",
    color: Colors.text.tertiary,
  },
  dimInput: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    padding: 10,
    fontSize: FontSize.label,
    fontWeight: "600",
    color: Colors.text.primary,
    textAlign: "center",
  },
  dimConvert: {
    fontSize: FontSize.tiny,
    color: Colors.text.tertiary,
    textAlign: "center",
    fontStyle: "italic",
  },
  dimSqFt: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.primaryTint,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 18,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  dimSqFtText: {
    fontSize: FontSize.label,
    fontWeight: "700",
    color: Colors.primary,
  },
  dimSqFtLabel: { fontSize: FontSize.tiny, color: Colors.primary },

  legendSwatch: { width: 14, height: 14, borderRadius: 3 },
  legendText: { fontSize: FontSize.caption, color: Colors.text.tertiary },

  unitWidthInput: {
    width: 52,
    textAlign: "center",
    backgroundColor: Colors.background,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 6,
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  // See WallBuilder's copy: a pinned unit's label is the BUTTON that
  // un-pins it, so it wears the same tinted pill.
  unitLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  unitLabelRowLocked: { backgroundColor: Colors.primaryTint },
  unitLabel: { fontSize: FontSize.tiny, color: Colors.text.tertiary },
  unitLabelLocked: { color: Colors.primary, fontWeight: "700" },
  panelCountRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  panelCountStep: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },
  panelCountAuto: {
    fontSize: FontSize.caption,
    color: Colors.primary,
    fontWeight: "600",
    paddingHorizontal: 4,
  },
  panelCountWarn: { fontSize: FontSize.caption, color: Colors.status.failed },
  unitWidthInputLocked: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },

  // Checkbox rows
  checkRow: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
  },
  checkRowTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  checkRowBody: { paddingTop: 10, paddingLeft: 32 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  checkmark: { fontSize: FontSize.body, fontWeight: "700", color: "#fff" },
  checkLabel: {
    fontSize: FontSize.callout,
    fontWeight: "500",
    color: Colors.text.primary,
    flex: 1,
  },

  railWallRow: { marginTop: 10, gap: 6 },
  railWallChips: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  railChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },
  railChipOn: { borderColor: Colors.primary, backgroundColor: Colors.primary },
  railChipText: { fontSize: FontSize.body, color: Colors.text.secondary },
  railChipTextOn: { color: Colors.white, fontWeight: "600" },
  heightInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  heightConvert: {
    fontSize: FontSize.caption,
    color: Colors.text.tertiary,
    fontStyle: "italic",
  },
  heightInput: {
    width: 80,
    backgroundColor: Colors.background,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: "#d4a800",
    padding: 8,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
    textAlign: "center",
  },

  toggleBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: "center",
  },
  toggleBtnActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryWash },
  toggleBtnText: {
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  toggleBtnTextActive: { color: Colors.primary },

  unitsRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  unitsBtn: {
    width: 36,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    // No background of its own — the row is white and a grey button beside a
    // white count reads as two different controls.
    // RNW focuses a Touchable on click and the browser leaves its focus ring
    // sitting on the button after the press. The row is already bordered.
    outlineStyle: "none" as any,
  },
  unitsBtnText: {
    fontSize: FontSize.title,
    fontWeight: "400",
    color: Colors.text.secondary,
  },
  unitsCount: {
    flex: 1,
    textAlign: "center",
    fontSize: FontSize.label,
    fontWeight: "700",
    color: Colors.text.primary,
  },

  priceNote: {
    backgroundColor: Colors.primaryTint,
    borderRadius: Radius.sm,
    padding: 10,
    alignItems: "center",
  },
  priceNoteText: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.primary,
  },
});
