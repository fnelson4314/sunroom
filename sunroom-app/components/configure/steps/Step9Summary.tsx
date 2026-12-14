import Money from "@/components/ui/Money";
import { Colors } from "@/constants/Colors";
import { Space } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import { type Option } from "@/hooks/useConfigureState";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { stepStyles } from "./stepStyles";
import type { ConfigureApi } from "./types";

type Props = {
  configure: ConfigureApi;
  allOptions: Option[];
};

export default function Step9Summary({ configure, allOptions }: Props) {
  const grandTotal = configure.calculateTotal(allOptions);
  // Rendered from buildPriceBreakdown — the SAME list the quote/PDF uses. This
  // screen used to re-derive its own lines from state.walls, which meant screen
  // rooms (whose walls live in state.screenRoom.walls) showed an empty breakdown
  // under a non-zero total, and any pricing rule added to the shared builder
  // silently failed to appear here (user 2026-08-15).
  const lineItems = configure.buildPriceBreakdown(allOptions);

  // 2026-10 redesign: the customer's details in a grid (two across where
  // there is room), and the breakdown as one ruled table with the total in
  // ink. The total used to be green, which on a price reads as a discount.
  return (
    <View style={stepStyles.stepContent}>
      <Text style={stepStyles.stepTitle}>Customer & Summary</Text>

      <View style={styles.grid}>
        <View style={styles.cell}>
          <Text style={styles.fieldLabel}>Customer Name</Text>
          <TextInput
            style={stepStyles.textInput}
            value={configure.state.customerName}
            onChangeText={configure.setCustomerName}
            placeholder="Full name"
            placeholderTextColor={Colors.text.tertiary}
            autoCapitalize="words"
          />
        </View>
        <View style={styles.cell}>
          <Text style={styles.fieldLabel}>Phone</Text>
          <TextInput
            style={stepStyles.textInput}
            value={configure.state.customerPhone}
            onChangeText={configure.setCustomerPhone}
            placeholder="(555) 555-5555"
            placeholderTextColor={Colors.text.tertiary}
            keyboardType="phone-pad"
            inputMode="tel"
            autoComplete="tel"
            textContentType="telephoneNumber"
          />
        </View>
        <View style={[styles.cell, styles.cellWide]}>
          <Text style={styles.fieldLabel}>Email</Text>
          <TextInput
            style={stepStyles.textInput}
            value={configure.state.customerEmail}
            onChangeText={configure.setCustomerEmail}
            placeholder="email@example.com"
            placeholderTextColor={Colors.text.tertiary}
            keyboardType="email-address"
            autoCapitalize="none"
          />
        </View>
        <View style={[styles.cell, styles.cellWide]}>
          <Text style={styles.fieldLabel}>Notes</Text>
          <Text style={styles.fieldHint}>Printed on the customer's quote</Text>
          <TextInput
            style={[stepStyles.textInput, stepStyles.notesInput]}
            value={configure.state.notes}
            onChangeText={configure.setNotes}
            placeholder="Any special requirements..."
            placeholderTextColor={Colors.text.tertiary}
            multiline
            numberOfLines={3}
          />
        </View>
      </View>

      <Text style={styles.sectionHead}>Price Breakdown</Text>

      {lineItems.length === 0 && (
        <Text style={styles.emptyNote}>
          Nothing priced yet. Add wall dimensions and options.
        </Text>
      )}

      <View style={styles.table}>
        {lineItems.map((item, i) => (
          <View key={`${item.name}-${i}`} style={styles.summaryLine}>
            <View style={styles.summaryText}>
              <Text style={styles.summaryLineName}>
                {item.name}
                {item.auto ? <Text style={styles.autoTag}>{"  Auto-added"}</Text> : null}
              </Text>
              {!!item.detail && <Text style={styles.summaryDetail}>{item.detail}</Text>}
            </View>
            <Money
              hideKey="lines"
              style={styles.summaryLineValue}
              text={`$${item.amount.toLocaleString()}`}
            />
          </View>
        ))}

        <View style={styles.grandTotalRow}>
          <Text style={styles.grandTotalLabel}>Estimated Total</Text>
          <Money hideKey="total" style={styles.grandTotalValue} text={`$${grandTotal.toLocaleString()}`} />
        </View>
      </View>

      <View style={{ height: 48 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: Space.lg },
  cell: { flexGrow: 1, flexBasis: 260, gap: Space.sm },
  cellWide: { flexBasis: "100%" },
  fieldLabel: {
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  autoTag: { fontSize: FontSize.small, fontWeight: "600", color: Colors.primary },
  fieldHint: { fontSize: FontSize.small, color: Colors.text.tertiary, marginTop: -4 },
  sectionHead: {
    fontSize: FontSize.heading,
    fontWeight: "700",
    color: Colors.text.primary,
    marginTop: Space.lg,
  },
  emptyNote: {
    fontSize: FontSize.body,
    color: Colors.text.tertiary,
    paddingVertical: 12,
  },
  table: {
    borderTopWidth: 2,
    borderTopColor: Colors.text.primary,
  },
  summaryLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: Space.md,
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  summaryText: { flex: 1, gap: 2 },
  summaryLineName: {
    fontSize: FontSize.body,
    fontWeight: "500",
    color: Colors.text.primary,
  },
  summaryDetail: { ...Numeric, fontSize: FontSize.small, color: Colors.text.tertiary },
  summaryLineValue: {
    ...Numeric,
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  // Wraps: at the largest text "Estimated Total" and a five-figure total need
  // about 354 pt side by side, more than a 375 pt iPhone gives the row (sweep,
  // 2026-12-14). Wrapped, the total keeps to the right on its own line.
  grandTotalRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "baseline",
    columnGap: Space.md,
    paddingTop: Space.lg,
  },
  grandTotalLabel: {
    fontSize: FontSize.label,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  grandTotalValue: {
    ...Numeric,
    marginLeft: "auto",
    fontSize: FontSize.sectionTitle,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.4,
  },
});
