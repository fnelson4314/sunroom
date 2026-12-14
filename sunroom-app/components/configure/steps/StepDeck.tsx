import LineItemRow from "@/components/configure/LineItemRow";
import FtInInput from "@/components/ui/FtInInput";
import Icon from "@/components/ui/Icon";
import ListGroup from "@/components/ui/ListGroup";
import Money from "@/components/ui/Money";
import Segmented from "@/components/ui/Segmented";
import { Colors } from "@/constants/Colors";
import { Hairline, Space } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import {
  BLOCKER_ANCHORS,
  builtUnitWidthsIn,
  deckAutoLines,
  DECK_SPAN_MAX_IN,
  isScreenRoomLine,
  isNewDeck,
  roomDeckOn,
  type Option,
} from "@/hooks/useConfigureState";
import { StyleSheet, Text, View } from "react-native";
import { stepStyles } from "./stepStyles";
import type { ConfigureApi } from "./types";

/**
 * Step 4 (user, 2026-11-24). A row the app has added by itself leaves the list
 * and shows under Auto-added, in the row of the deck that caused it.
 */
export default function StepDeck({
  configure,
  allOptions,
}: {
  configure: ConfigureApi;
  allOptions: Option[];
}) {
  const st = configure.state;
  const auto = deckAutoLines(st, allOptions);
  const autoIds = new Set(auto.map((l) => l.option.id));
  // One list, decks first. The elevation belongs to the deck, so it sits IN the
  // ticked deck's row with its W x L (user, 2026-11-24: a panel between the
  // decks and the options split the list in half). Two decks ticked share one
  // elevation, shown on the first.
  const rows = ["deck", "deck_options"].flatMap((c) =>
    allOptions.filter((o) => o.category === c && !autoIds.has(o.id)),
  );
  const elevationRow = rows.find(
    (o) => configure.isLineItemChecked(o.id) && isNewDeck(o.name),
  )?.id;
  const total = configure.stepTotals(allOptions)[4] ?? 0;
  const roomDeck = roomDeckOn(st, allOptions);

  const wallB = (isScreenRoomLine(st) ? st.screenRoom.walls : st.walls).find((w) => w.id === "B");
  const wideUnit =
    roomDeck && !!wallB?.widthIn && builtUnitWidthsIn(wallB).some((w) => w > DECK_SPAN_MAX_IN);

  const elevation = (
    <View style={styles.elevation} nativeID={BLOCKER_ANCHORS.deckElevation}>
      <View style={styles.elevRow}>
        <View style={styles.elevText}>
          <Text style={styles.elevLabel}>Elevation</Text>
          <Text style={styles.note}>Deck floor to ground, highest point</Text>
        </View>
        <FtInInput
          containerStyle={{ flexBasis: 0 }}
          style={[stepStyles.textInput, styles.elevInput, !st.deckElevationIn && styles.required]}
          value={st.deckElevationIn}
          onChangeText={(deckElevationIn) => configure.setDeck({ deckElevationIn })}
          placeholder={st.deckElevationIn ? "3" : "Required"}
          placeholderTextColor={st.deckElevationIn ? undefined : Colors.status.failed}
        />
      </View>
      {roomDeck && (
        <Text style={styles.note}>
          {"On the photo, the bottom points go at the room's floor. The deck is drawn below them."}
        </Text>
      )}
      {wideUnit && (
        <Text style={styles.note}>
          A unit on wall B is over 8 ft, so a middle post is drawn under it.
        </Text>
      )}
      {auto.length > 0 && (
        <View style={styles.auto}>
          <Text style={styles.autoLabel}>Auto-added</Text>
          {auto.map((l) => (
            <View key={l.option.id} style={styles.autoRow}>
              <Icon name="check" size="xs" color={Colors.primary} />
              <View style={styles.autoText}>
                <Text style={styles.autoName}>{l.option.name}</Text>
                <Text style={styles.note}>{l.detail}</Text>
              </View>
              <Money
                hideKey="lines"
                style={styles.autoAmount}
                text={`$${l.amount.toLocaleString()}`}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );

  const choiceFor = (name: string) => {
    if (/lattice skirting/i.test(name))
      return (
        <Segmented
          accessibilityLabel="Lattice material"
          value={st.latticeMaterial}
          onChange={(latticeMaterial) => configure.setDeck({ latticeMaterial })}
          options={[
            { key: "vinyl", label: "Vinyl" },
            { key: "wood", label: "Wood" },
          ]}
        />
      );
    if (/^vinyl skirting/i.test(name))
      return (
        // Fills the row and wraps to two lines: side by side the two need
        // 277 pt in Apple's font, more than a 320 phone gives them and more
        // than an iPhone SE has from the first larger text size (measured
        // 2026-12-14). Each label is two words, so a wrap breaks cleanly.
        <Segmented
          accessibilityLabel="Siding direction"
          fill
          lines={2}
          value={st.skirtingDir}
          onChange={(skirtingDir) => configure.setDeck({ skirtingDir })}
          options={[
            { key: "horizontal", label: "Horizontal siding" },
            { key: "vertical", label: "Vertical siding" },
          ]}
        />
      );
    return null;
  };

  const list = (
    <ListGroup>
      {rows.map((option) => (
        <LineItemRow
          key={option.id}
          name={option.name}
          unitPrice={option.unit_price}
          unitType={option.unit_type}
          isChecked={configure.isLineItemChecked(option.id)}
          quantity={configure.getLineItemQuantity(option.id)}
          dims={configure.getLineItemDims(option.id)}
          onToggle={() => configure.toggleLineItem(option.id)}
          onQuantityChange={(val) => configure.setLineItemQuantity(option.id, val)}
          onDimsChange={(dims, qty) => configure.setLineItemDims(option.id, dims, qty)}
        >
          {option.id === elevationRow ? elevation : choiceFor(option.name)}
        </LineItemRow>
      ))}
    </ListGroup>
  );

  return (
    <View style={stepStyles.stepContent}>
      <View style={stepStyles.stepTitleRow}>
        <Text style={stepStyles.stepTitle}>Deck & Deck Options</Text>
        {total > 0 && <Money style={stepStyles.stepSubtotal} text={`$${total.toLocaleString()}`} />}
      </View>
      <Text style={styles.hint}>Tick what applies, then enter the quantity.</Text>
      {list}
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: FontSize.small, color: Colors.text.secondary, marginTop: -Space.sm },
  elevation: { gap: Space.md },
  elevRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: Space.md },
  elevText: { flexGrow: 1, flexBasis: 200, gap: 2 },
  elevLabel: { fontSize: FontSize.body, fontWeight: "600", color: Colors.text.primary },
  elevInput: { borderColor: Colors.borderStrong, flexGrow: 1, flexBasis: 240, maxWidth: 320 },
  required: { borderColor: Colors.status.failed, borderWidth: 2 },
  note: { fontSize: FontSize.small, color: Colors.text.secondary },
  auto: {
    borderTopWidth: Hairline.base,
    borderTopColor: Colors.border,
    paddingTop: Space.md,
    gap: Space.sm,
  },
  autoLabel: { fontSize: FontSize.small, fontWeight: "700", color: Colors.primary },
  autoRow: { flexDirection: "row", alignItems: "flex-start", gap: Space.sm },
  autoText: { flex: 1, gap: 2 },
  autoName: { fontSize: FontSize.body, fontWeight: "500", color: Colors.text.primary },
  autoAmount: { ...Numeric, fontSize: FontSize.callout, fontWeight: "600", color: Colors.text.primary },
});
