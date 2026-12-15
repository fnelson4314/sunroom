import { selectAll } from "@/utils/selectAll";
import Svg, { Circle, Ellipse } from "react-native-svg";
import Money from "@/components/ui/Money";
import ListGroup from "@/components/ui/ListGroup";
import LineItemRow from "@/components/configure/LineItemRow";
import WallTabs from "@/components/configure/WallTabs";
import FrameWidthBox from "@/components/configure/FrameWidthBox";
import { fillPx, fitCanvasToBox, kingPostPx } from "@/components/configure/wallCanvasMath";
import Collapsible from "@/components/ui/Collapsible";
import FtInInput from "@/components/ui/FtInInput";
import LimitNote, { limitField } from "@/components/ui/LimitNote";
import Icon from "@/components/ui/Icon";
import { IS_DEMO } from "@/constants/Brand";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import type {
  DoorStyle,
  EngineeringFlag,
  GableGlassConfig,
  Option,
  SlideDir,
  SolidMaterial,
  UnitMaterials,
  WallSelection,
} from "@/hooks/useConfigureState";
import {
  DEFAULT_SLIDE_DIR,
  DEFAULT_HANDLE_SIDE,
  hardwareColorFor,
  unitHinged,
  type HandleSide,
  flagFor,
  frameColorsFor,
  frameWidthsOf,
  unitSpaceIn,
  builtUnitWidthsIn,
  GABLE_PANE_MAX,
  gableGlassTypeForWallType,
  gablePaneCount,
  stepGablePaneCount,
  groupWallTypes,
  inToFtLabel,
  operableSideFor,
  unitSlides,
  wallTypeColorLabel,
  BLOCKER_ANCHORS,
  evenUnitsWall,
  swapWallUnits,
  transomAllowed,
} from "@/hooks/useConfigureState";
import { usePhoneCanvasBox } from "@/hooks/useIsPhone";
import React, { useEffect, useRef, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as look from "./canvasLook";
import { GableMullion, RakeFrame } from "./RakeFrame";
import { PolygonClip } from "./PolygonClip";
import { SidingColor, SolidFill, SolidStylePicker } from "./solids";

export type PanelSection =
  | "glass"
  | "glass-op"
  | "transom"
  | "kneewall"
  | "door"
  | "solid"
  | "existing";
export type PanelTypeDef = {
  id: string;
  label: string;
  sections: PanelSection[];
  addOnFeatures: string[];
};

export const PANEL_TYPES: PanelTypeDef[] = [
  {
    id: "fixed_glass",
    label: "Fixed Glass Panel",
    sections: ["glass"],
    addOnFeatures: [],
  },
  {
    id: "fixed_transom",
    label: "Fixed Glass + Transom",
    sections: ["transom", "glass"],
    addOnFeatures: ["transom"],
  },
  {
    id: "fixed_kneewall",
    label: "Fixed Glass + Kneewall",
    sections: ["glass", "kneewall"],
    addOnFeatures: ["kneewall"],
  },
  {
    id: "fixed_tk",
    label: "Fixed Glass + Transom & Kneewall",
    sections: ["transom", "glass", "kneewall"],
    addOnFeatures: ["transom", "kneewall"],
  },
  {
    id: "oper_kneewall",
    label: "Operational Window + Kneewall",
    sections: ["glass-op", "kneewall"],
    addOnFeatures: ["kneewall"],
  },
  {
    id: "oper_tk",
    label: "Operational Window + T & K",
    sections: ["transom", "glass-op", "kneewall"],
    addOnFeatures: ["transom", "kneewall"],
  },
  {
    id: "door",
    label: "Door",
    sections: ["door"],
    addOnFeatures: ["door_single"],
  },
  {
    id: "door_t",
    label: "Door + Transom",
    sections: ["transom", "door"],
    addOnFeatures: ["door_single", "transom"],
  },
  // Something already standing in the wall line -- a stone column, a chimney
  // -- that the room is built AROUND. Nothing is built or billed in its bay.
  // Offered only under an existing roof once the rep has traced a KEEP object
  // on the camera screen, because that trace is what puts it in the picture.
  {
    id: "existing",
    label: "Existing (keep)",
    sections: ["existing"],
    addOnFeatures: [],
  },
];

export const FEATURE_OPTION_KEYWORDS: Record<string, string> = {
  transom: "Transom Glass",
  kneewall: "Kneewall Glass",
  solid: "Solid Wing Panel",
  // The demo catalog renames Cambridge to Premium (services/api.ts demoName).
  door_single: IS_DEMO ? "Premium Door Single" : "Cambridge Door Single",
  door_double: IS_DEMO ? "Premium Double Door" : "Cambridge Double Door",
};

const VISUALLY_HANDLED_KEYWORDS = [
  "Screen Wall",
  "Convertible Screen",
  "Single Pane",
  "G1 Insulated",
  "All-Season Vinyl",
  "Solid Wing Panel",
  "Transom Glass",
  "Kneewall Glass",
  "Gable or Wing Glass",
  "Cambridge Door",
  // The FRENCH door's own line: picking a French door prices it
  // (syncDoorStyleAddOns), so it is never a box the rep ticks (user,
  // 2026-10-26). "Cambridge Door" above does not match "Cambridge Double Door".
  "Cambridge Double Door",
  // Demo-catalog twins of "G1 Insulated" and the two Cambridge doors (demoName).
  ...(IS_DEMO ? ["Insulated", "Premium Door", "Premium Double Door"] : []),
  "Storm Door",
  // Auto-calculated for under-existing rooms from the wall dimensions
  // (getUnderbuildCharge in useConfigureState) — never hand-entered.
  "Underbuild Wall Up Charge",
  // Auto-calculated from the vinyl/hardieboard solid sections (sidingSqFt) —
  // never hand-entered, or it double-charges what the config already implies.
  "Bead Board",
  // Screen-room only, and a screen room derives both from its own settings
  // (handrail selection, door count). Never a box on a glass wall (user,
  // 2026-10-26).
  "Screen Room Aluminum Handrails",
  "Additional Screen Door",
];

/** A wall add-on the rep ticks under "additional options" (not one the app
 *  adds itself). The SAME test picks that list and the Manually added pills,
 *  so a ticked option can never be shown as auto-added (user, 2026-10-26). */
export function isManualWallAddOn(o: { category: string; name: string }): boolean {
  if (o.category !== "wall_type") return false;
  return !VISUALLY_HANDLED_KEYWORDS.some((kw) => o.name.toLowerCase().includes(kw.toLowerCase()));
}

/**
 * An entry door's deadbolt over its oval knob, as ONE vector drawing (user,
 * 2026-10-26). As two separately rounded boxes, the browser snapped each box's
 * edges to device pixels on its own: at a zoomed-out drawing (~0.67) the same
 * 9px knob came out 6px on one French leaf and 7px on the other, and drifted
 * off the deadbolt's centre. Inside one SVG nothing is snapped, so every copy
 * is the same shape and the two share an exact centre line.
 */
const KNOB_W = 11; // the hardware column's width (hwW)
function DoorKnobSet({ color }: { color: string }) {
  return (
    <Svg width={KNOB_W} height={23} viewBox="0 0 11 23">
      <Circle cx={5.5} cy={3.5} r={3.5} fill={color} />
      <Ellipse cx={5.5} cy={17} rx={4.5} ry={6} fill={color} />
    </Svg>
  );
}

const FRAME_COLOR = "#2a2a2a";
const DOOR_HEIGHT_FT = 7;
const GLASS_BLUE = "#b8d9f0";
// Every GLAZED unit type (fixed, operable, door, transom, kneewall) draws in the
// SAME light blue — operable and door used to be a darker #6aaed4, which read as
// a different material rather than a different unit type (user 2026-08-15).
// The unit type is communicated by its frame/sash lines, not by tint. SOLID stays
// its own siding colour: solid vs glass is a MATERIAL difference, not a unit type.
const OPER_BLUE = GLASS_BLUE;
const DOOR_BLUE = GLASS_BLUE;
// Warm white: most rooms' solid panels and siding are white, not tan (user).
const SOLID_COLOR = look.SOLID;
/** The transparent border round every unit, through which the frame shows. */
const UNIT_BORDER = 3;
/** How long a unit is held before it can be dragged to swap (WallCanvas). */
const HOLD_MS = 350;
/** The frame between the canvas edge and the units. */
const CANVAS_PADDING = 12;
// Stone grey, so a kept column reads as "not ours" beside the blue glass.
const EXISTING_COLOR = "#9a958c";

const SECTION_BG: Record<PanelSection, string> = {
  glass: GLASS_BLUE,
  "glass-op": OPER_BLUE,
  transom: GLASS_BLUE,
  kneewall: GLASS_BLUE,
  door: DOOR_BLUE,
  solid: SOLID_COLOR,
  existing: EXISTING_COLOR,
};
export const DIVIDER_WIDTH: Record<string, number> = {
  "2_inch": 4,
  "4_inch": 7,
  "6_inch": 11,
};
const DOOR_STYLES_WITH_SPLIT: DoorStyle[] = ["sliding", "french"];
/**
 * A HINGED door's hardware, so it stops reading as a fixed pane (user,
 * 2026-09-21: "an entry and storm door just look like a fixed pane rn tbh").
 *
 * An entry or storm door draws no split -- it is one leaf -- so with the same
 * glass tint as every other glazed unit it was pixel for pixel a fixed pane.
 * Picking "Entry Door" in the unit editor changed nothing on the wall, which
 * is the worst kind of control: one that answers a question and then shows
 * you the same picture.
 *
 * THE RECIPE IS THE SCREEN BUILDER'S, not a new one. ScreenRoomBuilder has
 * drawn its door as rails + stiles + a handle at 42% height since it was
 * written; a glass door that invented its own language would make the two
 * builders disagree about what a door looks like. Only the handle COLOUR
 * differs, and it has to: #999 reads on that builder's dark grey mesh and
 * nearly vanishes on this one's light blue glass.
 *
 * SLIDING IS LEFT ALONE. It already splits into two panes and carries the
 * slide arrow over them, so it does not read as a pane -- and a pull at the
 * meeting stile would sit under that arrow.
 */
const DOOR_HANDLE_COLOR = "#46505c";
/** Height of the little arrow on a sliding unit, in px. */
const SLIDE_PILL_H = 22;
const DOOR_STYLE_LABELS: Record<DoorStyle, string> = {
  sliding: "Sliding",
  entry: "Entry Door",
  storm: "Storm Door",
  french: "French Door",
};

// Which gable/wing glass option the base wall type implies. Derived from the
// SAME test the priced state uses (gableGlassTypeForWallType) so this price note
// can never disagree with what actually gets charged.
function getGlassOptionName(n?: string): string {
  return gableGlassTypeForWallType(n) === "g1"
    ? "Gable or Wing Glass Comfort G1"
    : "Gable or Wing Glass Uninsulated Single Pane";
}

const SECTION_FLEX: Record<PanelSection, number> = {
  glass: 1,
  "glass-op": 1,
  transom: 0.22,
  kneewall: 0.2,
  door: 1,
  solid: 1,
  existing: 1,
};
function getSectionFlexes(sections: PanelSection[]): number[] {
  const raw = sections.map((s) => SECTION_FLEX[s]);
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((v) => v / sum);
}
function ceilFt(inches: string): number {
  const n = parseFloat(inches);
  if (!n || n <= 0) return 0;
  return Math.ceil(n / 12);
}

// gableDividerXs — x-positions of the gable/wing pane mullions. Panes == units →
// the actual unit divider Xs (1:1 aligned, handles uneven unit widths); panes !=
// units → EVEN symmetric spacing across the unit span (i/count). Even spacing is
// always symmetric; a strict unit-line subset can't be. 1 pane → none. MUST match
// gablePaneDividers in scene.html (3D renderer) so preview == composite.
function gableDividerXs(
  unitDivs: number[],
  count: number,
  spanStart: number,
  spanWidth: number,
): number[] {
  const k = count - 1;
  if (k <= 0) return [];
  if (k === unitDivs.length) return unitDivs; // panes == units → aligned
  return Array.from({ length: k }, (_, i) =>
    Math.round(spanStart + (spanWidth * (i + 1)) / count),
  );
}

/** The units stepper's buttons are 34 wide; this makes each a 44pt target. */
const UNITS_HIT_SLOP = { top: 2, bottom: 2, left: 5, right: 5 };

/** The gable/wing box's height, shared by the shape and the wall under it so
 *  the glass gradient can run from the peak to the floor as one surface. */
function gableHeightsPx(
  wallHeightFt: string,
  mountHeightFt: string,
  transomHeightIn: string,
  wallHasTransom: boolean,
  canvasInnerHeight: number,
) {
  const wallH = parseFloat(wallHeightFt) || 0;
  const mountH = parseFloat(mountHeightFt) || 0;
  const transomH = (parseFloat(transomHeightIn) || 0) / 12;
  const excessFt = Math.max(0, wallH - DOOR_HEIGHT_FT);
  const transomAbsorbs = wallHasTransom && transomH > 0 && excessFt > 0;
  const effectiveExcess = transomAbsorbs ? 0 : excessFt;
  const pxPerFt =
    wallH > 0 ? canvasInnerHeight / wallH : canvasInnerHeight / DOOR_HEIGHT_FT;
  const riseFromMount = mountH > wallH ? mountH - wallH : 0;
  const riseFt = riseFromMount > 0 ? riseFromMount : 2.5;
  const triangleHeightPx = Math.round(riseFt * pxPerFt);
  const flatSectionPx = Math.round(effectiveExcess * pxPerFt);
  return { pxPerFt, triangleHeightPx, flatSectionPx, shapeHeight: triangleHeightPx + flatSectionPx };
}

function GableGlassShape({
  wallId,
  roofStyle,
  wallHeightFt,
  mountHeightFt,
  transomHeightIn,
  wallHasTransom,
  config,
  innerWidth,
  frameWidth,
  frameColor,
  canvasInnerHeight,
  dividerXPositions,
  dividerExtraPx = [],
  endExtraPx = [0, 0],
  kingDivIdx = -1,
  glassTotalPx,
}: {
  wallId: "A" | "B" | "C";
  roofStyle: string | null;
  wallHeightFt: string;
  mountHeightFt: string;
  transomHeightIn: string;
  wallHasTransom: boolean;
  config: GableGlassConfig;
  innerWidth: number;
  frameWidth: number;
  frameColor: string;
  canvasInnerHeight: number;
  dividerXPositions?: number[];
  /** A TYPED frame's extra width at each divider, so the mullion above a
   *  widened post is widened with it. Only when the panes sit on the units. */
  dividerExtraPx?: number[];
  /** The typed END frames, left and right: the gable's sides widen with them. */
  endExtraPx?: [number, number];
  kingDivIdx?: number;
  /** Peak to floor: the span of the wall's one glass gradient. */
  glassTotalPx?: number;
}) {
  const { pxPerFt, triangleHeightPx, flatSectionPx, shapeHeight } = gableHeightsPx(
    wallHeightFt, mountHeightFt, transomHeightIn, wallHasTransom, canvasInnerHeight,
  );
  const E =
    shapeHeight > 0 ? ((triangleHeightPx / shapeHeight) * 100).toFixed(1) : "0";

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
    // The wall's visible perimeter frame (canvas padding + the unit
    // border), plus the 1px edge line.
    member: CANVAS_PADDING + UNIT_BORDER + 1,
    color: frameColor,
    edge: look.EDGE,
    overhang: 0,
    ends: endExtraPx,
  };
  rake.overhang = look.eaveOverhang(pxPerFt, rake.member);
  // Room above for the roof member, which sits ON the slope (RakeFrame).
  const eaveTop = look.eaveBands(px, rake.width, rake.height, rake.member, rake.overhang).top;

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
        {/* Background — must come BEFORE dividers so dividers render on top */}
        {isSolid ? (
          <SolidFill
            width={innerWidth}
            height={shapeHeight}
            material={config.solidStyle ?? "panel"}
            // The whole shape, flat base included: the rise alone stretched
            // the boards whenever the shape has a flat section.
            areaHeightIn={String(Math.round((shapeHeight / pxPerFt) * 12))}
            baseColor={SOLID_COLOR}
          />
        ) : (
          <View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              ...look.glassSlice(0, shapeHeight / (glassTotalPx || shapeHeight)),
            }}
          />
        )}
        {/* Gable pane dividers sit DIRECTLY ABOVE the wall's unit dividers, so each
            lines up with the frame beneath it (user request). One per wall divider;
            the one nearest centre is the KING, the rest DECOR pane dividers. Mirrors
            buildGable in scene.html — keep the two in sync. */}
        {/* The rake's edge line goes UNDER the mullions (see RakeFrame). */}
        <RakeFrame {...rake} layer="edge" />
        {/* Solid or glass, gable or wing, the panes SHOW (user, 2026-10-19
            for wings, 2026-10-20 for gables: the pane count did nothing on a
            solid gable). scene.html's buildGable and buildWing match. */}
        {(() => {
          // The SAME visible width as the divider under it: a wall divider
          // shows its own width plus each unit's 3px border on either side
          // (UNIT_BORDER), and the mullion carries the glass's 1px edge
          // line on both faces. Drawn at the bare divider width, every gable
          // mullion read thinner than the post it continues (user).
          const pad = 2 * UNIT_BORDER + 2;
          const KING = kingPostPx(frameWidth).width + pad;
          const DECOR = frameWidth + pad;
          const divs = dividerXPositions ?? [];
          const mullions: { x: number; w: number }[] = divs.map((x, i) => ({
            x,
            w: (i === kingDivIdx ? KING : DECOR) + (dividerExtraPx[i] ?? 0),
          }));
          return mullions.map((m, i) => (
            // Whole pixels: a centre rounded first and then shifted by half
            // an odd width put both edges on .5 and drew the mullion blurred
            // and fatter than the divider below it.
            <GableMullion
              key={i}
              left={Math.round(m.x - m.w / 2)}
              width={m.w}
              color={frameColor}
              edge={look.EDGE}
            />
          ));
        })()}
      </PolygonClip>
      <RakeFrame {...rake} />
    </View>
  );
}

function PanelUnit({
  panelTypeId,
  materials,
  isSelected,
  splitTransom,
  splitKneewall,
  doorStyle,
  frameWidth,
  frameColor,
  wallHeightFt,
  transomHeightIn,
  kneewallHeightIn,
  canvasInnerHeight,
  unitWidthPx,
  transomSolidStyle = "panel",
  kneewallSolidStyle = "panel",
  onPress,
  slideDir,
  onToggleSlide,
  handleSide,
  onToggleHandle,
  glassSpan,
  onLongPress,
  extraStyle,
}: {
  panelTypeId: string;
  materials: UnitMaterials;
  isSelected: boolean;
  splitTransom: boolean;
  splitKneewall: boolean;
  doorStyle: DoorStyle;
  frameWidth: number;
  frameColor: string;
  wallHeightFt: string;
  transomHeightIn: string;
  kneewallHeightIn: string;
  canvasInnerHeight: number;
  unitWidthPx?: number;
  transomSolidStyle?: SolidMaterial;
  kneewallSolidStyle?: SolidMaterial;
  onPress: () => void;
  /** Set only on a unit that actually slides; absent hides the control. */
  slideDir?: SlideDir;
  onToggleSlide?: () => void;
  /** Set only on a hinged door (unitHinged): which side its hardware is on. */
  handleSide?: HandleSide;
  onToggleHandle?: () => void;
  /** Where this unit sits in the wall's one glass gradient: px of gable above
   *  it, and the peak-to-floor total. */
  glassSpan?: { offset: number; total: number };
  /** Hold to pick the unit up (drag-to-swap, WallCanvas). */
  onLongPress?: (e: any) => void;
  /** The drag preview's translucency. */
  extraStyle?: object;
}) {
  const def = PANEL_TYPES.find((p) => p.id === panelTypeId) ?? PANEL_TYPES[0];
  if (panelTypeId === "existing") {
    return (
      <TouchableOpacity
        style={[
          styles.unit,
          isSelected && styles.unitSelected,
          unitWidthPx !== undefined ? { flex: undefined, width: unitWidthPx } : {},
          look.existing,
          { alignItems: "center", justifyContent: "center" },
          extraStyle,
        ]}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={HOLD_MS}
        activeOpacity={0.75}
      >
        <Text style={styles.existingLabel} numberOfLines={1}>
          Existing
        </Text>
      </TouchableOpacity>
    );
  }
  const unitHasTransom = def.sections.includes("transom");
  const unitHasKneewall = def.sections.includes("kneewall");
  const isOperational = panelTypeId.startsWith("oper");
  const isDoor = panelTypeId === "door" || panelTypeId === "door_t";
  const wallH = parseFloat(wallHeightFt) || 0;
  const transomH = (parseFloat(transomHeightIn) || 0) / 12;
  const kneewallH = (parseFloat(kneewallHeightIn) || 0) / 12;
  const transomPx =
    wallH > 0 && transomH > 0
      ? Math.round(canvasInnerHeight * (transomH / wallH))
      : Math.round(canvasInnerHeight * SECTION_FLEX.transom);
  const kneewallPx =
    wallH > 0 && kneewallH > 0
      ? Math.round(canvasInnerHeight * (kneewallH / wallH))
      : Math.round(canvasInnerHeight * SECTION_FLEX.kneewall);
  const DIVIDER_H = 5;
  const glassPx =
    canvasInnerHeight -
    (unitHasTransom ? transomPx + DIVIDER_H : 0) -
    (unitHasKneewall ? kneewallPx + DIVIDER_H : 0);
  // A French door's middle is its two leaves' own stiles, drawn below, so it
  // takes no glass divider of its own.
  const showGlassDivider =
    isOperational || (isDoor && doorStyle === "sliding");
  // Which half is the moving one. The pane that does NOT move is dimmed, so
  // the wall reads at a glance as a row of arrows over the panes that travel --
  // the arrow says the direction, the dimming says which pane it applies to.
  const movingSide = slideDir ? operableSideFor(slideDir) : null;
  // Where the glass band sits inside the unit, for the arrow that floats on it.
  const glassTop = unitHasTransom ? transomPx + DIVIDER_H : 0;
  const kneeTop = glassTop + glassPx + DIVIDER_H;
  // This pane's slice of the wall's one gradient (see look.glassSlice).
  const span = glassSpan ?? { offset: 0, total: canvasInnerHeight };
  const g = (top: number, h: number) =>
    look.glassSlice((span.offset + top) / span.total, (span.offset + top + h) / span.total);
  const transomGlass = g(0, transomPx);
  const paneGlass = g(glassTop, glassPx);
  const kneeGlass = g(kneeTop, kneewallPx);
  // Solids take a fixed width, so it has to be the unit's INNER width (inside
  // its transparent border), split around the divider exactly as the flex:1
  // glass halves are. Half the OUTER width put a solid split ~6px right of the
  // window's meeting stile above it.
  const innerW = (unitWidthPx ?? 80) - 2 * UNIT_BORDER;
  const halfInnerW = (innerW - frameWidth) / 2;
  // A hinged door's frame round its glass, AT SCALE (user, 2026-10-20): 6in
  // on an entry door, 4in on a storm door, top, bottom and sides. The canvas
  // is a scale drawing, so px per inch is its height over the wall's.
  const pxPerIn = wallH > 0 ? canvasInnerHeight / (wallH * 12) : 0.75;
  // A French door is two ENTRY doors (user, 2026-10-26): same 6in frame.
  const entryLike = doorStyle === "entry" || doorStyle === "french";
  const leafBorder = Math.max(2, Math.round((entryLike ? 6 : 4) * pxPerIn));
  const hwColor = hardwareColorFor(frameColor);
  const hwSide: HandleSide = handleSide ?? DEFAULT_HANDLE_SIDE;
  // The hardware's width: the knob, or a lever as wide as the stile it sits on.
  const hwW = entryLike ? KNOB_W : Math.max(5, leafBorder - 2);

  return (
    <TouchableOpacity
      style={[
        styles.unit,
        isSelected && styles.unitSelected,
        unitWidthPx !== undefined
          ? { flex: undefined, width: unitWidthPx }
          : {},
        extraStyle,
      ]}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={HOLD_MS}
      activeOpacity={0.75}
    >
      {unitHasTransom && (
        <>
          {splitTransom ? (
            <View
              style={[
                styles.sectionSplit,
                { height: transomPx, flexShrink: 0 },
              ]}
            >
              {materials.transom === "solid" ? (
                <SolidFill
                  width={halfInnerW}
                  height={transomPx}
                  material={transomSolidStyle}
                  areaHeightIn={transomHeightIn || "18"}
                  baseColor={SOLID_COLOR}
                />
              ) : (
                <View
                  style={[styles.sectionHalf, transomGlass]}
                />
              )}
              <View
                style={{ width: frameWidth, backgroundColor: frameColor }}
              />
              {materials.transom === "solid" ? (
                <SolidFill
                  width={halfInnerW}
                  height={transomPx}
                  material={transomSolidStyle}
                  areaHeightIn={transomHeightIn || "18"}
                  baseColor={SOLID_COLOR}
                />
              ) : (
                <View
                  style={[styles.sectionHalf, transomGlass]}
                />
              )}
            </View>
          ) : materials.transom === "solid" ? (
            <SolidFill
              width={innerW}
              height={transomPx}
              material={transomSolidStyle}
              areaHeightIn={transomHeightIn || "18"}
              baseColor={SOLID_COLOR}
            />
          ) : (
            <View
              style={{
                height: transomPx,
                flexShrink: 0,
                ...transomGlass,
              }}
            />
          )}
          <View
            style={[styles.sectionDivider, { backgroundColor: frameColor }]}
          />
        </>
      )}
      {showGlassDivider ? (
        <View style={[styles.sectionSplit, { height: glassPx, flexShrink: 0 }]}>
          <View style={[styles.sectionHalf, paneGlass]}>
            {movingSide === "right" && <View style={styles.fixedPaneDim} />}
          </View>
          <View style={{ width: frameWidth, backgroundColor: frameColor }} />
          <View style={[styles.sectionHalf, paneGlass]}>
            {movingSide === "left" && <View style={styles.fixedPaneDim} />}
          </View>
        </View>
      ) : (
        <View
          style={{ height: glassPx, flexShrink: 0, ...paneGlass }}
        />
      )}
      {isDoor && doorStyle === "french" && (
        // TWO entry doors meeting in the middle (user, 2026-10-26): each leaf
        // has the entry door's 6in frame, and its knob and deadbolt sit on the
        // stile where the two meet. Hinges at the jambs, so there is no side to
        // pick. scene.html builds the same two leaves.
        <View
          pointerEvents="none"
          style={[styles.doorLeafPair, { top: glassTop, height: Math.max(0, glassPx) }]}
        >
          {(["left", "right"] as const).map((leafSide) => (
            <View
              key={leafSide}
              style={[styles.doorLeafHalf, { borderColor: frameColor, borderWidth: leafBorder }]}
            >
              <View
                style={[
                  styles.hingedHardware,
                  {
                    width: hwW,
                    [leafSide === "left" ? "right" : "left"]: -(leafBorder + hwW) / 2,
                  },
                ]}
              >
                <DoorKnobSet color={hwColor} />
              </View>
            </View>
          ))}
        </View>
      )}
      {isDoor && doorStyle !== "sliding" && doorStyle !== "french" && (
        // Over the glass band, never in the flow: the band's height is
        // already solved against the transom and the wall height, and a
        // child in the column would take some of it.
        <View
          pointerEvents="none"
          style={[
            styles.doorLeaf,
            {
              // FLUSH with the opening: an inset left a hairline of glass
              // between the door's frame and the wall's (user, 2026-10-20).
              top: glassTop,
              height: Math.max(0, glassPx),
              borderColor: frameColor,
            },
            { borderWidth: leafBorder },
          ]}
        >
          {
            // ON THE FRAME, centred in the latch-side stile (user,
            // 2026-10-20), in the colour that reads on this frame. Entry: a
            // round knob with a smaller deadbolt above it. Storm: a short
            // sideways lever. A vertical pull is what a sliding door wears.
            <View
              style={[
                styles.hingedHardware,
                {
                  width: hwW,
                  [hwSide === "left" ? "left" : "right"]: -(leafBorder + hwW) / 2,
                },
              ]}
            >
              {doorStyle === "entry" ? (
                <DoorKnobSet color={hwColor} />
              ) : (
                <View style={[styles.doorHandle, { height: 4, width: hwW, backgroundColor: hwColor }]} />
              )}
            </View>
          }
        </View>
      )}
      {handleSide && onToggleHandle && (
        // Which side the hardware is on. The arrow points AT the handle; the
        // hinges are the other side (user, 2026-10-20).
        <TouchableOpacity
          style={[
            styles.slidePill,
            { top: Math.max(2, glassTop + glassPx * 0.25 - SLIDE_PILL_H / 2) },
          ]}
          onPress={onToggleHandle}
          hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityLabel={`Handle on the ${handleSide}. Tap to flip.`}
        >
          <Icon
            name={handleSide === "left" ? "arrow-left" : "arrow-right"}
            size={13}
            color={Colors.white}
          />
        </TouchableOpacity>
      )}
      {slideDir && onToggleSlide && (
        // Its own touch target on top of the unit's. Tapping the unit opens the
        // editor; tapping the arrow flips the direction without leaving the
        // wall, which is the whole point -- a rep setting six of these does not
        // want six trips through a modal. hitSlop keeps it usable on a narrow
        // unit, where the pill itself can be under 30px wide.
        <TouchableOpacity
          style={[
            styles.slidePill,
            { top: Math.max(2, glassTop + glassPx / 2 - SLIDE_PILL_H / 2) },
          ]}
          onPress={onToggleSlide}
          hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityLabel={`Slides ${slideDir}. Tap to flip.`}
        >
          <Icon
            name={slideDir === "left" ? "arrow-left" : "arrow-right"}
            size={13}
            color={Colors.white}
          />
        </TouchableOpacity>
      )}
      {unitHasKneewall && (
        <>
          <View
            style={[styles.sectionDivider, { backgroundColor: frameColor }]}
          />
          {splitKneewall ? (
            <View
              style={[
                styles.sectionSplit,
                { height: kneewallPx, flexShrink: 0 },
              ]}
            >
              {materials.kneewall === "solid" ? (
                <SolidFill
                  width={halfInnerW}
                  height={kneewallPx}
                  material={kneewallSolidStyle}
                  areaHeightIn={kneewallHeightIn || "24"}
                  baseColor={SOLID_COLOR}
                />
              ) : (
                <View
                  style={[styles.sectionHalf, kneeGlass]}
                />
              )}
              <View
                style={{ width: frameWidth, backgroundColor: frameColor }}
              />
              {materials.kneewall === "solid" ? (
                <SolidFill
                  width={halfInnerW}
                  height={kneewallPx}
                  material={kneewallSolidStyle}
                  areaHeightIn={kneewallHeightIn || "24"}
                  baseColor={SOLID_COLOR}
                />
              ) : (
                <View
                  style={[styles.sectionHalf, kneeGlass]}
                />
              )}
            </View>
          ) : materials.kneewall === "solid" ? (
            <SolidFill
              width={innerW}
              height={kneewallPx}
              material={kneewallSolidStyle}
              areaHeightIn={kneewallHeightIn || "24"}
              baseColor={SOLID_COLOR}
            />
          ) : (
            <View
              style={{
                height: kneewallPx,
                flexShrink: 0,
                ...kneeGlass,
              }}
            />
          )}
        </>
      )}
    </TouchableOpacity>
  );
}

/** A KEEP gap on the wall drawing: the stone/column the room is built around,
 *  in the same hatch an Existing unit used. Drawn over the gap's frame pixels,
 *  so it never moves the units (the canvas is a scale drawing). */
function KeepBlock({ style }: { style: object }) {
  return (
    <View
      pointerEvents="none"
      style={[{ position: "absolute", alignItems: "center", justifyContent: "center", overflow: "hidden" }, look.existing, style]}
    >
      <Text style={styles.keepLabel} numberOfLines={1}>
        Keep
      </Text>
    </View>
  );
}

function HeightOverrideBlock({
  hasTransom,
  hasKneewall,
  defaultTransomHeightIn,
  defaultKneewallHeightIn,
  currentUnitTransomHeight,
  currentUnitKneewallHeight,
  onUnitTransomHeightChange,
  onUnitKneewallHeightChange,
}: {
  hasTransom: boolean;
  hasKneewall: boolean;
  defaultTransomHeightIn: string;
  defaultKneewallHeightIn: string;
  currentUnitTransomHeight: string;
  currentUnitKneewallHeight: string;
  onUnitTransomHeightChange: (v: string) => void;
  onUnitKneewallHeightChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const hasOverride = !!currentUnitTransomHeight || !!currentUnitKneewallHeight;
  return (
    <Collapsible
      title="Override heights for this unit"
      hint={
        hasOverride
          ? `Custom heights set, tap to ${open ? "collapse" : "edit"}`
          : `Defaults. Transom: ${defaultTransomHeightIn || "not set"}, kneewall: ${defaultKneewallHeightIn || "not set"}`
      }
      expanded={open}
      onToggle={() => setOpen((o) => !o)}
    >
      <View style={[styles.materialsRow, { padding: 14 }]}>
        {hasTransom && (
          <View style={styles.materialToggle}>
            <Text style={styles.materialToggleLabel}>Transom (in)</Text>
            <Text style={styles.overrideHint}>
              Default: {defaultTransomHeightIn || "not set"}
            </Text>
            <TextInput
              style={styles.overrideInput}
              value={currentUnitTransomHeight}
              onChangeText={onUnitTransomHeightChange}
              keyboardType="decimal-pad"
              placeholder={defaultTransomHeightIn || "e.g. 18"}
              placeholderTextColor={Colors.text.tertiary}
            />
          </View>
        )}
        {hasKneewall && (
          <View style={styles.materialToggle}>
            <Text style={styles.materialToggleLabel}>Kneewall (in)</Text>
            <Text style={styles.overrideHint}>
              Default: {defaultKneewallHeightIn || "not set"}
            </Text>
            <TextInput
              style={styles.overrideInput}
              value={currentUnitKneewallHeight}
              onChangeText={onUnitKneewallHeightChange}
              keyboardType="decimal-pad"
              placeholder={defaultKneewallHeightIn || "e.g. 24"}
              placeholderTextColor={Colors.text.tertiary}
            />
          </View>
        )}
      </View>
    </Collapsible>
  );
}

function PanelPickerModal({
  visible,
  wallId,
  unitIndex,
  unitCount,
  currentPanelTypeId,
  currentMaterials,
  currentDoorStyle,
  currentUnitTransomHeight,
  currentUnitKneewallHeight,
  defaultTransomHeightIn,
  defaultKneewallHeightIn,
  frameWidth,
  wallSystem,
  transomSolidStyle,
  kneewallSolidStyle,
  onSelectType,
  onMaterialChange,
  onSolidStyleChange,
  onDoorStyleChange,
  onUnitTransomHeightChange,
  onUnitKneewallHeightChange,
  onClose,
  allowExisting = false,
  transomOk = true,
}: {
  allowExisting?: boolean;
  /** False on a wall of 7 ft or less: no transom unit is offered there. */
  transomOk?: boolean;
  visible: boolean;
  wallId: string;
  unitIndex: number;
  unitCount: number;
  currentPanelTypeId: string;
  currentMaterials: UnitMaterials;
  currentDoorStyle: DoorStyle;
  currentUnitTransomHeight: string;
  currentUnitKneewallHeight: string;
  defaultTransomHeightIn: string;
  defaultKneewallHeightIn: string;
  frameWidth: number;
  wallSystem: "2_inch" | "4_inch" | "6_inch" | null;
  transomSolidStyle: SolidMaterial;
  kneewallSolidStyle: SolidMaterial;
  onSelectType: (id: string) => void;
  onMaterialChange: (f: "transom" | "kneewall", m: "glass" | "solid") => void;
  onSolidStyleChange: (f: "transom" | "kneewall", m: SolidMaterial) => void;
  onDoorStyleChange: (s: DoorStyle) => void;
  onUnitTransomHeightChange: (v: string) => void;
  onUnitKneewallHeightChange: (v: string) => void;
  onClose: () => void;
}) {
  const currentDef =
    PANEL_TYPES.find((p) => p.id === currentPanelTypeId) ?? PANEL_TYPES[0];
  const hasTransom = currentDef.sections.includes("transom");
  const hasKneewall = currentDef.sections.includes("kneewall");
  const isDoorType =
    currentPanelTypeId === "door" || currentPanelTypeId === "door_t";
  const availableDoorStyles: DoorStyle[] =
    wallSystem === "6_inch"
      ? ["sliding", "entry", "storm", "french"]
      : ["sliding", "entry", "storm"];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.sheetHeader}>
          <View>
            <Text style={styles.sheetTitle}>
              Wall {wallId}, unit {unitIndex + 1} of {unitCount}
            </Text>
            <Text style={styles.sheetSub}>Select panel type and materials</Text>
          </View>
          <TouchableOpacity style={styles.doneBtn} onPress={onClose}>
            <Text style={styles.doneBtnText}>Done</Text>
          </TouchableOpacity>
        </View>
        <ScrollView
          contentContainerStyle={styles.sheetBody}
          showsVerticalScrollIndicator={false}
        >
          {(hasTransom || hasKneewall) && (
            <View style={styles.materialsBlock}>
              <Text style={styles.materialsTitle}>Section Materials</Text>
              <Text style={styles.materialsSub}>
                Glass adds cost at full wall sq ft
              </Text>
              <View style={styles.materialsRow}>
                {hasTransom && (
                  <View style={styles.materialToggle}>
                    <Text style={styles.materialToggleLabel}>Transom</Text>
                    <View style={styles.toggleRow}>
                      {(["glass", "solid"] as const).map((mat) => (
                        <TouchableOpacity
                          key={mat}
                          style={[
                            styles.toggleBtn,
                            currentMaterials.transom === mat &&
                              styles.toggleBtnActive,
                          ]}
                          onPress={() => onMaterialChange("transom", mat)}
                        >
                          <Text
                            style={[
                              styles.toggleBtnText,
                              currentMaterials.transom === mat &&
                                styles.toggleBtnTextActive,
                            ]}
                          >
                            {mat.charAt(0).toUpperCase() + mat.slice(1)}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}
                {hasKneewall && (
                  <View style={styles.materialToggle}>
                    <Text style={styles.materialToggleLabel}>Kneewall</Text>
                    <View style={styles.toggleRow}>
                      {(["glass", "solid"] as const).map((mat) => (
                        <TouchableOpacity
                          key={mat}
                          style={[
                            styles.toggleBtn,
                            currentMaterials.kneewall === mat &&
                              styles.toggleBtnActive,
                          ]}
                          onPress={() => onMaterialChange("kneewall", mat)}
                        >
                          <Text
                            style={[
                              styles.toggleBtnText,
                              currentMaterials.kneewall === mat &&
                                styles.toggleBtnTextActive,
                            ]}
                          >
                            {mat.charAt(0).toUpperCase() + mat.slice(1)}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}
              </View>
            </View>
          )}
          {hasTransom && currentMaterials.transom === "solid" && (
            <View style={styles.heightOverrideBlock}>
              <Text style={styles.materialsTitle}>Transom Solid Material</Text>
              <Text style={styles.materialsSub}>
                Panel / vinyl / hardieboard, shared by every solid transom
              </Text>
              <SolidStylePicker
                value={transomSolidStyle}
                onChange={(m) => onSolidStyleChange("transom", m)}
              />
            </View>
          )}
          {hasKneewall && currentMaterials.kneewall === "solid" && (
            <View style={styles.heightOverrideBlock}>
              <Text style={styles.materialsTitle}>Kneewall Solid Material</Text>
              <Text style={styles.materialsSub}>
                Panel / vinyl / hardieboard, shared by every solid kneewall
              </Text>
              <SolidStylePicker
                value={kneewallSolidStyle}
                onChange={(m) => onSolidStyleChange("kneewall", m)}
              />
            </View>
          )}
          {(hasTransom || hasKneewall) && (
            <HeightOverrideBlock
              hasTransom={hasTransom}
              hasKneewall={hasKneewall}
              defaultTransomHeightIn={defaultTransomHeightIn}
              defaultKneewallHeightIn={defaultKneewallHeightIn}
              currentUnitTransomHeight={currentUnitTransomHeight}
              currentUnitKneewallHeight={currentUnitKneewallHeight}
              onUnitTransomHeightChange={onUnitTransomHeightChange}
              onUnitKneewallHeightChange={onUnitKneewallHeightChange}
            />
          )}
          {isDoorType && (
            <View style={styles.doorStyleBlock}>
              <Text style={styles.materialsTitle}>Door Style</Text>
              <Text style={styles.materialsSub}>
                Sliding and French doors have a center split
              </Text>
              <View style={styles.doorStyleRow}>
                {availableDoorStyles.map((style) => (
                  <TouchableOpacity
                    key={style}
                    style={[
                      styles.doorStyleBtn,
                      currentDoorStyle === style && styles.doorStyleBtnActive,
                    ]}
                    onPress={() => onDoorStyleChange(style)}
                  >
                    <Text
                      style={[
                        styles.doorStyleBtnText,
                        currentDoorStyle === style &&
                          styles.doorStyleBtnTextActive,
                      ]}
                    >
                      {DOOR_STYLE_LABELS[style]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
          <Text style={styles.gridTitle}>Panel Type</Text>
          {!transomOk && (
            <Text style={styles.sectionHint}>
              No transom on a 7 ft wall.
            </Text>
          )}
          <View style={styles.modalGrid}>
            {PANEL_TYPES.filter(
              // A unit already set to Existing keeps its option, so the rep
              // can always see and change what it is.
              (pt) =>
                (pt.id !== "existing" ||
                  allowExisting ||
                  currentPanelTypeId === "existing") &&
                // 7 ft rooms have no transom (NO_TRANSOM_MAX_IN).
                (transomOk || !pt.sections.includes("transom")),
            ).map((pt) => {
              const isSelected = pt.id === currentPanelTypeId;
              const flexes = getSectionFlexes(pt.sections);
              const isOper = pt.id.startsWith("oper");
              const isPtDoor = pt.id === "door" || pt.id === "door_t";
              return (
                <TouchableOpacity
                  key={pt.id}
                  style={[
                    styles.modalOption,
                    isSelected && styles.modalOptionSelected,
                  ]}
                  onPress={() => onSelectType(pt.id)}
                  activeOpacity={0.7}
                >
                  <View style={styles.modalPreview}>
                    {pt.sections.map((sec, si) => {
                      const showSplit =
                        (sec === "glass-op" && isOper) ||
                        (sec === "door" &&
                          isPtDoor &&
                          DOOR_STYLES_WITH_SPLIT.includes(
                            isSelected ? currentDoorStyle : "sliding",
                          ));
                      const pMat =
                        sec === "transom"
                          ? currentMaterials.transom
                          : sec === "kneewall"
                            ? currentMaterials.kneewall
                            : "glass";
                      const pBg =
                        (sec === "transom" || sec === "kneewall") &&
                        pMat === "solid"
                          ? SOLID_COLOR
                          : SECTION_BG[sec];
                      return (
                        <React.Fragment key={`${sec}-${si}`}>
                          {si > 0 && <View style={styles.previewDivider} />}
                          {showSplit ? (
                            <View
                              style={[
                                styles.sectionSplit,
                                { flex: flexes[si] },
                              ]}
                            >
                              <View
                                style={[
                                  styles.sectionHalf,
                                  { backgroundColor: pBg },
                                ]}
                              />
                              <View
                                style={{
                                  width: 2,
                                  backgroundColor: FRAME_COLOR,
                                }}
                              />
                              <View
                                style={[
                                  styles.sectionHalf,
                                  { backgroundColor: pBg },
                                ]}
                              />
                            </View>
                          ) : (
                            <View
                              style={[
                                styles.previewSection,
                                { backgroundColor: pBg, flex: flexes[si] },
                              ]}
                            />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </View>
                  <Text
                    style={[
                      styles.modalOptionLabel,
                      isSelected && styles.modalOptionLabelSel,
                    ]}
                    numberOfLines={3}
                  >
                    {pt.label}
                  </Text>
                  {isSelected && (
                    <View style={styles.checkBadge}>
                      <Icon name="check" size={12} color={Colors.white} />
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function WallAddOnsSection({
  wallId,
  allOptions,
  wallAddOns,
  getDims,
  onToggle,
  onQuantityChange,
  onDimsChange,
}: {
  wallId: string;
  allOptions: Option[];
  wallAddOns: Record<string, string>;
  // Raw sq_ft / lin_ft sub-inputs, persisted in configure state. Local state
  // here lost them on every step change - see LineItemRow.
  getDims: (optId: string) => string[];
  onToggle: (id: string) => void;
  onQuantityChange: (id: string, qty: string) => void;
  onDimsChange: (id: string, dims: string[], qty: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const addOnOptions = allOptions.filter(isManualWallAddOn);
  if (addOnOptions.length === 0) return null;
  const activeCount = addOnOptions.filter(
    (o) => wallAddOns[o.id] !== undefined,
  ).length;
  return (
    <Collapsible
      title={`Wall ${wallId} additional options`}
      hint={
        activeCount > 0
          ? `${activeCount} selected`
          : "Doors, handrails, underbuilds, etc."
      }
      expanded={expanded}
      onToggle={() => setExpanded((e) => !e)}
    >
      <ListGroup style={{ margin: 14 }}>
        {addOnOptions.map((opt) => {
          const isChecked = wallAddOns[opt.id] !== undefined;
          // "each"-priced add-ons (a door, a handrail) default to qty 1 the
          // moment they're checked, so the user isn't forced to also type "1";
          // sq_ft/lin_ft items stay blank since they're computed from dims.
          const isEach = opt.unit_type !== "sq_ft" && opt.unit_type !== "lin_ft";
          return (
            <LineItemRow
              key={opt.id}
              name={opt.name}
              unitPrice={opt.unit_price}
              unitType={opt.unit_type}
              isChecked={isChecked}
              quantity={wallAddOns[opt.id] || ""}
              onToggle={() => {
                onToggle(opt.id);
                if (!isChecked && isEach) onQuantityChange(opt.id, "1");
              }}
              dims={getDims(opt.id)}
              onQuantityChange={(q) => onQuantityChange(opt.id, q)}
              onDimsChange={(dims, qty) => onDimsChange(opt.id, dims, qty)}
            />
          );
        })}
      </ListGroup>
    </Collapsible>
  );
}

/**
 * WHICH SHAPE THE CANVAS SHOULD DRAW ABOVE THE WALL.
 *
 * Under-existing reuses the gable/wing config of the EXISTING roof's shape
 * (gable -> wall B's gable area, studio -> A/C wings) so the rep can pick
 * screen/glass/solid and see it. Walls-only suppresses that area by passing
 * a shape the builders ignore. It lived in Step5Walls until the contract
 * needed the same answer; a second copy would draw a different roof on the
 * paper than on the screen.
 */
export function canvasRoofStyle(
  roofStyle: string | null,
  includeGableWings: boolean,
  underExistingShape: string | null | undefined,
): string | null {
  if (roofStyle !== "under_existing") return roofStyle;
  return includeGableWings ? (underExistingShape ?? "gable") : "under_existing";
}

/**
 * ONE WALL, DRAWN TO SCALE — the configurator's own canvas, on its own.
 *
 * It lived inside WallBuilder's body until 2026-09-21, when the CONTRACT
 * needed the same picture: Champion's worksheet has a big empty box for the
 * rep to sketch the room in, and the app already knows every fact that
 * sketch contains (user, 2026-09-21: "grab the wall config 2d visualizer ...
 * and literally just put them on that box").
 *
 * IT IS MOVED, NOT COPIED, and that is the whole point of the extraction. A
 * second drawing of the same wall is the drift this codebase records over and
 * over — the stored gable pane count, the two kneewall readers in the prompt,
 * the three roof-billing guards that disagreed. There is ONE canvas; the
 * configurator and the contract are two callers of it.
 *
 * PURELY PRESENTATIONAL. Selection and the two tap callbacks are optional, so
 * the contract renders the identical picture with nothing to press.
 */
/** One wall, drawn to scale. `sidingHex` (the matched house siding, being
 *  tested) colours its vinyl/hardieboard sections. */
export function WallCanvas({
  sidingHex = null,
  ...props
}: React.ComponentProps<typeof WallCanvasBody> & { sidingHex?: string | null }) {
  return (
    <SidingColor.Provider value={sidingHex}>
      <WallCanvasBody {...props} />
    </SidingColor.Provider>
  );
}

function WallCanvasBody({
  wall: wallIn,
  frameWidth,
  frameColor,
  roofStyle,
  mountHeight,
  defaultTransomHeightIn,
  defaultKneewallHeightIn,
  transomSolidStyle,
  kneewallSolidStyle,
  wingSolidStyle,
  maxWidth = 680,
  maxHeight = 480,
  minWidth = 220,
  selectedUnit = null,
  onUnitPress,
  onToggleSlide,
  onToggleHandle,
  onSwapUnits,
}: {
  wall: WallSelection;
  frameWidth: number;
  frameColor: string;
  roofStyle: string | null;
  /** INCHES, like every other measurement in this app. */
  mountHeight: string;
  defaultTransomHeightIn: string;
  defaultKneewallHeightIn: string;
  transomSolidStyle: SolidMaterial;
  kneewallSolidStyle: SolidMaterial;
  wingSolidStyle: SolidMaterial;
  maxWidth?: number;
  maxHeight?: number;
  minWidth?: number;
  selectedUnit?: number | null;
  onUnitPress?: (i: number) => void;
  onToggleSlide?: (i: number) => void;
  /** Flip a hinged door's hardware side. */
  onToggleHandle?: (i: number) => void;
  /** Turns on hold-and-drag to swap two units. Web only; absent = no drag
   *  (the contract's worksheet draws this canvas too). */
  onSwapUnits?: (a: number, b: number) => void;
}) {
  // DRAG TO SWAP. Hold a unit (HOLD_MS; the hold cancels if the finger moves
  // first, so a page scroll never picks one up), then drag. The empty slot
  // shows where it came from; over another unit the canvas draws the SWAPPED
  // wall with both units translucent, so the rep sees the result before
  // letting go. Released anywhere else, nothing changes.
  const [drag, setDrag] = useState<{ from: number; over: number | null; x: number; y: number } | null>(null);
  const dragRef = useRef<{ from: number; over: number | null; grabDX: number; slots: { l: number; r: number }[]; touchTarget: EventTarget | null } | null>(null);
  const canvasRef = useRef<any>(null);
  const wrapRef = useRef<any>(null);
  const slotsRef = useRef<{ l: number; r: number }[]>([]);
  const onSwapRef = useRef(onSwapUnits);
  onSwapRef.current = onSwapUnits;
  const wall = drag && drag.over !== null ? swapWallUnits(wallIn, drag.from, drag.over) : wallIn;
  const dragging = !!drag;
  useEffect(() => {
    if (!dragging || typeof document === "undefined") return;
    const finish = (commit: boolean) => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (commit && d && d.over !== null) onSwapRef.current?.(d.from, d.over);
    };
    const moveTo = (cx: number, cy: number) => {
      const d = dragRef.current;
      const c = canvasRef.current?.getBoundingClientRect?.();
      const w = wrapRef.current?.getBoundingClientRect?.();
      if (!d || !c || !w) return;
      const x = cx - c.left;
      const near = cy > c.top - 40 && cy < c.bottom + 40 && x > -20 && x < c.width + 20;
      // Bounds at the divider midpoints, so the gap between two units is
      // never a dead zone. Measured on the layout BEFORE the drag, so the
      // swapped preview (whose widths can differ) cannot make it flicker.
      let over: number | null = null;
      if (near) {
        over = d.slots.findIndex((sl, i) => {
          const lo = i === 0 ? -Infinity : (d.slots[i - 1].r + sl.l) / 2;
          const hi = i === d.slots.length - 1 ? Infinity : (sl.r + d.slots[i + 1].l) / 2;
          return x >= lo && x < hi;
        });
        if (over === d.from || over < 0) over = null;
      }
      d.over = over;
      setDrag({ from: d.from, over, x: cx - w.left - d.grabDX, y: c.top - w.top });
    };
    const onMouseMove = (e: MouseEvent) => moveTo(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      // Non-passive, so the page does not scroll under the drag.
      e.preventDefault();
      const t = e.touches[0];
      if (t) moveTo(t.clientX, t.clientY);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish(false);
    };
    // A touch keeps firing at the element the finger LANDED on, and the drag
    // unmounts that element (it becomes the empty slot, or a different unit
    // in the preview), after which its events never bubble to document. So
    // touch is heard on that element itself (measured: on document the ghost
    // never moved).
    const tt: EventTarget = dragRef.current?.touchTarget ?? document;
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onUp);
    tt.addEventListener("touchmove", onTouchMove as EventListener, { passive: false });
    tt.addEventListener("touchend", onUp);
    tt.addEventListener("touchcancel", onCancel);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onUp);
      tt.removeEventListener("touchmove", onTouchMove as EventListener);
      tt.removeEventListener("touchend", onUp);
      tt.removeEventListener("touchcancel", onCancel);
      document.removeEventListener("keydown", onKey);
    };
  }, [dragging]);
  // ponytail: web only; a native build would need a PanResponder version.
  const canDrag = !!onSwapUnits && Platform.OS === "web" && wallIn.units > 1;
  const startDrag = (i: number, e: any) => {
    const ne = e?.nativeEvent ?? {};
    const cx = ne.clientX ?? ne.changedTouches?.[0]?.clientX ?? ne.touches?.[0]?.clientX ?? ne.pageX;
    const c = canvasRef.current?.getBoundingClientRect?.();
    const w = wrapRef.current?.getBoundingClientRect?.();
    const slot = slotsRef.current[i];
    if (cx == null || !c || !w || !slot) return;
    const grabDX = cx - c.left - slot.l;
    const touchTarget = ne.touches || ne.changedTouches ? ((ne.target as EventTarget) ?? null) : null;
    dragRef.current = { from: i, over: null, grabDX, slots: slotsRef.current.map((sl) => ({ ...sl })), touchTarget };
    setDrag({ from: i, over: null, x: cx - w.left - grabDX, y: c.top - w.top });
  };
  const wallWIn = parseFloat(wall.widthIn || "0") || 0;
  const wallHIn = parseFloat(wall.heightIn || "0") || 0;
  const wallWFt = wallWIn / 12;
  const wallHFt = wallHIn / 12;
  const aspectRatio = wallWFt > 0 && wallHFt > 0 ? wallWFt / wallHFt : 2;
  // Fit the wall's TRUE aspect inside a max box — same fix as ScreenRoomBuilder.
  // Pinning the width and only flexing a capped height drew tall walls far wider
  // than they are (84w × 102h rendered at 680/480 ≈ 1.4:1, not its real 0.82:1).
  const { width: canvasWidth, height: canvasHeight } = fitCanvasToBox(
    aspectRatio,
    maxWidth,
    maxHeight,
    minWidth,
  );
  const canvasInnerHeight = canvasHeight - 24;
  const wallHeightFtStr = wallHFt > 0 ? String(wallHFt) : "";
  const wallHasTransom = wall.panelTypes.some((ptId) =>
    PANEL_TYPES.find((p) => p.id === ptId)?.sections.includes("transom"),
  );

  const availableForUnits =
    canvasWidth - 2 * CANVAS_PADDING - (wall.units - 1) * frameWidth;
  // The BUILT widths -- the same numbers the engineering check judges and the
  // renderer is sent, so the drawing can never show one wall and flag another.
  const built = builtUnitWidthsIn(wall);
  const totalUnitIn = built.reduce((s, w) => s + w, 0) || wall.units || 1;
  // TYPED FRAMES take their share of the same pixels the units do, at the same
  // inches-to-pixels scale, and are drawn as frame colour. All zero (the
  // default) -> framePx is all 0 and the drawing is exactly what it was.
  const frames = frameWidthsOf(wall);
  const framesIn = frames.reduce((a, b) => a + b, 0);
  const pxPerIn = availableForUnits / (totalUnitIn + framesIn);
  const framePx = frames.map((f) => Math.round(f * pxPerIn));
  // Whole pixels that fill the row EXACTLY, so both side frames are the
  // canvas padding and nothing else (fillPx).
  const unitPixelWidths = fillPx(
    Array.from({ length: wall.units }, (_, i) => built[i] || totalUnitIn / wall.units),
    availableForUnits - framePx.reduce((a, b) => a + b, 0),
    10,
  );

  // Every between-unit divider x-position on the canvas (one per unit boundary),
  // plus the total pixel span the units occupy (for even-spacing the gable panes).
  const unitDivXPositions: number[] = [];
  let unitsSpanPx = 0;
  {
    let cumX = CANVAS_PADDING + framePx[0];
    for (let i = 0; i < unitPixelWidths.length; i++) {
      cumX += unitPixelWidths[i];
      if (i < unitPixelWidths.length - 1) {
        const gap = frameWidth + framePx[i + 1];
        unitDivXPositions.push(cumX + gap / 2);
        cumX += gap;
      }
    }
    unitsSpanPx = cumX + framePx[wall.units] - CANVAS_PADDING;
  }

  // Gable pane dividers: panes == units → every unit divider (1:1 aligned);
  // otherwise → even symmetric spacing. Same rule as scene.html's
  // gablePaneDividers so the 2D preview and 3D composite match.
  const previewPaneCount =
    wall.gableGlass?.count ?? unitDivXPositions.length + 1;
  const gableDivXPositions = gableDividerXs(
    unitDivXPositions,
    previewPaneCount,
    CANVAS_PADDING,
    unitsSpanPx,
  );

  // King post = the drawn gable divider nearest centre (only wall B has a centred
  // peak). Widen the SAME unit divider on the wall below so the thick post and its
  // gable mullion read as one continuous member even when panes < units.
  const isBGable = wall.id === "B" && roofStyle === "gable";
  const nearestCentre = (xs: number[]) =>
    xs.length
      ? xs.reduce(
          (best, x, i) =>
            Math.abs(x - canvasWidth / 2) < Math.abs(xs[best] - canvasWidth / 2)
              ? i
              : best,
          0,
        )
      : -1;
  const gableKingIdx = isBGable ? nearestCentre(gableDivXPositions) : -1;
  const kingDivIdx =
    gableKingIdx >= 0
      ? unitDivXPositions.indexOf(gableDivXPositions[gableKingIdx])
      : -1;
  const king = kingPostPx(frameWidth);
  if (kingDivIdx >= 0) {
    unitPixelWidths[kingDivIdx] -= king.half;
    unitPixelWidths[kingDivIdx + 1] -= king.half;
  }

  // Each unit's left/right in canvas px, for the drag's hit test.
  const slots: { l: number; r: number }[] = [];
  {
    let x = CANVAS_PADDING + framePx[0];
    for (let i = 0; i < wall.units; i++) {
      if (i > 0) x += (i - 1 === kingDivIdx ? king.width : frameWidth) + framePx[i];
      slots.push({ l: x, r: x + unitPixelWidths[i] });
      x += unitPixelWidths[i];
    }
  }
  if (!drag) slotsRef.current = slots;

  // ONE glass gradient from the gable's peak to the floor: the gable's box,
  // then the frame band under it, then the units.
  const gableTransomIn = wall.unitTransomHeights[0] || defaultTransomHeightIn;
  const gablePx = wall.gableGlass
    ? gableHeightsPx(
        wallHeightFtStr,
        String((parseFloat(mountHeight) || 0) / 12),
        gableTransomIn,
        wallHasTransom,
        canvasInnerHeight,
      ).shapeHeight
    : 0;
  const glassOffset = gablePx ? gablePx + CANVAS_PADDING : 0;
  const glassSpan = { offset: glassOffset, total: glassOffset + canvasInnerHeight };

  const unitProps = (w: WallSelection, i: number) => {
    const ptId = w.panelTypes[i];
    const doorStyle: DoorStyle = w.unitDoorStyles[i] ?? "sliding";
    return {
      panelTypeId: ptId,
      materials: w.unitMaterials[i] ?? { transom: "glass" as const, kneewall: "glass" as const },
      splitTransom: w.splitTransom,
      splitKneewall: w.splitKneewall,
      doorStyle,
      frameWidth,
      frameColor,
      wallHeightFt: wallHeightFtStr,
      transomHeightIn: w.unitTransomHeights[i] || defaultTransomHeightIn,
      kneewallHeightIn: w.unitKneewallHeights[i] || defaultKneewallHeightIn,
      canvasInnerHeight,
      glassSpan,
      transomSolidStyle,
      kneewallSolidStyle,
      slideDir: unitSlides(ptId, doorStyle) ? (w.unitSlideDirs?.[i] ?? DEFAULT_SLIDE_DIR) : undefined,
      handleSide: unitHinged(ptId, doorStyle) ? (w.unitHandleSides?.[i] ?? DEFAULT_HANDLE_SIDE) : undefined,
    };
  };
  const swapping = !!drag && drag.over !== null;
  const ghostW = drag ? slotsRef.current[drag.from].r - slotsRef.current[drag.from].l : 0;

  return (
    <View
      ref={wrapRef}
      style={[{ alignItems: "center" }, canDrag ? ({ userSelect: "none" } as object) : null]}
    >
      {wall.gableGlass && (
        <GableGlassShape
          wallId={wall.id}
          roofStyle={roofStyle}
          wallHeightFt={wallHeightFtStr}
          // mountHeight state is INCHES; this prop parses as feet
          mountHeightFt={String((parseFloat(mountHeight) || 0) / 12)}
          transomHeightIn={gableTransomIn}
          wallHasTransom={wallHasTransom}
          config={{ ...wall.gableGlass, solidStyle: wingSolidStyle }}
          innerWidth={canvasWidth}
          frameWidth={frameWidth}
          frameColor={frameColor}
          canvasInnerHeight={canvasInnerHeight}
          dividerXPositions={gableDivXPositions}
          // Same array = the panes sit on the unit dividers, so each mullion
          // continues a divider and takes its typed frame width too.
          dividerExtraPx={
            gableDivXPositions === unitDivXPositions
              ? framePx.slice(1, wall.units)
              : []
          }
          endExtraPx={[framePx[0], framePx[wall.units]]}
          kingDivIdx={gableKingIdx}
          glassTotalPx={glassSpan.total}
        />
      )}
      <View
        ref={canvasRef}
        style={{
          width: canvasWidth,
          height: canvasHeight,
          // A gable or wing sits on this frame: no line along the top, so
          // the two frames read as one.
          ...look.frameBody(frameColor, !!wall.gableGlass),
          // Tuck 1px under the gable: its clip-path softens its own bottom
          // row of pixels, which showed the page through as a white hairline
          // along the joint. The screen builder has always done this.
          ...(wall.gableGlass ? { marginTop: -1 } : {}),
          overflow: "hidden",
        }}
      >
        <View
          style={[
            styles.canvasInner,
            {
              paddingLeft: CANVAS_PADDING + framePx[0],
              paddingRight: CANVAS_PADDING + framePx[wall.units],
            },
          ]}
        >
          {/* KEEP at a wall END: the object runs out to the corner post. */}
          {wall.frameKeep?.[0] && framePx[0] > 0 && (
            <KeepBlock style={{ top: CANVAS_PADDING, bottom: CANVAS_PADDING, left: CANVAS_PADDING, width: framePx[0] }} />
          )}
          {wall.frameKeep?.[wall.units] && framePx[wall.units] > 0 && (
            <KeepBlock style={{ top: CANVAS_PADDING, bottom: CANVAS_PADDING, right: CANVAS_PADDING, width: framePx[wall.units] }} />
          )}
          {wall.panelTypes.map((_ptId, i) => {
            const p = unitProps(wall, i);
            const picked = !!drag && i === drag.from;
            const previewed = swapping && (i === drag!.from || i === drag!.over);
            return (
              <React.Fragment key={i}>
                {i > 0 && (
                  <View
                    style={[
                      styles.unitDivider,
                      {
                        width:
                          (i - 1 === kingDivIdx ? king.width : frameWidth) +
                          framePx[i],
                        backgroundColor: frameColor,
                      },
                    ]}
                  >
                    {wall.frameKeep?.[i] && framePx[i] > 0 && (
                      // A KEEP gap: the object, with a post either side.
                      <KeepBlock
                        style={{
                          top: 0,
                          bottom: 0,
                          left: (i - 1 === kingDivIdx ? king.width : frameWidth) / 2,
                          width: framePx[i],
                        }}
                      />
                    )}
                  </View>
                )}
                {picked && !swapping ? (
                  // Where the unit came from, empty until it lands somewhere.
                  <View style={[styles.dragHole, { width: unitPixelWidths[i] }]} />
                ) : (
                  <PanelUnit
                    {...p}
                    isSelected={!drag && selectedUnit === i}
                    unitWidthPx={unitPixelWidths[i]}
                    onPress={() => onUnitPress?.(i)}
                    onLongPress={canDrag ? (e) => startDrag(i, e) : undefined}
                    onToggleSlide={() => onToggleSlide?.(i)}
                    onToggleHandle={onToggleHandle ? () => onToggleHandle(i) : undefined}
                    extraStyle={previewed ? styles.dragPreview : undefined}
                  />
                )}
              </React.Fragment>
            );
          })}
        </View>
      </View>
      {drag && (
        // The unit under the finger, drawn from the ORIGINAL wall at its own
        // width, a little lifted.
        <View
          pointerEvents="none"
          style={[
            styles.dragGhost,
            { left: drag.x, top: drag.y + 12, width: ghostW, height: canvasInnerHeight },
          ]}
        >
          <PanelUnit
            {...unitProps(wallIn, drag.from)}
            isSelected
            unitWidthPx={ghostW}
            onPress={() => {}}
          />
        </View>
      )}
    </View>
  );
}


interface WallBuilderProps {
  walls: WallSelection[];
  wallSystem: "2_inch" | "4_inch" | "6_inch" | null;
  /**
   * Limits this design breaks, from engineeringFlags. Passed IN rather than
   * derived here: `roofStyle` on this component is the CANVAS style, which
   * maps under_existing onto the existing roof's shape, so the builder cannot
   * tell a new studio from a room beneath one -- and that is precisely what
   * picks the wall-height limit. Step 5 reads the real state.
   */
  limitFlags?: EngineeringFlag[];
  /** Offer KEEP gaps (the frame label toggles Frame/Keep): under an existing
   *  roof, once a KEEP object has been traced on the camera screen. The old
   *  Existing UNIT is no longer offered for new picks (user, 2026-10-20: extra
   *  units the rep never counted); a unit already set to it keeps showing. */
  allowExisting?: boolean;
  /** One line under the wall's size fields saying what its height is
   *  measured to (under an existing roof: the roof's lowest edge). */
  heightNote?: string;
  roofStyle: string | null;
  mountHeight: string;
  allOptions: Option[];
  selectedWallType: Option | null;
  wallAddOns: Record<string, Record<string, string>>;
  /** The automatic charges each wall carries (siding, underbuild), by option
   * name. Priced elsewhere; drawn as Auto-added pills beside the wall add-ons. */
  autoChargesByWall?: Record<string, string[]>;
  /** "Match house siding?" (being tested), its own section under the wall drawing. */
  sidingSlot?: React.ReactNode;
  /** The matched siding colour, drawn on the wall's vinyl/hardieboard sections. */
  sidingHex?: string | null;
  getLineItemDims: (key: string) => string[];
  onDimsOnlyChange: (key: string, dims: string[]) => void;
  defaultTransomHeightIn: string;
  defaultKneewallHeightIn: string;
  onWallTypeSelect: (o: Option) => void;
  onDimensionChange: (
    wallId: "A" | "B" | "C",
    field: "widthIn" | "heightIn",
    value: string,
  ) => void;
  onDefaultTransomHeightChange: (v: string) => void;
  onDefaultKneewallHeightChange: (v: string) => void;
  onUnitTransomHeightChange: (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    v: string,
  ) => void;
  onUnitKneewallHeightChange: (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    v: string,
  ) => void;
  /** Flip which way ONE unit's operable panel slides. */
  onToggleSlideDir: (wallId: "A" | "B" | "C", unitIndex: number) => void;
  /** Drag-to-swap on the wall drawing. */
  onSwapUnits?: (wallId: "A" | "B" | "C", a: number, b: number) => void;
  onWallUnitsChange: (wallId: "A" | "B" | "C", units: number) => void;
  onWallPanelTypeChange: (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    panelTypeId: string,
  ) => void;
  onUnitMaterialChange: (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    feature: "transom" | "kneewall",
    material: "glass" | "solid",
  ) => void;
  onUnitDoorStyleChange: (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    style: DoorStyle,
  ) => void;
  onSplitTransomChange: (wallId: "A" | "B" | "C", value: boolean) => void;
  onSplitKneewallChange: (wallId: "A" | "B" | "C", value: boolean) => void;
  onGableGlassChange: (
    wallId: "A" | "B" | "C",
    config: GableGlassConfig | null,
  ) => void;
  onWallAddOnToggle: (wallId: string, optionId: string) => void;
  onWallAddOnQuantityChange: (
    wallId: string,
    optionId: string,
    qty: string,
  ) => void;
  wallColor: "white" | "tan" | "bronze" | null;
  onWallColorChange: (color: "white" | "tan" | "bronze") => void;
  activeWallId: "A" | "B" | "C";
  onActiveWallChange: (wallId: "A" | "B" | "C") => void;
  onSolidMaterialChange: (
    wallId: "A" | "B" | "C",
    material: SolidMaterial,
  ) => void;
  // Structure-wide solid styles, one shared value per feature (independent of
  // each other). Picking a solid style anywhere updates all solid sections of
  // that feature across every wall.
  transomSolidStyle: SolidMaterial;
  kneewallSolidStyle: SolidMaterial;
  wingSolidStyle: SolidMaterial;
  onSolidStyleChange: (
    feature: "transom" | "kneewall" | "wing",
    style: SolidMaterial,
  ) => void;
  /** A typed width, or NULL to hand the unit back to the share. */
  onWallUnitWidthChange: (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    value: string | null,
  ) => void;
  /** The frame at one gap: 0 = left end, units = right end. "" is zero. */
  onWallFrameWidthChange: (
    wallId: "A" | "B" | "C",
    gapIndex: number,
    value: string,
  ) => void;
  /** Flip a gap between a frame and a KEEP object. */
  onToggleFrameKeep?: (wallId: "A" | "B" | "C", gapIndex: number) => void;
  /** Flip a hinged door's hardware side. */
  onToggleHandleSide?: (wallId: "A" | "B" | "C", unitIndex: number) => void;
}

const FRAME_COLORS = {
  white: { frame: "#d0d0d0", swatch: "#e8e8e8", label: "White" },
  // The 3D viewer's own rendered tan (measured 228,224,211), a titch lighter
  // (user, 2026-10-28: the old tan was "way too tannish and cartoony").
  // ScreenRoomBuilder uses the same pair; scene.html's FRAME_TAN is its twin.
  tan: { frame: "#e8e4d8", swatch: "#f1eee6", label: "Tan" },
  bronze: { frame: "#3e2810", swatch: "#6b4228", label: "Bronze" },
} as const;

export function getFrameColor(wallColor: "white" | "tan" | "bronze" | null): string {
  if (!wallColor) return FRAME_COLORS.white.frame;
  return FRAME_COLORS[wallColor].frame;
}

export default function WallBuilder({
  walls,
  wallSystem,
  limitFlags = [],
  allowExisting = false,
  heightNote,
  roofStyle,
  mountHeight,
  allOptions,
  selectedWallType,
  wallAddOns,
  autoChargesByWall = {},
  sidingSlot,
  sidingHex = null,
  getLineItemDims,
  onDimsOnlyChange,
  defaultTransomHeightIn,
  defaultKneewallHeightIn,
  wallColor,
  onWallColorChange,
  activeWallId,
  onActiveWallChange,
  onSolidMaterialChange,
  onWallUnitWidthChange,
  onWallFrameWidthChange,
  onToggleFrameKeep,
  onToggleHandleSide,
  onWallTypeSelect,
  onDimensionChange,
  onDefaultTransomHeightChange,
  onDefaultKneewallHeightChange,
  onUnitTransomHeightChange,
  onUnitKneewallHeightChange,
  onWallUnitsChange,
  onWallPanelTypeChange,
  onUnitMaterialChange,
  onUnitDoorStyleChange,
  onToggleSlideDir,
  onSwapUnits,
  onSplitTransomChange,
  onSplitKneewallChange,
  onGableGlassChange,
  onWallAddOnToggle,
  onWallAddOnQuantityChange,
  transomSolidStyle,
  kneewallSolidStyle,
  wingSolidStyle,
  onSolidStyleChange,
}: WallBuilderProps) {
  const phoneCanvas = usePhoneCanvasBox();
  const [modalUnitIndex, setModalUnitIndex] = useState<number | null>(null);
  const [panelDetailsOpen, setPanelDetailsOpen] = useState(true);

  const activeWall = walls.find((w) => w.id === activeWallId) ?? walls[0];
  // The gable wall steps 2 at a time and never goes under 2 (evenUnitsWall).
  const unitsMin = activeWall && evenUnitsWall(activeWall) ? 2 : 1;
  const frameWidth = DIVIDER_WIDTH[wallSystem ?? "4_inch"] ?? 7;
  const dynamicFrameColor = getFrameColor(wallColor);

  const baseWallTypeOptions = allOptions.filter((o) => {
    if (o.category !== "wall_type" || o.sort_order > 10) return false;
    if (!wallSystem) return true;
    if (wallSystem === "2_inch") return o.sort_order <= 2;
    if (wallSystem === "4_inch") return o.sort_order >= 3 && o.sort_order <= 8;
    if (wallSystem === "6_inch") return o.sort_order >= 9 && o.sort_order <= 10;
    return true;
  });

  const anyWallHasTransom = walls.some((w) =>
    w.panelTypes.some((ptId) =>
      PANEL_TYPES.find((p) => p.id === ptId)?.sections.includes("transom"),
    ),
  );
  const anyWallHasKneewall = walls.some((w) =>
    w.panelTypes.some((ptId) =>
      PANEL_TYPES.find((p) => p.id === ptId)?.sections.includes("kneewall"),
    ),
  );
  const wallHasTransom =
    activeWall?.panelTypes.some((ptId) =>
      PANEL_TYPES.find((p) => p.id === ptId)?.sections.includes("transom"),
    ) ?? false;
  const wallHasKneewall =
    activeWall?.panelTypes.some((ptId) =>
      PANEL_TYPES.find((p) => p.id === ptId)?.sections.includes("kneewall"),
    ) ?? false;

  // True while a band that the config actually uses still has no height. Drives
  // the alert treatment on the heights block above the canvas.
  const needsHeights =
    (anyWallHasTransom && !defaultTransomHeightIn) ||
    (anyWallHasKneewall && !defaultKneewallHeightIn);

  const canHaveGableGlass =
    (activeWallId === "B" && roofStyle === "gable") ||
    ((activeWallId === "A" || activeWallId === "C") && roofStyle === "studio");
  const glassLabel = activeWallId === "B" ? "Gable Glass" : "Wing Glass";
  // What this wall type actually sells. A picker is drawn only when there is a
  // CHOICE: the all-season 6" is tan-only, so offering it Tan-or-Bronze was
  // offering a frame colour that does not exist.
  const frameColors = frameColorsFor(selectedWallType?.name);

  const effectiveGableConfig: GableGlassConfig = activeWall?.gableGlass ?? {
    glassType: "uninsulated",
    solidStyle: "panel",
    // Through the same rule the setters use: a wall that has never had a
    // gable would otherwise open this stepper on an odd number, and the
    // first thing the rep does to it would look like a jump of two.
    count: gablePaneCount(activeWall?.units ?? 1, activeWall?.id ?? ""),
  };

  // Every eligible wall, not just the tab being viewed — same fix as
  // ScreenRoomBuilder: a wall you never opened kept gableGlass=null and silently
  // lost its gable/wing (and its share of the transom) in the 3D composite.
  useEffect(() => {
    for (const w of walls) {
      const eligible =
        (w.id === "B" && roofStyle === "gable") ||
        (w.id !== "B" && roofStyle === "studio");
      if (eligible && w.gableGlass === null) {
        onGableGlassChange(w.id, {
          glassType: "uninsulated",
          solidStyle: "panel",
          count: w.units,
        });
      }
    }
  }, [roofStyle, walls.length]);

  // Keep at least one gable pane per structural bay: if the unit count grows past
  // the current pane count, raise the panes to match. It must ONLY ever raise the
  // count — never lower a pane count the user deliberately set above the unit
  // count, or switching tabs (this re-runs on the newly-active wall) would clobber
  // it back down every time. That downward clobber was the "4 panes won't save"
  // bug: on returning to a 2-unit wall it reset a chosen 4 back to 2.
  useEffect(() => {
    if (activeWall?.gableGlass && activeWall.gableGlass.count < activeWall.units) {
      onGableGlassChange(activeWall.id, {
        ...activeWall.gableGlass,
        count: activeWall.units,
      });
    }
  }, [activeWall?.units]);

  const modalVisible = modalUnitIndex !== null;
  const currentModalPanelTypeId =
    modalUnitIndex !== null
      ? (activeWall?.panelTypes[modalUnitIndex] ?? "fixed_glass")
      : "fixed_glass";
  const currentModalMaterials =
    modalUnitIndex !== null
      ? (activeWall?.unitMaterials[modalUnitIndex] ?? {
          transom: "glass" as const,
          kneewall: "glass" as const,
        })
      : { transom: "glass" as const, kneewall: "glass" as const };
  const currentModalDoorStyle: DoorStyle =
    modalUnitIndex !== null
      ? (activeWall?.unitDoorStyles[modalUnitIndex] ?? "sliding")
      : "sliding";
  const currentModalTransomHeight =
    modalUnitIndex !== null
      ? (activeWall?.unitTransomHeights[modalUnitIndex] ?? "")
      : "";
  const currentModalKneewallHeight =
    modalUnitIndex !== null
      ? (activeWall?.unitKneewallHeights[modalUnitIndex] ?? "")
      : "";

  const wallWIn = parseFloat(activeWall?.widthIn || "0") || 0;
  const wallHIn = parseFloat(activeWall?.heightIn || "0") || 0;

  // ENGINEERING LIMITS, narrowed to the wall on screen. The flags are for the
  // WHOLE design, and a rep looking at wall B must not be told wall A is too
  // short in a note attached to wall B's own box -- the tab strip already
  // marks a wall that needs attention, and generateBlockers lists every wall
  // by name.
  const widthFlag = flagFor(limitFlags, "wallWidth", activeWall?.id);
  const heightFlag = flagFor(limitFlags, "wallHeight", activeWall?.id);
  const unitFlags = limitFlags.filter(
    (f) => f.field === "unitWidth" && f.wallId === activeWall?.id,
  );
  const frameFlags = limitFlags.filter(
    (f) => f.field === "frameWidth" && f.wallId === activeWall?.id,
  );

  const wallWFt = wallWIn / 12;
  const wallHFt = wallHIn / 12;
  // The canvas SIZES ITSELF -- see WallCanvas. It used to be worked out here
  // and the numbers left behind after the extraction would have been a second
  // source of truth for the same drawing.
  const pricingWFt = ceilFt(activeWall?.widthIn || "");
  const pricingHFt = ceilFt(activeWall?.heightIn || "");
  const pricingSqFt = pricingWFt * pricingHFt;
  const unitWidthLabel =
    wallWIn > 0 && activeWall
      ? `${Math.round(unitSpaceIn(activeWall) / activeWall.units)}" per unit`
      : "per unit";

  // Proportional unit pixel widths — mirrors ScreenRoomBuilder logic exactly
  const wallAddOnOpts = Object.keys(wallAddOns[activeWall?.id ?? ""] ?? {})
    .map((id) => allOptions.find((o) => o.id === id))
    .filter((o): o is NonNullable<typeof o> => !!o);
  const autoAddedOpts = wallAddOnOpts.filter((o) => !isManualWallAddOn(o));
  const manualOpts = wallAddOnOpts.filter(isManualWallAddOn);
  // Charges priced room-wide (siding, underbuild) that this wall contributes to.
  const autoCharges = autoChargesByWall[activeWall?.id ?? ""] ?? [];

  if (!activeWall) return null;

  // Progressive disclosure gates: reveal each part of the builder as the prior
  // step is filled in, so the screen isn't overwhelming with everything at once.
  // (If there are no wall-type options to pick, don't block on it.) Once the wall
  // already has dimensions — e.g. an existing config after switching product
  // lines (which resets wallType) — show everything instead of re-gating behind
  // re-picking the wall type.
  const hasDims = wallWIn > 0 && wallHIn > 0;
  const hasWallType =
    !!selectedWallType || baseWallTypeOptions.length === 0 || hasDims;

  return (
    <View style={styles.container}>
      <View style={styles.sectionCard}>
        {baseWallTypeOptions.length > 0 && (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionLabel}>Base Wall Type</Text>
            {/* Grouped by glass system, colour variants together. As one
                wrapping row the 4" line put `White Single Pane` at the end of
                row 1 and `Tan/Bronze Single Pane` at the start of row 2 — the
                hardest place to compare two options that differ only in colour
                (user, 2026-09-16). The family is the heading, so each chip only
                has to carry its colour and its price. */}
            {groupWallTypes(baseWallTypeOptions).map((group) => (
              <View key={group.label} style={styles.wallTypeGroup}>
                <Text style={styles.wallTypeGroupLabel}>{group.label}</Text>
                <View style={styles.chipRow}>
                  {group.options.map((opt) => {
                    const isSelected = selectedWallType?.id === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[
                          styles.wallTypeChip,
                          isSelected && styles.wallTypeChipSelected,
                        ]}
                        onPress={() => onWallTypeSelect(opt)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: isSelected }}
                        accessibilityLabel={opt.name}
                      >
                        <Text
                          style={[
                            styles.wallTypeChipText,
                            isSelected && styles.wallTypeChipTextSel,
                          ]}
                        >
                          {wallTypeColorLabel(opt.name)}
                        </Text>
                        <Text style={styles.wallTypeChipPrice}>
                          ${opt.unit_price}/sq ft
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ))}
          </View>
        )}
        {frameColors.length > 1 && (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionLabel}>Frame Color</Text>
            <View style={styles.colorPickerRow}>
              {frameColors.map((key) => {
                const val = FRAME_COLORS[key];
                const isSelected = (wallColor ?? "tan") === key;
                return (
                  <TouchableOpacity
                    key={key}
                    style={[
                      styles.colorSwatch,
                      isSelected && styles.colorSwatchSelected,
                    ]}
                    onPress={() => onWallColorChange(key)}
                  >
                    <View
                      style={[
                        styles.colorDot,
                        { backgroundColor: val.swatch, borderColor: val.frame },
                      ]}
                    />
                    <Text
                      style={[
                        styles.colorSwatchLabel,
                        isSelected && styles.colorSwatchLabelSel,
                      ]}
                    >
                      {val.label}
                    </Text>
                    {isSelected && (
                      <Icon name="check" size="sm" color={Colors.primary} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}
      </View>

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
      <WallTabs
        walls={walls}
        activeWallId={activeWallId}
        onChange={(id) => {
          onActiveWallChange(id);
          setModalUnitIndex(null);
        }}
      />

      <View style={styles.sectionCard} nativeID={BLOCKER_ANCHORS.wallDims}>
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionLabel}>
            Dimensions, wall {activeWall.id}
          </Text>
          <View style={styles.dimsRow}>
            <View style={styles.dimField}>
              <Text style={styles.dimLabel}>Width</Text>
              <FtInInput
                style={[styles.dimInput, widthFlag && limitField]}
                value={activeWall.widthIn}
                onChangeText={(v) =>
                  onDimensionChange(activeWall.id, "widthIn", v)
                }
              />
            </View>
            <View style={styles.dimField}>
              <Text style={styles.dimLabel}>Height</Text>
              <FtInInput
                style={[styles.dimInput, heightFlag && limitField]}
                value={activeWall.heightIn}
                onChangeText={(v) =>
                  onDimensionChange(activeWall.id, "heightIn", v)
                }
              />
            </View>
            <View style={[styles.dimField, styles.dimFieldTight]}>
              <Text style={styles.dimLabel}>Units</Text>
              {/* setWallUnits clamps to 1-12. Grey the stepper at the ends so
                  the limit is visible instead of the button just not working. */}
              <View style={styles.unitsRow}>
                <TouchableOpacity
                  hitSlop={UNITS_HIT_SLOP}
                  style={[
                    styles.unitsBtn,
                    activeWall.units <= unitsMin && styles.unitsBtnOff,
                  ]}
                  disabled={activeWall.units <= unitsMin}
                  onPress={() =>
                    onWallUnitsChange(activeWall.id, activeWall.units - 1)
                  }
                >
                  <Text style={styles.unitsBtnText} allowFontScaling={false}>−</Text>
                </TouchableOpacity>
                <Text style={styles.unitsCount}>{activeWall.units}</Text>
                <TouchableOpacity
                  hitSlop={UNITS_HIT_SLOP}
                  style={[
                    styles.unitsBtn,
                    activeWall.units >= 12 && styles.unitsBtnOff,
                  ]}
                  disabled={activeWall.units >= 12}
                  onPress={() =>
                    onWallUnitsChange(activeWall.id, activeWall.units + 1)
                  }
                >
                  <Text style={styles.unitsBtnText} allowFontScaling={false}>+</Text>
                </TouchableOpacity>
              </View>
              {activeWall.units >= 12 && (
                <Text style={styles.dimConvert}>Max 12 units per wall</Text>
              )}
              {pricingSqFt > 0 && (
                <Text style={styles.dimConvert}>{pricingSqFt} sq ft</Text>
              )}
            </View>
          </View>
          {/* Under the ROW, not inside the height column: these columns are
              a third of a phone wide and a sentence in one of them wraps to
              five lines and shoves the units stepper off the screen. */}
          <LimitNote message={widthFlag?.message} />
          <LimitNote message={heightFlag?.message} />
          {!!heightNote && <Text style={styles.sectionHint}>{heightNote}</Text>}
        </View>

        {/* Transom and kneewall heights.
            These are REQUIRED (the renderer cannot place either band without
            them) but they used to sit inside the collapsed "Panel details"
            accordion, underneath a full-height wall canvas, so a rep could get
            all the way to Generate without ever seeing them. They now sit
            directly under the wall's own width/height/units, above the canvas,
            and the whole block wears an alert treatment until both are filled.
            They stay one row rather than moving beside the canvas because the
            canvas is centred in a single column that is only 820px at its
            widest, and on a phone there is no "beside". */}
        {hasDims && (anyWallHasTransom || anyWallHasKneewall) && (
          <View
            nativeID={BLOCKER_ANCHORS.panelHeights}
            style={[
              styles.heightsBlock,
              needsHeights && styles.heightsBlockAlert,
            ]}
          >
            <View style={styles.heightsHead}>
              <Text style={styles.sectionLabel}>Panel heights</Text>
              <View style={styles.heightsScopeTag}>
                <Text style={styles.heightsScopeText}>All walls</Text>
              </View>
            </View>

            {needsHeights ? (
              <View style={styles.heightsAlertRow}>
                <Icon name="alert-circle" size="sm" color={Colors.status.failed} />
                <Text style={styles.heightsAlertText}>
                  Needed before this design can be rendered.
                </Text>
              </View>
            ) : (
              <Text style={styles.sectionHint}>
                Override a single unit in the panel picker.
              </Text>
            )}

            <View style={styles.dimsRow}>
              {anyWallHasTransom && (
                <View style={styles.dimField}>
                  <View style={styles.heightsLabelRow}>
                    <View
                      style={[
                        styles.heightsSwatch,
                        { backgroundColor: TRANSOM_ACCENT },
                      ]}
                    />
                    <Text style={styles.dimLabel}>Transom (in)</Text>
                  </View>
                  <TextInput
                    style={[
                      styles.dimInput,
                      styles.dimInputAccent,
                      !defaultTransomHeightIn && styles.dimInputRequired,
                    ]}
                    value={defaultTransomHeightIn}
                    onChangeText={onDefaultTransomHeightChange}
                    keyboardType="decimal-pad"
                    placeholder="Required"
                    placeholderTextColor={Colors.status.failed}
                  />
                  {!!defaultTransomHeightIn && (
                    <Text style={styles.dimConvert}>
                      = {inToFtLabel(defaultTransomHeightIn)} ft
                    </Text>
                  )}
                </View>
              )}
              {anyWallHasKneewall && (
                <View style={styles.dimField}>
                  <View style={styles.heightsLabelRow}>
                    <View
                      style={[
                        styles.heightsSwatch,
                        { backgroundColor: KNEEWALL_ACCENT },
                      ]}
                    />
                    <Text style={styles.dimLabel}>Kneewall (in)</Text>
                  </View>
                  <TextInput
                    style={[
                      styles.dimInput,
                      styles.dimInputAccentKnee,
                      !defaultKneewallHeightIn && styles.dimInputRequired,
                    ]}
                    value={defaultKneewallHeightIn}
                    onChangeText={onDefaultKneewallHeightChange}
                    keyboardType="decimal-pad"
                    placeholder="Required"
                    placeholderTextColor={Colors.status.failed}
                  />
                  {!!defaultKneewallHeightIn && (
                    <Text style={styles.dimConvert}>
                      = {inToFtLabel(defaultKneewallHeightIn)} ft
                    </Text>
                  )}
                </View>
              )}
            </View>
          </View>
        )}

        {!hasDims && (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionHint}>
              Enter width and height above to design the wall, choose panels, and
              set glass.
            </Text>
          </View>
        )}

        {hasDims && canHaveGableGlass && (
          <View
            style={[
              styles.sectionBlock,
              { borderBottomWidth: 0.5, borderBottomColor: Colors.border },
            ]}
          >
            <Text style={styles.sectionLabel}>{glassLabel}</Text>
            <Text style={styles.sectionHint}>
              {activeWallId === "B"
                ? "Glass in the gable peak above panels"
                : "Glass at the wing wall roofline"}
            </Text>
            <View style={styles.gableRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.dimLabel}>Material</Text>
                <View style={styles.toggleRow}>
                  {(
                    [
                      { value: "uninsulated", label: "Glass" },
                      { value: "solid", label: "Solid" },
                    ] as const
                  ).map((opt) => {
                    const isActive =
                      opt.value === "solid"
                        ? effectiveGableConfig.glassType === "solid"
                        : effectiveGableConfig.glassType !== "solid";
                    return (
                      <TouchableOpacity
                        key={opt.value}
                        style={[
                          styles.toggleBtn,
                          isActive && styles.toggleBtnActive,
                        ]}
                        onPress={() =>
                          onGableGlassChange(activeWall.id, {
                            ...effectiveGableConfig,
                            glassType: opt.value,
                          })
                        }
                      >
                        <Text
                          style={[
                            styles.toggleBtnText,
                            isActive && styles.toggleBtnTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.dimLabel}>
                  Panes{" "}
                  <Text
                    style={{
                      fontWeight: "400",
                      textTransform: "none",
                      color: Colors.text.tertiary,
                    }}
                  >
                    (auto: {gablePaneCount(activeWall.units, activeWall.id)}
                    {activeWall.id === "B" ? ", in pairs" : ""}, max{" "}
                    {GABLE_PANE_MAX})
                  </Text>
                </Text>
                <View style={styles.unitsRow}>
                  {/* Grey at the limit rather than silently clamping: a button
                      that visibly does nothing reads as a bug — which is what
                      a ±1 step did here, because a gable's count rounds UP to
                      even and 4−1 landed back on 4. Both the step and the
                      limit come from stepGablePaneCount now, so the greying
                      and the stepping cannot disagree: a button is off exactly
                      when pressing it would not move the number. */}
                  {(() => {
                    const down = stepGablePaneCount(
                      effectiveGableConfig.count,
                      -1,
                      activeWall.id,
                    );
                    const up = stepGablePaneCount(
                      effectiveGableConfig.count,
                      1,
                      activeWall.id,
                    );
                    const atFloor = down === effectiveGableConfig.count;
                    const atCeiling = up === effectiveGableConfig.count;
                    return (
                      <>
                        <TouchableOpacity
                          style={[styles.unitsBtn, atFloor && styles.unitsBtnOff]}
                          disabled={atFloor}
                          onPress={() =>
                            onGableGlassChange(activeWall.id, {
                              ...effectiveGableConfig,
                              count: down,
                            })
                          }
                        >
                          <Text style={styles.unitsBtnText} allowFontScaling={false}>−</Text>
                        </TouchableOpacity>
                        <Text style={styles.unitsCount}>
                          {effectiveGableConfig.count}
                        </Text>
                        <TouchableOpacity
                          style={[styles.unitsBtn, atCeiling && styles.unitsBtnOff]}
                          disabled={atCeiling}
                          onPress={() =>
                            onGableGlassChange(activeWall.id, {
                              ...effectiveGableConfig,
                              count: up,
                            })
                          }
                        >
                          <Text style={styles.unitsBtnText} allowFontScaling={false}>+</Text>
                        </TouchableOpacity>
                      </>
                    );
                  })()}
                </View>
              </View>
            </View>
            {(() => {
              // Price off the REAL config, not effectiveGableConfig. That
              // fallback exists so the +/- buttons have a value to write before
              // the wall has a gable; pricing it would print a charge the
              // summary does not have, which is the same wall-step-disagrees-
              // with-summary bug this section already caused once (2026-08-24).
              if (!activeWall.gableGlass) return null;
              const count = effectiveGableConfig.count;
              if (effectiveGableConfig.glassType === "solid") {
                const opt = allOptions.find((o) =>
                  o.name.includes("Solid Wing Panel"),
                );
                if (!opt) return null;
                const solidQty = activeWallId === "B" ? 2 : 1;
                return (
                  <View style={{ gap: 8 }}>
                    <SolidStylePicker
                      value={wingSolidStyle}
                      onChange={(m) => onSolidStyleChange("wing", m)}
                    />
                    <View style={styles.priceNote}>
                      <Text style={styles.priceNoteText}>
                        Solid: <Money text={`$${opt.unit_price.toLocaleString()}`} /> ×{" "}
                        {solidQty} ={" "}
                        <Money
                          text={`$${(opt.unit_price * solidQty).toLocaleString()}`}
                        />
                      </Text>
                    </View>
                  </View>
                );
              }
              const glassOptName = getGlassOptionName(selectedWallType?.name);
              const opt = allOptions.find((o) =>
                o.name.includes(
                  glassOptName.includes("Comfort")
                    ? "Glass Comfort" // not "Comfort G1": the demo name has no G1
                    : "Uninsulated Single Pane",
                ),
              );
              if (!opt) return null;
              return (
                <View style={styles.priceNote}>
                  <Text style={styles.priceNoteText}>
                    {opt.name.includes("Comfort")
                      ? IS_DEMO ? "Insulated" : "G1 Comfort"
                      : "Single Pane"}
                    : <Money text={`$${opt.unit_price.toLocaleString()}`} /> × {count} ={" "}
                    <Money text={`$${(opt.unit_price * count).toLocaleString()}`} />
                  </Text>
                </View>
              );
            })()}
          </View>
        )}

        {hasDims && (
        <View style={styles.canvasBlock}>
          <View style={{ alignItems: "center" }}>
            <WallCanvas
              sidingHex={sidingHex}
              wall={activeWall}
              {...phoneCanvas}
              frameWidth={frameWidth}
              frameColor={dynamicFrameColor}
              roofStyle={roofStyle}
              mountHeight={mountHeight}
              defaultTransomHeightIn={defaultTransomHeightIn}
              defaultKneewallHeightIn={defaultKneewallHeightIn}
              transomSolidStyle={transomSolidStyle}
              kneewallSolidStyle={kneewallSolidStyle}
              wingSolidStyle={wingSolidStyle}
              selectedUnit={modalUnitIndex}
              onUnitPress={(i) => setModalUnitIndex(i)}
              onSwapUnits={(a, b) => onSwapUnits?.(activeWall.id, a, b)}
              onToggleSlide={(i) => onToggleSlideDir(activeWall.id, i)}
              onToggleHandle={(i) => onToggleHandleSide?.(activeWall.id, i)}
            />
            <View style={styles.canvasFooter} />
            <Text style={styles.unitWidthLbl}>{unitWidthLabel}</Text>
            <Text style={styles.tapHint}>
              Tap a unit to change type, materials, or door style
            </Text>
            {activeWall.units >= 1 && (
              <View style={{ width: "100%", gap: 4, marginTop: 4 }}>
                <Text style={styles.dimLabel}>
                  Unit and frame widths (in)
                </Text>
                <Text style={styles.sectionHint}>
                  A width you type is pinned; tap its lock to hand it back.
                  Frames start at 0. Type one and the units re-share what is
                  left.
                </Text>
                  <View style={styles.unitWidthsRow}>
                    {Array.from({ length: activeWall.units + 1 }).map((_, g) => {
                      // FRAME BOXES sit where the frames are: one at each end
                      // and one between every pair of units, in the same
                      // left-to-right order as the drawing above. Narrower and
                      // quieter than the unit boxes, so the row still reads
                      // as "the units" with the frames between them.
                      const frameBox = (
                        <FrameWidthBox
                          key={`f${g}`}
                          gap={g}
                          units={activeWall.units}
                          value={activeWall.frameWidths?.[g] ?? ""}
                          flagged={frameFlags.some((f) => f.frameIndex === g)}
                          onChange={(v) => onWallFrameWidthChange(activeWall.id, g, v)}
                          keep={!!activeWall.frameKeep?.[g]}
                          onToggleKeep={
                            allowExisting || activeWall.frameKeep?.[g]
                              ? () => onToggleFrameKeep?.(activeWall.id, g)
                              : undefined
                          }
                        />
                      );
                      if (g === activeWall.units) return frameBox;
                      const i = g;
                      const uw =
                        activeWall.unitWidths[i] ??
                        (unitSpaceIn(activeWall) > 0
                          ? String(
                              Math.round(
                                (unitSpaceIn(activeWall) / activeWall.units) * 10,
                              ) / 10,
                            )
                          : "");
                      const isLocked = activeWall.unitLocked?.[i] ?? false;
                      // ONE UNIT: its width is whatever the frames leave of
                      // the wall, so the box shows it and is not typed in --
                      // there is nothing else for a pinned width to share with.
                      const single = activeWall.units === 1;
                      return (
                        <React.Fragment key={i}>
                        {frameBox}
                        <View style={{ alignItems: "center", gap: 2 }}>
                          {/* THE LOCK IS THE WAY BACK. A width the rep types
                              is pinned and the others share what is left, and
                              before this there was no way to un-pin it (user,
                              2026-09-21) -- the wall was stuck on whatever he
                              had typed for the rest of the appointment.
                              Pressing it sends "" to the same setter, which is
                              this codebase's existing "auto" convention. */}
                          <Pressable
                            onPress={
                              isLocked
                                ? () => onWallUnitWidthChange(activeWall.id, i, null)
                                : undefined
                            }
                            disabled={!isLocked}
                            // The pill is ~46x22: small on purpose, so it cannot
                            // push the 52px width boxes out of line. hitSlop is
                            // what makes it a finger-sized target anyway.
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={`Unit ${i + 1} width`}
                            accessibilityHint={
                              isLocked
                                ? "Locked to what you typed. Activate to go back to the automatic width."
                                : undefined
                            }
                            style={[
                              styles.unitLabelRow,
                              isLocked && styles.unitLabelRowLocked,
                            ]}
                          >
                            <Text
                              style={[
                                styles.unitLabel,
                                isLocked && styles.unitLabelLocked,
                              ]}
                            >
                              U{i + 1}
                            </Text>
                            {isLocked ? (
                              <Icon name="lock" size={13} color={Colors.primary} />
                            ) : null}
                          </Pressable>
                          <TextInput
                            style={[
                              styles.unitWidthInput,
                              isLocked && styles.unitWidthInputLocked,
                              // A one-unit wall's slider limit is flagged on
                              // the WALL width (field wallWidth) -- and on
                              // the U1 box too, where the width is shown.
                              (unitFlags.some((f) => f.unitIndex === i) ||
                                (single && widthFlag)) &&
                                limitField,
                            ]}
                            value={single ? String(Math.round(unitSpaceIn(activeWall) * 10) / 10) : uw}
                            editable={!single}
                            onChangeText={(v) =>
                              onWallUnitWidthChange(activeWall.id, i, v)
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
                  {/* One note per offending unit, UNDER the row. Up to twelve
                      of these boxes sit side by side and each is about two
                      digits wide, so there is nowhere to put a sentence
                      except beneath them -- the red box says which, the note
                      says why. */}
                  {unitFlags.map((f) => (
                    <LimitNote key={f.unitIndex} message={f.message} />
                  ))}
                  {activeWall.units === 1 && widthFlag ? (
                    <LimitNote message={widthFlag.message} />
                  ) : null}
                  {frameFlags.map((f) => (
                    <LimitNote key={`f${f.frameIndex}`} message={f.message} />
                  ))}
              </View>
            )}
          </View>
        </View>
        )}

        {hasDims && sidingSlot && (
          <View style={styles.autoChipsBlock}>
            <Text style={styles.autoChipsLabel}>Siding colour</Text>
            {sidingSlot}
          </View>
        )}

        {hasDims && (autoAddedOpts.length > 0 || autoCharges.length > 0) && (
          <View style={styles.autoChipsBlock}>
            <Text style={styles.autoChipsLabel}>Auto-added</Text>
            <View style={styles.autoChipsRow}>
              {autoAddedOpts.map((opt) => (
                <View key={opt.id} style={styles.autoChip}>
                  <Icon name="check" size="xs" color={Colors.primary} />
                  <Text style={styles.autoChipText}>{opt.name}</Text>
                </View>
              ))}
              {autoCharges.map((name) => (
                <View key={name} style={styles.autoChip}>
                  <Icon name="check" size="xs" color={Colors.primary} />
                  <Text style={styles.autoChipText}>{name}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {hasDims && manualOpts.length > 0 && (
          <View style={styles.autoChipsBlock}>
            <Text style={styles.manualChipsLabel}>Manually added</Text>
            <View style={styles.autoChipsRow}>
              {manualOpts.map((opt) => {
                const qty = wallAddOns[activeWall.id]?.[opt.id];
                return (
                  <View key={opt.id} style={styles.manualChip}>
                    <Icon name="edit-3" size="xs" color={Colors.text.secondary} />
                    <Text style={styles.manualChipText}>
                      {opt.name}
                      {qty ? ` · ${qty}` : ""}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </View>

      {hasDims && (anyWallHasTransom || anyWallHasKneewall) && (
        <Collapsible
          title={`Panel details, wall ${activeWall.id}`}
          hint="Framing & splits"
          expanded={panelDetailsOpen}
          onToggle={() => setPanelDetailsOpen((o) => !o)}
        >
              {(wallHasTransom || wallHasKneewall) && (
                <View style={styles.sectionBlock}>
                  <Text style={styles.subLabel}>
                    Frame dividers, wall {activeWall.id}
                  </Text>
                  <View style={styles.splitRow}>
                    {wallHasTransom && (
                      <TouchableOpacity
                        style={[
                          styles.splitToggle,
                          activeWall.splitTransom && styles.splitToggleActive,
                        ]}
                        onPress={() =>
                          onSplitTransomChange(
                            activeWall.id,
                            !activeWall.splitTransom,
                          )
                        }
                      >
                        <Text
                          style={[
                            styles.splitToggleText,
                            activeWall.splitTransom &&
                              styles.splitToggleTextActive,
                          ]}
                        >
                          {activeWall.splitTransom
                            ? "⊟ Transom Split On"
                            : "⊞ Transom Split Off"}
                        </Text>
                      </TouchableOpacity>
                    )}
                    {wallHasKneewall && (
                      <TouchableOpacity
                        style={[
                          styles.splitToggle,
                          activeWall.splitKneewall &&
                            styles.splitToggleActiveKnee,
                        ]}
                        onPress={() =>
                          onSplitKneewallChange(
                            activeWall.id,
                            !activeWall.splitKneewall,
                          )
                        }
                      >
                        <Text
                          style={[
                            styles.splitToggleText,
                            activeWall.splitKneewall &&
                              styles.splitToggleTextActive,
                          ]}
                        >
                          {activeWall.splitKneewall
                            ? "⊟ Kneewall Split On"
                            : "⊞ Kneewall Split Off"}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}
        </Collapsible>
      )}

      {hasDims && (
        <WallAddOnsSection
          wallId={activeWall.id}
          allOptions={allOptions}
          wallAddOns={wallAddOns[activeWall.id] ?? {}}
          getDims={(optId) => getLineItemDims(`wall:${activeWall.id}:${optId}`)}
          onToggle={(optId) => onWallAddOnToggle(activeWall.id, optId)}
          onQuantityChange={(optId, qty) =>
            onWallAddOnQuantityChange(activeWall.id, optId, qty)
          }
          onDimsChange={(optId, dims, qty) => {
            onDimsOnlyChange(`wall:${activeWall.id}:${optId}`, dims);
            onWallAddOnQuantityChange(activeWall.id, optId, qty);
          }}
        />
      )}
        </>
      )}

      {modalUnitIndex !== null && (
        <PanelPickerModal
          visible={modalVisible}
          wallId={activeWall.id}
          unitIndex={modalUnitIndex}
          unitCount={activeWall.units}
          currentPanelTypeId={currentModalPanelTypeId}
          currentMaterials={currentModalMaterials}
          currentDoorStyle={currentModalDoorStyle}
          currentUnitTransomHeight={currentModalTransomHeight}
          currentUnitKneewallHeight={currentModalKneewallHeight}
          transomOk={transomAllowed(activeWall.heightIn)}
          defaultTransomHeightIn={defaultTransomHeightIn}
          defaultKneewallHeightIn={defaultKneewallHeightIn}
          frameWidth={frameWidth}
          wallSystem={wallSystem}
          transomSolidStyle={transomSolidStyle}
          kneewallSolidStyle={kneewallSolidStyle}
          onSelectType={(ptId) =>
            onWallPanelTypeChange(activeWall.id, modalUnitIndex, ptId)
          }
          onMaterialChange={(feature, material) =>
            onUnitMaterialChange(
              activeWall.id,
              modalUnitIndex,
              feature,
              material,
            )
          }
          onSolidStyleChange={(feature, m) => onSolidStyleChange(feature, m)}
          onDoorStyleChange={(style) =>
            onUnitDoorStyleChange(activeWall.id, modalUnitIndex, style)
          }
          onUnitTransomHeightChange={(v) =>
            onUnitTransomHeightChange(activeWall.id, modalUnitIndex, v)
          }
          onUnitKneewallHeightChange={(v) =>
            onUnitKneewallHeightChange(activeWall.id, modalUnitIndex, v)
          }
          onClose={() => setModalUnitIndex(null)}
        />
      )}
    </View>
  );
}

// Transom and kneewall each carry an identity colour, used on every control
// that changes them: the height field, the split toggle, the per-unit override.
// They are element identity (like the canvas material colours), not UI palette,
// which is why they are not Champion tokens.
const TRANSOM_ACCENT = "#d4a800";
const KNEEWALL_ACCENT = "#b06040";

const styles = StyleSheet.create({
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
  subLabel: {
    fontSize: FontSize.caption,
    fontWeight: "700",
    color: Colors.text.secondary,
  },
  // Wraps rather than scrolling: see the note on wallTypeChip.
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm },
  // One glass system per block, and the two gaps are FOUR TIMES apart on
  // purpose: a heading has to bind to its own chips harder than to the group
  // above it, or three headings and three rows read as six loose things. At
  // 8-inside/12-between they were within 4px of each other and the grouping
  // went soft the moment the family names got bigger.
  wallTypeGroup: { gap: Space.xs, marginTop: Space.lg },
  // THE GLASS SYSTEM IS THE HEADING, and it was the quietest thing in the
  // block (user, 2026-09-21: "the wall names should pop out more since that's
  // the important part"). It sat at FontSize.small in text.SECONDARY while
  // each chip's colour word sat at the same size in text.PRIMARY -- so the
  // VARIANT read louder than the thing the rep is actually choosing between,
  // which is the hierarchy upside down. Single Pane vs G1 Insulated is the
  // decision; white vs tan is which one of it.
  //
  // Subhead is two steps up the scale, which is what separates it from the
  // uppercase BASE WALL TYPE above without that label having to change -- it
  // reads as the category tag it already is once something outranks it.
  wallTypeGroupLabel: {
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  // flexBasis + flexGrow rather than a fixed minWidth, so the options fill
  // whatever width is available: four across on a wide iPad, two across on a
  // phone, and never one clipped in half at the right edge.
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
  wallTypeChipSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryWash,
  },
  // The colour drops to SECONDARY so it sits under its own heading rather
  // than beside it -- and that buys the selected state as well, since the one
  // chosen chip is then the only primary-coloured word in the group.
  wallTypeChipText: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  wallTypeChipTextSel: { color: Colors.primary },
  // Tabular figures: these prices stack into a column down the chip grid, and
  // proportional digits make $118 and $99 start at different places.
  wallTypeChipPrice: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
    ...Numeric,
  },
  colorPickerRow: { flexDirection: "row", gap: 10 },
  colorSwatch: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },
  colorSwatchSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
  colorDot: { width: 22, height: 22, borderRadius: Radius.md, borderWidth: 2 },
  colorSwatchLabel: {
    flex: 1,
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  colorSwatchLabelSel: { color: Colors.primary },
  colorSwatchCheck: { fontSize: FontSize.body, fontWeight: "700", color: Colors.primary },
  // The heights block. Quiet once filled; wears an alert border and tint while
  // a required value is still missing, because this is the one input in the
  // builder that is easy to walk past and fatal to the render.
  heightsBlock: {
    padding: Space.lg,
    gap: Space.sm,
    borderBottomWidth: Hairline.thin,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.surfaceAlt,
  },
  heightsBlockAlert: {
    backgroundColor: Colors.accentTint,
    borderLeftWidth: 3,
    borderLeftColor: Colors.status.failed,
  },
  heightsHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Space.sm,
  },
  // Says out loud that these two are structure-wide, not per-wall, since they
  // sit directly under a row of per-wall dimensions.
  heightsScopeTag: {
    backgroundColor: Colors.surface,
    borderWidth: Hairline.thin,
    borderColor: Colors.border,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.sm,
    paddingVertical: 2,
  },
  heightsScopeText: {
    fontSize: FontSize.micro,
    fontWeight: "700",
    color: Colors.text.tertiary,
    letterSpacing: 0.3,
  },
  heightsAlertRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  heightsAlertText: {
    flexShrink: 1,
    fontSize: FontSize.caption,
    fontWeight: "600",
    color: Colors.status.failed,
  },
  heightsLabelRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  heightsSwatch: { width: 8, height: 8, borderRadius: Radius.pill },
  dimsRow: { flexDirection: "row", gap: 20, flexWrap: "wrap" },
  dimField: { flexGrow: 1, flexBasis: 122, minWidth: 122, gap: 4 },
  dimFieldTight: { flexGrow: 0, flexBasis: "auto", minWidth: 0 },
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
  dimInputAccent: { borderColor: TRANSOM_ACCENT, borderWidth: 2 },
  dimInputAccentKnee: { borderColor: KNEEWALL_ACCENT, borderWidth: 2 },
  dimInputRequired: { borderColor: Colors.status.failed, borderWidth: 2 },
  dimConvert: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
    textAlign: "center",
    fontStyle: "italic",
  },
  canvasBlock: { padding: 14, gap: 8, alignItems: "center" },
  canvasInner: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    padding: 12,
  },
  canvasFooter: { gap: 3, alignItems: "center" },
  unitDivider: { flexShrink: 0 },
  // The arrow that floats on a sliding unit's glass. Absolutely positioned so
  // it cannot push the panel sections around -- the canvas is a scale drawing
  // and a control that changed the layout would make the wall lie.
  slidePill: {
    position: "absolute",
    alignSelf: "center",
    height: SLIDE_PILL_H,
    minWidth: SLIDE_PILL_H,
    paddingHorizontal: 4,
    borderRadius: SLIDE_PILL_H / 2,
    backgroundColor: "rgba(20,28,38,0.72)",
    alignItems: "center",
    justifyContent: "center",
  },
  // The leaf, inset inside its opening, which is what an elevation drawing
  // uses to tell a door from a window before you even find the handle. One
  // border rather than the screen builder's four bars: same two rails and
  // two stiles, a quarter of the JSX.
  doorLeaf: {
    position: "absolute",
    left: 0,
    right: 0,
    borderWidth: 3,
    justifyContent: "center",
  },
  doorLeafPair: { position: "absolute", left: 0, right: 0, flexDirection: "row" },
  doorLeafHalf: { flex: 1, justifyContent: "center" },
  doorHandle: {
    width: 4,
    borderRadius: 2,
    backgroundColor: DOOR_HANDLE_COLOR,
  },
  // On the LATCH side. Which side that is depends on the hinge, which this
  // app does not model anywhere (the contract asks for it and leaves it to
  // the rep), so it is drawn right on every door rather than guessed per
  // unit -- consistent and obviously a convention, instead of wrong half the
  // time and looking deliberate.
  doorHandleEdge: { alignSelf: "flex-end", marginRight: 5 },
  // Big enough to read as hardware, not two dots (user, 2026-10-20).
  entryHardware: { alignItems: "center", gap: 4 },
  hingedHardware: {
    position: "absolute",
    top: "48%",
    alignItems: "center",
    gap: 4,
  },
  // The pane that does NOT move. A wash rather than a different colour, so it
  // works over glass, a tint or a solid without a second palette.
  fixedPaneDim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.10)",
  },
  unit: {
    overflow: "hidden",
    flexDirection: "column",
    borderWidth: UNIT_BORDER,
    borderColor: "transparent",
  },
  unitSelected: { borderColor: "#e8621a" },
  keepLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: Colors.white,
    transform: [{ rotate: "-90deg" }],
    width: 40,
    textAlign: "center",
  },
  existingLabel: {
    fontSize: FontSize.caption,
    fontWeight: "700",
    color: Colors.white,
  },
  sectionDivider: { height: 5, flexShrink: 0 },
  dragHole: {
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: Colors.primary,
    backgroundColor: "rgba(255,255,255,0.45)",
    borderRadius: 3,
  },
  dragPreview: { opacity: 0.5 },
  dragGhost: {
    position: "absolute",
    opacity: 0.9,
    transform: [{ scale: 1.04 }],
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    zIndex: 10,
  },
  sectionSplit: { flexDirection: "row", overflow: "hidden" },
  sectionHalf: { flex: 1 },
  unitWidthLbl: { fontSize: FontSize.caption, color: Colors.text.tertiary },
  tapHint: { fontSize: FontSize.small, color: Colors.text.tertiary, fontStyle: "italic" },
  autoChipsBlock: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    gap: 6,
    borderTopWidth: 0.5,
    borderTopColor: Colors.border,
    paddingTop: 10,
  },
  autoChipsLabel: {
    fontSize: FontSize.small,
    fontWeight: "700",
    color: Colors.primary,
  },
  autoChipsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  autoChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.primaryTint,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: Colors.primary,
    // A long name wraps inside its chip: "Underbuild Wall Up Charge (4" and
    // 6" rooms)" ran past the card on a 320-wide phone (device sweep).
    maxWidth: "100%",
  },
  autoChipText: { flexShrink: 1, fontSize: FontSize.caption, fontWeight: "600", color: Colors.primary },
  // What the rep ticked under Additional options: neutral and outlined, so it
  // never reads as something the app added (and not the accent, which is red).
  manualChipsLabel: { fontSize: FontSize.small, fontWeight: "700", color: Colors.text.secondary },
  manualChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.surface,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    maxWidth: "100%",
  },
  manualChipText: { flexShrink: 1, fontSize: FontSize.caption, fontWeight: "600", color: Colors.text.primary },
  splitRow: { flexDirection: "row", gap: 8 },
  splitToggle: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
    alignItems: "center",
  },
  splitToggleActive: { borderColor: TRANSOM_ACCENT, backgroundColor: "#fffbe6" },
  splitToggleActiveKnee: { borderColor: KNEEWALL_ACCENT, backgroundColor: "#fdf2ee" },
  splitToggleText: {
    fontSize: FontSize.caption,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  splitToggleTextActive: { color: "#7a5800" },
  gableBlockHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 14,
  },
  gableToggle: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },
  gableToggleActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
  gableToggleText: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  gableToggleTextActive: { color: Colors.primary },
  gableControls: {
    padding: 14,
    paddingTop: 0,
    gap: 10,
    borderTopWidth: 0.5,
    borderTopColor: Colors.border,
  },
  gableRow: { flexDirection: "row", gap: 14 },
  priceNote: {
    backgroundColor: Colors.primaryTint,
    borderRadius: Radius.sm,
    padding: 10,
    alignItems: "center",
  },
  priceNoteText: { fontSize: FontSize.small, fontWeight: "600", color: Colors.primary },
  toggleRow: { flexDirection: "row", gap: 6 },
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
  unitsBtnOff: { opacity: 0.35 },
  unitsBtn: {
    // 34 + a 22 count + 34 + the border = 92, which still fits beside Width
    // and Height on a Pro Max (two 122 fields, two 20 gaps, 376 across).
    width: 34,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    // No background of its own — the row is white and a grey button beside a
    // white count reads as two different controls.
    // RNW focuses a Touchable on click and the browser leaves its focus ring
    // sitting on the button after the press. The row is already bordered.
    outlineStyle: "none" as any,
  },
  unitsBtnText: {
    fontSize: FontSize.sectionTitle,
    fontWeight: "400",
    color: Colors.text.secondary,
  },
  unitsCount: {
    // NOT flex: 1 (user, 2026-12-10, on an iPhone: the stepper showed no
    // number). flex: 1 is a basis of 0, and this row is only as wide as its
    // contents, so on iOS the count got no width at all; a browser sizes it to
    // its text, so it only showed on the device (the cut-off buttons' bug,
    // Button.tsx). A floor that holds "12" and grow from there.
    flexGrow: 1,
    minWidth: 22,
    textAlign: "center",
    fontSize: FontSize.label,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "80%",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 20,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  sheetTitle: { fontSize: FontSize.label, fontWeight: "700", color: Colors.text.primary },
  sheetSub: { fontSize: FontSize.small, color: Colors.text.tertiary, marginTop: 2 },
  doneBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: Radius.sm,
  },
  doneBtnText: { fontSize: FontSize.callout, fontWeight: "600", color: "#fff" },
  sheetBody: { padding: 14, paddingBottom: 36, gap: 16 },
  materialsBlock: {
    backgroundColor: Colors.background,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    gap: 8,
  },
  materialsTitle: {
    fontSize: FontSize.body,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  materialsSub: { fontSize: FontSize.caption, color: Colors.text.tertiary, marginTop: -4 },
  materialsRow: { flexDirection: "row", gap: 16 },
  materialToggle: { flex: 1, gap: 6 },
  materialToggleLabel: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  heightOverrideBlock: {
    backgroundColor: Colors.background,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    gap: 8,
  },
  overrideHint: { fontSize: FontSize.small, color: Colors.text.tertiary, marginTop: -4 },
  overrideInput: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: TRANSOM_ACCENT,
    padding: 8,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
    textAlign: "center",
  },
  doorStyleBlock: {
    backgroundColor: Colors.background,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    gap: 8,
  },
  // One row whatever the count (3 on a 4", 4 on a 6"): stacked, a style read
  // as a second question (user, 2026-10-20).
  doorStyleRow: { flexDirection: "row", gap: 6 },
  doorStyleBtn: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: "center",
    gap: 3,
  },
  doorStyleBtnActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
  doorStyleBtnText: {
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  doorStyleBtnTextActive: { color: Colors.primary },
  gridTitle: { fontSize: FontSize.body, fontWeight: "700", color: Colors.text.primary },
  modalGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  modalOption: {
    width: "30%",
    flexGrow: 1,
    backgroundColor: Colors.background,
    borderRadius: Radius.md,
    borderWidth: 2,
    borderColor: Colors.border,
    padding: 12,
    alignItems: "center",
    gap: 10,
    position: "relative",
  },
  modalOptionSelected: { borderColor: Colors.primary, backgroundColor: Colors.primaryWash },
  modalPreview: {
    width: 52,
    height: 110,
    backgroundColor: FRAME_COLOR,
    borderRadius: 4,
    overflow: "hidden",
    flexDirection: "column",
  },
  previewSection: { alignItems: "center", justifyContent: "center" },
  previewDivider: { height: 4, backgroundColor: FRAME_COLOR, flexShrink: 0 },
  modalOptionLabel: {
    fontSize: FontSize.caption,
    fontWeight: "500",
    color: Colors.text.secondary,
    textAlign: "center",
    lineHeight: 17,
  },
  modalOptionLabelSel: { color: Colors.primary, fontWeight: "700" },
  checkBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  checkBadgeText: { fontSize: FontSize.caption, fontWeight: "700", color: "#fff" },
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
  // A BUTTON when the unit is pinned, and it has to read as one from
  // across a table: the lock used to be an 11pt tertiary glyph, the quietest
  // mark on the screen, for the only control that can undo a pin. Tinted
  // pill + the brand colour + the label going bold, which is the same
  // selected-state recipe the wall-type chips use.
  unitLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  unitLabelRowLocked: { backgroundColor: Colors.primaryTint },
  unitLabel: { fontSize: FontSize.small, color: Colors.text.tertiary },
  unitLabelLocked: { color: Colors.primary, fontWeight: "700" },
  // Wraps instead of scrolling sideways: a per-unit width input that is off
  // screen with no scrollbar is an input nobody fills in.
  unitWidthsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Space.sm,
    paddingVertical: Space.xs,
  },
  unitWidthInputLocked: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
});
