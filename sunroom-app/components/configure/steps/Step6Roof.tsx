import Money from "@/components/ui/Money";
import ListGroup from "@/components/ui/ListGroup";
import LineItemRow from "@/components/configure/LineItemRow";
import FieldLabel from "@/components/ui/FieldLabel";
import FtInInput from "@/components/ui/FtInInput";
import Icon from "@/components/ui/Icon";
import OptionChip from "@/components/ui/OptionChip";
import OptionGrid from "@/components/ui/OptionGrid";
import { Colors } from "@/constants/Colors";
import { Radius } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import {
  BLOCKER_ANCHORS,
  inToCeilFt,
  roofOnlyBilled,
  roofOnlyPierLine,
  roofOnlyPosts,
  type Option,
} from "@/hooks/useConfigureState";
import { CoverPostPlan } from "@/components/ui/Pictogram";
import Stepper from "@/components/ui/Stepper";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SolidStylePicker } from "../solids";
import SidingMatch from "../SidingMatch";
import { useDesignSession } from "@/contexts/DesignSession";
import { SIDING_MATCH } from "@/utils/sidingColor";
import { stepStyles } from "./stepStyles";
import type { ConfigureApi } from "./types";

type Props = {
  configure: ConfigureApi;
  allOptions: Option[];
};

// Step 6 is hidden entirely for under_existing (no new roof to configure).
// For a patio cover it carries the whole structure (user, 2026-09-30): roof
// type first, then the cover's dimensions, posts, footings and solid infill,
// then the add-ons. Step 1 asks only the roof style and shape.
export default function Step6Roof({ configure, allOptions }: Props) {
  const baseRoofTypes = allOptions.filter((o) => {
    if (o.category !== "roof_type" || o.sort_order > 8) return false;
    const roofStyle = configure.state.roofStyle;
    if (!roofStyle || roofStyle === "under_existing") return true;
    if (roofStyle === "roof_only") {
      // Filter by the chosen sub-style (gable or studio)
      const sub = configure.state.roofOnlySubStyle;
      if (!sub) return true; // none picked yet — show all
      return o.name.toLowerCase().includes(sub);
    }
    return o.name.toLowerCase().includes(roofStyle);
  });
  const roofAddOnOptions = allOptions.filter(
    (o) => o.category === "roof_type" && o.sort_order > 8,
  );

  const roofTotal = configure.getRoofCost();

  return (
    <View style={stepStyles.stepContent}>
      <View style={stepStyles.stepTitleRow}>
        <Text style={stepStyles.stepTitle}>Roof Configuration</Text>
        {roofTotal > 0 && (
          <Money style={stepStyles.stepSubtotal} text={`$${roofTotal.toLocaleString()}`} />
        )}
      </View>

      {/* A cover's roof SHAPE lives here, not on Setup, which a cover skips
          (user, 2026-10-07): the shape is the roof, and this is the roof step. */}
      {configure.state.roofStyle === "roof_only" && (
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
        </View>
      )}

      <FieldLabel label="Roof Type" />
      <OptionGrid>
        {baseRoofTypes.map((option) => (
          <OptionChip
            key={option.id}
            label={option.name}
            description={`$${option.unit_price}/sq ft`}
            selected={configure.state.roofType?.id === option.id}
            onPress={() => configure.setRoofType(option)}
          />
        ))}
      </OptionGrid>

      {configure.state.roofStyle === "roof_only" && (
        <RoofOnlyDetails configure={configure} allOptions={allOptions} />
      )}

      {roofAddOnOptions.length > 0 && <FieldLabel label="Roof Add-Ons" />}
      <ListGroup>
      {roofAddOnOptions.map((option) => (
        <LineItemRow
          key={option.id}
          name={option.name}
          unitPrice={option.unit_price}
          unitType={option.unit_type}
          isChecked={configure.state.roofAddOns[option.id] !== undefined}
          quantity={configure.state.roofAddOns[option.id] || ""}
          dims={configure.getLineItemDims(`roof:${option.id}`)}
          onToggle={() => configure.toggleRoofAddOn(option.id)}
          onQuantityChange={(val) => configure.setRoofAddOnQuantity(option.id, val)}
          onDimsChange={(dims, qty) => {
            configure.setDimsOnly(`roof:${option.id}`, dims);
            configure.setRoofAddOnQuantity(option.id, qty);
          }}
        />
      ))}
      </ListGroup>
    </View>
  );
}

function RoofOnlyDetails({ configure, allOptions }: Props) {
  const { photoUri } = useDesignSession();
  // The billed roof, from the ONE definition the quote and the PDF also use,
  // shown where the dimensions are entered: a rep who has to explain "22 x 13"
  // over a cover the customer measured at 20 x 12 should not be doing the
  // arithmetic in front of them.
  const {
    w: roofOnlyBilledW,
    d: roofOnlyBilledD,
    sqft: roofOnlyArea,
  } = roofOnlyBilled(configure.state);
  const roofOnlyCost = configure.getRoofCost();
  const posts = roofOnlyPosts(configure.state);
  const sub = configure.state.roofOnlySubStyle;
  const gable = sub === "gable";
  const piersOn = configure.state.roofOnlyPierFootings;
  const totalPosts = sub ? posts.total : 0;
  // A count that lands back on the derived one is stored as "auto" again, so it
  // goes on following the dimensions if they change afterwards.
  const setFront = (n: number) =>
    configure.setRoofOnlyFrontPosts(n === posts.frontAuto ? "" : String(n));
  const setSide = (n: number) =>
    configure.setRoofOnlySidePosts(n === posts.sideAuto ? "" : String(n));
  const pierLine = roofOnlyPierLine(configure.state, allOptions);
  const pierOption = allOptions.find((o) =>
    /^concrete piers$/i.test(o.name.trim()),
  );

  return (
    <View style={stepStyles.fieldBlock} nativeID={BLOCKER_ANCHORS.roofOnlyDims}>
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
                  Pick a roof type above to price it.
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


          {/* Posts. DERIVED (roofOnlyPostLayout) and overridable: the rule is a
              rule of thumb and the cover in front of the rep is not. A studio
              stands on one run across the front. A gable stands on three: the
              front, odd so a post carries the peak, and the two sides back to
              the house (user, 2026-10-11). The plan shows every post, so "not
              counting the front corners" needs no explaining.

              PIER FOOTINGS sit under it because they ARE the posts' feet: one
              per post the cover stands on, priced off the deck step's own
              Concrete Piers row (user, 2026-09-30). ON by default; see
              roofOnlyPierLine for why it is derived rather than stored. */}
          {sub && (
            <>
              <FieldLabel label="Posts" />
              <View style={styles.postsCard}>
                <CoverPostPlan sub={sub} front={posts.front} side={posts.side} />
                <View style={styles.postControls}>
                  <PostCount
                    title="Front (B wall)"
                    note={
                      gable
                        ? "Always odd: the middle post carries the peak"
                        : "Corners included"
                    }
                    value={posts.front}
                    auto={!configure.state.roofOnlyFrontPosts}
                    min={gable ? 3 : 2}
                    step={gable ? 2 : 1}
                    onChange={setFront}
                    onReset={() => configure.setRoofOnlyFrontPosts("")}
                  />
                  {gable && (
                    <PostCount
                      title="Each side (A and C)"
                      note="Back to the house, not counting the front corners"
                      value={posts.side}
                      auto={!configure.state.roofOnlySidePosts}
                      min={1}
                      step={1}
                      onChange={setSide}
                      onReset={() => configure.setRoofOnlySidePosts("")}
                    />
                  )}
                  <Text style={styles.postsTotal}>
                    {gable
                      ? `${posts.front} + ${posts.side} + ${posts.side} = ${posts.total} posts`
                      : `${posts.total} posts`}
                  </Text>
                </View>
              </View>
            </>
          )}
          <View style={styles.postsRow}>
            <Pressable
              style={[styles.pierToggle, piersOn && styles.pierToggleOn]}
              onPress={() => configure.setRoofOnlyPierFootings(!piersOn)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: piersOn }}
            >
              <View style={[styles.checkbox, piersOn && styles.checkboxOn]}>
                {piersOn && <Icon name="check" size={14} color={Colors.white} />}
              </View>
              <View style={styles.pierText}>
                <Text style={[styles.pierLabel, piersOn && styles.pierLabelOn]}>
                  Pier footings
                </Text>
                <Text style={styles.pierDetail}>
                  {pierOption ? (
                    <>
                      {totalPosts} {totalPosts === 1 ? "pier" : "piers"} ×{" "}
                      <Money text={`$${pierOption.unit_price.toLocaleString()}`} />
                      {pierLine && (
                        <>
                          {" = "}
                          <Money text={`$${pierLine.amount.toLocaleString()}`} />
                        </>
                      )}
                    </>
                  ) : (
                    "Concrete Piers is not in the catalog"
                  )}
                </Text>
              </View>
            </Pressable>
          </View>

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
              {SIDING_MATCH &&
                (configure.state.roofOnlySolidStyle === "vinyl" ||
                  configure.state.roofOnlySolidStyle === "hardieboard") && (
                  <View style={{ marginTop: 10 }}>
                    <SidingMatch
                      photoUri={photoUri}
                      value={configure.state.sidingMatch}
                      onChange={configure.setSidingMatch}
                    />
                  </View>
                )}
            </View>
          )}
    </View>
  );
}

/** One post count: what it counts, the stepper, and whether it is derived. */
function PostCount({
  title,
  note,
  value,
  auto,
  min,
  step,
  onChange,
  onReset,
}: {
  title: string;
  note: string;
  value: number;
  auto: boolean;
  min: number;
  step: number;
  onChange: (n: number) => void;
  onReset: () => void;
}) {
  return (
    <View style={styles.postCount}>
      <View style={styles.postCountHead}>
        <Text style={styles.postCountTitle}>{title}</Text>
        {auto ? (
          <Text style={styles.postAuto}>Auto</Text>
        ) : (
          <Pressable onPress={onReset} hitSlop={8} accessibilityRole="button">
            <Text style={styles.postReset}>Reset to auto</Text>
          </Pressable>
        )}
      </View>
      <Text style={styles.postCountNote}>{note}</Text>
      <Stepper
        value={value}
        onChange={onChange}
        min={min}
        step={step}
        accessibilityLabel={title}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // The plan beside its counts; the counts drop under it on a phone.
  postsCard: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 20,
    padding: 16,
    marginBottom: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  postControls: { flexGrow: 1, flexBasis: 220, gap: 16 },
  postCount: { gap: 6 },
  postCountHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  postCountTitle: {
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  postCountNote: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
    marginTop: -4,
  },
  postAuto: { fontSize: FontSize.small, fontWeight: "600", color: Colors.text.tertiary },
  postReset: { fontSize: FontSize.small, fontWeight: "600", color: Colors.primary },
  postsTotal: {
    fontSize: FontSize.body,
    fontWeight: "700",
    color: Colors.primary,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  // Same alert treatment the panel-height fields wear in WallBuilder: mount
  // height blocks a patio cover outright.
  inputRequired: { borderColor: Colors.status.failed, borderWidth: 2 },
  // The footings sit right under the counts: they ARE per post, and a rep
  // changing one should see the other move.
  postsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "stretch",
    gap: 12,
  },
  // LineItemRow's checkbox, so a footing reads as the same kind of priced
  // tick as every line item on the deck step it is priced from.
  pierToggle: {
    flexGrow: 1,
    flexBasis: 200,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  pierToggleOn: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: Radius.sm,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  checkboxOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  pierText: { flex: 1, gap: 2 },
  pierLabel: {
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  pierLabelOn: { color: Colors.text.primary },
  pierDetail: { fontSize: FontSize.small, color: Colors.text.tertiary },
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
  // The billed-roof breakdown, in the primary tint so it reads as "this is
  // what it costs" rather than a new kind of callout.
  roofPriceBox: {
    marginTop: 10,
    backgroundColor: Colors.primaryTint,
    borderRadius: Radius.md,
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
});
