import FieldLabel from "@/components/ui/FieldLabel";
import FtInInput from "@/components/ui/FtInInput";
import LimitNote, { limitField } from "@/components/ui/LimitNote";
import OptionChip from "@/components/ui/OptionChip";
import OptionGrid from "@/components/ui/OptionGrid";
import { Colors } from "@/constants/Colors";
import { FontSize } from "@/constants/Typography";
import { engineeringFlags, flagFor } from "@/hooks/useConfigureState";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { stepStyles } from "./stepStyles";
import type { ConfigureApi } from "./types";

type Props = {
  configure: ConfigureApi;
  productLines: any[];
};

export default function Step1Setup({ configure, productLines }: Props) {
  const roofStyle = configure.state.roofStyle;
  const showMountHeight = roofStyle === "gable" || roofStyle === "studio";
  const isRoofOnly = roofStyle === "roof_only";
  // ENGINEERING LIMITS. The mount height's is an OVERRIDE one -- it goes red
  // and says why, and nothing stops the rep proceeding on it.
  const mountFlag = flagFor(
    engineeringFlags(configure.state),
    "mountHeight",
  );
  return (
    <View style={stepStyles.stepContent}>
      <Text style={stepStyles.stepTitle}>Project Setup</Text>

      {/* A patio cover shows ONLY the build-type chips here, with "Roof Only"
          picked and nothing under it (user, 2026-10-08): it has no wall
          system, its roof shape is asked on the Roof step, and generateBlockers
          does not require a product line for it. */}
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

      {/* Mount height — gable and studio only (roof_only asks on the Roof step) */}
      {showMountHeight && (
        <View style={stepStyles.fieldBlock}>
          <FieldLabel
            label="Mount Height"
            hint={
              roofStyle === "gable"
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
});
