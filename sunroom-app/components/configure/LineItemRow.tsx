import Money from "@/components/ui/Money";
import FtInInput from "@/components/ui/FtInInput";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import { useEffect, useRef } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

type Props = {
  name: string;
  unitPrice: number;
  unitType: string;
  isChecked: boolean;
  quantity: string;
  // Raw sub-inputs for sq_ft ([w, l]) and lin_ft ([a, b, c]), in inches. These
  // live in configure state, NOT local state: the row unmounts every time the
  // rep leaves the step, and local state took the typed numbers with it while
  // the checkmark and price stayed (user 2026-08-24). `quantity` is derived
  // from these and cannot be inverted back into them.
  dims: string[];
  onToggle: () => void;
  onQuantityChange: (value: string) => void;
  onDimsChange: (dims: string[], quantity: string) => void;
  /** A choice that belongs to this row, shown under it once it is ticked. */
  children?: React.ReactNode;
};

const formatUnitType = (unitType: string): string => {
  const labels: Record<string, string> = {
    sq_ft: "sq ft",
    lin_ft: "lin ft",
    each: "each",
    per_step: "per step",
    per_job: "per job",
    per_room: "per room",
    per_ft: "per ft",
    hour: "hour",
  };
  return labels[unitType] || unitType;
};

export default function LineItemRow({
  name,
  unitPrice,
  unitType,
  isChecked,
  quantity,
  dims,
  onToggle,
  onQuantityChange,
  onDimsChange,
  children,
}: Props) {
  const isSqFt = unitType === "sq_ft";
  const isLinFt = unitType === "lin_ft";

  const [sqW, sqL] = [dims[0] ?? "", dims[1] ?? ""];
  const [linA, linB, linC] = [dims[0] ?? "", dims[1] ?? "", dims[2] ?? ""];

  // Inputs are in inches. Convert to ceiling feet for pricing.
  // sq ft: ceil(W_in / 12) × ceil(L_in / 12)
  const handleSqChange = (w: string, l: string) => {
    const wFt = Math.ceil((parseFloat(w) || 0) / 12);
    const lFt = Math.ceil((parseFloat(l) || 0) / 12);
    const result = wFt * lFt;
    onDimsChange([w, l], result > 0 ? String(result) : "");
  };

  // lin ft: ceil(sum of all inches / 12)
  const handleLinChange = (a: string, b: string, c: string) => {
    const totalIn =
      (parseFloat(a) || 0) + (parseFloat(b) || 0) + (parseFloat(c) || 0);
    const result = totalIn > 0 ? Math.ceil(totalIn / 12) : 0;
    onDimsChange([a, b, c], result > 0 ? String(result) : "");
  };

  const lineTotal = isChecked ? unitPrice * (parseFloat(quantity) || 0) : 0;

  // The quantity field takes the focus when the rep TICKS the item, so they
  // can type the number straight away. Not when a step opens with an item
  // already ticked and its quantity still empty: that threw the keyboard over
  // half the screen every time Electrical was opened (iPhone SE simulator,
  // 2026-12-14). On the render that ticks it, the ref still holds false.
  const wasChecked = useRef(isChecked);
  const justTicked = isChecked && !wasChecked.current;
  useEffect(() => {
    wasChecked.current = isChecked;
  }, [isChecked]);

  // A ROW IN A GROUP (components/ui/ListGroup), not a card of its own: the
  // group draws the surface and the dividers. Checked is the checkbox itself
  // plus the row's total appearing on the right; the row no longer floods blue,
  // so a step with six items ticked is still readable as a list.
  return (
    <View style={styles.container}>
      <Pressable
        style={({ hovered }: any) => [styles.topRow, hovered && styles.topRowHover]}
        onPress={onToggle}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isChecked }}
        accessibilityLabel={name}
      >
        <View style={[styles.checkbox, isChecked && styles.checkboxChecked]}>
          {isChecked && <Icon name="check" size={15} color={Colors.white} />}
        </View>
        <View style={styles.nameBlock}>
          <Text style={styles.name}>{name}</Text>
          <Text style={styles.unitPrice}>
            <Money text={`$${unitPrice.toLocaleString()}`} /> /{" "}
            {formatUnitType(unitType)}
          </Text>
        </View>
        {isChecked && quantity !== "" && (
          <Money style={styles.lineTotal} text={`$${lineTotal.toLocaleString()}`} />
        )}
      </Pressable>

      {/* Quantity inputs, only when checked */}
      {isChecked && (
        <View style={styles.quantityRow}>
          {isSqFt && (
            <>
              <FtInInput
                containerStyle={ROW_SHARE}
                style={styles.quantityInput}
                value={sqW}
                onChangeText={(v) => handleSqChange(v, sqL)}
                placeholder="W"
              />
              <Text style={styles.unitLabel}>×</Text>
              <FtInInput
                containerStyle={ROW_SHARE}
                style={styles.quantityInput}
                value={sqL}
                onChangeText={(v) => handleSqChange(sqW, v)}
                placeholder="L"
              />
              <Text style={styles.unitLabel}>
                {quantity ? `= ${quantity} sq ft` : "= sq ft"}
              </Text>
            </>
          )}

          {isLinFt && (
            <>
              <FtInInput
                containerStyle={ROW_SHARE}
                style={styles.quantityInput}
                value={linA}
                onChangeText={(v) => handleLinChange(v, linB, linC)}
              />
              <Text style={styles.unitLabel}>+</Text>
              <FtInInput
                containerStyle={ROW_SHARE}
                style={styles.quantityInput}
                value={linB}
                onChangeText={(v) => handleLinChange(linA, v, linC)}
              />
              <Text style={styles.unitLabel}>+</Text>
              <FtInInput
                containerStyle={ROW_SHARE}
                style={styles.quantityInput}
                value={linC}
                onChangeText={(v) => handleLinChange(linA, linB, v)}
              />
              <Text style={styles.unitLabel}>
                {quantity ? `= ${quantity} lin ft` : "= lin ft"}
              </Text>
            </>
          )}

          {!isSqFt && !isLinFt && (
            <>
              <Text style={styles.quantityLabel}>Quantity:</Text>
              <TextInput
                style={styles.quantityInput}
                value={quantity}
                onChangeText={onQuantityChange}
                keyboardType="decimal-pad"
                placeholder=""
                placeholderTextColor={Colors.text.tertiary}
                autoFocus={justTicked && quantity === ""}
              />
              <Text style={styles.unitLabel}>{formatUnitType(unitType)}</Text>
            </>
          )}
        </View>
      )}
      {isChecked && children ? <View style={styles.choice}>{children}</View> : null}
    </View>
  );
}

/** The W x L and A + B + C inputs share the row's width from 0 (FtInInput). */
const ROW_SHARE = { flexBasis: 0 } as const;

const styles = StyleSheet.create({
  container: { backgroundColor: Colors.surface },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: Space.lg,
  },
  topRowHover: { backgroundColor: Colors.surfaceAlt },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  checkboxChecked: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  nameBlock: { flex: 1, gap: 2 },
  name: {
    fontSize: FontSize.body,
    fontWeight: "500",
    color: Colors.text.primary,
  },
  unitPrice: { ...Numeric, fontSize: FontSize.caption, color: Colors.text.tertiary },
  lineTotal: {
    ...Numeric,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
    flexShrink: 0,
  },
  quantityRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: Space.sm,
    paddingLeft: 52,
    paddingRight: Space.lg,
    paddingBottom: 14,
  },
  quantityLabel: {
    fontSize: FontSize.small,
    color: Colors.text.secondary,
    fontWeight: "500",
  },
  quantityInput: {
    backgroundColor: Colors.surface,
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
    minWidth: 72,
    textAlign: "center",
  },
  choice: { paddingLeft: 52, paddingRight: Space.lg, paddingBottom: 14 },
  unitLabel: { fontSize: FontSize.small, color: Colors.text.secondary },
});
