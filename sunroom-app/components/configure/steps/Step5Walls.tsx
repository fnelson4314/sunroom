import ScreenRoomBuilder from "@/components/configure/ScreenRoomBuilder";
import SidingMatch from "@/components/configure/SidingMatch";
import { SidingColor } from "@/components/configure/solids";
import { useDesignSession } from "@/contexts/DesignSession";
import { SIDING_MATCH } from "@/utils/sidingColor";
import WallBuilder, {
  canvasRoofStyle,
  FEATURE_OPTION_KEYWORDS,
  PANEL_TYPES,
} from "@/components/configure/WallBuilder";
import FieldLabel from "@/components/ui/FieldLabel";
import FtInInput from "@/components/ui/FtInInput";
import OptionChip from "@/components/ui/OptionChip";
import OptionGrid from "@/components/ui/OptionGrid";
import Segmented from "@/components/ui/Segmented";
import {
  engineeringFlags,
  gableLineFor,
  sidingSqFt,
  underbuildApplies,
  underbuildSqFt,
  type Option,
} from "@/hooks/useConfigureState";
import { Colors } from "@/constants/Colors";
import { Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { StyleSheet, Text, View } from "react-native";
import { stepStyles } from "./stepStyles";
import type { ConfigureApi } from "./types";

type Props = {
  configure: ConfigureApi;
  allOptions: Option[];
  activeWallId: "A" | "B" | "C";
  onActiveWallChange: (id: "A" | "B" | "C") => void;
  /** The capture has KEEP regions (see hasKeepRegions). */
  hasKeep?: boolean;
};

// Step 5 is hidden entirely for roof_only. Branches on wall_system: 2_inch →
// ScreenRoomBuilder, everything else → WallBuilder.
export default function Step5Walls({
  configure,
  allOptions,
  activeWallId,
  onActiveWallChange,
  hasKeep = false,
}: Props) {
  const isScreenRoom =
    configure.state.selectedProductLine?.wall_system === "2_inch";
  const { photoUri } = useDesignSession();
  // Siding colour match (being tested, behind EXPO_PUBLIC_SIDING_MATCH),
  // only once some section is clad: panel is the system's own white aluminium
  // and has nothing to match. A screen room's clad sections are its kneewall
  // skirt and any solid wing, which keep their style on their own fields.
  const ss = configure.state.solidStyles;
  const sr = configure.state.screenRoom;
  const clad = (m?: string) => m === "vinyl" || m === "hardieboard";
  const showSidingMatch =
    SIDING_MATCH &&
    (isScreenRoom
      ? (sr.kneewall.enabled && clad(sr.kneewall.solidStyle)) ||
        sr.walls.some(
          (w) => w.gableGlass?.glassType === "solid" && clad(w.gableGlass.solidStyle),
        )
      : [ss.kneewall, ss.transom, ss.wing].some(clad));
  const sidingHex = showSidingMatch ? configure.state.sidingMatch?.hex ?? null : null;
  const sidingSlot = showSidingMatch ? (
    <SidingMatch
      photoUri={photoUri}
      value={configure.state.sidingMatch}
      onChange={configure.setSidingMatch}
    />
  ) : null;

  const handrailOption =
    allOptions.find((o) =>
      o.name.toLowerCase().includes("screen room aluminum handrails"),
    ) ?? null;
  const extraDoorOption =
    allOptions.find((o) =>
      o.name.toLowerCase().includes("additional screen door"),
    ) ?? null;
  const stormDoorOption =
    allOptions.find((o) => o.name.toLowerCase().includes("storm door")) ?? null;

  // Under-existing reuses the gable/wing config of the existing roof's shape
  // (gable → wall B gable area; studio → A/C wing area), so the user can pick
  // screen/glass/solid and see it. Walls-only (glass rooms can toggle it off)
  // suppresses the gable UI by passing a shape the builders ignore. Applies to
  // BOTH builders — passing the raw "under_existing" to ScreenRoomBuilder was
  // why an under-existing screen room never showed its gable/wing area.
  // ENGINEERING LIMITS, computed HERE rather than in the builder: the
  // builder is handed `builderRoofStyle`, which maps under_existing onto the
  // EXISTING roof's shape, so it cannot tell a new studio from a room under
  // one -- and that distinction is exactly what decides the wall-height
  // limits. The rule reads the real state; the builder just paints.
  const limitFlags = engineeringFlags(configure.state);

  // The automatic charges priced room-wide (getSidingCharge,
  // getUnderbuildCharge), split per wall for the Auto-added pills. The SAME
  // rules the price uses, run on one wall at a time.
  const st = configure.state;
  const sidingName = allOptions.find((o) => o.name.includes("Bead Board"))?.name;
  const underbuildName = underbuildApplies(st)
    ? allOptions.find((o) => o.name.includes("Underbuild Wall Up Charge"))?.name
    : undefined;
  const autoChargesByWall = Object.fromEntries(
    st.walls.map((w) => {
      // The solid wing/gable panel, as the price bills it (a gable is x2).
      const solid = gableLineFor(w.id, w.gableGlass, allOptions, false);
      return [
        w.id,
        [
          solid ? solid.option.name + (solid.qty > 1 ? ` x${solid.qty}` : "") : null,
          sidingName && sidingSqFt({ ...st, walls: [w] }) > 0 ? sidingName : null,
          underbuildName && underbuildSqFt([w]) > 0 ? underbuildName : null,
        ].filter((n): n is string => !!n),
      ];
    }),
  );

  // Said where the height is TYPED, not only up in the gable/wing block: a
  // rep under a studio cover took "height" as the house side's (user,
  // 2026-12-14). The walls stop at the roof's lowest edge; the rest is the
  // gable or wings.
  const heightNote =
    configure.state.roofStyle === "under_existing"
      ? "Height: floor to the existing roof's lowest edge over this wall. Anything above that is the gable or wings."
      : undefined;
  const builderRoofStyle = canvasRoofStyle(
    configure.state.roofStyle,
    configure.state.includeGableWings,
    configure.state.underExistingShape,
  );

  return (
    <View style={stepStyles.stepContent}>
      <Text style={stepStyles.stepTitle}>
        {isScreenRoom ? "Screen Room Configuration" : "Wall Configuration"}
      </Text>

      {/* Under-existing: include a new gable/wing infill, or walls only (keep
          the existing gable). Applies to both wall systems, most
          under-existing screen-room conversions keep an existing gable, so the
          default alone (includeGableWings=true) was wrong for them and there
          was no way to switch it (was hidden here). */}
      {configure.state.roofStyle === "under_existing" && (
        <View style={stepStyles.fieldBlock}>
          {/* WHICH HEIGHT IS WHICH (user, 2026-12-13): a rep under a studio
              cover typed the wall height at the front, left this on "Walls
              only", and got a box with nothing in the wings. Said here, where
              both answers are given: the walls stop at the roof's LOWEST
              edge, and anything between them and the roof is this. */}
          <FieldLabel
            label="Gable / Wing Area"
            hint="Each wall's height goes up to the existing roof's lowest edge (usually the front). If it's open between the walls and the roof above that, add a gable or wing to fill it."
          />
          <OptionGrid>
            {(
              [
                {
                  value: false,
                  label: "Walls only",
                  desc: "Already closed in above the walls: keep what's there",
                },
                {
                  value: true,
                  label: "Add gable or wing",
                  desc: "Open above the walls: new glass or solid up to the roof",
                },
              ] as const
            ).map((opt) => (
              <OptionChip
                key={String(opt.value)}
                label={opt.label}
                description={opt.desc}
                selected={configure.state.includeGableWings === opt.value}
                onPress={() =>
                  configure.setIncludeGableWings(opt.value, allOptions)
                }
              />
            ))}
          </OptionGrid>
          {/* The existing roof's SHAPE decides where the infill goes: wings on
              A and C under a studio roof, a gable over B under a gable roof.
              Asked here, not on the camera (user, 2026-10-28): it only matters
              once the rep adds one. */}
          {configure.state.includeGableWings && (
            // A SETTING OF "Add gable or wing", not two more equal tiles
            // (user, 2026-10-28: four identical bubbles read as one choice of
            // four). Indented under it, with its own label and a switch.
            // Below the two tiles, the full row: it used to sit in the right
            // half on a tablet, under the Add tile, but larger text stacks
            // the tiles there too and the half left the shape switch running
            // off the screen (device sweep, iPad 11" at the largest text).
            <View style={sub.panel}>
              <Text style={sub.label}>Existing roof shape</Text>
              <Segmented
                accessibilityLabel="Existing roof shape"
                fill
                lines={2}
                options={[
                  { key: "studio", label: "Studio: wings on A and C" },
                  { key: "gable", label: "Gable: gable over B" },
                ]}
                value={configure.state.underExistingShape ?? "studio"}
                onChange={(k) => configure.setUnderExistingShape(k)}
              />
              {/* How high the gable or wings go: the walls stay at their
                  own height. Not required (the photo is cut to the traced
                  roof either way); it sizes the drawing and the yard view. */}
              <Text style={sub.label}>
                {(configure.state.underExistingShape ?? "studio") === "gable"
                  ? "Height at the gable's peak"
                  : "Height at the top of the wings"}
              </Text>
              <Text style={sub.hint}>
                {(configure.state.underExistingShape ?? "studio") === "gable"
                  ? "Ground (or deck floor) to the roof's underside at its peak."
                  : "Ground (or deck floor) to the roof's underside where it meets the house."}
              </Text>
              <FtInInput
                style={stepStyles.textInput}
                value={configure.state.mountHeight}
                onChangeText={configure.setMountHeight}
                placeholder="Optional"
              />
            </View>
          )}
        </View>
      )}

      {isScreenRoom ? (
        <SidingColor.Provider value={sidingHex}>
        <ScreenRoomBuilder
          screenRoom={configure.state.screenRoom}
          heightNote={heightNote}
          roofStyle={builderRoofStyle}
          mountHeight={configure.state.mountHeight}
          allOptions={allOptions}
          selectedWallType={configure.state.wallType}
          activeWallId={activeWallId}
          onActiveWallChange={onActiveWallChange}
          onWallTypeSelect={(o) => configure.setWallType(o, allOptions)}
          onWallDimensionChange={configure.setScreenWallDimension}
          onUnitWidthChange={configure.setScreenUnitWidth}
          onFrameWidthChange={configure.setScreenFrameWidth}
          limitFlags={limitFlags}
          onUnitTypeChange={configure.setScreenUnitType}
          onUnitCountChange={configure.setScreenUnitCount}
          onKneewallChange={configure.setScreenKneewall}
          onKneewallSolidStyle={configure.setScreenKneewallSolidStyle}
          onChairrailChange={configure.setScreenChairrail}
          onHandrailChange={configure.setScreenHandrail}
          onRailWallChange={configure.setScreenRailWall}
          onTransomChange={configure.setScreenTransom}
          onTransomHeightChange={configure.setScreenTransomHeight}
          onGableRailChange={configure.setScreenGableRail}
          onGableGlassChange={(wallId, config) =>
            configure.setScreenGableGlass(wallId, config, allOptions)
          }
          wallColor={configure.state.wallColor}
          onWallColorChange={configure.setWallColor}
          handrailOption={handrailOption}
          extraDoorOption={extraDoorOption}
          stormDoorOption={stormDoorOption}
          sidingSlot={sidingSlot}
        />
        </SidingColor.Provider>
      ) : (
        <WallBuilder
          limitFlags={limitFlags}
          allowExisting={hasKeep && configure.state.roofStyle === "under_existing"}
          heightNote={heightNote}
          roofStyle={builderRoofStyle}
          mountHeight={configure.state.mountHeight}
          walls={configure.state.walls}
          wallSystem={configure.state.selectedProductLine?.wall_system ?? null}
          allOptions={allOptions}
          selectedWallType={configure.state.wallType}
          wallAddOns={configure.state.wallAddOns}
          autoChargesByWall={autoChargesByWall}
          getLineItemDims={configure.getLineItemDims}
          onDimsOnlyChange={configure.setDimsOnly}
          defaultTransomHeightIn={configure.state.defaultTransomHeightIn}
          defaultKneewallHeightIn={configure.state.defaultKneewallHeightIn}
          activeWallId={activeWallId}
          onActiveWallChange={onActiveWallChange}
          onWallTypeSelect={(o) => configure.setWallType(o, allOptions)}
          onDimensionChange={(wallId, field, value) =>
            configure.setWallDimension(wallId, field, value, allOptions)
          }
          onDefaultTransomHeightChange={configure.setDefaultTransomHeight}
          onDefaultKneewallHeightChange={configure.setDefaultKneewallHeight}
          onUnitTransomHeightChange={configure.setUnitTransomHeight}
          onUnitKneewallHeightChange={configure.setUnitKneewallHeight}
          onWallUnitsChange={configure.setWallUnits}
          onWallPanelTypeChange={(wallId, unitIndex, panelTypeId) =>
            configure.setWallPanelType(
              wallId,
              unitIndex,
              panelTypeId,
              allOptions,
              FEATURE_OPTION_KEYWORDS,
              PANEL_TYPES,
            )
          }
          onUnitMaterialChange={(wallId, unitIndex, feature, material) =>
            configure.setUnitMaterial(
              wallId,
              unitIndex,
              feature,
              material,
              allOptions,
            )
          }
          onUnitDoorStyleChange={(wallId, unitIndex, style) =>
            configure.setUnitDoorStyle(wallId, unitIndex, style, allOptions)
          }
          onToggleSlideDir={configure.toggleUnitSlideDir}
          onSwapUnits={configure.swapUnits}
          onSplitTransomChange={configure.setSplitTransom}
          onSplitKneewallChange={configure.setSplitKneewall}
          onGableGlassChange={(wallId, config) =>
            configure.setGableGlass(wallId, config, allOptions)
          }
          onWallAddOnToggle={configure.toggleWallAddOn}
          onWallAddOnQuantityChange={configure.setWallAddOnQuantity}
          wallColor={configure.state.wallColor}
          onWallColorChange={configure.setWallColor}
          onSolidMaterialChange={configure.setSolidPanelMaterial}
          transomSolidStyle={configure.state.solidStyles.transom}
          kneewallSolidStyle={configure.state.solidStyles.kneewall}
          wingSolidStyle={configure.state.solidStyles.wing}
          onSolidStyleChange={configure.setSolidStyle}
          onWallUnitWidthChange={configure.setWallUnitWidth}
          onWallFrameWidthChange={configure.setWallFrameWidth}
          onToggleFrameKeep={configure.toggleWallFrameKeep}
          onToggleHandleSide={configure.toggleUnitHandleSide}
          sidingHex={sidingHex}
          sidingSlot={sidingSlot}
        />
      )}
    </View>
  );
}

const sub = StyleSheet.create({
  panel: {
    gap: Space.sm,
    marginLeft: Space.md,
    paddingLeft: Space.md,
    borderLeftWidth: 2,
    borderLeftColor: Colors.borderStrong,
  },
  label: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  hint: {
    fontSize: FontSize.small,
    color: Colors.text.secondary,
  },
});
