import Money from "@/components/ui/Money";
import FieldLabel from "@/components/ui/FieldLabel";
import FtInInput from "@/components/ui/FtInInput";
import LimitNote, { limitField } from "@/components/ui/LimitNote";
import OptionChip from "@/components/ui/OptionChip";
import OptionGrid from "@/components/ui/OptionGrid";
import { Colors } from "@/constants/Colors";
import { FontSize } from "@/constants/Typography";
import {
  engineeringFlags,
  flagFor,
  inToCeilFt,
  roofOnlyBilled,
  roofOnlyPostCountFor,
} from "@/hooks/useConfigureState";
import { SolidStylePicker } from "../solids";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { stepStyles } from "./stepStyles";
import type { ConfigureApi } from "./types";

type Props = {
  configure: ConfigureApi;
  productLines: any[];
};

export default function Step1Setup({ configure, productLines }: Props) {
  const roofStyle = configure.state.roofStyle;
  const showMountHeight =
    roofStyle === "gable" ||
    roofStyle === "studio" ||
    (roofStyle === "roof_only" && configure.state.roofOnlySubStyle !== null);
  const isRoofOnly = roofStyle === "roof_only";
  // ENGINEERING LIMITS. The mount height's is an OVERRIDE one -- it goes red
  // and says why, and nothing stops the rep proceeding on it.
  const mountFlag = flagFor(
    engineeringFlags(configure.state),
    "mountHeight",
  );
  // The billed roof, from the ONE definition the quote and the PDF also use.
  // Step 1 shows it because that is where the dimensions are entered, and a rep
  // who has to explain "22 x 13" over a cover the customer measured at 20 x 12
  // should not be doing the arithmetic in front of them.
  const {
    w: roofOnlyBilledW,
    d: roofOnlyBilledD,
    sqft: roofOnlyArea,
  } = roofOnlyBilled(configure.state);
  const roofOnlyCost = isRoofOnly ? configure.getRoofCost() : 0;

  return (
    <View style={stepStyles.stepContent}>
      <Text style={stepStyles.stepTitle}>Project Setup</Text>

      {/* The product line IS the wall system, and a patio cover has no walls —
          nothing downstream reads it for this style (the price comes from the
          roof type per sq ft, and the renderer only uses the wall system for a
          frame width it can default). So it is hidden rather than asked for,
          and generateBlockers stops requiring it to match. */}
      {!isRoofOnly && (
        <>
          <FieldLabel
            label="Product Line"
            hint="Determines the wall system for this project"
          />
          <OptionGrid>
            {productLines.map((pl) => (
              <OptionChip
                key={pl.id}
                label={pl.product_name}
                description={pl.description}
                selected={configure.state.selectedProductLine?.id === pl.id}
                onPress={() =>
                  configure.setProductLine({
                    id: pl.id,
                    product_name: pl.product_name,
                    description: pl.description,
                    wall_system: pl.wall_system,
                  })
                }
              />
            ))}
          </OptionGrid>
        </>
      )}

      <FieldLabel label="Roof Style" />
      <OptionGrid>
        {(
          [
            { value: "studio", label: "Studio / Single" },
            { value: "gable", label: "Gable" },
            { value: "under_existing", label: "Under Existing" },
            { value: "roof_only", label: "Roof Only" },
          ] as const
        ).map((roof) => (
          <OptionChip
            key={roof.value}
            label={roof.label}
            selected={configure.state.roofStyle === roof.value}
            onPress={() => configure.setRoofStyle(roof.value)}
          />
        ))}
      </OptionGrid>

      {/* Roof-only sub-style: gable or studio/single */}
      {isRoofOnly && (
        <View style={stepStyles.fieldBlock}>
          <FieldLabel
            label="Roof Shape"
            hint="Choose the shape of the roof being installed"
          />
          <OptionGrid>
            {(
              [
                { value: "studio", label: "Studio / Single" },
                { value: "gable", label: "Gable" },
              ] as const
            ).map((sub) => (
              <OptionChip
                key={sub.value}
                label={sub.label}
                selected={configure.state.roofOnlySubStyle === sub.value}
                onPress={() => configure.setRoofOnlySubStyle(sub.value)}
              />
            ))}
          </OptionGrid>

          {/* Roof dimensions. POST PROJECTION first, then POST WIDTH — the order
              the rep measures a cover in, and the names they use for it: the
              projection is how far it comes off the house, the width is the run
              along it. Inputs are exact inches; pricing ceils to feet. */}
          <FieldLabel
            label="Roof Dimensions"
            hint="Converted to ceiling feet for pricing."
          />
          <View style={styles.roofDimsRow}>
            <View style={styles.roofDimField}>
              <Text style={styles.roofDimLabel}>Post Projection</Text>
              <FtInInput
                style={stepStyles.textInput}
                value={configure.state.roofOnlyDepthIn}
                onChangeText={configure.setRoofOnlyDepthIn}
                placeholder="12"
              />
            </View>
            <Text style={styles.roofDimSep}>×</Text>
            <View style={styles.roofDimField}>
              <Text style={styles.roofDimLabel}>Post Width</Text>
              <FtInInput
                style={stepStyles.textInput}
                value={configure.state.roofOnlyWidthIn}
                onChangeText={configure.setRoofOnlyWidthIn}
                placeholder="20"
              />
            </View>
          </View>

          {/* The priced roof, spelled out. A cover's roof is billed on
              (width + 2) x (projection + 1), not on the footprint between the
              posts — the overhang is real material. Showing the entered feet,
              the billed feet and the resulting area side by side means the rep
              can answer "why is it more than 12 x 20" without doing arithmetic
              in front of the customer. */}
          {roofOnlyArea > 0 && (
            <View style={styles.roofPriceBox}>
              <View style={styles.roofPriceRow}>
                <Text style={styles.roofPriceLabel}>Roof area billed</Text>
                <Text style={styles.roofPriceValue}>{roofOnlyArea} sq ft</Text>
              </View>
              <Text style={styles.roofPriceNote}>
                {roofOnlyBilledW} × {roofOnlyBilledD} ft
                {"  ("}
                {inToCeilFt(configure.state.roofOnlyWidthIn)} ×{" "}
                {inToCeilFt(configure.state.roofOnlyDepthIn)} ft plus 2 ft of
                width and 1 ft of projection for the overhang{")"}
              </Text>
              {roofOnlyCost > 0 && (
                <View style={[styles.roofPriceRow, styles.roofPriceTotalRow]}>
                  <Text style={styles.roofPriceTotalLabel}>
                    {configure.state.roofType?.name ?? "Roof"}
                  </Text>
                  <Money
                    style={styles.roofPriceTotalValue}
                    text={`$${roofOnlyCost.toLocaleString()}`}
                  />
                </View>
              )}
              {roofOnlyCost <= 0 && (
                <Text style={styles.roofPriceNote}>
                  Pick a roof type in step 5 to price it.
                </Text>
              )}
            </View>
          )}

          {/* Wall height + mount height side by side */}
          <View style={[styles.roofDimsRow, { marginTop: 4 }]}>
            <View style={styles.roofDimField}>
              <Text style={styles.roofDimLabel}>Wall Height</Text>
              <FtInInput
                style={stepStyles.textInput}
                value={configure.state.roofOnlyWallHeightIn}
                onChangeText={configure.setRoofOnlyWallHeightIn}
                placeholder="8"
              />
            </View>
            <View style={styles.roofDimField}>
              <Text style={styles.roofDimLabel}>Mount Height</Text>
              <FtInInput
                style={[
                  stepStyles.textInput,
                  !configure.state.mountHeight && styles.inputRequired,
                ]}
                value={configure.state.mountHeight}
                onChangeText={configure.setMountHeight}
                placeholder={configure.state.mountHeight ? "11" : "Required"}
                placeholderTextColor={
                  configure.state.mountHeight ? undefined : Colors.status.failed
                }
              />
            </View>
          </View>

          {/* Posts. The count is DERIVED — ceil(runFt / 8) + 1, floored at 2 —
              and the input OVERRIDES it. Which run: the FRONT for a studio, so
              it follows the width; each SIDE for a gable, whose eaves are the
              side runs, so it follows the projection and is PER SIDE. The
              derived number is a rule of thumb; the cover in front of the rep
              is not. */}
          <FieldLabel
            label="Posts"
            hint={`Auto: ${roofOnlyPostCountFor(
              configure.state.roofOnlyWidthIn,
              configure.state.roofOnlyDepthIn,
              configure.state.roofOnlySubStyle,
            )}${
              configure.state.roofOnlySubStyle === "gable"
                ? " per side for this projection"
                : " for this width"
            }. Type a number to override.`}
          />
          <TextInput
            style={[stepStyles.textInput, styles.postCountInput]}
            value={configure.state.roofOnlyPostCount}
            onChangeText={configure.setRoofOnlyPostCount}
            placeholder={String(
              roofOnlyPostCountFor(
                configure.state.roofOnlyWidthIn,
                configure.state.roofOnlyDepthIn,
                configure.state.roofOnlySubStyle,
              ),
            )}
            keyboardType="number-pad"
          />

          {/* Solid infill. A wing is the triangle on a SIDE of a studio cover
              (each side independently — a cover can butt into an existing room
              at one end and stand open at the other); a solid gable fills the
              gable end. Priced as Solid Wing Panel either way, 1 per wing and 2
              for a gable, the same counts a walled room uses. */}
          {configure.state.roofOnlySubStyle === "studio" && (
            <>
              <FieldLabel
                label="Solid Wings"
                hint="Fills the triangle between the beam and the sloping roof"
              />
              <OptionGrid>
                {(
                  [
                    ["left", "Left Wing", configure.state.roofOnlyWingLeft],
                    ["right", "Right Wing", configure.state.roofOnlyWingRight],
                  ] as const
                ).map(([side, label, on]) => (
                  <OptionChip
                    key={side}
                    label={label}
                    selected={on}
                    onPress={() => configure.setRoofOnlyWing(side, !on)}
                  />
                ))}
              </OptionGrid>
            </>
          )}
          {configure.state.roofOnlySubStyle === "gable" && (
            <>
              <FieldLabel
                label="Solid Gable"
                hint="Fills the gable end. The centre post and beam still show in front of it"
              />
              <OptionGrid>
                <OptionChip
                  label="Solid Gable Fill"
                  selected={configure.state.roofOnlyGableSolid}
                  onPress={() =>
                    configure.setRoofOnlyGableSolid(
                      !configure.state.roofOnlyGableSolid,
                    )
                  }
                />
              </OptionGrid>
            </>
          )}
          {(configure.state.roofOnlyGableSolid ||
            configure.state.roofOnlyWingLeft ||
            configure.state.roofOnlyWingRight) && (
            <View style={{ marginTop: 8 }}>
              <FieldLabel label="Solid Material" />
              <SolidStylePicker
                value={configure.state.roofOnlySolidStyle}
                onChange={configure.setRoofOnlySolidStyle}
              />
            </View>
          )}
        </View>
      )}

      {/* Mount height — gable and studio only (roof_only has its own inline input above) */}
      {showMountHeight && configure.state.roofStyle !== "roof_only" && (
        <View style={stepStyles.fieldBlock}>
          <FieldLabel
            label="Mount Height"
            hint={
              roofStyle === "gable" ||
              configure.state.roofOnlySubStyle === "gable"
                ? "Total height from ground to the peak of the gable"
                : "Total height from ground to the top edge of the wing glass"
            }
          />
          <FtInInput
            style={[
              stepStyles.textInput,
              !configure.state.mountHeight && styles.inputRequired,
              mountFlag && limitField,
            ]}
            value={configure.state.mountHeight}
            onChangeText={configure.setMountHeight}
            placeholder={configure.state.mountHeight ? "11" : "Required"}
            placeholderTextColor={
              configure.state.mountHeight ? undefined : Colors.status.failed
            }
          />
          <LimitNote message={mountFlag?.message} />
        </View>
      )}

      {/* Number of walls — hidden for roof_only */}
      {!isRoofOnly && (
        <View>
          <FieldLabel label="Number of Walls" />
          <View style={styles.wallCountRow}>
            {([1, 2, 3] as const).map((n) => (
              <Pressable
                key={n}
                style={[
                  styles.wallCountCard,
                  configure.state.numberOfWalls === n &&
                    styles.wallCountCardSelected,
                ]}
                onPress={() => configure.setNumberOfWalls(n)}
              >
                <Text
                  style={[
                    styles.wallCountNumber,
                    configure.state.numberOfWalls === n &&
                      styles.wallCountNumberSelected,
                  ]}
                >
                  {n}
                </Text>
                <Text style={styles.wallCountLabel}>
                  {n === 1 ? "wall" : "walls"}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* 2-WALL ONLY. On three walls all three are drawn no matter what
              this says (server.js forces combo="ABC" on a threeWall payload),
              so the question had no consequence and the hint had to spend two
              lines apologising for it (user, 2026-09-02). */}
          {configure.state.numberOfWalls === 2 && (
            <View style={[stepStyles.fieldBlock, { marginTop: 12 }]}>
              <FieldLabel
                label="Walls to Render"
                hint="Which two walls of the sunroom"
              />
              <OptionGrid>
                {(["AB", "BC"] as const).map((combo) => (
                  <OptionChip
                    key={combo}
                    label={combo === "AB" ? "A + B" : "B + C"}
                    description={
                      combo === "AB"
                        ? "Left side + Front"
                        : "Front + Right side"
                    }
                    selected={configure.state.wallCombo === combo}
                    onPress={() => configure.setWallCombo(combo)}
                  />
                ))}
              </OptionGrid>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Same alert treatment the panel-height fields wear in WallBuilder
  // (dimInputRequired): mount height blocks a patio cover outright and sets the
  // gable peak / wing glass top edge everywhere else, and it is the one Step 1
  // field with nothing else on screen to say it is missing.
  inputRequired: { borderColor: Colors.status.failed, borderWidth: 2 },
  // Narrow: a post count is one or two digits, and a full-width box for it
  // reads as a field expecting something longer.
  postCountInput: { maxWidth: 96 },
  wallCountRow: { flexDirection: "row", gap: 10 },
  wallCountCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: 12,
    paddingVertical: 20,
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: Colors.border,
    gap: 4,
  },
  wallCountCardSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
  wallCountNumber: {
    fontSize: FontSize.displayLarge,
    fontWeight: "700",
    color: Colors.text.secondary,
  },
  wallCountNumberSelected: { color: Colors.primary },
  wallCountLabel: { fontSize: FontSize.small, color: Colors.text.tertiary },
  roofDimsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 20,
    marginTop: 8,
  },
  roofDimField: { flexGrow: 1, flexBasis: 122, minWidth: 122, gap: 4 },
  roofDimLabel: {
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.tertiary,
    marginBottom: 4,
  },
  roofDimSep: {
    fontSize: FontSize.title,
    fontWeight: "300",
    color: Colors.text.tertiary,
    marginTop: 20,
  },
  // The billed-roof breakdown. Reuses the primary tint the sq-ft chip already
  // used, so it reads as the same "this is what it costs" surface rather than a
  // new kind of callout.
  roofPriceBox: {
    marginTop: 10,
    backgroundColor: Colors.primaryTint,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  roofPriceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  roofPriceLabel: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.primary,
  },
  roofPriceValue: {
    fontSize: FontSize.body,
    fontWeight: "700",
    color: Colors.primary,
  },
  roofPriceNote: {
    fontSize: FontSize.caption,
    color: Colors.text.secondary,
    lineHeight: 16,
  },
  roofPriceTotalRow: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.primary,
  },
  roofPriceTotalLabel: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.primary,
    flexShrink: 1,
    paddingRight: 8,
  },
  roofPriceTotalValue: {
    fontSize: FontSize.subhead,
    fontWeight: "800",
    color: Colors.primary,
  },
  roofDimResult: {
    backgroundColor: Colors.primaryTint,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 20,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  roofDimResultText: {
    fontSize: FontSize.body,
    fontWeight: "700",
    color: Colors.primary,
  },
});
