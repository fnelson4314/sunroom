import Money from "@/components/ui/Money";
import LineItemRow from "@/components/configure/LineItemRow";
import WallTabs from "@/components/configure/WallTabs";
import { fitCanvasToBox } from "@/components/configure/wallCanvasMath";
import Collapsible from "@/components/ui/Collapsible";
import FtInInput from "@/components/ui/FtInInput";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import type {
  DoorStyle,
  GableGlassConfig,
  Option,
  SlideDir,
  SolidMaterial,
  UnitMaterials,
  WallSelection,
} from "@/hooks/useConfigureState";
import {
  DEFAULT_SLIDE_DIR,
  frameColorsFor,
  GABLE_PANE_MAX,
  gableGlassTypeForWallType,
  gablePaneCount,
  stepGablePaneCount,
  groupWallTypes,
  inToFtLabel,
  operableSideFor,
  unitSlides,
  wallTypeColorLabel,
} from "@/hooks/useConfigureState";
import React, { useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SolidFill, SolidStylePicker } from "./solids";

export type PanelSection =
  | "glass"
  | "glass-op"
  | "transom"
  | "kneewall"
  | "door"
  | "solid";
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
];

export const FEATURE_OPTION_KEYWORDS: Record<string, string> = {
  transom: "Transom Glass",
  kneewall: "Kneewall Glass",
  solid: "Solid Wing Panel",
  door_single: "Cambridge Door Single",
  door_double: "Cambridge Double Door",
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
  "Storm Door",
  // Auto-calculated for under-existing rooms from the wall dimensions
  // (getUnderbuildCharge in useConfigureState) — never hand-entered.
  "Underbuild Wall Up Charge",
  // Auto-calculated from the vinyl/hardieboard solid sections (sidingSqFt) —
  // never hand-entered, or it double-charges what the config already implies.
  "Bead Board",
];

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
const SOLID_COLOR = "#e8dfd0";

const SECTION_BG: Record<PanelSection, string> = {
  glass: GLASS_BLUE,
  "glass-op": OPER_BLUE,
  transom: GLASS_BLUE,
  kneewall: GLASS_BLUE,
  door: DOOR_BLUE,
  solid: SOLID_COLOR,
};
const DIVIDER_WIDTH: Record<string, number> = {
  "2_inch": 4,
  "4_inch": 7,
  "6_inch": 11,
};
const DOOR_STYLES_WITH_SPLIT: DoorStyle[] = ["sliding", "french"];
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
  kingDivIdx = -1,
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
  kingDivIdx?: number;
}) {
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
  const shapeHeight = triangleHeightPx + flatSectionPx;
  const E =
    shapeHeight > 0 ? ((triangleHeightPx / shapeHeight) * 100).toFixed(1) : "0";

  let clipPath: string;
  if (wallId === "B") {
    clipPath =
      flatSectionPx === 0
        ? "polygon(50% 0%, 100% 100%, 0% 100%)"
        : `polygon(50% 0%, 100% ${E}%, 100% 100%, 0% 100%, 0% ${E}%)`;
  } else if (wallId === "A") {
    if (roofStyle === "studio") {
      clipPath =
        flatSectionPx === 0
          ? "polygon(0% 0%, 100% 100%, 0% 100%)"
          : `polygon(100% ${E}%, 100% 100%, 0% 100%, 0% 0%)`;
    } else {
      clipPath =
        flatSectionPx === 0
          ? "polygon(100% 0%, 100% 100%, 0% 100%)"
          : `polygon(100% 0%, 100% 100%, 0% 100%, 0% ${E}%)`;
    }
  } else {
    if (roofStyle === "studio") {
      clipPath =
        flatSectionPx === 0
          ? "polygon(100% 0%, 100% 100%, 0% 100%)"
          : `polygon(100% 0%, 100% 100%, 0% 100%, 0% ${E}%)`;
    } else {
      clipPath =
        flatSectionPx === 0
          ? "polygon(0% 0%, 100% 100%, 0% 100%)"
          : `polygon(100% ${E}%, 100% 100%, 0% 100%, 0% 0%)`;
    }
  }

  const isSolid = config.glassType === "solid";
  const glassColor = isSolid ? SOLID_COLOR : GLASS_BLUE;

  return (
    <View
      style={{
        width: innerWidth,
        height: shapeHeight,
        backgroundColor: "transparent",
      }}
    >
      <View
        style={[
          {
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            overflow: "hidden",
          },
          { clipPath } as any,
        ]}
      >
        {/* Background — must come BEFORE dividers so dividers render on top */}
        {isSolid ? (
          <SolidFill
            width={innerWidth}
            height={shapeHeight}
            material={config.solidStyle ?? "panel"}
            areaHeightIn={String(Math.round(riseFt * 12))}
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
              backgroundColor: glassColor,
            }}
          />
        )}
        {/* Gable pane dividers sit DIRECTLY ABOVE the wall's unit dividers, so each
            lines up with the frame beneath it (user request). One per wall divider;
            the one nearest centre is the KING, the rest DECOR pane dividers. Mirrors
            buildGable in scene.html — keep the two in sync. */}
        {(() => {
          const KING = Math.round(frameWidth * 1.7);
          const DECOR = Math.max(1, Math.round(frameWidth * 1.0));
          const divs = dividerXPositions ?? [];
          const mullions: { x: number; w: number }[] = divs.map((x, i) => ({
            x,
            w: i === kingDivIdx ? KING : DECOR,
          }));
          return mullions.map((m, i) => (
            <View
              key={i}
              style={{
                position: "absolute",
                left: m.x,
                top: 0,
                bottom: 0,
                width: m.w,
                backgroundColor: frameColor,
                transform: [{ translateX: -m.w / 2 }],
              }}
            />
          ));
        })()}
      </View>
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
}) {
  const def = PANEL_TYPES.find((p) => p.id === panelTypeId) ?? PANEL_TYPES[0];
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
  const glassSec: PanelSection = def.sections.includes("glass-op")
    ? "glass-op"
    : def.sections.includes("door")
      ? "door"
      : "glass";
  const glassBg = SECTION_BG[glassSec];
  const showGlassDivider =
    isOperational || (isDoor && DOOR_STYLES_WITH_SPLIT.includes(doorStyle));
  // Which half is the moving one. The pane that does NOT move is dimmed, so
  // the wall reads at a glance as a row of arrows over the panes that travel --
  // the arrow says the direction, the dimming says which pane it applies to.
  const movingSide = slideDir ? operableSideFor(slideDir) : null;
  // Where the glass band sits inside the unit, for the arrow that floats on it.
  const glassTop = unitHasTransom ? transomPx + DIVIDER_H : 0;
  const transomBg = materials.transom === "solid" ? SOLID_COLOR : GLASS_BLUE;
  const kneewallBg = materials.kneewall === "solid" ? SOLID_COLOR : GLASS_BLUE;

  return (
    <TouchableOpacity
      style={[
        styles.unit,
        isSelected && styles.unitSelected,
        unitWidthPx !== undefined
          ? { flex: undefined, width: unitWidthPx }
          : {},
      ]}
      onPress={onPress}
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
                  width={(unitWidthPx ?? 80) / 2}
                  height={transomPx}
                  material={transomSolidStyle}
                  areaHeightIn={transomHeightIn || "18"}
                  baseColor={SOLID_COLOR}
                />
              ) : (
                <View
                  style={[styles.sectionHalf, { backgroundColor: transomBg }]}
                />
              )}
              <View
                style={{ width: frameWidth, backgroundColor: frameColor }}
              />
              {materials.transom === "solid" ? (
                <SolidFill
                  width={(unitWidthPx ?? 80) / 2}
                  height={transomPx}
                  material={transomSolidStyle}
                  areaHeightIn={transomHeightIn || "18"}
                  baseColor={SOLID_COLOR}
                />
              ) : (
                <View
                  style={[styles.sectionHalf, { backgroundColor: transomBg }]}
                />
              )}
            </View>
          ) : materials.transom === "solid" ? (
            <SolidFill
              width={unitWidthPx ?? 80}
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
                backgroundColor: transomBg,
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
          <View style={[styles.sectionHalf, { backgroundColor: glassBg }]}>
            {movingSide === "right" && <View style={styles.fixedPaneDim} />}
          </View>
          <View style={{ width: frameWidth, backgroundColor: frameColor }} />
          <View style={[styles.sectionHalf, { backgroundColor: glassBg }]}>
            {movingSide === "left" && <View style={styles.fixedPaneDim} />}
          </View>
        </View>
      ) : (
        <View
          style={{ height: glassPx, flexShrink: 0, backgroundColor: glassBg }}
        />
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
                  width={(unitWidthPx ?? 80) / 2}
                  height={kneewallPx}
                  material={kneewallSolidStyle}
                  areaHeightIn={kneewallHeightIn || "24"}
                  baseColor={SOLID_COLOR}
                />
              ) : (
                <View
                  style={[styles.sectionHalf, { backgroundColor: kneewallBg }]}
                />
              )}
              <View
                style={{ width: frameWidth, backgroundColor: frameColor }}
              />
              {materials.kneewall === "solid" ? (
                <SolidFill
                  width={(unitWidthPx ?? 80) / 2}
                  height={kneewallPx}
                  material={kneewallSolidStyle}
                  areaHeightIn={kneewallHeightIn || "24"}
                  baseColor={SOLID_COLOR}
                />
              ) : (
                <View
                  style={[styles.sectionHalf, { backgroundColor: kneewallBg }]}
                />
              )}
            </View>
          ) : materials.kneewall === "solid" ? (
            <SolidFill
              width={unitWidthPx ?? 80}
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
                backgroundColor: kneewallBg,
              }}
            />
          )}
        </>
      )}
    </TouchableOpacity>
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
  currentSlideDir,
  onToggleSlideDir,
  onUnitTransomHeightChange,
  onUnitKneewallHeightChange,
  onClose,
}: {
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
  currentSlideDir: SlideDir;
  onToggleSlideDir: (unitIndex: number) => void;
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
                    {DOOR_STYLES_WITH_SPLIT.includes(style) && (
                      <Text style={styles.doorStyleSplitBadge}>split</Text>
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
          {unitSlides(currentPanelTypeId, currentDoorStyle) && (
            <View style={styles.doorStyleBlock}>
              <Text style={styles.materialsTitle}>Which Way It Slides</Text>
              <Text style={styles.materialsSub}>
                As the customer sees it, standing outside
              </Text>
              <View style={styles.doorStyleRow}>
                {(["left", "right"] as SlideDir[]).map((dir) => {
                  const on = currentSlideDir === dir;
                  return (
                    <TouchableOpacity
                      key={dir}
                      style={[
                        styles.doorStyleBtn,
                        on && styles.doorStyleBtnActive,
                      ]}
                      onPress={() => {
                        // A toggle behind two buttons: pressing the one already
                        // chosen must do NOTHING, or the pair behaves like a
                        // flip-flop and the rep cannot tell what they picked.
                        if (!on) onToggleSlideDir(0);
                      }}
                    >
                      <Icon
                        name={dir === "left" ? "arrow-left" : "arrow-right"}
                        size={14}
                        color={on ? Colors.white : Colors.text.secondary}
                      />
                      <Text
                        style={[
                          styles.doorStyleBtnText,
                          on && styles.doorStyleBtnTextActive,
                        ]}
                      >
                        Slides {dir}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}
          <Text style={styles.gridTitle}>Panel Type</Text>
          <View style={styles.modalGrid}>
            {PANEL_TYPES.map((pt) => {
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
  const addOnOptions = allOptions.filter((o) => {
    if (o.category !== "wall_type") return false;
    return !VISUALLY_HANDLED_KEYWORDS.some((kw) =>
      o.name.toLowerCase().includes(kw.toLowerCase()),
    );
  });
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
      <View style={{ padding: 14, gap: 8 }}>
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
      </View>
    </Collapsible>
  );
}

interface WallBuilderProps {
  walls: WallSelection[];
  wallSystem: "2_inch" | "4_inch" | "6_inch" | null;
  roofStyle: string | null;
  mountHeight: string;
  allOptions: Option[];
  selectedWallType: Option | null;
  wallAddOns: Record<string, Record<string, string>>;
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
  onWallUnitWidthChange: (
    wallId: "A" | "B" | "C",
    unitIndex: number,
    value: string,
  ) => void;
}

const FRAME_COLORS = {
  white: { frame: "#d0d0d0", swatch: "#e8e8e8", label: "White" },
  // A true light tan — neutral/warm, not the yellow-cream used before (user
  // 2026-08-08). Blue channel raised to pull the yellow out; slightly lighter.
  tan: { frame: "#e0d8c8", swatch: "#ece6da", label: "Tan" },
  bronze: { frame: "#3e2810", swatch: "#6b4228", label: "Bronze" },
} as const;

function getFrameColor(wallColor: "white" | "tan" | "bronze" | null): string {
  if (!wallColor) return FRAME_COLORS.white.frame;
  return FRAME_COLORS[wallColor].frame;
}

export default function WallBuilder({
  walls,
  wallSystem,
  roofStyle,
  mountHeight,
  allOptions,
  selectedWallType,
  wallAddOns,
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
  const [modalUnitIndex, setModalUnitIndex] = useState<number | null>(null);
  const [panelDetailsOpen, setPanelDetailsOpen] = useState(true);

  const activeWall = walls.find((w) => w.id === activeWallId) ?? walls[0];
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

  const CANVAS_MAX_WIDTH = 680;
  const wallWIn = parseFloat(activeWall?.widthIn || "0") || 0;
  const wallHIn = parseFloat(activeWall?.heightIn || "0") || 0;
  const wallWFt = wallWIn / 12;
  const wallHFt = wallHIn / 12;
  const aspectRatio = wallWFt > 0 && wallHFt > 0 ? wallWFt / wallHFt : 2;
  // Fit the wall's TRUE aspect inside a max box — same fix as ScreenRoomBuilder.
  // Pinning the width and only flexing a capped height drew tall walls far wider
  // than they are (84w × 102h rendered at 680/480 ≈ 1.4:1, not its real 0.82:1).
  const CANVAS_MAX_HEIGHT = 480;
  const CANVAS_MIN_WIDTH = 220; // keeps units tappable on extremely narrow walls
  const { width: canvasWidth, height: canvasHeight } = fitCanvasToBox(
    aspectRatio,
    CANVAS_MAX_WIDTH,
    CANVAS_MAX_HEIGHT,
    CANVAS_MIN_WIDTH,
  );
  const canvasInnerHeight = canvasHeight - 24;
  const pricingWFt = ceilFt(activeWall?.widthIn || "");
  const pricingHFt = ceilFt(activeWall?.heightIn || "");
  const pricingSqFt = pricingWFt * pricingHFt;
  const wallHeightFtStr = wallHFt > 0 ? String(wallHFt) : "";
  const unitWidthLabel =
    wallWIn > 0 && activeWall
      ? `${Math.round(wallWIn / activeWall.units)}" per unit`
      : "per unit";

  // Proportional unit pixel widths — mirrors ScreenRoomBuilder logic exactly
  const CANVAS_PADDING = 12;
  const availableForUnits =
    canvasWidth - 2 * CANVAS_PADDING - (activeWall.units - 1) * frameWidth;
  const rawWidths =
    activeWall.unitWidths.length === activeWall.units
      ? activeWall.unitWidths
      : Array(activeWall.units).fill(
          wallWIn > 0 ? String(wallWIn / activeWall.units) : "1",
        );
  const totalUnitIn =
    rawWidths.reduce(
      (s, w) => s + (parseFloat(w) || wallWIn / activeWall.units || 1),
      0,
    ) || 1;
  const unitPixelWidths = Array.from({ length: activeWall.units }, (_, i) => {
    const uw = parseFloat(rawWidths[i]) || wallWIn / activeWall.units || 1;
    return Math.max(10, Math.round((uw / totalUnitIn) * availableForUnits));
  });

  // Every between-unit divider x-position on the canvas (one per unit boundary),
  // plus the total pixel span the units occupy (for even-spacing the gable panes).
  const unitDivXPositions: number[] = [];
  let unitsSpanPx = 0;
  {
    let cumX = CANVAS_PADDING;
    for (let i = 0; i < unitPixelWidths.length; i++) {
      cumX += unitPixelWidths[i];
      if (i < unitPixelWidths.length - 1) {
        unitDivXPositions.push(Math.round(cumX + frameWidth / 2));
        cumX += frameWidth;
      }
    }
    unitsSpanPx = cumX - CANVAS_PADDING;
  }

  // Gable pane dividers: panes == units → every unit divider (1:1 aligned);
  // otherwise → even symmetric spacing. Same rule as scene.html's
  // gablePaneDividers so the 2D preview and 3D composite match.
  const previewPaneCount =
    activeWall?.gableGlass?.count ?? unitDivXPositions.length + 1;
  const gableDivXPositions = gableDividerXs(
    unitDivXPositions,
    previewPaneCount,
    CANVAS_PADDING,
    unitsSpanPx,
  );

  // King post = the drawn gable divider nearest centre (only wall B has a centred
  // peak). Widen the SAME unit divider on the wall below so the thick post and its
  // gable mullion read as one continuous member even when panes < units.
  const isBGable = activeWall?.id === "B" && roofStyle === "gable";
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

  const autoAddedKeys = Object.keys(wallAddOns[activeWall?.id ?? ""] ?? {});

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

      <View style={styles.sectionCard}>
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionLabel}>
            Dimensions, wall {activeWall.id}
          </Text>
          <View style={styles.dimsRow}>
            <View style={styles.dimField}>
              <Text style={styles.dimLabel}>Width</Text>
              <FtInInput
                style={styles.dimInput}
                value={activeWall.widthIn}
                onChangeText={(v) =>
                  onDimensionChange(activeWall.id, "widthIn", v)
                }
              />
            </View>
            <View style={styles.dimField}>
              <Text style={styles.dimLabel}>Height</Text>
              <FtInInput
                style={styles.dimInput}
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
                  style={[
                    styles.unitsBtn,
                    activeWall.units <= 1 && styles.unitsBtnOff,
                  ]}
                  disabled={activeWall.units <= 1}
                  onPress={() =>
                    onWallUnitsChange(activeWall.id, activeWall.units - 1)
                  }
                >
                  <Text style={styles.unitsBtnText}>−</Text>
                </TouchableOpacity>
                <Text style={styles.unitsCount}>{activeWall.units}</Text>
                <TouchableOpacity
                  style={[
                    styles.unitsBtn,
                    activeWall.units >= 12 && styles.unitsBtnOff,
                  ]}
                  disabled={activeWall.units >= 12}
                  onPress={() =>
                    onWallUnitsChange(activeWall.id, activeWall.units + 1)
                  }
                >
                  <Text style={styles.unitsBtnText}>+</Text>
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
                          <Text style={styles.unitsBtnText}>−</Text>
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
                          <Text style={styles.unitsBtnText}>+</Text>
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
                    ? "Comfort G1"
                    : "Uninsulated Single Pane",
                ),
              );
              if (!opt) return null;
              return (
                <View style={styles.priceNote}>
                  <Text style={styles.priceNoteText}>
                    {opt.name.includes("Comfort")
                      ? "G1 Comfort"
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
            {activeWall.gableGlass && (
              <GableGlassShape
                wallId={activeWall.id}
                roofStyle={roofStyle}
                wallHeightFt={wallHeightFtStr}
                // mountHeight state is INCHES; this prop parses as feet
                mountHeightFt={String((parseFloat(mountHeight) || 0) / 12)}
                transomHeightIn={
                  activeWall.unitTransomHeights[0] || defaultTransomHeightIn
                }
                wallHasTransom={wallHasTransom}
                config={{ ...activeWall.gableGlass, solidStyle: wingSolidStyle }}
                innerWidth={canvasWidth}
                frameWidth={frameWidth}
                frameColor={dynamicFrameColor}
                canvasInnerHeight={canvasInnerHeight}
                dividerXPositions={gableDivXPositions}
                kingDivIdx={gableKingIdx}
              />
            )}
            <View
              style={{
                width: canvasWidth,
                height: canvasHeight,
                backgroundColor: dynamicFrameColor,
                borderTopLeftRadius: activeWall.gableGlass ? 0 : 8,
                borderTopRightRadius: activeWall.gableGlass ? 0 : 8,
                borderBottomLeftRadius: 8,
                borderBottomRightRadius: 8,
                overflow: "hidden",
              }}
            >
              <View style={styles.canvasInner}>
                {activeWall.panelTypes.map((ptId, i) => {
                  const effectiveTransomH =
                    activeWall.unitTransomHeights[i] || defaultTransomHeightIn;
                  const effectiveKneewallH =
                    activeWall.unitKneewallHeights[i] ||
                    defaultKneewallHeightIn;
                  const doorStyle: DoorStyle =
                    activeWall.unitDoorStyles[i] ?? "sliding";
                  return (
                    <React.Fragment key={i}>
                      {i > 0 && (
                        <View
                          style={[
                            styles.unitDivider,
                            {
                              width:
                                i - 1 === kingDivIdx
                                  ? Math.round(frameWidth * 1.7)
                                  : frameWidth,
                              backgroundColor: dynamicFrameColor,
                            },
                          ]}
                        />
                      )}
                      <PanelUnit
                        panelTypeId={ptId}
                        materials={
                          activeWall.unitMaterials[i] ?? {
                            transom: "glass",
                            kneewall: "glass",
                          }
                        }
                        isSelected={modalUnitIndex === i}
                        splitTransom={activeWall.splitTransom}
                        splitKneewall={activeWall.splitKneewall}
                        doorStyle={doorStyle}
                        frameWidth={frameWidth}
                        frameColor={dynamicFrameColor}
                        wallHeightFt={wallHeightFtStr}
                        transomHeightIn={effectiveTransomH}
                        kneewallHeightIn={effectiveKneewallH}
                        canvasInnerHeight={canvasInnerHeight}
                        unitWidthPx={unitPixelWidths[i]}
                        transomSolidStyle={transomSolidStyle}
                        kneewallSolidStyle={kneewallSolidStyle}
                        onPress={() => setModalUnitIndex(i)}
                        slideDir={
                          unitSlides(ptId, doorStyle)
                            ? (activeWall.unitSlideDirs?.[i] ??
                              DEFAULT_SLIDE_DIR)
                            : undefined
                        }
                        onToggleSlide={() =>
                          onToggleSlideDir(activeWall.id, i)
                        }
                      />
                    </React.Fragment>
                  );
                })}
              </View>
            </View>
            <View style={styles.canvasFooter} />
            <Text style={styles.unitWidthLbl}>{unitWidthLabel}</Text>
            <Text style={styles.tapHint}>
              Tap a unit to change type, materials, or door style
            </Text>
            {activeWall.units > 1 && (
              <View style={{ width: "100%", gap: 4, marginTop: 4 }}>
                <Text style={styles.dimLabel}>
                  Adjust individual unit widths (in)
                </Text>
                  <View style={styles.unitWidthsRow}>
                    {Array.from({ length: activeWall.units }).map((_, i) => {
                      const uw =
                        activeWall.unitWidths[i] ??
                        (wallWIn > 0
                          ? String(
                              Math.round((wallWIn / activeWall.units) * 10) /
                                10,
                            )
                          : "");
                      const isLocked = activeWall.unitLocked?.[i] ?? false;
                      return (
                        <View key={i} style={{ alignItems: "center", gap: 2 }}>
                          <View style={styles.unitLabelRow}>
                            <Text
                              style={{
                                fontSize: FontSize.small,
                                color: Colors.text.tertiary,
                              }}
                            >
                              U{i + 1}
                            </Text>
                            {isLocked ? (
                              <Icon name="lock" size={11} color={Colors.text.tertiary} />
                            ) : null}
                          </View>
                          <TextInput
                            style={[
                              styles.unitWidthInput,
                              isLocked && styles.unitWidthInputLocked,
                            ]}
                            value={uw}
                            onChangeText={(v) =>
                              onWallUnitWidthChange(activeWall.id, i, v)
                            }
                            keyboardType="decimal-pad"
                          />
                        </View>
                      );
                    })}
                  </View>
              </View>
            )}
          </View>
        </View>
        )}

        {hasDims && autoAddedKeys.length > 0 && (
          <View style={styles.autoChipsBlock}>
            <Text style={styles.autoChipsLabel}>Auto-added</Text>
            <View style={styles.autoChipsRow}>
              {autoAddedKeys.map((optId) => {
                const opt = allOptions.find((o) => o.id === optId);
                if (!opt) return null;
                return (
                  <View key={optId} style={styles.autoChip}>
                    <Icon name="check" size="xs" color={Colors.primary} />
                    <Text style={styles.autoChipText}>{opt.name}</Text>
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
          currentSlideDir={
            activeWall.unitSlideDirs?.[modalUnitIndex] ?? DEFAULT_SLIDE_DIR
          }
          onToggleSlideDir={() =>
            onToggleSlideDir(activeWall.id, modalUnitIndex)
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
    borderRadius: 14,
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
  sectionLabel: {
    fontSize: FontSize.small,
    fontWeight: "700",
    color: Colors.text.primary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  sectionHint: { fontSize: FontSize.caption, color: Colors.text.tertiary },
  subLabel: {
    fontSize: FontSize.caption,
    fontWeight: "700",
    color: Colors.text.secondary,
  },
  // Wraps rather than scrolling: see the note on wallTypeChip.
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm },
  // One glass system per block. The gap between blocks is wider than the gap
  // between the chips inside one, so the grouping reads without a divider.
  wallTypeGroup: { gap: 6, marginTop: Space.sm },
  wallTypeGroupLabel: {
    fontSize: FontSize.small,
    fontWeight: "700",
    color: Colors.text.secondary,
  },
  // flexBasis + flexGrow rather than a fixed minWidth, so the options fill
  // whatever width is available: four across on a wide iPad, two across on a
  // phone, and never one clipped in half at the right edge.
  wallTypeChip: {
    backgroundColor: Colors.background,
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
    backgroundColor: Colors.primaryTint,
  },
  wallTypeChipText: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  wallTypeChipTextSel: { color: Colors.primary },
  wallTypeChipPrice: { fontSize: FontSize.small, color: Colors.text.tertiary },
  colorPickerRow: { flexDirection: "row", gap: 10 },
  colorSwatch: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },
  colorSwatchSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
  colorDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2 },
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
    backgroundColor: Colors.background,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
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
  // The pane that does NOT move. A wash rather than a different colour, so it
  // works over glass, a tint or a solid without a second palette.
  fixedPaneDim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.10)",
  },
  unit: {
    borderRadius: 3,
    overflow: "hidden",
    flexDirection: "column",
    borderWidth: 3,
    borderColor: "transparent",
  },
  unitSelected: { borderColor: "#e8621a" },
  sectionDivider: { height: 5, flexShrink: 0 },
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
  },
  autoChipText: { fontSize: FontSize.caption, fontWeight: "600", color: Colors.primary },
  splitRow: { flexDirection: "row", gap: 8 },
  splitToggle: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 8,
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
    borderRadius: 7,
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
    borderRadius: 8,
    padding: 10,
    alignItems: "center",
  },
  priceNoteText: { fontSize: FontSize.small, fontWeight: "600", color: Colors.primary },
  toggleRow: { flexDirection: "row", gap: 6 },
  toggleBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: "center",
  },
  toggleBtnActive: { borderColor: "#e8621a", backgroundColor: "#FFF4EE" },
  toggleBtnText: {
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  toggleBtnTextActive: { color: "#e8621a" },
  unitsRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  unitsBtnOff: { opacity: 0.35 },
  unitsBtn: {
    width: 38,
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
    flex: 1,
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
    borderRadius: 8,
  },
  doneBtnText: { fontSize: FontSize.callout, fontWeight: "600", color: "#fff" },
  sheetBody: { padding: 14, paddingBottom: 36, gap: 16 },
  materialsBlock: {
    backgroundColor: Colors.background,
    borderRadius: 10,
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
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    gap: 8,
  },
  overrideHint: { fontSize: FontSize.small, color: Colors.text.tertiary, marginTop: -4 },
  overrideInput: {
    backgroundColor: Colors.surface,
    borderRadius: 7,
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
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    gap: 8,
  },
  doorStyleRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  doorStyleBtn: {
    flex: 1,
    minWidth: "45%",
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 8,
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
  doorStyleSplitBadge: {
    fontSize: FontSize.micro,
    fontWeight: "700",
    color: Colors.text.tertiary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  gridTitle: { fontSize: FontSize.body, fontWeight: "700", color: Colors.text.primary },
  modalGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  modalOption: {
    width: "30%",
    flexGrow: 1,
    backgroundColor: Colors.background,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.border,
    padding: 12,
    alignItems: "center",
    gap: 10,
    position: "relative",
  },
  modalOptionSelected: { borderColor: "#e8621a", backgroundColor: "#FFF4EE" },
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
  modalOptionLabelSel: { color: "#e8621a", fontWeight: "700" },
  checkBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#e8621a",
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
  unitLabelRow: { flexDirection: "row", alignItems: "center", gap: 3 },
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
